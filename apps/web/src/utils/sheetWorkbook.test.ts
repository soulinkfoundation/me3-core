import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  csvToSheetBook,
  emptySheetBook,
  isSheetChange,
  sheetBookToCsv,
  sheetBookToXlsx,
  shiftFormula,
  xlsxToSheetBook,
  type SheetBook,
} from "./sheetWorkbook";

function book(): SheetBook {
  const data = emptySheetBook("Budget");
  const first = data.sheets[data.sheetOrder[0]!]!;
  first.name = "Costs";
  first.cellData = {
    0: { 0: { v: "Item", s: { bl: 1 } }, 1: { v: "Cost", s: { bl: 1, ht: 3 } } },
    1: { 0: { v: "Tea" }, 1: { v: 3.5, s: { n: { pattern: "0.00" } } } },
    2: { 0: { v: "Cake" }, 1: { v: 4 } },
    3: { 0: { v: "Total" }, 1: { v: 7.5, f: "=SUM(B2:B3)" } },
    4: { 0: { v: true }, 1: { v: "007" } },
  };
  first.mergeData = [{ startRow: 5, endRow: 5, startColumn: 0, endColumn: 1 }];
  first.columnData = { 0: { w: 160 } };
  data.sheetOrder.push("s2");
  data.sheets.s2 = {
    id: "s2",
    name: "Notes",
    rowCount: 100,
    columnCount: 26,
    cellData: { 0: { 0: { v: "Costs total" }, 1: { v: 7.5, f: "=Costs!B4" } } },
    mergeData: [],
    columnData: {},
  };
  return data;
}

const cells = (data: SheetBook, index: number) => data.sheets[data.sheetOrder[index]!]!.cellData;

describe("spreadsheet files", () => {
  it("keeps tabs, values, formulas and formatting through an .xlsx file", async () => {
    const back = await xlsxToSheetBook(await sheetBookToXlsx(book()));

    expect(back.sheetOrder.map((id) => back.sheets[id]!.name)).toEqual(["Costs", "Notes"]);
    const costs = cells(back, 0);
    expect(costs[0]![0]).toMatchObject({ v: "Item", s: { bl: 1 } });
    expect(costs[0]![1]).toMatchObject({ v: "Cost", s: { bl: 1, ht: 3 } });
    expect(costs[1]![1]).toMatchObject({ v: 3.5, s: { n: { pattern: "0.00" } } });
    expect(costs[3]![1]).toMatchObject({ v: 7.5, f: "=SUM(B2:B3)" });
    expect(costs[4]![0]!.v).toBe(true);
    // Text that looks like a number stays text.
    expect(costs[4]![1]!.v).toBe("007");
    expect(cells(back, 1)[0]![1]).toMatchObject({ f: "=Costs!B4" });

    const sheet = back.sheets[back.sheetOrder[0]!]!;
    expect(sheet.mergeData).toEqual([{ startRow: 5, endRow: 5, startColumn: 0, endColumn: 1 }]);
    expect(Math.round(sheet.columnData[0]!.w!)).toBe(160);
  });

  it("reads dates, shared formulas, rich text and links from a file made elsewhere", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Data");
    sheet.getCell("A1").value = new Date(Date.UTC(2026, 0, 2));
    sheet.getCell("A1").numFmt = "yyyy-mm-dd";
    sheet.getCell("B1").value = { formula: "A1+1", result: 5, shareType: "shared", ref: "B1:B2" } as ExcelJS.CellValue;
    sheet.getCell("B2").value = { sharedFormula: "B1", result: 6 } as ExcelJS.CellValue;
    sheet.getCell("C1").value = { richText: [{ text: "rich " }, { text: "text", font: { bold: true } }] };
    sheet.getCell("D1").value = { text: "site", hyperlink: "https://example.com" };
    const data = await xlsxToSheetBook((await workbook.xlsx.writeBuffer()) as ArrayBuffer);

    const row = cells(data, 0)[0]!;
    // 2 January 2026 as a spreadsheet day number, shown with its date format.
    expect(row[0]).toMatchObject({ v: 46024, s: { n: { pattern: "yyyy-mm-dd" } } });
    expect(row[1]).toMatchObject({ v: 5, f: "=A1+1" });
    expect(cells(data, 0)[1]![1]).toMatchObject({ v: 6, f: "=A2+1" });
    expect(row[2]!.v).toBe("rich text");
    expect(row[3]!.v).toBe("site");
  });

  it("opens CSV as one sheet and writes values back, formulas as their results", () => {
    const data = csvToSheetBook('name,qty\n"Tea, green",2\nCode,007\n', ",", "people.csv");
    const sheet = cells(data, 0);
    expect(sheet[1]![0]!.v).toBe("Tea, green");
    expect(sheet[1]![1]!.v).toBe(2);
    expect(sheet[2]![1]!.v).toBe("007");

    sheet[3] = { 0: { v: "Total" }, 1: { v: 2, f: "=SUM(B2:B2)" } };
    expect(sheetBookToCsv(data, ",")).toBe('name,qty\n"Tea, green",2\nCode,007\nTotal,2\n');
  });

  it("moves a filled formula's references, except pinned ones, quoted text and sheet names", () => {
    expect(shiftFormula('=A1+$B$2+C$3+$D4&"A1"&\'Q1 2026\'!A1+SUM(A1:B2)+LOG10(A1)', 2, 1)).toBe(
      '=B3+$B$2+D$3+$D6&"A1"&\'Q1 2026\'!B3+SUM(B3:C4)+LOG10(B3)',
    );
  });

  it("writes out formulas the editor stored once for a filled range", async () => {
    const data = emptySheetBook("Fill");
    data.styles = { bold: { bl: 1 } };
    data.sheets[data.sheetOrder[0]!]!.cellData = {
      0: { 0: { v: 1 }, 1: { v: 2, f: "=A1*2", si: "f1", s: "bold" } },
      1: { 0: { v: 5 }, 1: { v: 10, si: "f1" } },
    };
    const back = cells(await xlsxToSheetBook(await sheetBookToXlsx(data)), 0);
    expect(back[0]![1]).toMatchObject({ v: 2, f: "=A1*2", s: { bl: 1 } });
    expect(back[1]![1]).toMatchObject({ v: 10, f: "=A2*2" });
  });

  it("counts only edits to the workbook as changes, not what the engine does on its own", () => {
    expect(isSheetChange({ type: 2, id: "sheet.mutation.set-range-values" })).toBe(true);
    expect(isSheetChange({ type: 2, id: "sheet.mutation.insert-sheet" })).toBe(true);
    // Opening a file starts a calculation and sets up the cell editor.
    expect(isSheetChange({ type: 2, id: "formula.mutation.set-formula-calculation-start" })).toBe(false);
    expect(isSheetChange({ type: 2, id: "doc.mutation.rich-text-editing" })).toBe(false);
    expect(isSheetChange({ type: 1, id: "sheet.operation.set-selections" })).toBe(false);
    expect(isSheetChange({ type: 0, id: "sheet.command.set-range-values" })).toBe(false);
  });
});
