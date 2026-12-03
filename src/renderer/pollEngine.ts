// Ventanas de sondeo (como en Modbus Poll): cada una lee un bloque de un
// slave cada cierto intervalo, aunque el usuario esté en otra vista. Viven
// fuera de React para que el sondeo y el registro a CSV sigan corriendo.
import type { RtuMasterActionResult, ModbusCommand } from "../shared/modbus/masterActionTypes.js";
import type { ModbusRequest } from "../shared/modbus/pdu.js";
import {
  decodeRegisters,
  encodeValue,
  numericValue,
  registersPerValue,
  type ByteOrder,
  type RegisterFormat
} from "../shared/modbus/dataFormats.js";
import type { SerialConnectionState, SerialOperationResult, SerialPortConfig } from "../shared/serial/types.js";
import { toDisplayAddress, type AddressMode, type TableFn } from "./addressing.js";
import { alarmOf, bitAlarmOf, formatScaled, isNeutralScale, sanitizeRowScale, scaleValue, unscaleValue, type RowAlarm, type RowScale } from "./rowScaling.js";

export type PollFunction = 1 | 2 | 3 | 4;
export type PollStatus = "idle" | "ok" | "timeout" | "error" | "exception" | "crc";

export interface PollDefinition {
  id: string;
  name: string;
  unitId: number;
  fc: PollFunction;
  /** Protocol address (from 0). */
  start: number;
  quantity: number;
  intervalMs: number;
  timeoutMs: number;
  format: RegisterFormat;
  byteOrder: ByteOrder;
  /** Per-address format, overriding `format`. Keys are protocol addresses. */
  rowFormats: Record<number, RegisterFormat>;
  aliases: Record<number, string>;
  /** Per-address scaling to engineering units and alarm limits. */
  rowScales: Record<number, RowScale>;
  /** Protocol addresses drawn on the chart. */
  charted: number[];
  /** Own port or IP for this window; null = the main connection of Dispositivos. */
  link: SerialPortConfig | null;
}

export interface PollRuntime {
  running: boolean;
  reading: boolean;
  status: PollStatus;
  message: string;
  lastAt: string | null;
  elapsedMs: number | null;
  values: Array<number | boolean> | null;
  reads: number;
  ok: number;
  errors: number;
  timeouts: number;
  logPath: string | null;
  logRows: number;
  /** The window's own connection is open. */
  linkConnected: boolean;
  /** Values are being written to an open Excel workbook. */
  excel: boolean;
}

export interface PollWindowState {
  def: PollDefinition;
  rt: PollRuntime;
}

export interface PollRow {
  /** Protocol address. */
  raw: number;
  display: number;
  alias: string;
  format: RegisterFormat;
  /** Text shown in the value column. */
  text: string;
  /** Raw register or bit, for the hex column. */
  rawValue: number | boolean | null;
  /** This address is the 2nd-4th register of a 32/64-bit value that starts above. */
  continuation: boolean;
  writable: boolean;
  /** The value is shown scaled (engineering units). */
  scaled: boolean;
  alarm: RowAlarm;
}

export interface TrendPoint {
  at: number;
  value: number;
}

/** What the engine reports after each request, for traffic and statistics. */
export interface PollActionEvent {
  windowId: string;
  unitId: number;
  request: ModbusRequest;
  at: Date;
  ok: boolean;
  status: PollStatus;
  error?: string;
  action?: RtuMasterActionResult;
}

export type ExecuteFn = (command: ModbusCommand) => Promise<SerialOperationResult<RtuMasterActionResult>>;

export type ExcelCell = string | number | boolean | null;

export interface ExcelBackend {
  write(request: { sheet: string; rows: ExcelCell[][] }): Promise<SerialOperationResult<{ ok: boolean }>>;
  stop(): Promise<SerialOperationResult<{ ok: boolean }>>;
}

const EXCEL_MIN_GAP_MS = 500;

/** The sheet written to Excel for one window: title, header and one row per address. */
export function excelRows(window: PollWindowState, mode: AddressMode, at: Date): ExcelCell[][] {
  const rows: ExcelCell[][] = [
    ["JW Modbus Tool", window.def.name, `ID ${window.def.unitId}`, "Última lectura", localTimestamp(at)],
    ["Dirección", "Alias", "Valor", "Unidad", "Formato"]
  ];
  for (const row of pollRows(window, mode)) {
    if (row.continuation) continue;
    const unit = window.def.rowScales[row.raw]?.unit ?? "";
    const plain = unit && row.text.endsWith(unit) ? row.text.slice(0, -unit.length).trim() : row.text;
    const numeric = typeof row.rawValue === "boolean" ? row.rawValue : /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(plain) ? Number(plain) : plain;
    rows.push([row.display, row.alias, numeric, unit, row.format]);
  }
  return rows;
}

