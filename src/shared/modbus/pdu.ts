// PDU de Modbus (código de función + datos), común a RTU, ASCII y TCP.
// Cada transporte solo agrega su envoltura: unit id + CRC (RTU),
// ":" + hex + LRC (ASCII) o la cabecera MBAP (TCP).
import { bytesToUint16, concatBytes, packBits, uint16ToBytes, unpackBits } from "./byteUtils.js";
import { exceptionCodeName, isExceptionFunctionCode, originalFunctionCode } from "./exceptions.js";
import { FunctionCode, MEI_READ_DEVICE_ID } from "./functionCodes.js";

export type BitReadFunction = 1 | 2;
export type RegisterReadFunction = 3 | 4;

export type ModbusRequest =
  | { fc: BitReadFunction | RegisterReadFunction; startAddress: number; quantity: number }
  | { fc: 5; address: number; value: boolean }
  | { fc: 6; address: number; value: number }
  | { fc: 15; startAddress: number; values: boolean[] }
  | { fc: 16; startAddress: number; values: number[] }
  | { fc: 17 }
  | { fc: 22; address: number; andMask: number; orMask: number }
  | { fc: 23; readStartAddress: number; readQuantity: number; writeStartAddress: number; values: number[] }
  | { fc: 43; readDeviceIdCode: 1 | 2 | 3 | 4; objectId: number }
  | { fc: 7 }
  | { fc: 8; subFunction: number; data: number[] }
  | { fc: 11 }
  | { fc: 12 }
  | { fc: 20; records: FileRecordRef[] }
  | { fc: 21; file: number; record: number; values: number[] }
  | { fc: 24; pointerAddress: number };

/** One sub-request of FC20: `length` registers from `record` of `file`. */
export interface FileRecordRef {
  file: number;
  record: number;
  length: number;
}

export interface DiagnosticReply {
  subFunction: number;
  data: number[];
}

export interface CommEventCounter {
  /** 0xFFFF while the device is busy with a previous command. */
  status: number;
  eventCount: number;
}

export interface CommEventLog extends CommEventCounter {
  messageCount: number;
  /** Most recent first. */
  events: number[];
}

export interface DeviceIdObject {
  id: number;
  name: string;
  value: string;
}

export interface DeviceIdentification {
  readDeviceIdCode: number;
  conformityLevel: number;
  moreFollows: boolean;
  nextObjectId: number;
  objects: DeviceIdObject[];
}

export interface ServerIdReport {
  /** Bytes after the byte count, as sent by the device. */
  data: number[];
  /** First byte, usually the server id. */
  serverId: number | null;
  /** Second byte: 0xFF = run, 0x00 = stop (when present). */
  running: boolean | null;
  /** Printable text found in the rest of the data, if any. */
  text: string;
}

export interface ModbusResponse {
  functionCode: number;
  exception?: { functionCode: number; exceptionCode: number; exceptionName: string };
  bits?: boolean[];
  registers?: number[];
  serverId?: ServerIdReport;
  deviceId?: DeviceIdentification;
  exceptionStatus?: number;
  diagnostic?: DiagnosticReply;
  eventCounter?: CommEventCounter;
  eventLog?: CommEventLog;
  /** FC20: one list of registers per sub-request. */
  fileRecords?: number[][];
  /** FC24: queued registers, oldest first. */
  fifo?: number[];
}

export const deviceIdObjectNames: Record<number, string> = {
  0: "VendorName",
  1: "ProductCode",
  2: "MajorMinorRevision",
  3: "VendorUrl",
  4: "ProductName",
  5: "ModelName",
  6: "UserApplicationName"
};

export function deviceIdObjectName(id: number): string {
  return deviceIdObjectNames[id] ?? (id >= 0x80 ? `Privado 0x${hex2(id)}` : `Objeto 0x${hex2(id)}`);
}

// ---------------------------------------------------------------- petición

