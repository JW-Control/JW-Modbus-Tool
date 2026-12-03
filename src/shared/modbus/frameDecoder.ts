// Decodificador de tramas pegadas: recibe texto (hex con o sin espacios, o
// una trama ASCII ":...") y dice qué transporte es, si el CRC/LRC/MBAP está
// bien, si es solicitud o respuesta, y desarma cada campo de la PDU.
import { parseAsciiAdu, parseMbapAdu, parseRtuAdu, type Framing, type ParsedAdu } from "./adu.js";
import { bytesToUint16, unpackBits } from "./byteUtils.js";
import { crc16Modbus } from "./crc16.js";
import { exceptionCodeName, isExceptionFunctionCode, originalFunctionCode } from "./exceptions.js";
import { diagnosticSubFunctionName, functionCodeName } from "./functionCodes.js";
import { deviceIdObjectName, expectedRequestPduLength, expectedResponsePduLength } from "./pdu.js";

export type FramingHint = Framing | "auto";
export type DirectionHint = "request" | "response" | "auto";
export type FrameDirection = "request" | "response" | "echo";

export interface DecodedField {
  label: string;
  value: string;
}

export interface DecodedFrame {
  framing: Framing;
  /** True when the framing was detected, false when the user forced it. */
  detected: boolean;
  bytes: number[];
  unitId: number;
  transactionId?: number;
  functionCode: number;
  functionName: string;
  direction: FrameDirection;
  checkOk: boolean;
  checkDetail: string;
  /** PDU length matches what the function code says. */
  lengthOk: boolean;
  fields: DecodedField[];
  notes: string[];
}

export class FrameDecodeError extends Error {}

/** Turns pasted text into bytes. ASCII frames (":...") keep their characters. */
export function parseFrameText(text: string): { bytes: Uint8Array; asciiText: boolean } {
  const trimmed = text.trim();
  if (!trimmed) throw new FrameDecodeError("Pega una trama para decodificar");

  if (trimmed.startsWith(":")) {
    const body = trimmed.replace(/\\r|\\n/g, "").replace(/[\r\n\s]/g, "");
    return { bytes: new TextEncoder().encode(`${body}\r\n`), asciiText: true };
  }

  const tokens = trimmed
    .split(/[\s,;[\]{}()]+/)
    .map((token) => token.replace(/^0x/i, "").replace(/h$/i, ""))
    .filter((token) => token.length > 0 && /^[0-9A-Fa-f]+$/.test(token));
  const hex = tokens.map((token) => (token.length === 1 ? `0${token}` : token)).join("");

  if (!hex) throw new FrameDecodeError("No se encontraron bytes en hexadecimal");
  if (hex.length % 2 !== 0) throw new FrameDecodeError("Cantidad impar de dígitos hex: falta medio byte");

  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  return { bytes, asciiText: false };
}

function looksAscii(bytes: Uint8Array): boolean {
  return bytes.length >= 9 && bytes[0] === 0x3a && bytes[bytes.length - 2] === 0x0d && bytes[bytes.length - 1] === 0x0a;
}

function looksTcp(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && bytes[2] === 0 && bytes[3] === 0 && bytesToUint16(bytes, 4) === bytes.length - 6;
}

function rtuCrcOk(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && crc16Modbus(bytes.subarray(0, -2)) === (bytes[bytes.length - 2] | (bytes[bytes.length - 1] << 8));
}

function detectFraming(bytes: Uint8Array): Framing {
  if (looksAscii(bytes)) return "ascii";
  if (rtuCrcOk(bytes)) return "rtu";
  if (looksTcp(bytes)) return "tcp";
  // Neither checks out: a zero protocol id still points to TCP.
  if (bytes.length >= 8 && bytes[2] === 0 && bytes[3] === 0) return "tcp";
  return "rtu";
}