export interface ConnectionBackend {
  open(request: { id: string; config: SerialPortConfig }): Promise<SerialOperationResult<SerialConnectionState>>;
  close(id: string): Promise<SerialOperationResult<{ connected: boolean }>>;
}

/** Short text for a window's own connection: "COM3 9600" or "TCP 192.168.1.10:502". */
export function linkLabel(link: SerialPortConfig | null): string {
  if (!link) return "Conexión principal";
  if (link.transport === "tcp") {
    const net = link.netProtocol === "udp" ? "UDP" : link.netProtocol === "tls" ? "TLS" : "TCP";
    return `${net}${link.tcpFraming === "rtu" ? " (RTU)" : ""} ${link.host ?? "?"}:${link.tcpPort ?? 502}`;
  }
  if (link.path === "INTERNO") return `Simulador interno${link.framing === "ascii" ? " ASCII" : ""}`;
  return `${link.path || "sin puerto"} ${link.framing === "ascii" ? "ASCII " : ""}${link.baudRate}`;
}

export interface LogFiles {
  saveText(request: { text: string; defaultFileName: string; filters?: Array<{ name: string; extensions: string[] }>; title?: string }): Promise<SerialOperationResult<{ canceled: boolean; filePath?: string }>>;
  appendText(request: { filePath: string; text: string }): Promise<SerialOperationResult<{ bytesWritten: number }>>;
}

const HISTORY_MS = 10 * 60 * 1000;
const HISTORY_MAX_POINTS = 3000;
const LOG_FLUSH_MS = 1000;
export const MIN_POLL_INTERVAL_MS = 100;

export const pollFunctionLabels: Record<PollFunction, string> = {
  1: "FC01 Coils",
  2: "FC02 Entradas discretas",
  3: "FC03 Holding registers",
  4: "FC04 Input registers"
};

export function defaultPollDefinition(id: string, unitId = 1): PollDefinition {
  return {
    id,
    name: `Ventana ${id.replace(/\D/g, "") || 1}`,
    unitId,
    fc: 3,
    start: 0,
    quantity: 10,
    intervalMs: 1000,
    timeoutMs: 1000,
    format: "uint16",
    byteOrder: "ABCD",
    rowFormats: {},
    aliases: {},
    rowScales: {},
    charted: [],
    link: null
  };
}

function idleRuntime(): PollRuntime {
  return {
    running: false,
    reading: false,
    status: "idle",
    message: "Sin leer todavía",
    lastAt: null,
    elapsedMs: null,
    values: null,
    reads: 0,
    ok: 0,
    errors: 0,
    timeouts: 0,
    logPath: null,
    logRows: 0,
    linkConnected: false,
    excel: false
  };
}

export function isBitFunction(fc: number): boolean {
  return fc === 1 || fc === 2;
}

/** Rows of a window for the table, decoded with each address's format. */
export function pollRows(window: PollWindowState, mode: AddressMode): PollRow[] {
  const { def, rt } = window;
  const rows: PollRow[] = [];
  const values = rt.values;
  let coveredUntil = -1;

  for (let index = 0; index < def.quantity; index += 1) {
    const raw = def.start + index;
    const display = toDisplayAddress(mode, def.fc as TableFn, raw);
    const alias = def.aliases[raw] ?? "";
    const value = values?.[index] ?? null;

    if (isBitFunction(def.fc)) {
      rows.push({
        raw,
        display,
        alias,
        format: "uint16",
        text: value === null ? "—" : value ? "ON" : "OFF",
        rawValue: value,
        continuation: false,
        writable: def.fc === 1,
        scaled: false,
        alarm: value === null ? null : bitAlarmOf(Boolean(value), def.rowScales[raw])
      });
      continue;
    }

    if (index <= coveredUntil) {
      rows.push({ raw, display, alias, format: "uint16", text: "↳", rawValue: value, continuation: true, writable: false, scaled: false, alarm: null });
      continue;
    }

    const format = def.rowFormats[raw] ?? def.format;
    const size = registersPerValue(format);
    const fits = index + size <= def.quantity;
    let text = "—";

    const scale = def.rowScales[raw];
    let scaled = false;
    let alarm: RowAlarm = null;

    if (values && fits) {
      const slice = values.slice(index, index + size) as number[];
      text = decodeRegisters(slice, format, def.byteOrder);
      const numeric = scale ? numericValue(slice, format, def.byteOrder) : null;
      if (scale && numeric !== null) {
        const engineering = scaleValue(numeric, scale);
        text = formatScaled(engineering, scale);
        alarm = alarmOf(engineering, scale);
        scaled = true;
      }
    } else if (values && !fits) {
      text = "falta registro";
    }

    if (fits && size > 1) coveredUntil = index + size - 1;
    rows.push({ raw, display, alias, format, text, rawValue: value, continuation: false, writable: def.fc === 3 && fits, scaled, alarm });
  }

  return rows;
}

