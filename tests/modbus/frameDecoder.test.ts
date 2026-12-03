import { describe, expect, it } from "vitest";
import { buildAdu } from "../../src/shared/modbus/adu.js";
import { decodeFrame, FrameDecodeError, parseFrameText } from "../../src/shared/modbus/frameDecoder.js";
import { encodeRequestPdu } from "../../src/shared/modbus/pdu.js";

const field = (frame: ReturnType<typeof decodeFrame>, label: string) => frame.fields.find((item) => item.label === label)?.value;
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ");

describe("frame decoder", () => {
  it("decodes an RTU read request with a good CRC", () => {
    const frame = decodeFrame("01 03 00 00 00 0A C5 CD");
    expect(frame).toMatchObject({ framing: "rtu", unitId: 1, functionCode: 3, direction: "request", checkOk: true, lengthOk: true });
    expect(field(frame, "Dirección inicial")).toBe("0 (0x0000)");
    expect(field(frame, "Cantidad")).toBe("10");
  });

  it("decodes an RTU response and reads the registers", () => {
    const frame = decodeFrame("010304006400C8BA1D".replace(/(..)/g, "$1 "), "rtu", "response");
    expect(frame.direction).toBe("response");
    expect(field(frame, "Registros")).toBe("100, 200");
  });

  it("detects the response from its length", () => {
    const pdu = Uint8Array.of(3, 4, 0, 100, 0, 200);
    const frame = decodeFrame(hex(buildAdu("rtu", 1, pdu)));
    expect(frame).toMatchObject({ direction: "response", checkOk: true });
  });

  it("reports a wrong CRC and the expected one", () => {
    const frame = decodeFrame("01 03 00 00 00 0A 00 00", "rtu");
    expect(frame.checkOk).toBe(false);
    expect(frame.checkDetail).toBe("Error de CRC");
    expect(frame.notes.join(" ")).toContain("C5 CD");
  });

  it("detects Modbus TCP from the MBAP header", () => {
    const frame = decodeFrame(hex(buildAdu("tcp", 1, encodeRequestPdu({ fc: 16, startAddress: 5, values: [1, 2] }), 0x1234)));
    expect(frame).toMatchObject({ framing: "tcp", transactionId: 0x1234, functionCode: 16, direction: "request", checkOk: true });
    expect(field(frame, "Valores")).toBe("1, 2");
  });

  it("detects ASCII pasted as text and checks the LRC", () => {
    const text = new TextDecoder().decode(buildAdu("ascii", 17, encodeRequestPdu({ fc: 1, startAddress: 19, quantity: 37 })));
    const frame = decodeFrame(text.replace("\r\n", "\\r\\n"));
    expect(frame).toMatchObject({ framing: "ascii", unitId: 17, functionCode: 1, checkOk: true });
    expect(field(frame, "Cantidad")).toBe("37");
  });

  it("names exceptions", () => {
    const frame = decodeFrame(hex(buildAdu("rtu", 1, Uint8Array.of(0x83, 0x02))));
    expect(frame.direction).toBe("response");
    expect(field(frame, "Código de excepción")).toBe("0x02 = Illegal Data Address");
  });

  it("marks single writes as echo and decodes coil values", () => {
    const frame = decodeFrame(hex(buildAdu("rtu", 1, encodeRequestPdu({ fc: 5, address: 172, value: true }))));
    expect(frame.direction).toBe("echo");
    expect(field(frame, "Valor")).toBe("0xFF00 = ON");
  });

  it("decodes FC08 sub-functions and FC43 objects", () => {
    const diag = decodeFrame(hex(buildAdu("rtu", 1, encodeRequestPdu({ fc: 8, subFunction: 0x0b, data: [0] }))));
    expect(field(diag, "Subfunción")).toBe("0x000B = Return Bus Message Count");

    const vendor = new TextEncoder().encode("JW");
    const pdu = Uint8Array.of(0x2b, 0x0e, 1, 1, 0, 0, 1, 0, vendor.length, ...vendor);
    const ident = decodeFrame(hex(buildAdu("tcp", 1, pdu)), "auto", "response");
    expect(field(ident, "VendorName")).toBe("JW");
  });

  it("accepts 0x prefixes, commas and brackets", () => {
    expect(Array.from(parseFrameText("[0x01, 0x03] 00 00").bytes)).toEqual([1, 3, 0, 0]);
    expect(Array.from(parseFrameText("010300").bytes)).toEqual([1, 3, 0]);
  });

  it("explains unusable input", () => {
    expect(() => decodeFrame("")).toThrow(FrameDecodeError);
    expect(() => decodeFrame("010")).toThrow(/impar/);
    expect(() => decodeFrame("01 03")).toThrow(/al menos 4 bytes/);
  });

  it("does not crash on truncated data", () => {
    const frame = decodeFrame(hex(buildAdu("rtu", 1, Uint8Array.of(16, 0, 0, 0, 2, 4, 0))), "rtu", "request");
    expect(frame.lengthOk).toBe(false);
    expect(frame.notes.join(" ")).toMatch(/incompletos|indica/);
  });
});