export function decodeFrame(text: string, framingHint: FramingHint = "auto", directionHint: DirectionHint = "auto"): DecodedFrame {
  const { bytes } = parseFrameText(text);
  const framing = framingHint === "auto" ? detectFraming(bytes) : framingHint;

  if (framing === "rtu" && bytes.length < 4) throw new FrameDecodeError("Una trama RTU tiene al menos 4 bytes (ID, función y CRC)");
  if (framing === "tcp" && bytes.length < 8) throw new FrameDecodeError("Una trama TCP tiene al menos 8 bytes (MBAP de 7 y función)");

  const adu: ParsedAdu =
    framing === "ascii" ? parseAsciiAdu(bytes) : framing === "tcp" ? parseMbapAdu(bytes) : parseRtuAdu(bytes);

  if (framing === "ascii" && adu.pdu.length === 0) throw new FrameDecodeError(adu.checkError ?? "Trama ASCII inválida");

  const pdu = adu.pdu;
  const notes: string[] = [];
  const functionCode = pdu[0] ?? 0;
  const exception = isExceptionFunctionCode(functionCode);
  const direction = exception ? "response" : pickDirection(pdu, directionHint, notes);
  const expected = direction === "request" ? expectedRequestPduLength(pdu) : expectedResponsePduLength(pdu);
  const lengthOk = expected !== null && expected === pdu.length;

  if (expected === null) notes.push(`No se conoce el largo de la función 0x${hex2(functionCode)}: se muestran los bytes de datos sin desarmar.`);
  else if (!lengthOk) notes.push(`La PDU tiene ${pdu.length} bytes y la función indica ${expected}.`);

  const header: DecodedField[] = [];
  if (framing === "tcp") {
    header.push({ label: "Transacción", value: `${adu.transactionId} (0x${hex4(adu.transactionId ?? 0)})` });
    header.push({ label: "Protocolo", value: String(bytesToUint16(bytes, 2)) });
    header.push({ label: "Longitud MBAP", value: `${bytesToUint16(bytes, 4)} bytes` });
  }
  header.push({ label: "ID de unidad", value: adu.unitId === 0 ? "0 (broadcast)" : String(adu.unitId) });
  header.push({
    label: "Función",
    value: exception
      ? `0x${hex2(functionCode)} = excepción de ${functionCodeName(originalFunctionCode(functionCode))}`
      : `0x${hex2(functionCode)} = ${functionCodeName(functionCode)}`
  });

  let body: DecodedField[];
  try {
    body = exception ? decodeException(pdu) : direction === "request" ? decodeRequest(pdu) : decodeResponse(pdu);
  } catch {
    body = [];
    notes.push("Los datos están incompletos para esta función.");
  }
  if (body.length === 0 && pdu.length > 1) body = [{ label: "Datos", value: spacedHex(pdu.subarray(1)) }];

  const checkName = framing === "rtu" ? "CRC" : framing === "ascii" ? "LRC" : "Cabecera MBAP";
  const checkDetail = adu.checkOk ? `${checkName} ${framing === "tcp" ? "correcta" : "correcto"}` : adu.checkError ?? `${checkName} incorrecto`;
  if (framing === "rtu" && !adu.checkOk) {
    notes.push(`CRC esperado: ${spacedHex(Uint8Array.of(...crcBytes(bytes.subarray(0, -2))))}`);
  }

  return {
    framing,
    detected: framingHint === "auto",
    bytes: Array.from(bytes),
    unitId: adu.unitId,
    transactionId: adu.transactionId,
    functionCode,
    functionName: exception ? `Excepción (${functionCodeName(originalFunctionCode(functionCode))})` : functionCodeName(functionCode),
    direction,
    checkOk: adu.checkOk,
    checkDetail,
    lengthOk,
    fields: [...header, ...body],
    notes
  };
}

const ECHO_FUNCTIONS = new Set([5, 6, 21, 22]);