export class PollEngine {
  private readonly windows = new Map<string, PollWindowState>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly history = new Map<string, Map<number, TrendPoint[]>>();
  private readonly listeners = new Set<() => void>();
  private readonly actionListeners = new Set<(event: PollActionEvent) => void>();
  private readonly logBuffers = new Map<string, string[]>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private logTimer: ReturnType<typeof setTimeout> | null = null;
  private snapshot: PollWindowState[] = [];
  private nextId = 1;

  constructor(
    private execute: ExecuteFn | null,
    private files: LogFiles | null,
    private addressMode: () => AddressMode = () => "jw",
    private connections: ConnectionBackend | null = null,
    private excel: ExcelBackend | null = null
  ) {}

  setBackend(execute: ExecuteFn | null, files: LogFiles | null, connections: ConnectionBackend | null = null): void {
    this.execute = execute;
    this.files = files;
    this.connections = connections;
  }

  /** Opens the window's own port or IP. Returns an error message, or null when connected. */
  async connectLink(id: string): Promise<string | null> {
    const window = this.windows.get(id);
    if (!window?.def.link) return "Esta ventana usa la conexión principal";
    if (!this.connections) return "Abre la app de escritorio para conectar";
    const result = await this.connections.open({ id, config: window.def.link });
    if (!result.ok) {
      this.setRuntime(id, { linkConnected: false, status: "error", message: result.error });
      return result.error;
    }
    this.setRuntime(id, { linkConnected: true, status: "idle", message: `Conectada a ${linkLabel(window.def.link)}` });
    return null;
  }

  /** Starts or stops writing this window's values into Excel. Returns an error message or null. */
  async toggleExcel(id: string): Promise<string | null> {
    const window = this.windows.get(id);
    if (!window) return null;
    if (window.rt.excel) {
      this.setRuntime(id, { excel: false });
      if (![...this.windows.values()].some((item) => item.rt.excel)) await this.excel?.stop();
      return null;
    }
    if (!this.excel) return "Abre la app de escritorio para usar Excel";
    const result = await this.excel.write({ sheet: window.def.name, rows: excelRows(window, this.addressMode(), new Date()) });
    if (!result.ok) return result.error;
    this.setRuntime(id, { excel: true });
    return null;
  }

  private excelBusy = new Set<string>();
  private excelLast = new Map<string, number>();

  private pushExcel(id: string, window: PollWindowState, at: Date): void {
    if (!this.excel || this.excelBusy.has(id) || Date.now() - (this.excelLast.get(id) ?? 0) < EXCEL_MIN_GAP_MS) return;
    this.excelBusy.add(id);
    this.excelLast.set(id, Date.now());
    void this.excel.write({ sheet: window.def.name, rows: excelRows(window, this.addressMode(), at) }).then((result) => {
      this.excelBusy.delete(id);
      if (!result.ok && this.windows.get(id)?.rt.excel) this.setRuntime(id, { excel: false, message: result.error });
    });
  }

  async disconnectLink(id: string): Promise<void> {
    this.stop(id);
    if (!this.windows.get(id)?.rt.linkConnected) return;
    await this.connections?.close(id);
    if (this.windows.has(id)) this.setRuntime(id, { linkConnected: false, message: "Conexión propia cerrada" });
  }

  setAddressModeSource(source: () => AddressMode): void {
    this.addressMode = source;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): PollWindowState[] => this.snapshot;

