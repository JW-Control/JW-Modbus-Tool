// Plan del escaneo de unit ids: rango libre y detección de las funciones que
// cada equipo atiende. Sin React para poder probarlo.
import type { ModbusRequest } from "../shared/modbus/pdu.js";
import { isGatewayMiss } from "../shared/modbus/exceptions.js";

export const SCAN_MIN_ID = 1;
/** 247 is the last unicast address; 248-255 are reserved (some TCP devices answer 255). */
export const SCAN_MAX_ID = 255;

export interface ScanSettings {
  from: number;
  to: number;
  timeoutMs: number;
  /** After finding a device, ask which of `SCAN_PROBES` it supports. */
  detectFunctions: boolean;
}

export const DEFAULT_SCAN_SETTINGS: ScanSettings = { from: 1, to: 10, timeoutMs: 250, detectFunctions: false };

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Clamps the ids to 1..255, puts them in order and keeps the timeout in 20..10000 ms. */
export function normalizeScanSettings(input: Partial<ScanSettings> | null | undefined): ScanSettings {
  const from = clampInt(input?.from, SCAN_MIN_ID, SCAN_MAX_ID, DEFAULT_SCAN_SETTINGS.from);
  const to = clampInt(input?.to, SCAN_MIN_ID, SCAN_MAX_ID, DEFAULT_SCAN_SETTINGS.to);
  return {
    from: Math.min(from, to),
    to: Math.max(from, to),
    timeoutMs: clampInt(input?.timeoutMs, 20, 10000, DEFAULT_SCAN_SETTINGS.timeoutMs),
    detectFunctions: Boolean(input?.detectFunctions)
  };
}

export function scanIds(settings: ScanSettings): number[] {
  return Array.from({ length: settings.to - settings.from + 1 }, (_, i) => settings.from + i);
}

/** Requests used to learn which functions a device supports (all harmless reads). */
export const SCAN_PROBES: Array<{ label: string; request: ModbusRequest }> = [
  { label: "FC1", request: { fc: 1, startAddress: 0, quantity: 1 } },
  { label: "FC2", request: { fc: 2, startAddress: 0, quantity: 1 } },
  { label: "FC3", request: { fc: 3, startAddress: 0, quantity: 1 } },
  { label: "FC4", request: { fc: 4, startAddress: 0, quantity: 1 } },
  { label: "FC17", request: { fc: 17 } },
  { label: "FC43", request: { fc: 43, readDeviceIdCode: 1, objectId: 0 } }
];

export interface ProbeOutcome {
  /** false: timeout or I/O error. */
  answered: boolean;
  exceptionCode?: number;
}

/** A device is there when it answers anything except a gateway 0A/0B. */
export function deviceAnswered(outcome: ProbeOutcome): boolean {
  return outcome.answered && !isGatewayMiss(outcome.exceptionCode);
}

/**
 * A function is supported unless the device says "Illegal Function" (01).
 * Exception 02 (address) still means it knows the function.
 */
export function functionSupported(outcome: ProbeOutcome): boolean {
  return deviceAnswered(outcome) && outcome.exceptionCode !== 0x01;
}