function pickDirection(pdu: Uint8Array, hint: DirectionHint, notes: string[]): FrameDirection {
  if (ECHO_FUNCTIONS.has(pdu[0]) && hint === "auto") {
    // FC21 echo only when the lengths agree; it always does by design.
    return "echo";
  }
  if (hint !== "auto") return hint;
  const requestFits = expectedRequestPduLength(pdu) === pdu.length;
  const responseFits = expectedResponsePduLength(pdu) === pdu.length;
  if (requestFits && !responseFits) return "request";
  if (responseFits && !requestFits) return "response";
  if (requestFits && responseFits) notes.push("El largo sirve para solicitud y para respuesta: se tomó como solicitud. Cámbialo si era la respuesta.");
  return "request";
}

// --------------------------------------------------------------- campos

function decodeException(pdu: Uint8Array): DecodedField[] {
  const code = pdu[1];
  return [{ label: "Código de excepción", value: `0x${hex2(code)} = ${exceptionCodeName(code)}` }];
}

function decodeRequest(pdu: Uint8Array): DecodedField[] {
  const word = (offset: number) => need(pdu, offset + 2) && bytesToUint16(pdu, offset);
  switch (pdu[0]) {
    case 1:
    case 2:
    case 3:
    case 4:
      return [addressField("Dirección inicial", word(1)), { label: "Cantidad", value: String(word(3)) }];
    case 5:
    case 6:
    case 21:
    case 22:
      return decodeEcho(pdu);
    case 15: {
      const quantity = word(3);
      need(pdu, 6 + pdu[5]);
      return [
        addressField("Dirección inicial", word(1)),
        { label: "Cantidad", value: String(quantity) },
        { label: "Bytes de datos", value: String(pdu[5]) },
        { label: "Valores", value: bitsText(unpackBits(pdu.slice(6, 6 + pdu[5]), quantity)) }
      ];
    }
    case 16: {
      need(pdu, 6 + pdu[5]);
      return [
        addressField("Dirección inicial", word(1)),
        { label: "Cantidad", value: String(word(3)) },
        { label: "Bytes de datos", value: String(pdu[5]) },
        { label: "Valores", value: registersText(pdu, 6, pdu[5] / 2) }
      ];
    }
    case 7:
    case 11:
    case 12:
    case 17:
      return [{ label: "Datos", value: "(sin datos)" }];
    case 8:
      return decodeDiagnostic(pdu);
    case 20: {
      const fields: DecodedField[] = [{ label: "Bytes de datos", value: String(pdu[1]) }];
      need(pdu, 2 + pdu[1]);
      for (let offset = 2, index = 1; offset + 7 <= 2 + pdu[1]; offset += 7, index += 1) {
        fields.push({
          label: `Subsolicitud ${index}`,
          value: `tipo ${pdu[offset]}, archivo ${bytesToUint16(pdu, offset + 1)}, registro ${bytesToUint16(pdu, offset + 3)}, ${bytesToUint16(pdu, offset + 5)} registros`
        });
      }
      return fields;
    }
    case 23: {
      need(pdu, 10 + pdu[9]);
      return [
        addressField("Lectura desde", word(1)),
        { label: "Cantidad a leer", value: String(word(3)) },
        addressField("Escritura desde", word(5)),
        { label: "Cantidad a escribir", value: String(word(7)) },
        { label: "Bytes de datos", value: String(pdu[9]) },
        { label: "Valores a escribir", value: registersText(pdu, 10, pdu[9] / 2) }
      ];
    }
    case 24:
      return [addressField("Dirección del puntero FIFO", word(1))];
    case 43:
      need(pdu, 4);
      return [
        { label: "Tipo MEI", value: `0x${hex2(pdu[1])}${pdu[1] === 0x0e ? " = Read Device Identification" : ""}` },
        { label: "Código de lectura", value: `${pdu[2]} (${["", "básico", "regular", "extendido", "un objeto"][pdu[2]] ?? "?"})` },
        { label: "Objeto inicial", value: `0x${hex2(pdu[3])} = ${deviceIdObjectName(pdu[3])}` }
      ];
    default:
      return [];
  }
}

