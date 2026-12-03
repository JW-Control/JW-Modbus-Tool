// FC07, FC08, FC11, FC12, FC20, FC21 and FC24: the real master against the real simulator.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executeModbusRequest } from "../../src/main/modbus/rtuMasterActions.js";
import { slaveSimulator } from "../../src/main/modbus/rtuSlaveSimulator.js";
import { serialManager } from "../../src/main/serial/serialManager.js";
import { INTERNAL_SIMULATOR_PATH } from "../../src/shared/serial/types.js";

const run = (request: Parameters<typeof executeModbusRequest>[0]["request"], unitId = 1) => executeModbusRequest({ unitId, request, timeoutMs: 200 });

describe("funciones de diagnóstico, archivos y FIFO", () => {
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

  it("FC07 devuelve las coils 0..7 como estado", async () => {
    await run({ fc: 15, startAddress: 0, values: [true, false, true] });
    const result = await run({ fc: 7 });
    expect(result.exceptionStatus).toBe(0b101);
  });

  it("FC08 eco, contadores y modo solo escucha", async () => {
    expect((await run({ fc: 8, subFunction: 0, data: [0xa537] })).diagnostic).toEqual({ subFunction: 0, data: [0xa537] });
    await run({ fc: 8, subFunction: 0x0a, data: [0] });
    await run({ fc: 3, startAddress: 0, quantity: 1 });
    await run({ fc: 3, startAddress: 9000, quantity: 1 });
    expect((await run({ fc: 8, subFunction: 0x0d, data: [0] })).diagnostic?.data).toEqual([1]);
    expect((await run({ fc: 8, subFunction: 0x0e, data: [0] })).diagnostic?.data[0]).toBeGreaterThanOrEqual(3);

    await expect(run({ fc: 8, subFunction: 4, data: [0] })).rejects.toThrow(/Timed out|timeout/i);
    await expect(run({ fc: 3, startAddress: 0, quantity: 1 })).rejects.toThrow(/Timed out|timeout/i);
    expect((await run({ fc: 8, subFunction: 1, data: [0] })).diagnostic?.subFunction).toBe(1);
    expect((await run({ fc: 3, startAddress: 0, quantity: 1 })).registerValues).toEqual([0]);
  });

  it("FC11 y FC12 cuentan los mensajes correctos", async () => {
    await run({ fc: 8, subFunction: 0x01, data: [0xff00] });
    await run({ fc: 3, startAddress: 0, quantity: 1 });
    await run({ fc: 6, address: 1, value: 5 });
    expect((await run({ fc: 11 })).eventCounter?.eventCount).toBe(3);
    const log = (await run({ fc: 12 })).eventLog!;
    expect(log.eventCount).toBe(3);
    expect(log.events[0]).toBe(0x40);
  });

  it("FC21 escribe y FC20 lee registros de archivo", async () => {
    const write = await run({ fc: 21, file: 4, record: 7, values: [0x06af, 0x04be, 0x100d] });
    expect(write.exception).toBeUndefined();
    const read = await run({ fc: 20, records: [{ file: 4, record: 7, length: 3 }, { file: 3, record: 0, length: 2 }] });
    expect(read.fileRecords).toEqual([[0x06af, 0x04be, 0x100d], [0, 0]]);
  });

  it("FC24 lee la cola FIFO", async () => {
    await run({ fc: 16, startAddress: 10, values: [3, 111, 222, 333] });
    expect((await run({ fc: 24, pointerAddress: 10 })).fifo).toEqual([111, 222, 333]);
    await run({ fc: 6, address: 10, value: 40 });
    expect((await run({ fc: 24, pointerAddress: 10 })).exception?.exceptionCode).toBe(3);
  });
});
