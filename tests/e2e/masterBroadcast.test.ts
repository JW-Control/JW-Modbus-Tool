// Broadcast (unit id 0): every virtual device applies the write and nobody answers.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executeModbusRequest, readHoldingRegisters } from "../../src/main/modbus/rtuMasterActions.js";
import { slaveSimulator } from "../../src/main/modbus/rtuSlaveSimulator.js";
import { serialManager } from "../../src/main/serial/serialManager.js";
import { INTERNAL_SIMULATOR_PATH } from "../../src/shared/serial/types.js";

describe("broadcast por el canal interno", () => {
  beforeEach(async () => {
    serialManager.setInternalEndpoint(slaveSimulator.internalEndpoint());
    slaveSimulator.importDevices([]);
    slaveSimulator.addDevice({ unitId: 1 });
    slaveSimulator.addDevice({ unitId: 2 });
    await serialManager.open({ path: INTERNAL_SIMULATOR_PATH, baudRate: 9600 });
  });

  afterEach(async () => {
    await serialManager.close();
    slaveSimulator.importDevices([]);
  });

  it("FC16 al ID 0 llega a todos los equipos sin respuesta", async () => {
    const result = await executeModbusRequest({ unitId: 0, request: { fc: 16, startAddress: 3, values: [11, 22] } });
    expect(result).toMatchObject({ broadcast: true, crcOk: true, rxHex: "" });
    expect(result.txHex.startsWith("00 10 00 03 00 02")).toBe(true);
    for (const unitId of [1, 2]) {
      const read = await readHoldingRegisters({ unitId, startAddress: 3, quantity: 2, timeoutMs: 200 });
      expect(read.registerValues).toEqual([11, 22]);
    }
  });

  it("rechaza lecturas al ID 0", async () => {
    await expect(executeModbusRequest({ unitId: 0, request: { fc: 3, startAddress: 0, quantity: 1 } })).rejects.toThrow(/broadcast/);
  });
});
