import { describe, expect, it } from "vitest";
import { deviceAnswered, functionSupported, normalizeScanSettings, scanIds } from "../../src/renderer/scanPlan.js";

describe("escaneo con rango libre", () => {
  it("ordena y limita el rango y el timeout", () => {
    expect(normalizeScanSettings({ from: 30, to: 5, timeoutMs: 1 })).toEqual({ from: 5, to: 30, timeoutMs: 20, detectFunctions: false });
    expect(normalizeScanSettings({ from: 0, to: 999 })).toMatchObject({ from: 1, to: 255 });
    expect(normalizeScanSettings(null)).toEqual({ from: 1, to: 10, timeoutMs: 250, detectFunctions: false });
  });

  it("lista los ids del rango", () => {
    expect(scanIds(normalizeScanSettings({ from: 245, to: 247 }))).toEqual([245, 246, 247]);
  });

  it("un equipo está presente si responde algo que no sea 0A/0B", () => {
    expect(deviceAnswered({ answered: true })).toBe(true);
    expect(deviceAnswered({ answered: true, exceptionCode: 2 })).toBe(true);
    expect(deviceAnswered({ answered: true, exceptionCode: 0x0b })).toBe(false);
    expect(deviceAnswered({ answered: false })).toBe(false);
  });

  it("una función está soportada salvo excepción 01", () => {
    expect(functionSupported({ answered: true, exceptionCode: 1 })).toBe(false);
    expect(functionSupported({ answered: true, exceptionCode: 2 })).toBe(true);
    expect(functionSupported({ answered: true })).toBe(true);
  });
});
