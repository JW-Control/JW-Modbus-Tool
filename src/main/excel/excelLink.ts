// Excel en vivo (como el «Excel Link» de Modbus Poll): un proceso de Windows
// PowerShell queda abierto y escribe, por automatización COM, los valores de
// cada ventana de sondeo en una hoja del libro abierto en Excel. Solo Windows
// con Excel instalado; en otro sistema avisa y no hace nada.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";

export type ExcelCell = string | number | boolean | null;

export interface ExcelWriteRequest {
  /** Sheet name; it is created when missing. */
  sheet: string;
  /** Rows written from cell A1 down. */
  rows: ExcelCell[][];
}

/** Runs inside Windows PowerShell 5.1, which has Marshal.GetActiveObject. */
export const EXCEL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
function Reply($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
try {
  try { $excel = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application') }
  catch { $excel = New-Object -ComObject Excel.Application }
  $excel.Visible = $true
  if ($excel.Workbooks.Count -eq 0) { [void]$excel.Workbooks.Add() }
  $book = $excel.ActiveWorkbook
} catch { Reply @{ error = "No se pudo abrir Excel: " + $_.Exception.Message }; exit 1 }
Reply @{ ready = $true; book = $book.Name }
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $msg = $line | ConvertFrom-Json
    $ws = $null
    foreach ($s in $book.Worksheets) { if ($s.Name -eq $msg.sheet) { $ws = $s } }
    if ($null -eq $ws) { $ws = $book.Worksheets.Add(); $ws.Name = $msg.sheet }
    $rows = @($msg.rows)
    $n = $rows.Count; $m = 1
    foreach ($r in $rows) { if (@($r).Count -gt $m) { $m = @($r).Count } }
    $data = New-Object 'object[,]' $n, $m
    for ($i = 0; $i -lt $n; $i++) { $r = @($rows[$i]); for ($j = 0; $j -lt $r.Count; $j++) { $data[$i, $j] = $r[$j] } }
    $ws.Range($ws.Cells(1, 1), $ws.Cells($n, $m)).Value2 = $data
    Reply @{ ok = $true }
  } catch { Reply @{ error = $_.Exception.Message } }
}
`;

type Spawner = () => ChildProcessWithoutNullStreams;

const defaultSpawner: Spawner = () =>
  spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(EXCEL_SCRIPT, "utf16le").toString("base64")], { windowsHide: true });

/** Sheet names: at most 31 characters and none of : \ / ? * [ ]. */
export function excelSheetName(name: string): string {
  const clean = name.replace(/[:\\/?*[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31);
  return clean || "JW Modbus";
}

export class ExcelLink {
  private process: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<string> | null = null;
  private waiting: Array<{ resolve: (reply: Record<string, unknown>) => void; reject: (error: Error) => void }> = [];

  constructor(
    private readonly spawner: Spawner = defaultSpawner,
    private readonly platform: NodeJS.Platform = process.platform
  ) {}

  get running(): boolean {
    return this.process !== null;
  }

  /** Starts PowerShell and Excel once; returns the workbook name. */
  start(): Promise<string> {
    if (this.ready) return this.ready;
    if (this.platform !== "win32") return Promise.reject(new Error("Excel en vivo funciona en Windows con Excel instalado"));

    const child = this.spawner();
    this.process = child;
    const lines = createInterface({ input: child.stdout });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });

    this.ready = new Promise<string>((resolve, reject) => {
      const first = { resolve: (reply: Record<string, unknown>) => (reply.ready ? resolve(String(reply.book ?? "")) : reject(new Error(String(reply.error ?? "Excel no respondió")))), reject };
      this.waiting.push(first);
    });

    lines.on("line", (line) => {
      let reply: Record<string, unknown>;
      try {
        reply = JSON.parse(line) as Record<string, unknown>;
      } catch {
        return;
      }
      this.waiting.shift()?.resolve(reply);
    });
    child.on("error", (error) => this.fail(new Error(`No se pudo iniciar PowerShell: ${error.message}`)));
    child.on("exit", () => {
      if (this.process === child) {
        this.process = null;
        this.ready = null;
      }
      this.fail(new Error(stderr.trim() || "Se cerró el enlace con Excel"));
    });

    this.ready.catch(() => this.stop());
    return this.ready;
  }

  async write(request: ExcelWriteRequest): Promise<void> {
    await this.start();
    const child = this.process;
    if (!child) throw new Error("El enlace con Excel no está abierto");
    const reply = await new Promise<Record<string, unknown>>((resolve, reject) => {
      this.waiting.push({ resolve, reject });
      child.stdin.write(`${JSON.stringify({ sheet: excelSheetName(request.sheet), rows: request.rows })}\n`);
    });
    if (reply.error) throw new Error(`Excel: ${String(reply.error)}`);
  }

  stop(): void {
    const child = this.process;
    this.process = null;
    this.ready = null;
    if (child) {
      child.stdin.end();
      child.kill();
    }
    this.fail(new Error("Se cerró el enlace con Excel"));
  }

  private fail(error: Error): void {
    const waiting = this.waiting;
    this.waiting = [];
    waiting.forEach((item) => item.reject(error));
  }
}

export const excelLink = new ExcelLink();
