// The new injected faults, seen by the real master over the internal channel.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readCoils, readHoldingRegisters } from "../../src/main/modbus/rtuMasterActions.js";
import { slaveSimulator } from "../../src/main/modbus/rtuSlaveSimulator.js";
import { serialManager } from "../../src/main/serial/serialManager.js";
import { INTERNAL_SIMULATOR_PATH } from "../../src/shared/serial/types.js";

describe("new injected faults", () => {
  beforeEach(async () => {
    serialManager.setInternalEndpoint(slaveSimulator.internalEndpoint());
    slaveSimulator.importDevices([]);
    slaveSimulator.addDevice({ unitId: 1 });
    await serialManager.open({ path: INTERNAL_SIMULATOR_PATH, baudRate: 9600 });
  });

  afterEach(async () => {
    await serialManager.close();
    slaveSimulator.importDevices([]);
  });

  const command = { unitId: 1, startAddress: 0, quantity: 4, timeoutMs: 120 };

  it("truncated frame: the master never gets a whole reply", async () => {
    slaveSimulator.setFaults({ unitId: 1, faults: { mode: "truncated" } });
    // On a serial line the master waits for the silence and then reports what it got.
    const result = await readHoldingRegisters(command).catch((error: Error) => ({ crcOk: false, summary: error.message }));
    expect(result.crcOk).toBe(false);
    expect(result.summary).toMatch(/Trama incompleta: llegaron \d+ de 13 bytes|Timed out/);
  });

  it("wrong unit id: the master flags who answered", async () => {
    slaveSimulator.setFaults({ unitId: 1, faults: { mode: "wrong-unit" } });
    const result = await readHoldingRegisters(command);
    expect(result.crcOk).toBe(false);
    expect(result.summary).toMatch(/unit id 2/);
  });

  it("wrong byte count: the master reports the short data", async () => {
    slaveSimulator.setFaults({ unitId: 1, faults: { mode: "wrong-count" } });
    const registers = await readHoldingRegisters(command);
    expect(registers.crcOk).toBe(false);
    expect(registers.summary).toMatch(/Se esperaban 8 bytes de registros y llegaron 6/);
    const coils = await readCoils({ ...command, quantity: 12 });
    expect(coils.summary).toMatch(/Se esperaban 2 bytes de bits y llegaron 1/);
  });

  it("automatic values reach the master", async () => {
    slaveSimulator.setGenerators({ unitId: 1, generators: [{ table: "holdingRegisters", address: 2, kind: "toggle", min: 7, max: 9, periodMs: 100 }] });
    slaveSimulator.tickGenerators(150);
    expect((await readHoldingRegisters(command)).registerValues?.[2]).toBe(9);
    slaveSimulator.setGenerators({ unitId: 1, generators: [] });
  });
});