export function encodeRequestPdu(request: ModbusRequest): Uint8Array {
  switch (request.fc) {
    case 1:
    case 2:
    case 3:
    case 4: {
      const max = request.fc <= 2 ? 2000 : 125;
      assertAddress(request.startAddress, "startAddress");
      assertCount(request.quantity, max, "quantity");
      assertFits(request.startAddress, request.quantity);
      return Uint8Array.of(request.fc, ...uint16ToBytes(request.startAddress), ...uint16ToBytes(request.quantity));
    }
    case 5:
      assertAddress(request.address, "address");
      return Uint8Array.of(5, ...uint16ToBytes(request.address), request.value ? 0xff : 0x00, 0x00);
    case 6:
      assertAddress(request.address, "address");
      assertRegister(request.value);
      return Uint8Array.of(6, ...uint16ToBytes(request.address), ...uint16ToBytes(request.value));
    case 15: {
      assertAddress(request.startAddress, "startAddress");
      assertCount(request.values.length, 1968, "coil write quantity");
      assertFits(request.startAddress, request.values.length);
      const packed = packBits(request.values);
      return concatBytes(
        Uint8Array.of(15, ...uint16ToBytes(request.startAddress), ...uint16ToBytes(request.values.length), packed.length),
        packed
      );
    }
    case 16: {
      assertAddress(request.startAddress, "startAddress");
      assertCount(request.values.length, 123, "register write quantity");
      assertFits(request.startAddress, request.values.length);
      request.values.forEach(assertRegister);
      return concatBytes(
        Uint8Array.of(16, ...uint16ToBytes(request.startAddress), ...uint16ToBytes(request.values.length), request.values.length * 2),
        Uint8Array.from(request.values.flatMap((value) => uint16ToBytes(value)))
      );
    }
    case 17:
      return Uint8Array.of(17);
    case 22:
      assertAddress(request.address, "address");
      assertRegister(request.andMask);
      assertRegister(request.orMask);
      return Uint8Array.of(22, ...uint16ToBytes(request.address), ...uint16ToBytes(request.andMask), ...uint16ToBytes(request.orMask));
    case 23: {
      assertAddress(request.readStartAddress, "readStartAddress");
      assertCount(request.readQuantity, 125, "read quantity");
      assertFits(request.readStartAddress, request.readQuantity);
      assertAddress(request.writeStartAddress, "writeStartAddress");
      assertCount(request.values.length, 121, "write quantity");
      assertFits(request.writeStartAddress, request.values.length);
      request.values.forEach(assertRegister);
      return concatBytes(
        Uint8Array.of(
          23,
          ...uint16ToBytes(request.readStartAddress),
          ...uint16ToBytes(request.readQuantity),
          ...uint16ToBytes(request.writeStartAddress),
          ...uint16ToBytes(request.values.length),
          request.values.length * 2
        ),
        Uint8Array.from(request.values.flatMap((value) => uint16ToBytes(value)))
      );
    }
    case 43:
      if (![1, 2, 3, 4].includes(request.readDeviceIdCode)) {
        throw new RangeError("readDeviceIdCode must be 1, 2, 3 or 4");
      }
      if (!Number.isInteger(request.objectId) || request.objectId < 0 || request.objectId > 0xff) {
        throw new RangeError("objectId must be an integer between 0 and 255");
      }
      return Uint8Array.of(43, MEI_READ_DEVICE_ID, request.readDeviceIdCode, request.objectId);
    case 7:
    case 11:
    case 12:
      return Uint8Array.of(request.fc);
    case 8: {
      assertRegister(request.subFunction);
      if (request.data.length > 120) throw new RangeError("FC08: hasta 120 palabras de datos");
      request.data.forEach(assertRegister);
      return Uint8Array.from([8, ...uint16ToBytes(request.subFunction), ...request.data.flatMap((value) => uint16ToBytes(value))]);
    }
    case 20: {
      if (request.records.length < 1 || request.records.length > 35) throw new RangeError("FC20: de 1 a 35 sub-peticiones");
      const body = request.records.flatMap((ref) => {
        assertFileRef(ref.file, ref.record);
        assertCount(ref.length, 124, "record length");
        return [6, ...uint16ToBytes(ref.file), ...uint16ToBytes(ref.record), ...uint16ToBytes(ref.length)];
      });
      const expectedReply = request.records.reduce((total, ref) => total + 2 + ref.length * 2, 0);
      if (expectedReply > 251) throw new RangeError("FC20: la respuesta pasaría de 253 bytes; pide menos registros");
      return Uint8Array.from([20, body.length, ...body]);
    }
    case 21: {
      assertFileRef(request.file, request.record);
      assertCount(request.values.length, 122, "record length");
      request.values.forEach(assertRegister);
      const body = [6, ...uint16ToBytes(request.file), ...uint16ToBytes(request.record), ...uint16ToBytes(request.values.length), ...request.values.flatMap((value) => uint16ToBytes(value))];
      return Uint8Array.from([21, body.length, ...body]);
    }
    case 24:
      assertAddress(request.pointerAddress, "pointerAddress");
      return Uint8Array.of(24, ...uint16ToBytes(request.pointerAddress));
  }
}

/**
 * Length of a request PDU from its first bytes, or null while it cannot be
 * known yet (or the function code is unknown).
 */
export function expectedRequestPduLength(pdu: Uint8Array): number | null {
  if (pdu.length < 1) return null;

  switch (pdu[0]) {
    case 1:
    case 2:
    case 3:
    case 4:
    case 5:
    case 6:
      return 5;
    case 15:
    case 16:
      return pdu.length >= 6 ? 6 + pdu[5] : null;
    case 17:
      return 1;
    case 22:
      return 7;
    case 23:
      return pdu.length >= 10 ? 10 + pdu[9] : null;
    case 43:
      return 4;
    case 7:
    case 11:
    case 12:
      return 1;
    case 8:
      // Every sub-function in use carries one data word.
      return 5;
    case 20:
    case 21:
      return pdu.length >= 2 ? 2 + pdu[1] : null;
    case 24:
      return 3;
    default:
      return null;
  }
}