  onAction(listener: (event: PollActionEvent) => void): () => void {
    this.actionListeners.add(listener);
    return () => this.actionListeners.delete(listener);
  }

  get(id: string): PollWindowState | undefined {
    return this.windows.get(id);
  }

  add(partial: Partial<PollDefinition> = {}): PollWindowState {
    while (this.windows.has(`w${this.nextId}`)) this.nextId += 1;
    const id = `w${this.nextId++}`;
    const def = { ...defaultPollDefinition(id, partial.unitId ?? 1), ...partial, id };
    const state = { def: sanitize(def), rt: idleRuntime() };
    this.windows.set(id, state);
    this.emit();
    return state;
  }

  update(id: string, patch: Partial<Omit<PollDefinition, "id">>): void {
    const current = this.windows.get(id);
    if (!current) return;
    const def = sanitize({ ...current.def, ...patch });
    if ("link" in patch && current.rt.linkConnected && JSON.stringify(def.link) !== JSON.stringify(current.def.link)) {
      // Another port or IP: the open one no longer belongs to this window.
      void this.disconnectLink(id);
    }
    const layoutChanged = def.fc !== current.def.fc || def.start !== current.def.start || def.quantity !== current.def.quantity || def.unitId !== current.def.unitId;
    this.windows.set(id, { def, rt: layoutChanged ? { ...current.rt, values: null, status: "idle", message: "Cambió el bloque: se lee de nuevo" } : current.rt });
    if (layoutChanged) this.history.delete(id);
    this.emit();
  }

  remove(id: string): void {
    this.stop(id);
    if (this.windows.get(id)?.rt.linkConnected) void this.connections?.close(id);
    void this.stopLog(id);
    this.windows.delete(id);
    this.history.delete(id);
    this.emit();
  }

  /** Replaces every window (opening a session). Polling stops. */
  load(definitions: PollDefinition[]): void {
    [...this.windows.keys()].forEach((id) => this.remove(id));
    for (const definition of definitions) {
      const def = sanitize({ ...defaultPollDefinition(definition.id), ...definition });
      this.windows.set(def.id, { def, rt: idleRuntime() });
    }
    this.emit();
  }

  definitions(): PollDefinition[] {
    return [...this.windows.values()].map((window) => structuredClone(window.def));
  }

  stopAll(): void {
    [...this.windows.keys()].forEach((id) => this.stop(id));
  }

  start(id: string): void {
    const window = this.windows.get(id);
    if (!window || window.rt.running) return;
    this.setRuntime(id, { running: true });
    if (window.def.link && !window.rt.linkConnected) {
      // Own connection: open it first, then poll.
      void this.connectLink(id).then((error) => {
        if (error) this.setRuntime(id, { running: false });
        else void this.tick(id);
      });
      return;
    }
    void this.tick(id);
  }

  stop(id: string): void {
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    this.timers.delete(id);
    if (this.windows.get(id)?.rt.running) this.setRuntime(id, { running: false });
  }

  async readOnce(id: string): Promise<void> {
    await this.read(id);
  }

  history_(id: string): Map<number, TrendPoint[]> {
    return this.history.get(id) ?? new Map();
  }

  /**
   * Writes what the user typed at a protocol address of the window: FC5 for
   * a coil, FC6 for one register, FC16 for 32/64-bit values.
   */
  async write(id: string, raw: number, input: string, options: { forceMultiple?: boolean } = {}): Promise<{ ok: boolean; message: string }> {
    const window = this.windows.get(id);
    if (!window || !this.execute) return { ok: false, message: "Sin conexión con el backend" };
    const { def } = window;
    let request: ModbusRequest;

    try {
      if (def.fc === 1) {
        const text = input.trim().toUpperCase();
        const value = ["1", "ON", "TRUE", "SI", "SÍ"].includes(text) ? true : ["0", "OFF", "FALSE", "NO"].includes(text) ? false : null;
        if (value === null) throw new RangeError("Escribe ON u OFF (o 1 y 0)");
        request = options.forceMultiple ? { fc: 15, startAddress: raw, values: [value] } : { fc: 5, address: raw, value };
      } else if (def.fc === 3) {
        const format = def.rowFormats[raw] ?? def.format;
        const registers = encodeValue(rawInput(input, def.rowScales[raw], format), format, def.byteOrder);
        request = registers.length === 1 && !options.forceMultiple
          ? { fc: 6, address: raw, value: registers[0] }
          : { fc: 16, startAddress: raw, values: registers };
      } else {
        return { ok: false, message: "Esta tabla es de solo lectura" };
      }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Valor no válido" };
    }

    const at = new Date();
    const result = await this.execute({ unitId: def.unitId, request, timeoutMs: def.timeoutMs, connectionId: def.link ? def.id : undefined });
    const outcome = classify(result);
    this.emitAction({ windowId: id, unitId: def.unitId, request, at, ok: outcome.status === "ok", status: outcome.status, error: result.ok ? undefined : result.error, action: result.ok ? result.value : undefined });

    if (outcome.status === "ok") {
      await this.read(id);
      return { ok: true, message: `Escrito con FC${request.fc}` };
    }

    return { ok: false, message: outcome.message };
  }

