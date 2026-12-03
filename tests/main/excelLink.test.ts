import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";
import { EXCEL_SCRIPT, ExcelLink, excelSheetName } from "../../src/main/excel/excelLink.js";

// Stands in for PowerShell + Excel: answers the same JSON lines and keeps the cells.
const FAKE_EXCEL = `
const rl = require("readline").createInterface({ input: process.stdin });
const book = {};
console.log(JSON.stringify({ ready: true, book: "Libro1" }));
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.sheet === "falla") return console.log(JSON.stringify({ error: "hoja protegida" }));
  book[msg.sheet] = msg.rows;
  console.log(JSON.stringify({ ok: true }));
  process.stderr.write(JSON.stringify(book) + "\\n");
});
`;

describe("Excel live link", () => {
  it("only runs on Windows", async () => {
    await expect(new ExcelLink(undefined, "linux").start()).rejects.toThrow(/Windows/);
  });

  it("starts once and writes rows to named sheets", async () => {
    let spawned = 0;
    const link = new ExcelLink(() => { spawned += 1; return spawn(process.execPath, ["-e", FAKE_EXCEL]); }, "win32");
    expect(await link.start()).toBe("Libro1");
    await link.write({ sheet: "Ventana 1", rows: [["Dirección", "Valor"], [40001, 12.5]] });
    await link.write({ sheet: "Ventana 2", rows: [["Dirección", "Valor"], [40002, true]] });
    await expect(link.write({ sheet: "falla", rows: [[1]] })).rejects.toThrow(/Excel: hoja protegida/);
    expect(spawned).toBe(1);
    link.stop();
    expect(link.running).toBe(false);
  });

  it("cleans sheet names for Excel", () => {
    expect(excelSheetName("Planta [A]: bombas/tanques del sector norte")).toBe("Planta A bombas tanques del sec");
    expect(excelSheetName("??")).toBe("JW Modbus");
  });

  it("drives Excel through COM from Windows PowerShell", () => {
    expect(EXCEL_SCRIPT).toContain("GetActiveObject('Excel.Application')");
    expect(EXCEL_SCRIPT).toContain(".Value2 = $data");
  });
});