/** Function codes whose request length is known, so a framer can wait for the rest. */
export function isKnownRequestFunction(functionCode: number): boolean {
  return [1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 15, 16, 17, 20, 21, 22, 23, 24, 43].includes(functionCode);
}

// --------------------------------------------------------------- respuesta

/**
 * Length of a response PDU from its first bytes, or null while it cannot be
 * known yet. FC43 is walked object by object.
 */
export function expectedResponsePduLength(pdu: Uint8Array): number | null {
  if (pdu.length < 1) return null;
  const functionCode = pdu[0];

  if (isExceptionFunctionCode(functionCode)) return 2;

  switch (functionCode) {
    case 1:
    case 2:
    case 3:
    case 4:
    case 17:
    case 23:
      return pdu.length >= 2 ? 2 + pdu[1] : null;
    case 5:
    case 6:
    case 15:
    case 16:
      return 5;
    case 22:
      return 7;
    case 7:
      return 2;
    case 8:
    case 11:
      return 5;
    case 12:
    case 20:
    case 21:
      return pdu.length >= 2 ? 2 + pdu[1] : null;
    case 24:
      return pdu.length >= 3 ? 3 + ((pdu[1] << 8) | pdu[2]) : null;
    case 43: {
      // FC, MEI, code, conformity, more, next, count, then [id, len, value...]
      if (pdu.length < 7) return null;
      let offset = 7;
      for (let index = 0; index < pdu[6]; index += 1) {
        if (pdu.length < offset + 2) return null;
        offset += 2 + pdu[offset + 1];
      }
      return offset;
    }
    default:
      return null;
  }
}

export function decodeExceptionPdu(pdu: Uint8Array): ModbusResponse["exception"] | null {
  if (pdu.length !== 2 || !isExceptionFunctionCode(pdu[0])) return null;
  return {
    functionCode: originalFunctionCode(pdu[0]),
    exceptionCode: pdu[1],
    exceptionName: exceptionCodeName(pdu[1])
  };
}

/** Checks a response PDU against its request and extracts the values. Throws on a malformed reply. */
export function decodeResponsePdu(request: ModbusRequest, pdu: Uint8Array): ModbusResponse {
  if (pdu.length < 1) throw new Error("Respuesta vacía");

  const exception = decodeExceptionPdu(pdu);

  if (exception) {
    if (exception.functionCode !== request.fc) {
      throw new Error(`Excepción para FC${exception.functionCode}, se esperaba FC${request.fc}`);
    }
    return { functionCode: pdu[0], exception };
  }

  if (pdu[0] !== request.fc) {
    throw new Error(`La respuesta es FC${pdu[0]}, se esperaba FC${request.fc}`);
  }

  const expected = expectedResponsePduLength(pdu);

  if (expected === null || pdu.length !== expected) {
    throw new Error(`Longitud de respuesta inválida: ${pdu.length} bytes`);
  }

  switch (request.fc) {
    case 1:
    case 2: {
      const byteCount = pdu[1];
      if (byteCount !== Math.ceil(request.quantity / 8)) {
        throw new Error(`Se esperaban ${Math.ceil(request.quantity / 8)} bytes de bits y llegaron ${byteCount}`);
      }
      return { functionCode: pdu[0], bits: unpackBits(pdu.slice(2), request.quantity) };
    }
    case 3:
    case 4:
      return { functionCode: pdu[0], registers: readRegisterBytes(pdu, request.quantity) };
    case 23:
      return { functionCode: pdu[0], registers: readRegisterBytes(pdu, request.readQuantity) };
    case 5:
    case 6:
    case 15:
    case 16:
    case 22: {
      const sent = encodeRequestPdu(request);
      const echoLength = request.fc === 22 ? 7 : 5;
      if (!sameBytes(pdu.subarray(0, echoLength), sent.subarray(0, echoLength))) {
        throw new Error("La respuesta no repite la dirección y el valor enviados");
      }
      return { functionCode: pdu[0] };
    }
    case 17:
      return { functionCode: pdu[0], serverId: decodeServerId(pdu.slice(2)) };
    case 43:
      return { functionCode: pdu[0], deviceId: decodeDeviceId(pdu) };
    case 7:
      return { functionCode: 7, exceptionStatus: pdu[1] };
    case 8: {
      const subFunction = bytesToUint16(pdu, 1);
      if (subFunction !== request.subFunction) throw new Error(`Respuesta a la subfunción ${subFunction}, se pidió ${request.subFunction}`);
      return { functionCode: 8, diagnostic: { subFunction, data: [bytesToUint16(pdu, 3)] } };
    }
    case 11:
      return { functionCode: 11, eventCounter: { status: bytesToUint16(pdu, 1), eventCount: bytesToUint16(pdu, 3) } };
    case 12: {
      if (pdu[1] < 6) throw new Error("FC12: respuesta demasiado corta");
      return {
        functionCode: 12,
        eventLog: {
          status: bytesToUint16(pdu, 2),
          eventCount: bytesToUint16(pdu, 4),
          messageCount: bytesToUint16(pdu, 6),
          events: Array.from(pdu.slice(8))
        }
      };
    }
    case 20: {
      const records: number[][] = [];
      let offset = 2;
      for (const ref of request.records) {
        const length = pdu[offset];
        if (pdu[offset + 1] !== 6) throw new Error("FC20: tipo de referencia distinto de 6");
        if (length !== 1 + ref.length * 2) throw new Error(`FC20: se esperaban ${ref.length} registros del archivo ${ref.file}`);
        const values: number[] = [];
        for (let index = 0; index < ref.length; index += 1) values.push(bytesToUint16(pdu, offset + 2 + index * 2));
        records.push(values);
        offset += 1 + length;
      }
      if (offset !== pdu.length) throw new Error("FC20: sobran bytes en la respuesta");
      return { functionCode: 20, fileRecords: records };
    }
    case 21: {
      if (!sameBytes(pdu, encodeRequestPdu(request))) throw new Error("FC21: la respuesta no repite lo escrito");
      return { functionCode: 21 };
    }
    case 24: {
      const fifoCount = bytesToUint16(pdu, 3);
      if (fifoCount > 31 || pdu.length !== 5 + fifoCount * 2) throw new Error("FC24: cantidad de la cola inválida");
      const fifo: number[] = [];
      for (let index = 0; index < fifoCount; index += 1) fifo.push(bytesToUint16(pdu, 5 + index * 2));
      return { functionCode: 24, fifo };
    }
  }
}

