import { describe, expect, it } from "vitest";
import { decodeRegisters, encodeValue, numericValue, registersPerValue } from "../../src/shared/modbus/dataFormats.js";

describe("formatos BCD, 48 bits y módulo 10000", () => {
  it("BCD 16 y 32 bits", () => {
    expect(decodeRegisters([0x1234], "bcd16")).toBe("1234");
    expect(decodeRegisters([0x12a4], "bcd16")).toBe("BCD inválido");
    expect(encodeValue("905", "bcd16")).toEqual([0x0905]);
    expect(decodeRegisters([0x0012, 0x3456], "bcd32")).toBe("123456");
    expect(encodeValue("12345678", "bcd32", "CDAB")).toEqual([0x5678, 0x1234]);
    expect(() => encodeValue("123456789", "bcd32")).toThrow(RangeError);
  });

  it("UInt48 e Int48 en 3 registros", () => {
    expect(registersPerValue("uint48")).toBe(3);
    expect(decodeRegisters([0x0001, 0x0000, 0x0000], "uint48")).toBe(String(2 ** 32));
    expect(decodeRegisters([0xffff, 0xffff, 0xffff], "int48")).toBe("-1");
    expect(encodeValue("-2", "int48")).toEqual([0xffff, 0xffff, 0xfffe]);
    expect(encodeValue("65536", "uint48", "CDAB")).toEqual([0x0000, 0x0001, 0x0000]);
  });

  it("módulo 10000 en 2, 3 y 4 registros", () => {
    expect(decodeRegisters([12, 3456], "mod10k32")).toBe("123456");
    expect(decodeRegisters([3456, 12], "mod10k32", "CDAB")).toBe("123456");
    expect(decodeRegisters([1, 0, 5], "mod10k48")).toBe("100000005");
    expect(decodeRegisters([10000, 0], "mod10k32")).toBe("Registro > 9999");
    expect(encodeValue("123456789012", "mod10k48")).toEqual([1234, 5678, 9012]);
    expect(encodeValue("1", "mod10k64")).toEqual([0, 0, 0, 1]);
    expect(numericValue([12, 3456], "mod10k32")).toBe(123456);
  });
});
