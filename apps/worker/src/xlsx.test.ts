import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { XlsxError, editXlsxCells, xlsxText } from "./xlsx";

async function workbook(): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  const costs = book.addWorksheet("Costs");
  costs.getCell("A1").value = "Item";
  costs.getCell("B1").value = "Cost";
  costs.getCell("B1").font = { bold: true };
  costs.getCell("A2").value = "Tea & <cake>";
  costs.getCell("B2").value = 3.5;
  costs.getCell("A3").value = "Total";
  costs.getCell("B3").value = { formula: "SUM(B2:B2)", result: 3.5 };
  costs.getCell("C3").value = true;
  const notes = book.addWorksheet("Notes");
  notes.getCell("A1").value = "See costs";
  return new Uint8Array((await book.xlsx.writeBuffer()) as ArrayBuffer);
}

async function load(bytes: Uint8Array) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return book;
}

describe("xlsx in the worker", () => {
  it("writes each tab as text, with cell names, values and formulas", async () => {
    expect(xlsxText(await workbook())).toEqual({
      text: [
        "# Costs",
        "A1: Item\tB1: Cost",
        "A2: Tea & <cake>\tB2: 3.5",
        "A3: Total\tB3: 3.5 (=SUM(B2:B2))\tC3: TRUE",
        "",
        "# Notes",
        "A1: See costs",
      ].join("\n"),
      truncated: false,
      sheets: ["Costs", "Notes"],
    });
  });

  it("stops at the character limit and says so", async () => {
    const result = xlsxText(await workbook(), 30);
    expect(result.text.length).toBeLessThanOrEqual(30);
    expect(result.truncated).toBe(true);
  });

  it("changes, adds and clears cells and leaves the rest of the file as it was", async () => {
    const edited = editXlsxCells(await workbook(), [
      { sheet: "Costs", cell: "B2", value: 4.25 },
      { sheet: "Costs", cell: "A2", value: 'Tea "green" & <milk>' },
      { sheet: "Costs", cell: "D5", value: "new" },
      { sheet: "Costs", cell: "B4", formula: "=B2*2" },
      { sheet: "Costs", cell: "C3", value: null },
      { sheet: "notes", cell: "B1", value: false },
    ]);
    const book = await load(edited);
    const costs = book.getWorksheet("Costs")!;
    expect(costs.getCell("B2").value).toBe(4.25);
    expect(costs.getCell("A2").value).toBe('Tea "green" & <milk>');
    expect(costs.getCell("D5").value).toBe("new");
    expect(costs.getCell("B4").formula).toBe("B2*2");
    expect(costs.getCell("C3").value).toBeNull();
    expect(costs.getCell("A1").value).toBe("Item");
    // The cell keeps its formatting.
    expect(costs.getCell("B1").font?.bold).toBe(true);
    expect(costs.getCell("B3").formula).toBe("SUM(B2:B2)");
    expect(book.getWorksheet("Notes")!.getCell("B1").value).toBe(false);
  });

  it("drops results worked out before an edit, so no stale number is read as current", async () => {
    const edited = editXlsxCells(await workbook(), [{ cell: "B2", value: 10 }]);
    expect(xlsxText(edited).text).toContain("B3: (=SUM(B2:B2), not worked out yet)");
  });

  it("uses the first tab when none is named and refuses what it cannot do", async () => {
    const bytes = await workbook();
    expect(xlsxText(editXlsxCells(bytes, [{ cell: "a5", value: "x" }])).text).toContain("A5: x");
    expect(() => editXlsxCells(bytes, [{ sheet: "Missing", cell: "A1", value: 1 }])).toThrow(/no tab called "Missing"/i);
    expect(() => editXlsxCells(bytes, [{ cell: "1A", value: 1 }])).toThrow(XlsxError);
    expect(() => editXlsxCells(new Uint8Array([1, 2, 3]), [{ cell: "A1", value: 1 }])).toThrow(/Excel workbook/);
    expect(() => xlsxText(new Uint8Array([1, 2, 3]))).toThrow(/Excel workbook/);
  });
});
