// Escalado a unidades de ingeniería y alarmas por fila de una ventana de
// sondeo (como el escalado y el color condicional de Modbus Poll).
//   valor = crudo × ganancia + desplazamiento   (p. ej. 0..4095 → 0..10 bar)

export interface RowScale {
  gain: number;
  offset: number;
  unit: string;
  /** Decimals to show; null keeps the natural precision. */
  decimals: number | null;
  /** Alarm when the scaled value is below this. */
  low: number | null;
  /** Alarm when the scaled value is above this. */
  high: number | null;
  /** For coils and discrete inputs: alarm when the bit is in this state. */
  bitAlarm: "on" | "off" | null;
}

export type RowAlarm = "low" | "high" | "bit" | null;

export const DEFAULT_ROW_SCALE: RowScale = { gain: 1, offset: 0, unit: "", decimals: null, low: null, high: null, bitAlarm: null };

function finiteOr(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function optionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function sanitizeRowScale(input: Partial<RowScale> | null | undefined): RowScale {
  const gain = finiteOr(input?.gain, 1);
  const decimals = optionalNumber(input?.decimals);
  return {
    gain: gain === 0 ? 1 : gain,
    offset: finiteOr(input?.offset, 0),
    unit: String(input?.unit ?? "").slice(0, 12),
    decimals: decimals === null ? null : Math.min(6, Math.max(0, Math.round(decimals))),
    low: optionalNumber(input?.low),
    high: optionalNumber(input?.high),
    bitAlarm: input?.bitAlarm === "on" || input?.bitAlarm === "off" ? input.bitAlarm : null
  };
}

/** True when the scale changes nothing (no need to store it). */
export function isNeutralScale(scale: RowScale): boolean {
  return scale.gain === 1 && scale.offset === 0 && !scale.unit && scale.decimals === null && scale.low === null && scale.high === null && scale.bitAlarm === null;
}

export function scaleValue(raw: number, scale: RowScale): number {
  return raw * scale.gain + scale.offset;
}

/** Engineering value typed by the user back to the raw number to write. */
export function unscaleValue(value: number, scale: RowScale): number {
  return (value - scale.offset) / scale.gain;
}

export function formatScaled(value: number, scale: RowScale): string {
  const text = scale.decimals === null ? String(Number(value.toPrecision(10))) : value.toFixed(scale.decimals);
  return scale.unit ? `${text} ${scale.unit}` : text;
}

export function alarmOf(value: number, scale: RowScale): RowAlarm {
  if (scale.low !== null && value < scale.low) return "low";
  if (scale.high !== null && value > scale.high) return "high";
  return null;
}

export function bitAlarmOf(on: boolean, scale: RowScale | undefined): RowAlarm {
  if (!scale?.bitAlarm) return null;
  return (scale.bitAlarm === "on") === on ? "bit" : null;
}
