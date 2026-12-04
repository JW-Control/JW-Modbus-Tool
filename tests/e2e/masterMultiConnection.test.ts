// One connection per poll window: the main connection and a window's own
// connection talk to different networks at the same time.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { masterConnection, masterConnections } from "../../src/main/modbus/masterConnection.js";
import { executeModbusRequest } from "../../src/main/modbus/rtuMasterActions.js";
import { slaveSimulator } from "../../src/main/modbus/rtuSlaveSimulator.js";
import { INTERNAL_SIMULATOR_PATH } from "../../src/shared/serial/types.js";

describe("one connection per poll window", () => {
  const port = 16020 + Math.floor(Math.random() * 400);

  beforeAll(async () => {
    masterConnections.setInternalEndpoint(slaveSimulator.internalEndpoint());
    slaveSimulator.importDevices([]);
    slaveSimulator.addDevice({ unitId: 1 });
    slaveSimulator.addDevice({ unitId: 2 });
    slaveSimulator.setValue({ unitId: 1, table: "holdingRegisters", address: 0, value: 111 });
    slaveSimulator.setValue({ unitId: 2, table: "holdingRegisters", address: 0, value: 222 });
    await slaveSimulator.startTcp({ host: "127.0.0.1", port });
    await masterConnection.open({ path: "", baudRate: 0, transport: "tcp", host: "127.0.0.1", tcpPort: port });
  });

  afterAll(async () => {
    await masterConnections.closeAll();
    await masterConnection.close();
    await slaveSimulator.stopTcp();
    slaveSimulator.importDevices([]);
  });

  const read = (unitId: number, connectionId?: string) =>
    executeModbusRequest({ unitId, request: { fc: 3, startAddress: 0, quantity: 1 }, timeoutMs: 300, connectionId });

  it("asks for a connection that is not open", async () => {
    await expect(read(1, "w9")).rejects.toThrow(/no está conectada/);
  });

  it("polls the main TCP link and a window's internal link in parallel", async () => {
    const state = await masterConnections.open("w2", { path: INTERNAL_SIMULATOR_PATH, baudRate: 9600 });
    expect(state.connected).toBe(true);
    expect(masterConnections.list().map((item) => item.id)).toEqual(["main", "w2"]);

    const results = await Promise.all([read(1), read(2, "w2"), read(1), read(2, "w2")]);
    expect(results.map((result) => result.registerValues?.[0])).toEqual([111, 222, 111, 222]);
    expect(results[0].framing).toBe("tcp");
    expect(results[1].framing).toBe("rtu");
  });

  it("refuses to open the same COM port twice", async () => {
    await expect(masterConnections.open("w3", { path: INTERNAL_SIMULATOR_PATH, baudRate: 9600 })).rejects.toThrow(/ya está abierto por otra ventana/);
  });

  it("closes one window without touching the main link", async () => {
    await masterConnections.close("w2");
    await expect(read(2, "w2")).rejects.toThrow(/no está conectada/);
    expect((await read(1)).registerValues).toEqual([111]);
  });
});