function readRegisterBytes(pdu: Uint8Array, quantity: number): number[] {
  const byteCount = pdu[1];
  if (byteCount !== quantity * 2) {
    throw new Error(`Se esperaban ${quantity * 2} bytes de registros y llegaron ${byteCount}`);
  }
  const values: number[] = [];
  for (let offset = 2; offset < 2 + byteCount; offset += 2) values.push(bytesToUint16(pdu, offset));
  return values;
}

function decodeServerId(data: Uint8Array): ServerIdReport {
  const text = Array.from(data.slice(2))
    .map((byte) => (byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : " "))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return {
    data: Array.from(data),
    serverId: data.length > 0 ? data[0] : null,
    running: data.length > 1 ? data[1] === 0xff : null,
    text
  };
}

function decodeDeviceId(pdu: Uint8Array): DeviceIdentification {
  if (pdu[1] !== MEI_READ_DEVICE_ID) {
    throw new Error(`MEI 0x${hex2(pdu[1])} no es Read Device Identification`);
  }
  const objects: DeviceIdObject[] = [];
  let offset = 7;
  for (let index = 0; index < pdu[6]; index += 1) {
    const id = pdu[offset];
    const length = pdu[offset + 1];
    const value = decodeDeviceText(pdu.slice(offset + 2, offset + 2 + length));
    objects.push({ id, name: deviceIdObjectName(id), value });
    offset += 2 + length;
  }
  return {
    readDeviceIdCode: pdu[2],
    conformityLevel: pdu[3],
    moreFollows: pdu[4] === 0xff,
    nextObjectId: pdu[5],
    objects
  };
}

// ------------------------------------------------------------------ ayudas

function assertAddress(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new RangeError(`${label} must be an integer between 0 and 65535`);
  }
}

function assertCount(value: number, max: number, label: string): void {
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new RangeError(`${label} must be between 1 and ${max}`);
  }
}

function assertFits(start: number, quantity: number): void {
  if (start + quantity > 0x10000) {
    throw new RangeError("the range goes past address 65535");
  }
}

function assertFileRef(file: number, record: number): void {
  if (!Number.isInteger(file) || file < 1 || file > 0xffff) throw new RangeError("El archivo debe estar entre 1 y 65535");
  if (!Number.isInteger(record) || record < 0 || record > 9999) throw new RangeError("El registro debe estar entre 0 y 9999");
}

function assertRegister(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new RangeError("register values must be integers between 0 and 65535");
  }
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

function hex2(value: number): string {
  return value.toString(16).toUpperCase().padStart(2, "0");
}

export { FunctionCode };

/** Device id strings: UTF-8 when the bytes are valid UTF-8, otherwise Latin-1 (older devices). */
function decodeDeviceText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("latin1").decode(bytes);
  }
}