function decodeResponse(pdu: Uint8Array): DecodedField[] {
  const word = (offset: number) => need(pdu, offset + 2) && bytesToUint16(pdu, offset);
  switch (pdu[0]) {
    case 1:
    case 2:
      need(pdu, 2 + pdu[1]);
      return [
        { label: "Bytes de datos", value: String(pdu[1]) },
        { label: "Bits (hasta 8 por byte)", value: bitsText(unpackBits(pdu.slice(2, 2 + pdu[1]), pdu[1] * 8)) }
      ];
    case 3:
    case 4:
    case 23:
      need(pdu, 2 + pdu[1]);
      return [
        { label: "Bytes de datos", value: String(pdu[1]) },
        { label: "Registros", value: registersText(pdu, 2, pdu[1] / 2) }
      ];
    case 5:
    case 6:
    case 21:
    case 22:
      return decodeEcho(pdu);
    case 15:
    case 16:
      return [addressField("Dirección inicial", word(1)), { label: "Cantidad escrita", value: String(word(3)) }];
    case 7:
      need(pdu, 2);
      return [{ label: "Estado de excepción", value: `0x${hex2(pdu[1])} = ${pdu[1].toString(2).padStart(8, "0")}b` }];
    case 8:
      return decodeDiagnostic(pdu);
    case 11:
      return [
        { label: "Estado", value: word(1) === 0xffff ? "0xFFFF (ocupado)" : `0x${hex4(word(1))} (listo)` },
        { label: "Contador de eventos", value: String(word(3)) }
      ];
    case 12: {
      need(pdu, 2 + pdu[1]);
      return [
        { label: "Bytes de datos", value: String(pdu[1]) },
        { label: "Estado", value: word(2) === 0xffff ? "0xFFFF (ocupado)" : `0x${hex4(word(2))} (listo)` },
        { label: "Contador de eventos", value: String(word(4)) },
        { label: "Contador de mensajes", value: String(word(6)) },
        { label: "Eventos (más reciente primero)", value: spacedHex(pdu.subarray(8)) || "(ninguno)" }
      ];
    }
    case 17: {
      need(pdu, 2 + pdu[1]);
      const data = pdu.subarray(2, 2 + pdu[1]);
      const text = Array.from(data.subarray(2), (byte) => (byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : "")).join("").trim();
      return [
        { label: "Bytes de datos", value: String(pdu[1]) },
        { label: "ID del servidor", value: data.length ? String(data[0]) : "-" },
        { label: "Estado", value: data.length > 1 ? (data[1] === 0xff ? "0xFF = en marcha" : `0x${hex2(data[1])} = detenido`) : "-" },
        ...(text ? [{ label: "Texto", value: text }] : [])
      ];
    }
    case 20: {
      need(pdu, 2 + pdu[1]);
      const fields: DecodedField[] = [{ label: "Bytes de datos", value: String(pdu[1]) }];
      for (let offset = 2, index = 1; offset < 2 + pdu[1]; index += 1) {
        const length = pdu[offset];
        fields.push({ label: `Subrespuesta ${index}`, value: `tipo ${pdu[offset + 1]}: ${registersText(pdu, offset + 2, (length - 1) / 2)}` });
        offset += 1 + length;
      }
      return fields;
    }
    case 24: {
      const count = word(3);
      return [
        { label: "Bytes de datos", value: String(word(1)) },
        { label: "Registros en la cola", value: String(count) },
        { label: "Valores", value: registersText(pdu, 5, count) }
      ];
    }
    case 43: {
      need(pdu, 7);
      const fields: DecodedField[] = [
        { label: "Tipo MEI", value: `0x${hex2(pdu[1])}` },
        { label: "Código de lectura", value: String(pdu[2]) },
        { label: "Conformidad", value: `0x${hex2(pdu[3])}` },
        { label: "Hay más", value: pdu[4] === 0xff ? "Sí" : "No" },
        { label: "Siguiente objeto", value: `0x${hex2(pdu[5])}` },
        { label: "Objetos", value: String(pdu[6]) }
      ];
      let offset = 7;
      for (let index = 0; index < pdu[6]; index += 1) {
        need(pdu, offset + 2 + pdu[offset + 1]);
        const value = new TextDecoder("latin1").decode(pdu.subarray(offset + 2, offset + 2 + pdu[offset + 1]));
        fields.push({ label: deviceIdObjectName(pdu[offset]), value });
        offset += 2 + pdu[offset + 1];
      }
      return fields;
    }
    default:
      return [];
  }
}

