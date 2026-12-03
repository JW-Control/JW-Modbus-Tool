// Modbus UDP (simulator server) and Modbus/TCP Security (TLS) with the real master.
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:tls";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { masterConnection } from "../../src/main/modbus/masterConnection.js";
import { readHoldingRegisters, writeSingleRegister } from "../../src/main/modbus/rtuMasterActions.js";
import { slaveSimulator } from "../../src/main/modbus/rtuSlaveSimulator.js";
import { MbapFramer } from "../../src/shared/modbus/streamFramers.js";
import { VirtualSlaveBus } from "../../src/shared/modbus/virtualSlaveBus.js";

const certs = join(__dirname, "../fixtures/tls");
const pem = (name: string) => readFileSync(join(certs, name));

describe("Modbus UDP", () => {
  const port = 15020 + Math.floor(Math.random() * 400);

  beforeAll(async () => {
    slaveSimulator.importDevices([]);
    slaveSimulator.addDevice({ unitId: 1 });
    await slaveSimulator.startTcp({ host: "127.0.0.1", port, udp: true });
  });

  afterAll(async () => {
    await masterConnection.close();
    await slaveSimulator.stopTcp();
    slaveSimulator.importDevices([]);
  });

  it("reads and writes over UDP datagrams", async () => {
    expect(slaveSimulator.getState().tcp).toMatchObject({ udp: true });
    const state = await masterConnection.open({ path: "", baudRate: 0, transport: "tcp", host: "127.0.0.1", tcpPort: port, netProtocol: "udp" });
    expect(state.config).toMatchObject({ netProtocol: "udp", framing: "tcp" });

    await writeSingleRegister({ unitId: 1, address: 4, value: 1234, timeoutMs: 300 });
    const result = await readHoldingRegisters({ unitId: 1, startAddress: 0, quantity: 6, timeoutMs: 300 });
    expect(result.crcOk).toBe(true);
    expect(result.registerValues).toEqual([0, 0, 0, 0, 1234, 0]);
    expect(slaveSimulator.getTraffic()[0].channel).toMatch(/^UDP 127\.0\.0\.1:/);
  });

  it("times out when nobody answers on that UDP port", async () => {
    await masterConnection.open({ path: "", baudRate: 0, transport: "tcp", host: "127.0.0.1", tcpPort: port + 1, netProtocol: "udp" });
    await expect(readHoldingRegisters({ unitId: 1, startAddress: 0, quantity: 1, timeoutMs: 150 })).rejects.toThrow(/Timed out/);
  });
});

describe("Modbus/TCP Security (TLS)", () => {
  let server: Server;
  let port = 0;
  let peerRole: string | null = null;
  const bus = new VirtualSlaveBus();

  beforeAll(async () => {
    bus.addDevice(1);
    bus.setValue({ unitId: 1, table: "holdingRegisters", address: 0, value: 802 });
    server = createServer({ cert: pem("server.pem"), key: pem("server.key"), ca: pem("ca.pem"), requestCert: true, rejectUnauthorized: true }, (socket) => {
      const role = socket.getPeerCertificate(true)?.raw ? "ok" : null;
      peerRole = role;
      const framer = new MbapFramer();
      socket.on("data", (chunk) => {
        for (const frame of framer.push(Uint8Array.from(chunk))) {
          const result = bus.handleAdu("tcp", frame);
          if (result.kind === "response") socket.write(Buffer.from(result.response));
        }
      });
      socket.on("error", () => undefined);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    port = (server.address() as { port: number }).port;
  });

  afterEach(async () => {
    await masterConnection.close();
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const tls = { certPath: join(certs, "client.pem"), keyPath: join(certs, "client.key"), caPath: join(certs, "ca.pem"), verifyServer: true };

  it("connects with a client certificate and reads", async () => {
    await masterConnection.open({ path: "", baudRate: 0, transport: "tcp", host: "127.0.0.1", tcpPort: port, netProtocol: "tls", tls });
    const result = await readHoldingRegisters({ unitId: 1, startAddress: 0, quantity: 2, timeoutMs: 500 });
    expect(result.registerValues).toEqual([802, 0]);
    expect(peerRole).toBe("ok");
  });

  it("refuses a server it cannot verify, unless told to accept it", async () => {
    await expect(masterConnection.open({ path: "", baudRate: 0, transport: "tcp", host: "127.0.0.1", tcpPort: port, netProtocol: "tls", tls: { ...tls, caPath: undefined } })).rejects.toThrow(/por TLS/);
    await masterConnection.open({ path: "", baudRate: 0, transport: "tcp", host: "127.0.0.1", tcpPort: port, netProtocol: "tls", tls: { ...tls, caPath: undefined, verifyServer: false } });
    expect((await readHoldingRegisters({ unitId: 1, startAddress: 0, quantity: 1, timeoutMs: 500 })).registerValues).toEqual([802]);
  });

  it("explains missing or unpaired certificate files", async () => {
    await expect(masterConnection.open({ path: "", baudRate: 0, transport: "tcp", host: "127.0.0.1", tcpPort: port, netProtocol: "tls", tls: { certPath: join(certs, "client.pem") } })).rejects.toThrow(/van juntos/);
    await expect(masterConnection.open({ path: "", baudRate: 0, transport: "tcp", host: "127.0.0.1", tcpPort: port, netProtocol: "tls", tls: { ...tls, keyPath: "/no/existe.key" } })).rejects.toThrow(/No se pudo leer la clave privada/);
  });
});
