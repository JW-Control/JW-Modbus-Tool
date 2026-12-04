#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Prueba de interoperabilidad Modbus TCP: el master de JW Modbus Tool
// (dist-electron, el mismo código que usa la app) contra un servidor ajeno:
// scripts/tcp/pymodbus-server.py, o un equipo real (JWPLC con
// JWPLC_ModbusTCP, otro PLC, un gateway).
//
//   npm run build:main
//   node scripts/tcp/tcp-interop.mjs [--host 127.0.0.1] [--port 5502] [--unit 1] [--framing mbap|rtu] [--rounds 50]
//   node scripts/tcp/tcp-interop.mjs --red udp                 (Modbus UDP)
//   node scripts/tcp/tcp-interop.mjs --red tls --port 8802     (Modbus/TCP Security con
//       los certificados de prueba de tests/fixtures/tls; --cert/--key/--ca para otros)
//
// Con --equipo solo hace lecturas FC3 y una escritura/lectura FC6 en la
// dirección --dir (por defecto 0), para no depender de la memoria del
// servidor de referencia. Sale con código 1 si algún paso falla.
import { masterConnection } from "../../dist-electron/main/modbus/masterConnection.js";
import { executeModbusRequest } from "../../dist-electron/main/modbus/rtuMasterActions.js";

const arg = (name, def) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? def : process.argv[i + 1];
};
const host = arg("--host", "127.0.0.1");
const tcpPort = Number(arg("--port", 5502));
const unitId = Number(arg("--unit", 1));
const tcpFraming = arg("--framing", "mbap");
const rounds = Number(arg("--rounds", 50));
const realDevice = process.argv.includes("--equipo");
const dir = Number(arg("--dir", 0));
const netProtocol = arg("--red", "tcp");
const fixtures = new URL("../../tests/fixtures/tls/", import.meta.url).pathname;
const tls = netProtocol === "tls"
  ? { certPath: arg("--cert", `${fixtures}client.pem`), keyPath: arg("--key", `${fixtures}client.key`), caPath: arg("--ca", `${fixtures}ca.pem`), verifyServer: !process.argv.includes("--sin-verificar") }
  : undefined;

await masterConnection.open({ transport: "tcp", host, tcpPort, tcpFraming, netProtocol, tls });
console.log(`Conectado a ${host}:${tcpPort} (${netProtocol.toUpperCase()}, ${tcpFraming}), unit ${unitId}`);

const failures = [];
let steps = 0;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

async function step(name, request, check, expectedException) {
  steps += 1;
  try {
    const r = await executeModbusRequest({ unitId, request, timeoutMs: 1000 });
    const problem = expectedException
      ? r.exception?.exceptionCode === expectedException
        ? null
        : `esperaba excepción ${expectedException}, llegó ${r.exception ? r.exception.exceptionCode : "respuesta normal"}`
      : r.exception
      ? `excepción ${r.exception.exceptionName}`
      : !r.crcOk
        ? r.checkError ?? "respuesta inválida"
        : check
          ? check(r)
          : null;
    if (problem) failures.push(`${name}: ${problem}`);
    if (!problem && name.startsWith("ronda")) return r;
    console.log(`${problem ? "FALLA" : "OK   "} ${name} (${r.elapsedMs} ms)${problem ? ` → ${problem}` : ""}`);
    return r;
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
    console.log(`FALLA ${name} → ${error.message}`);
    return null;
  }
}

if (realDevice) {
  await step(`FC3 lee 8 holding desde ${dir}`, { fc: 3, startAddress: dir, quantity: 8 });
  const value = Date.now() & 0x7fff;
  await step(`FC6 escribe ${value} en ${dir}`, { fc: 6, address: dir, value });
  await step(`FC3 relee ${dir}`, { fc: 3, startAddress: dir, quantity: 1 }, (r) =>
    r.registerValues?.[0] === value ? null : `leí ${r.registerValues?.[0]}`
  );
} else {
  await step("FC1 lee 16 coils", { fc: 1, startAddress: 0, quantity: 16 }, (r) =>
    same(r.values?.slice(0, 16), range(16, (i) => i % 2 === 0)) ? null : `bits ${r.values}`
  );
  await step("FC2 lee 16 discretas", { fc: 2, startAddress: 0, quantity: 16 }, (r) =>
    same(r.values?.slice(0, 16), range(16, (i) => i % 2 === 1)) ? null : `bits ${r.values}`
  );
  await step("FC3 lee 10 holding", { fc: 3, startAddress: 0, quantity: 10 }, (r) =>
    same(r.registerValues, range(10, (i) => 100 + i)) ? null : `valores ${r.registerValues}`
  );
  await step("FC4 lee 10 input", { fc: 4, startAddress: 0, quantity: 10 }, (r) =>
    same(r.registerValues, range(10, (i) => 200 + i)) ? null : `valores ${r.registerValues}`
  );
  await step("FC5 enciende coil 1", { fc: 5, address: 1, value: true });
  await step("FC1 relee coil 1", { fc: 1, startAddress: 1, quantity: 1 }, (r) => (r.values?.[0] === true ? null : "sigue apagado"));
  await step("FC6 escribe 1234 en holding 2", { fc: 6, address: 2, value: 1234 });
  await step("FC15 escribe 4 coils desde 8", { fc: 15, startAddress: 8, values: [true, true, false, true] });
  await step("FC1 relee coils 8..11", { fc: 1, startAddress: 8, quantity: 4 }, (r) =>
    same(r.values?.slice(0, 4), [true, true, false, true]) ? null : `bits ${r.values}`
  );
  await step("FC16 escribe 3 holding desde 5", { fc: 16, startAddress: 5, values: [7, 8, 65535] });
  await step("FC3 relee holding 2..7", { fc: 3, startAddress: 2, quantity: 6 }, (r) =>
    same(r.registerValues, [1234, 103, 104, 7, 8, 65535]) ? null : `valores ${r.registerValues}`
  );
  await step("FC22 máscara en holding 0", { fc: 22, address: 0, andMask: 0x00f0, orMask: 0x0003 });
  await step("FC23 escribe 9 en 12 y lee 10..12", { fc: 23, readStartAddress: 10, readQuantity: 3, writeStartAddress: 12, values: [9] }, (r) =>
    same(r.registerValues, [110, 111, 9]) ? null : `valores ${r.registerValues}`
  );
  await step("FC43/14 identificación básica", { fc: 43, readDeviceIdCode: 1, objectId: 0 }, (r) =>
    r.deviceId?.objects?.some((o) => o.value === "JW Control") ? null : `objetos ${JSON.stringify(r.deviceId?.objects)}`
  );
  await step("FC3 fuera de rango responde excepción 02", { fc: 3, startAddress: 60000, quantity: 2 }, null, 2);
}

let slow = 0;
for (let i = 0; i < rounds; i += 1) {
  const r = await step(`ronda ${i + 1}/${rounds} FC3`, { fc: 3, startAddress: dir, quantity: 4 });
  if (r && r.elapsedMs > 200) slow += 1;
}

await masterConnection.close();
console.log(`\n${steps - failures.length}/${steps} pasos OK${slow ? `, ${slow} rondas lentas (>200 ms)` : ""}`);
if (failures.length) {
  console.log(failures.join("\n"));
  process.exit(1);
}
