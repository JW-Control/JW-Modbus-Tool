import { describe, expect, it } from "vitest";
import { alarmOf, bitAlarmOf, formatScaled, isNeutralScale, sanitizeRowScale, scaleValue } from "../../src/renderer/rowScaling.js";
import { defaultPollDefinition, pollRows, rawInput } from "../../src/renderer/pollEngine.js";

const bar = sanitizeRowScale({ gain: 0.01, offset: 0, unit: "bar", decimals: 2, low: 1, high: 8 });

describe("escalado y alarmas por fila", () => {
  it("escala, formatea y avisa", () => {
    expect(formatScaled(scaleValue(523, bar), bar)).toBe("5.23 bar");
    expect(alarmOf(scaleValue(50, bar), bar)).toBe("low");
    expect(alarmOf(scaleValue(900, bar), bar)).toBe("high");
    expect(alarmOf(scaleValue(400, bar), bar)).toBeNull();
    expect(bitAlarmOf(true, sanitizeRowScale({ bitAlarm: "on" }))).toBe("bit");
    expect(bitAlarmOf(false, sanitizeRowScale({ bitAlarm: "on" }))).toBeNull();
  });

  it("una escala neutra no se guarda y la ganancia 0 pasa a 1", () => {
    expect(isNeutralScale(sanitizeRowScale({}))).toBe(true);
    expect(sanitizeRowScale({ gain: 0 }).gain).toBe(1);
  });

  it("al escribir convierte de unidades al valor crudo", () => {
    expect(rawInput("5.5 bar", bar, "uint16")).toBe("550");
    expect(rawInput("5,5", bar, "uint16")).toBe("550");
    expect(() => rawInput("mucho", bar, "uint16")).toThrow(RangeError);
  });

  it("la tabla muestra el valor escalado con su alarma", () => {
    const def = { ...defaultPollDefinition("w1"), quantity: 2, rowScales: { 0: bar } };
    const rows = pollRows({ def, rt: { values: [900, 7] } as never }, "protocol");
    expect(rows[0]).toMatchObject({ text: "9.00 bar", alarm: "high", scaled: true });
    expect(rows[1]).toMatchObject({ text: "7", alarm: null, scaled: false });
  });
});

import { excelRows, PollEngine } from "../../src/renderer/pollEngine.js";

describe("Excel rows of a poll window", () => {
  it("writes title, header and numeric values with their unit", () => {
    const engine = new PollEngine(null, null);
    const state = engine.add({ name: "Tanque", fc: 3, start: 0, quantity: 3, rowScales: { 1: { gain: 0.1, offset: 0, unit: "bar", decimals: 1, low: null, high: null, bitAlarm: null } } });
    const window = { ...state, rt: { ...state.rt, values: [5, 123, 65535] } };
    const rows = excelRows(window, "protocol", new Date(2026, 11, 3, 18, 0, 0));
    expect(rows[0].slice(0, 2)).toEqual(["JW Modbus Tool", "Tanque"]);
    expect(rows[1]).toEqual(["Dirección", "Alias", "Valor", "Unidad", "Formato"]);
    expect(rows[2]).toEqual([0, "", 5, "", "uint16"]);
    expect(rows[3]).toEqual([1, "", 12.3, "bar", "uint16"]);
    expect(rows[4][2]).toBe(65535);
  });
});
