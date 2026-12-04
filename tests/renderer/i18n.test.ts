import { describe, expect, it } from "vitest";
import { translate } from "../../src/renderer/i18n/domTranslator.js";
import { englishPatterns, englishTexts } from "../../src/renderer/i18n/en.js";

describe("interfaz en inglés", () => {
  it("traduce textos exactos y conserva los espacios de los bordes", () => {
    expect(translate("Conectar", "en")).toBe("Connect");
    expect(translate("  Guardar ", "en")).toBe("  Save ");
  });

  it("en español devuelve el texto tal cual", () => {
    expect(translate("Conectar", "es")).toBe("Conectar");
  });

  it("traduce patrones y también sus partes", () => {
    expect(translate("Slave activo ID 3", "en")).toBe("Active slave ID 3");
    expect(translate("Bit 2: 1 (ON) - Clic para alternar", "en")).toBe("Bit 2: 1 (ON) - Click to toggle");
    expect(translate('"Operacion normal" aplicaría: Sin falla. Ningún slave del plan es virtual.', "en")).toBe(
      '"Normal operation" would apply: No fault. No slave in the plan is virtual.'
    );
  });

  it("deja igual los datos: números, hex y textos sin entrada", () => {
    expect(translate("0x04D2", "en")).toBe("0x04D2");
    expect(translate("01 03 00 00 00 02 C4 0B", "en")).toBe("01 03 00 00 00 02 C4 0B");
    expect(translate("PLC_Bombas", "en")).toBe("PLC_Bombas");
  });

  it("ninguna traducción está vacía ni queda igual a un patrón roto", () => {
    for (const [es, en] of Object.entries(englishTexts)) {
      expect(en.trim(), es).not.toBe("");
    }
    for (const [pattern, replacement] of englishPatterns) {
      const groups = (pattern.source.match(/\((?!\?)/g) ?? []).length;
      for (const ref of replacement.match(/\$(\d)/g) ?? []) expect(Number(ref.slice(1)), pattern.source).toBeLessThanOrEqual(groups);
    }
  });
});