  async startLog(id: string): Promise<{ ok: boolean; message: string }> {
    const window = this.windows.get(id);
    if (!window || !this.files) return { ok: false, message: "El registro a archivo solo funciona en la app de escritorio" };
    const header = this.csvHeader(window);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const result = await this.files.saveText({
      text: header,
      defaultFileName: `${window.def.name.replace(/\s+/g, "_")}_${stamp}.csv`,
      filters: [{ name: "CSV", extensions: ["csv"] }],
      title: "Registrar lecturas en CSV"
    });
    if (!result.ok) return { ok: false, message: result.error };
    if (result.value.canceled || !result.value.filePath) return { ok: false, message: "Registro cancelado" };
    this.setRuntime(id, { logPath: result.value.filePath, logRows: 0 });
    return { ok: true, message: `Registrando en ${result.value.filePath}` };
  }

  async stopLog(id: string): Promise<void> {
    await this.flushLog(id);
    if (this.windows.get(id)?.rt.logPath) this.setRuntime(id, { logPath: null });
  }

  private csvHeader(window: PollWindowState): string {
    const mode = this.addressMode();
    const rows = pollRows(window, mode).filter((row) => !row.continuation);
    const columns = rows.map((row) => {
      const unit = window.def.rowScales[row.raw]?.unit;
      const name = row.alias ? `${row.display} ${row.alias}` : String(row.display);
      return csvCell(unit ? `${name} [${unit}]` : name);
    });
    return `${["Fecha y hora", ...columns].join(";")}\r\n`;
  }

  private queueLogLine(id: string, window: PollWindowState): void {
    const rows = pollRows(window, this.addressMode()).filter((row) => !row.continuation);
    const cells = rows.map((row) => {
      const unit = window.def.rowScales[row.raw]?.unit;
      const text = unit && row.text.endsWith(` ${unit}`) ? row.text.slice(0, -unit.length - 1) : row.text;
      return csvCell(text.replace(/^(-?\d+)\.(\d+)$/, "$1,$2"));
    });
    const line = `${[localTimestamp(new Date()), ...cells].join(";")}\r\n`;
    const buffer = this.logBuffers.get(id) ?? [];
    buffer.push(line);
    this.logBuffers.set(id, buffer);
    if (!this.logTimer) {
      this.logTimer = setTimeout(() => {
        this.logTimer = null;
        [...this.logBuffers.keys()].forEach((windowId) => void this.flushLog(windowId));
      }, LOG_FLUSH_MS);
    }
  }

  private async flushLog(id: string): Promise<void> {
    const lines = this.logBuffers.get(id);
    const path = this.windows.get(id)?.rt.logPath;
    this.logBuffers.delete(id);
    if (!lines?.length || !path || !this.files) return;
    const result = await this.files.appendText({ filePath: path, text: lines.join("") });
    const current = this.windows.get(id);
    if (!current) return;
    if (result.ok) this.setRuntime(id, { logRows: current.rt.logRows + lines.length });
    else this.setRuntime(id, { logPath: null, message: `Se detuvo el registro: ${result.error}` });
  }

  private async tick(id: string): Promise<void> {
    const window = this.windows.get(id);
    if (!window?.rt.running) return;
    const started = Date.now();
    await this.read(id);
    const after = this.windows.get(id);
    if (!after?.rt.running) return;
    const wait = Math.max(0, Math.max(MIN_POLL_INTERVAL_MS, after.def.intervalMs) - (Date.now() - started));
    this.timers.set(id, setTimeout(() => void this.tick(id), wait));
  }

