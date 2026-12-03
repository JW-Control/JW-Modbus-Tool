// Valores automáticos del simulador: rampa, seno, aleatorio, conmutación y
// copia. Cada generador escribe una posición de la tabla según el tiempo.
import type { SlaveTable, VirtualGeneratorKind, VirtualValueGenerator } from "./types.js";

export const generatorKinds: readonly VirtualGeneratorKind[] = ["ramp", "sine", "random", "toggle", "copy"];

export const generatorKindLabels: Record<VirtualGeneratorKind, string> = {
  ramp: "Rampa",
  sine: "Seno",
  random: "Aleatorio",
  toggle: "Conmutar",
  copy: "Copiar de"
};

export const MAX_GENERATORS_PER_DEVICE = 64;
const MIN_PERIOD_MS = 100;
const MAX_PERIOD_MS = 3_600_000;
const TABLES: readonly SlaveTable[] = ["coils", "discreteInputs", "holdingRegisters", "inputRegisters"];

export function isBitTable(table: SlaveTable): boolean {
  return table === "coils" || table === "discreteInputs";
}

/** Checks one generator against the table sizes of its device. Throws with a message for the user. */
export function sanitizeGenerator(input: VirtualValueGenerator, sizes: Record<SlaveTable, number>): VirtualValueGenerator {
  if (!TABLES.includes(input?.table)) throw new Error(`Tabla desconocida: ${String(input?.table)}`);
  if (!generatorKinds.includes(input.kind)) throw new Error(`Tipo de generador desconocido: ${String(input.kind)}`);
  assertAddress(input.address, sizes[input.table], "La dirección");

  const bit = isBitTable(input.table);
  const min = bit ? 0 : Number(input.min);
  const max = bit ? 1 : Number(input.max);
  if (!bit) {
    for (const [label, value] of [["El mínimo", min], ["El máximo", max]] as const) {
      if (!Number.isInteger(value) || value < -32768 || value > 65535) throw new RangeError(`${label} debe ser un entero entre -32768 y 65535`);
    }
    if (min > max) throw new RangeError("El mínimo no puede ser mayor que el máximo");
  }

  const periodMs = Number(input.periodMs);
  if (!Number.isFinite(periodMs) || periodMs < MIN_PERIOD_MS || periodMs > MAX_PERIOD_MS) {
    throw new RangeError(`El periodo debe estar entre ${MIN_PERIOD_MS} ms y ${MAX_PERIOD_MS / 1000} s`);
  }

  const result: VirtualValueGenerator = { table: input.table, address: input.address, kind: input.kind, min, max, periodMs: Math.round(periodMs) };

  if (input.kind === "copy") {
    const sourceTable = input.sourceTable ?? input.table;
    if (!TABLES.includes(sourceTable)) throw new Error(`Tabla de origen desconocida: ${String(sourceTable)}`);
    assertAddress(input.sourceAddress, sizes[sourceTable], "La dirección de origen");
    if (sourceTable === input.table && input.sourceAddress === input.address) throw new Error("Un valor no puede copiarse a sí mismo");
    result.sourceTable = sourceTable;
    result.sourceAddress = input.sourceAddress;
  }

  return result;
}

export function sanitizeGenerators(list: unknown, sizes: Record<SlaveTable, number>): VirtualValueGenerator[] {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new Error("Los valores automáticos deben ser una lista");
  if (list.length > MAX_GENERATORS_PER_DEVICE) throw new RangeError(`Máximo ${MAX_GENERATORS_PER_DEVICE} valores automáticos por dispositivo`);
  const seen = new Set<string>();
  return list.map((item: VirtualValueGenerator) => {
    const generator = sanitizeGenerator(item, sizes);
    const key = `${generator.table}:${generator.address}`;
    if (seen.has(key)) throw new Error(`Hay dos valores automáticos para la misma posición (${key})`);
    seen.add(key);
    return generator;
  });
}

/**
 * Value of a generator at `elapsedMs` since the simulator started. Registers
 * come back as 0..65535 (negatives in two's complement), bits as booleans.
 * `random` changes only once per period, so it needs the previous value.
 */
export function generatorValue(
  generator: VirtualValueGenerator,
  elapsedMs: number,
  previous: number | boolean,
  source: number | boolean | undefined,
  random: () => number = Math.random,
  lastStep?: number
): number | boolean {
  const bit = isBitTable(generator.table);
  const { min, max, periodMs } = generator;
  const phase = (elapsedMs % periodMs) / periodMs;
  const step = Math.floor(elapsedMs / periodMs);

  let level: number;
  switch (generator.kind) {
    case "ramp":
      level = min + phase * (max - min);
      break;
    case "sine":
      level = (min + max) / 2 + ((max - min) / 2) * Math.sin(2 * Math.PI * phase);
      break;
    case "toggle":
      level = step % 2 === 0 ? min : max;
      break;
    case "random":
      if (lastStep === step) return previous;
      level = min + Math.floor(random() * (max - min + 1));
      break;
    case "copy":
      if (source === undefined) return previous;
      return bit ? Boolean(typeof source === "boolean" ? source : source !== 0) : typeof source === "boolean" ? (source ? 1 : 0) : source;
  }

  if (bit) return generator.kind === "random" ? level >= 1 : level >= (min + max) / 2 + (generator.kind === "ramp" ? 0 : 1e-9);
  const rounded = Math.round(level);
  return rounded < 0 ? rounded + 0x10000 : rounded;
}

function assertAddress(value: unknown, size: number, label: string): asserts value is number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= size) {
    throw new RangeError(`${label} debe estar entre 0 y ${size - 1}`);
  }
}
