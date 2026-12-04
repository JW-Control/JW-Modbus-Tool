import { describe, expect, it } from "vitest";
import { VirtualSlaveBus } from "../../src/shared/modbus/virtualSlaveBus.js";
import { generatorValue, sanitizeGenerator } from "../../src/shared/slave/valueGenerators.js";
import type { VirtualValueGenerator } from "../../src/shared/slave/types.js";

const sizes = { coils: 8, discreteInputs: 8, holdingRegisters: 8, inputRegisters: 8 };
const reg = (extra: Partial<VirtualValueGenerator>): VirtualValueGenerator => ({ table: "holdingRegisters", address: 0, kind: "ramp", min: 0, max: 100, periodMs: 1000, ...extra });

describe("automatic values", () => {
  it("ramps from min to max over one period", () => {
    const ramp = reg({});
    expect(generatorValue(ramp, 0, 0, undefined)).toBe(0);
    expect(generatorValue(ramp, 500, 0, undefined)).toBe(50);
    expect(generatorValue(ramp, 1250, 0, undefined)).toBe(25);
  });

  it("follows a sine between min and max, with negatives as two's complement", () => {
    const sine = reg({ kind: "sine", min: -100, max: 100 });
    expect(generatorValue(sine, 250, 0, undefined)).toBe(100);
    expect(generatorValue(sine, 750, 0, undefined)).toBe(0x10000 - 100);
  });

  it("toggles bits and registers every period", () => {
    const bit: VirtualValueGenerator = { table: "coils", address: 0, kind: "toggle", min: 0, max: 1, periodMs: 500 };
    expect([0, 600, 1100].map((t) => generatorValue(bit, t, false, undefined))).toEqual([false, true, false]);
    expect(generatorValue(reg({ kind: "toggle", min: 10, max: 20 }), 1500, 0, undefined)).toBe(20);
  });

  it("changes a random value only once per period", () => {
    const random = reg({ kind: "random", min: 1, max: 6 });
    expect(generatorValue(random, 100, 3, undefined, () => 0.99, undefined)).toBe(6);
    expect(generatorValue(random, 200, 6, undefined, () => 0, 0)).toBe(6);
    expect(generatorValue(random, 1200, 6, undefined, () => 0, 0)).toBe(1);
  });

  it("validates ranges and addresses", () => {
    expect(() => sanitizeGenerator(reg({ address: 8 }), sizes)).toThrow(/0 y 7/);
    expect(() => sanitizeGenerator(reg({ min: 5, max: 1 }), sizes)).toThrow(/mínimo/);
    expect(() => sanitizeGenerator(reg({ periodMs: 10 }), sizes)).toThrow(/periodo/);
    expect(() => sanitizeGenerator(reg({ kind: "copy", sourceTable: "holdingRegisters", sourceAddress: 0 }), sizes)).toThrow(/sí mismo/);
  });

  it("updates the bus, copies values and survives export/import", () => {
    const bus = new VirtualSlaveBus();
    bus.addDevice(1, undefined, sizes);
    bus.setGenerators(1, [
      reg({ address: 0, kind: "ramp" }),
      { table: "inputRegisters", address: 3, kind: "copy", min: 0, max: 0, periodMs: 1000, sourceTable: "holdingRegisters", sourceAddress: 0 },
      { table: "coils", address: 2, kind: "copy", min: 0, max: 1, periodMs: 1000, sourceTable: "holdingRegisters", sourceAddress: 0 }
    ]);
    expect(bus.hasGenerators()).toBe(true);
    expect(bus.tickGenerators(400)).toEqual([1]);
    const snapshot = bus.getDevice(1);
    expect(snapshot.holdingRegisters[0]).toBe(40);
    expect(snapshot.inputRegisters[3]).toBe(40);
    expect(snapshot.coils[2]).toBe(true);
    expect(bus.tickGenerators(400)).toEqual([]);

    const copy = new VirtualSlaveBus();
    copy.replaceDevices(bus.exportDevices());
    expect(copy.listDevices()[0].generators).toHaveLength(3);
    copy.setGenerators(1, []);
    expect(copy.hasGenerators()).toBe(false);
  });
});