  /** One read per window at a time; callers during a read wait for it. */
  private read(id: string): Promise<void> {
    const running = this.inFlight.get(id);
    if (running) return running;
    const promise = this.readNow(id).finally(() => this.inFlight.delete(id));
    this.inFlight.set(id, promise);
    return promise;
  }

  private async readNow(id: string): Promise<void> {
    const window = this.windows.get(id);
    if (!window) return;
    if (!this.execute) {
      this.setRuntime(id, { status: "error", message: "Abre la app de escritorio para leer" });
      return;
    }

    const { def } = window;
    const request: ModbusRequest = { fc: def.fc, startAddress: def.start, quantity: def.quantity };
    this.setRuntime(id, { reading: true });
    const at = new Date();
    if (def.link && !window.rt.linkConnected) {
      const error = await this.connectLink(id);
      if (error) return;
    }
    const result = await this.execute({ unitId: def.unitId, request, timeoutMs: def.timeoutMs, connectionId: def.link ? def.id : undefined });
    const current = this.windows.get(id);
    if (!current) return;
    const outcome = classify(result);
    const values = result.ok ? result.value.values ?? result.value.registerValues ?? null : null;
    const rt: Partial<PollRuntime> = {
      reading: false,
      status: outcome.status,
      message: outcome.message,
      lastAt: at.toISOString(),
      elapsedMs: result.ok ? result.value.elapsedMs : null,
      reads: current.rt.reads + 1,
      ok: current.rt.ok + (outcome.status === "ok" ? 1 : 0),
      errors: current.rt.errors + (outcome.status === "ok" ? 0 : 1),
      timeouts: current.rt.timeouts + (outcome.status === "timeout" ? 1 : 0)
    };
    if (outcome.status === "ok" && values) rt.values = values;
    this.setRuntime(id, rt);
    this.emitAction({ windowId: id, unitId: def.unitId, request, at, ok: outcome.status === "ok", status: outcome.status, error: result.ok ? undefined : result.error, action: result.ok ? result.value : undefined });

    const updated = this.windows.get(id);
    if (outcome.status === "ok" && updated) {
      this.recordHistory(id, updated, at.getTime());
      if (updated.rt.logPath) this.queueLogLine(id, updated);
      if (updated.rt.excel) this.pushExcel(id, updated, at);
    }
  }

  private recordHistory(id: string, window: PollWindowState, at: number): void {
    const perAddress = this.history.get(id) ?? new Map<number, TrendPoint[]>();
    const { def, rt } = window;
    if (!rt.values) return;

    for (let index = 0; index < def.quantity; index += 1) {
      const raw = def.start + index;
      if (!def.charted.includes(raw)) continue;
      let value: number | null;
      if (isBitFunction(def.fc)) value = rt.values[index] ? 1 : 0;
      else {
        const format = def.rowFormats[raw] ?? def.format;
        const size = registersPerValue(format);
        value = index + size <= rt.values.length ? numericValue(rt.values.slice(index, index + size) as number[], format, def.byteOrder) : null;
        const scale = def.rowScales[raw];
        if (value !== null && scale) value = scaleValue(value, scale);
      }
      if (value === null) continue;
      const points = (perAddress.get(raw) ?? []).filter((point) => at - point.at <= HISTORY_MS);
      points.push({ at, value });
      if (points.length > HISTORY_MAX_POINTS) points.splice(0, points.length - HISTORY_MAX_POINTS);
      perAddress.set(raw, points);
    }

    this.history.set(id, perAddress);
  }

  private setRuntime(id: string, patch: Partial<PollRuntime>): void {
    const current = this.windows.get(id);
    if (!current) return;
    this.windows.set(id, { def: current.def, rt: { ...current.rt, ...patch } });
    this.emit();
  }

  private emitAction(event: PollActionEvent): void {
    this.actionListeners.forEach((listener) => listener(event));
  }

  private emit(): void {
    this.snapshot = [...this.windows.values()];
    this.listeners.forEach((listener) => listener());
  }
}