function decodeEcho(pdu: Uint8Array): DecodedField[] {
  const word = (offset: number) => need(pdu, offset + 2) && bytesToUint16(pdu, offset);
  switch (pdu[0]) {
    case 5: {
      const value = word(3);
      const text = value === 0xff00 ? "0xFF00 = ON" : value === 0 ? "0x0000 = OFF" : `0x${hex4(value)} (inválido: debe ser FF00 u 0000)`;
      return [addressField("Dirección", word(1)), { label: "Valor", value: text }];
    }
    case 6:
      return [addressField("Dirección", word(1)), { label: "Valor", value: registerText(word(3)) }];
    case 22:
      return [
        addressField("Dirección", word(1)),
        { label: "Máscara AND", value: `0x${hex4(word(3))}` },
        { label: "Máscara OR", value: `0x${hex4(word(5))}` }
      ];
    case 21: {
      need(pdu, 2 + pdu[1]);
      const fields: DecodedField[] = [{ label: "Bytes de datos", value: String(pdu[1]) }];
      for (let offset = 2, index = 1; offset + 7 <= 2 + pdu[1]; index += 1) {
        const length = bytesToUint16(pdu, offset + 5);
        fields.push({
          label: `Subsolicitud ${index}`,
          value: `archivo ${bytesToUint16(pdu, offset + 1)}, registro ${bytesToUint16(pdu, offset + 3)}: ${registersText(pdu, offset + 7, length)}`
        });
        offset += 7 + length * 2;
      }
      return fields;
    }
    default:
      return [];
  }
}

function decodeDiagnostic(pdu: Uint8Array): DecodedField[] {
  need(pdu, 3);
  const sub = bytesToUint16(pdu, 1);
  return [
    { label: "Subfunción", value: `0x${hex4(sub)} = ${diagnosticSubFunctionName(sub)}` },
    { label: "Datos", value: pdu.length >= 5 ? Array.from({ length: Math.floor((pdu.length - 3) / 2) }, (_, index) => `0x${hex4(bytesToUint16(pdu, 3 + index * 2))}`).join(" ") : "(sin datos)" }
  ];
}

// --------------------------------------------------------------- ayudas

function need(pdu: Uint8Array, length: number): true {
  if (pdu.length < length) throw new FrameDecodeError("incompleta");
  return true;
}

function addressField(label: string, address: number | true): DecodedField {
  const value = Number(address);
  return { label, value: `${value} (0x${hex4(value)})` };
}

function registerText(value: number | true): string {
  const number = Number(value);
  const signed = number >= 0x8000 ? number - 0x10000 : number;
  return signed === number ? `${number} (0x${hex4(number)})` : `${number} (0x${hex4(number)}, con signo ${signed})`;
}

function registersText(pdu: Uint8Array, offset: number, count: number): string {
  const values: string[] = [];
  for (let index = 0; index < Math.floor(count); index += 1) {
    if (offset + index * 2 + 2 > pdu.length) break;
    values.push(String(bytesToUint16(pdu, offset + index * 2)));
  }
  return values.length ? values.join(", ") : "(ninguno)";
}

function bitsText(bits: boolean[]): string {
  return bits.map((bit) => (bit ? "1" : "0")).join(" ");
}

function crcBytes(data: Uint8Array): [number, number] {
  const crc = crc16Modbus(data);
  return [crc & 0xff, crc >> 8];
}

function spacedHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => hex2(byte)).join(" ");
}

function hex2(value: number): string {
  return value.toString(16).toUpperCase().padStart(2, "0");
}

function hex4(value: number | true): string {
  return Number(value).toString(16).toUpperCase().padStart(4, "0");
}
