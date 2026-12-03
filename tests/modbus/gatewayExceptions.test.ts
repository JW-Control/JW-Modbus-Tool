import { describe, expect, it } from "vitest";
import { exceptionCodeName, isGatewayMiss } from "../../src/shared/modbus/exceptions.js";

describe("excepciones de pasarela Modbus TCP", () => {
  it("0A y 0B significan que no hay equipo detrás de ese unit id", () => {
    expect(isGatewayMiss(0x0a)).toBe(true);
    expect(isGatewayMiss(0x0b)).toBe(true);
  });

  it("las demás excepciones las manda un equipo que sí existe", () => {
    for (const code of [1, 2, 3, 4, undefined]) expect(isGatewayMiss(code)).toBe(false);
  });

  it("tienen nombre propio", () => {
    expect(exceptionCodeName(0x0a)).toBe("Gateway Path Unavailable");
    expect(exceptionCodeName(0x0b)).toBe("Gateway Target Device Failed to Respond");
  });
});