function classify(result: SerialOperationResult<RtuMasterActionResult>): { status: PollStatus; message: string } {
  if (!result.ok) {
    return /timed\s*out|timeout/i.test(result.error)
      ? { status: "timeout", message: "Sin respuesta (timeout)" }
      : { status: "error", message: result.error };
  }
  const action = result.value;
  if (action.exception) return { status: "exception", message: `Excepción ${action.exception.exceptionCode}: ${action.exception.exceptionName}` };
  if (!action.crcOk) return { status: "crc", message: action.checkError ?? action.summary ?? "Trama inválida" };
  return { status: "ok", message: `OK en ${action.elapsedMs} ms` };
}

function sanitize(def: PollDefinition): PollDefinition {
  const fc = ([1, 2, 3, 4] as const).includes(def.fc) ? def.fc : 3;
  const maxQuantity = isBitFunction(fc) ? 2000 : 125;
  const quantity = clampInt(def.quantity, 1, maxQuantity, 10);
  const start = clampInt(def.start, 0, 0xffff - quantity + 1, 0);
  return {
    ...def,
    fc,
    unitId: clampInt(def.unitId, 0, 255, 1),
    start,
    quantity,
    intervalMs: clampInt(def.intervalMs, MIN_POLL_INTERVAL_MS, 3_600_000, 1000),
    timeoutMs: clampInt(def.timeoutMs, 50, 60_000, 1000),
    rowFormats: { ...def.rowFormats },
    aliases: { ...def.aliases },
    rowScales: sanitizeRowScales(def.rowScales),
    link: sanitizeLink(def.link),
    charted: [...new Set(def.charted)].filter((raw) => raw >= start && raw < start + quantity)
  };
}

function sanitizeLink(link: SerialPortConfig | null | undefined): SerialPortConfig | null {
  if (!link || typeof link !== "object") return null;
  if (link.transport === "tcp") {
    return {
      path: "",
      baudRate: 0,
      transport: "tcp",
      host: String(link.host ?? "").trim(),
      tcpPort: clampInt(Number(link.tcpPort), 1, 65535, link.netProtocol === "tls" ? 802 : 502),
      tcpFraming: link.tcpFraming === "rtu" ? "rtu" : "mbap",
      netProtocol: link.netProtocol === "udp" || link.netProtocol === "tls" ? link.netProtocol : "tcp",
      ...(link.netProtocol === "tls" && link.tls ? { tls: { ...link.tls } } : {})
    };
  }
  return {
    path: String(link.path ?? ""),
    baudRate: clampInt(Number(link.baudRate), 300, 921600, 9600),
    dataBits: link.dataBits === 7 ? 7 : 8,
    parity: link.parity === "even" || link.parity === "odd" ? link.parity : "none",
    stopBits: link.stopBits === 2 ? 2 : 1,
    echo: link.echo ?? "auto",
    transport: "serial",
    framing: link.framing === "ascii" ? "ascii" : "rtu"
  };
}

function sanitizeRowScales(input: Record<number, RowScale> | undefined): Record<number, RowScale> {
  const out: Record<number, RowScale> = {};
  for (const [key, value] of Object.entries(input ?? {})) {
    const scale = sanitizeRowScale(value);
    if (!isNeutralScale(scale)) out[Number(key)] = scale;
  }
  return out;
}

/** What the user typed, in engineering units, back to the raw value to encode. */
export function rawInput(input: string, scale: RowScale | undefined, format: RegisterFormat): string {
  if (!scale || (scale.gain === 1 && scale.offset === 0)) return input.replace(scale?.unit ? scale.unit : "\u0000", "").trim();
  const typed = Number(input.replace(scale.unit || "\u0000", "").trim().replace(",", "."));
  if (!Number.isFinite(typed)) throw new RangeError(scale.unit ? `Escribe un número en ${scale.unit}` : "Escribe un número");
  const raw = unscaleValue(typed, scale);
  return format === "float32" || format === "float64" ? String(raw) : String(Math.round(raw));
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function csvCell(text: string): string {
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function localTimestamp(date: Date): string {
  const pad = (value: number, size = 2) => String(value).padStart(size, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

export const pollEngine = new PollEngine(
  typeof window !== "undefined" && window.jwModbus ? (command) => window.jwModbus!.modbus.execute(command) : null,
  typeof window !== "undefined" && window.jwModbus?.files ? window.jwModbus.files : null,
  undefined,
  typeof window !== "undefined" && window.jwModbus?.connections ? window.jwModbus.connections : null,
  typeof window !== "undefined" && window.jwModbus?.excel ? window.jwModbus.excel : null
);
