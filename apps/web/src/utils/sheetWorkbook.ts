// A sheet in Files is an ordinary .xlsx (or CSV) file. These helpers move it between that
// file and the workbook data the sheet editor works on. Values, formulas, tabs, merged cells, column widths and basic cell
// formatting are kept; charts, pictures, comments and conditional formatting are not.

import { parseCsv, serializeCsv } from "./csv";

export const XLSX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type SheetStyle = {
  bl?: 0 | 1;
  it?: 0 | 1;
  ul?: { s: 0 | 1 };
  st?: { s: 0 | 1 };
  cl?: { rgb: string };
  bg?: { rgb: string };
  /** 1 left, 2 centre, 3 right. */
  ht?: number;
  n?: { pattern: string };
  fs?: number;
  [key: string]: unknown;
};

export type SheetCell = {
  v?: string | number | boolean | null;
  /** A formula, with its leading "=". */
  f?: string | null;
  /** Shared formula id: a filled-down cell points at the cell that holds the formula. */
  si?: string | null;
  s?: SheetStyle | string | null;
  [key: string]: unknown;
};

export type SheetRange = { startRow: number; endRow: number; startColumn: number; endColumn: number };

export type SheetData = {
  id: string;
  name: string;
  rowCount: number;
  columnCount: number;
  cellData: Record<number, Record<number, SheetCell>>;
  mergeData: SheetRange[];
  columnData: Record<number, { w?: number; [key: string]: unknown }>;
  [key: string]: unknown;
};

export type SheetBook = {
  id: string;
  name: string;
  appVersion: string;
  locale: string;
  styles: Record<string, SheetStyle | null>;
  sheetOrder: string[];
  sheets: Record<string, SheetData>;
  [key: string]: unknown;
};

/**
 * Whether something the sheet engine did changed the workbook. It also reports moving the
 * selection, its own cell editor and each recalculation, none of which need saving.
 */
export function isSheetChange(event: { type: number; id: string }): boolean {
  return event.type === 2 && event.id.startsWith("sheet.mutation.");
}

const MIN_ROWS = 200;
const MIN_COLUMNS = 26;

function emptySheet(id: string, name: string): SheetData {
  return { id, name, rowCount: MIN_ROWS, columnCount: MIN_COLUMNS, cellData: {}, mergeData: [], columnData: {} };
}

export function emptySheetBook(name: string): SheetBook {
  return {
    id: `book-${Math.random().toString(36).slice(2, 10)}`,
    name,
    appVersion: "1",
    locale: "enUS",
    styles: {},
    sheetOrder: ["sheet-1"],
    sheets: { "sheet-1": emptySheet("sheet-1", "Sheet1") },
  };
}

/** A1, B7, AA12: the usual name of a cell. */
export function cellName(row: number, column: number): string {
  let letters = "";
  for (let value = column + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    letters = String.fromCharCode(65 + ((value - 1) % 26)) + letters;
  }
  return `${letters}${row + 1}`;
}

function columnIndex(letters: string): number {
  let value = 0;
  for (const letter of letters.toUpperCase()) value = value * 26 + (letter.charCodeAt(0) - 64);
  return value - 1;
}

/** A cell name as zero-based row and column, or null when it is not one. */
export function parseCellName(name: string): { row: number; column: number } | null {
  const match = /^\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})$/.exec(name.trim());
  return match ? { row: Number(match[2]) - 1, column: columnIndex(match[1]!) } : null;
}

/**
 * A formula as it reads after being filled from one cell to another: references move with
 * it unless they are pinned with "$". Text in quotes and quoted sheet names are left alone.
 */
export function shiftFormula(formula: string, rows: number, columns: number): string {
  if (!rows && !columns) return formula;
  return formula.replace(
    /"(?:[^"]|"")*"|'(?:[^']|'')*'|(?<![A-Za-z0-9_.$])(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d{0,6})(?![A-Za-z0-9_(])/g,
    (whole, pinColumn?: string, letters?: string, pinRow?: string, digits?: string) => {
      if (letters === undefined || digits === undefined) return whole;
      const column = pinColumn ? columnIndex(letters) : columnIndex(letters) + columns;
      const row = pinRow ? Number(digits) - 1 : Number(digits) - 1 + rows;
      if (column < 0 || row < 0) return "#REF!";
      const name = cellName(row, column);
      const split = /^([A-Z]+)(\d+)$/.exec(name)!;
      return `${pinColumn || ""}${split[1]}${pinRow || ""}${split[2]}`;
    },
  );
}

function resolveStyle(data: SheetBook, style: SheetCell["s"]): SheetStyle | null {
  if (!style) return null;
  return typeof style === "string" ? data.styles[style] || null : style;
}

/** Each cell's own formula, with filled-down formulas written out in full. */
function sheetFormulas(sheet: SheetData): Map<string, string> {
  const origins = new Map<string, { row: number; column: number; formula: string }>();
  const formulas = new Map<string, string>();
  const each = (visit: (row: number, column: number, cell: SheetCell) => void) => {
    for (const [row, columns] of Object.entries(sheet.cellData || {})) {
      for (const [column, cell] of Object.entries(columns || {})) {
        if (cell) visit(Number(row), Number(column), cell);
      }
    }
  };
  each((row, column, cell) => {
    if (typeof cell.f !== "string" || !cell.f.startsWith("=")) return;
    formulas.set(`${row}:${column}`, cell.f);
    if (cell.si) origins.set(cell.si, { row, column, formula: cell.f });
  });
  each((row, column, cell) => {
    if (cell.f || !cell.si) return;
    const origin = origins.get(cell.si);
    if (origin) {
      formulas.set(`${row}:${column}`, shiftFormula(origin.formula, row - origin.row, column - origin.column));
    }
  });
  return formulas;
}

const toArgb = (rgb: string) => {
  const hex = rgb.replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(hex) ? `FF${hex.toUpperCase()}` : null;
};
const fromArgb = (argb: unknown) =>
  typeof argb === "string" && /^[0-9a-fA-F]{8}$/.test(argb) ? `#${argb.slice(2).toLowerCase()}` : null;

const ALIGN = ["", "left", "center", "right"] as const;
// Column widths are characters in the file and pixels in the editor.
const widthToPixels = (width: number) => Math.round(width * 7 + 5);
const pixelsToWidth = (pixels: number) => Math.max(1, (pixels - 5) / 7);
const DAY_MS = 86_400_000;
const dateToSerial = (date: Date) => date.getTime() / DAY_MS + 25569;

/** The workbook as an .xlsx file. */
export async function sheetBookToXlsx(data: SheetBook): Promise<ArrayBuffer> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const taken = new Set<string>();

  for (const id of data.sheetOrder) {
    const sheet = data.sheets[id];
    if (!sheet) continue;
    // Excel allows 31 characters and none of \ / ? * [ ] : in a tab's name.
    let name = (sheet.name || "Sheet").replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || "Sheet";
    for (let copy = 2; taken.has(name.toLowerCase()); copy += 1) name = `${name.slice(0, 27)} ${copy}`;
    taken.add(name.toLowerCase());
    const out = workbook.addWorksheet(name);
    const formulas = sheetFormulas(sheet);

    for (const [rowKey, columns] of Object.entries(sheet.cellData || {})) {
      for (const [columnKey, cell] of Object.entries(columns || {})) {
        if (!cell) continue;
        const row = Number(rowKey);
        const column = Number(columnKey);
        const target = out.getCell(row + 1, column + 1);
        const formula = formulas.get(`${row}:${column}`);
        const value = cell.v ?? null;
        if (formula) {
          target.value = { formula: formula.slice(1), result: value ?? undefined } as never;
        } else if (value !== null && value !== "") {
          target.value = value;
        }

        const style = resolveStyle(data, cell.s);
        if (!style) continue;
        const font: Record<string, unknown> = {};
        if (style.bl) font.bold = true;
        if (style.it) font.italic = true;
        if (style.ul?.s) font.underline = true;
        if (style.st?.s) font.strike = true;
        if (typeof style.fs === "number") font.size = style.fs;
        const color = style.cl?.rgb ? toArgb(style.cl.rgb) : null;
        if (color) font.color = { argb: color };
        if (Object.keys(font).length) target.font = font;
        const fill = style.bg?.rgb ? toArgb(style.bg.rgb) : null;
        if (fill) target.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
        const align = ALIGN[style.ht || 0];
        if (align) target.alignment = { horizontal: align };
        if (style.n?.pattern && style.n.pattern !== "General") target.numFmt = style.n.pattern;
      }
    }

    for (const range of sheet.mergeData || []) {
      out.mergeCells(range.startRow + 1, range.startColumn + 1, range.endRow + 1, range.endColumn + 1);
    }
    for (const [column, info] of Object.entries(sheet.columnData || {})) {
      if (typeof info?.w === "number") out.getColumn(Number(column) + 1).width = pixelsToWidth(info.w);
    }
  }
  if (workbook.worksheets.length === 0) workbook.addWorksheet("Sheet1");
  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
}

/** An .xlsx file as the workbook the sheet editor opens. */
export async function xlsxToSheetBook(buffer: ArrayBuffer, name = "Workbook"): Promise<SheetBook> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new Error("This file could not be read as an Excel workbook.");
  }

  const data = emptySheetBook(name);
  data.sheetOrder = [];
  data.sheets = {};

  workbook.eachSheet((source) => {
    const id = `sheet-${data.sheetOrder.length + 1}`;
    const sheet = emptySheet(id, source.name);
    let lastRow = 0;
    let lastColumn = 0;

    source.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      row.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
        // The cells a merge covers repeat the first cell; only that one holds the value.
        if (cell.isMerged && cell.master !== cell) return;
        const out: SheetCell = {};
        const plain = (value: unknown): SheetCell["v"] => {
          if (value === null || value === undefined) return null;
          if (value instanceof Date) return dateToSerial(value);
          if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
          if (typeof value === "object") {
            const object = value as { richText?: Array<{ text?: string }>; text?: unknown; error?: string; result?: unknown };
            if (Array.isArray(object.richText)) return object.richText.map((part) => part.text || "").join("");
            if (object.error) return object.error;
            if (object.text !== undefined) return plain(object.text);
            if (object.result !== undefined) return plain(object.result);
          }
          return String(value);
        };

        const formula = cell.formula;
        if (formula) {
          out.f = `=${formula}`;
          out.v = plain(cell.result);
        } else {
          out.v = plain(cell.value);
        }

        const style: SheetStyle = {};
        const font = cell.font;
        if (font?.bold) style.bl = 1;
        if (font?.italic) style.it = 1;
        if (font?.underline) style.ul = { s: 1 };
        if (font?.strike) style.st = { s: 1 };
        const color = fromArgb(font?.color?.argb);
        if (color) style.cl = { rgb: color };
        const fill = cell.fill as { type?: string; pattern?: string; fgColor?: { argb?: string } } | undefined;
        const background = fill?.type === "pattern" && fill.pattern === "solid" ? fromArgb(fill.fgColor?.argb) : null;
        if (background) style.bg = { rgb: background };
        const align = ALIGN.indexOf((cell.alignment?.horizontal || "") as (typeof ALIGN)[number]);
        if (align > 0) style.ht = align;
        if (cell.numFmt && cell.numFmt !== "General") style.n = { pattern: cell.numFmt };
        if (Object.keys(style).length) out.s = style;

        if (out.v === null && !out.f && !out.s) return;
        (sheet.cellData[rowNumber - 1] ||= {})[columnNumber - 1] = out;
        lastRow = Math.max(lastRow, rowNumber);
        lastColumn = Math.max(lastColumn, columnNumber);
      });
    });

    const merges = ((source.model as { merges?: string[] }).merges || []) as string[];
    for (const merge of merges) {
      const [from, to] = merge.split(":");
      const start = parseCellName(from || "");
      const end = parseCellName(to || from || "");
      if (!start || !end) continue;
      sheet.mergeData.push({ startRow: start.row, endRow: end.row, startColumn: start.column, endColumn: end.column });
      lastRow = Math.max(lastRow, end.row + 1);
      lastColumn = Math.max(lastColumn, end.column + 1);
    }
    (source.columns || []).forEach((column, index) => {
      if (typeof column?.width === "number") sheet.columnData[index] = { w: widthToPixels(column.width) };
    });

    sheet.rowCount = Math.max(MIN_ROWS, lastRow + 50);
    sheet.columnCount = Math.max(MIN_COLUMNS, lastColumn + 5);
    data.sheetOrder.push(id);
    data.sheets[id] = sheet;
  });

  if (data.sheetOrder.length === 0) {
    data.sheetOrder = ["sheet-1"];
    data.sheets = { "sheet-1": emptySheet("sheet-1", "Sheet1") };
  }
  return data;
}

// "12" and "-3.5" are numbers; "007", "1e5" and long digit strings stay as the text they are.
const PLAIN_NUMBER = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/;

/** A CSV or TSV file as a workbook with one sheet. */
export function csvToSheetBook(text: string, delimiter: string, name: string): SheetBook {
  const data = emptySheetBook(name);
  const sheet = data.sheets[data.sheetOrder[0]!]!;
  sheet.name = name.replace(/\.[^.]+$/, "").slice(0, 31) || "Sheet1";
  let columns = 0;
  const rows = parseCsv(text, delimiter);
  rows.forEach((row, rowIndex) => {
    row.forEach((value, columnIndex) => {
      if (value === "") return;
      (sheet.cellData[rowIndex] ||= {})[columnIndex] = { v: PLAIN_NUMBER.test(value) ? Number(value) : value };
    });
    columns = Math.max(columns, row.length);
  });
  sheet.rowCount = Math.max(MIN_ROWS, rows.length + 50);
  sheet.columnCount = Math.max(MIN_COLUMNS, columns + 5);
  return data;
}

function displayValue(value: SheetCell["v"]): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return String(value);
}

/** The filled part of a sheet as rows of text, each as wide as its last filled cell. */
function sheetRows(sheet: SheetData): string[][] {
  const rowKeys = Object.keys(sheet.cellData || {}).map(Number);
  const rows: string[][] = [];
  for (let row = 0; row <= Math.max(-1, ...rowKeys); row += 1) {
    const cells = sheet.cellData[row] || {};
    const filled = Object.entries(cells)
      .filter(([, cell]) => displayValue(cell?.v) !== "")
      .map(([column]) => Number(column));
    const line: string[] = [];
    for (let column = 0; column <= Math.max(-1, ...filled); column += 1) {
      line.push(displayValue(cells[column]?.v));
    }
    rows.push(line);
  }
  while (rows.length && rows[rows.length - 1]!.length === 0) rows.pop();
  return rows;
}

/** The first sheet as CSV: what each cell shows, so a formula is written as its result. */
export function sheetBookToCsv(data: SheetBook, delimiter: string): string {
  const sheet = data.sheets[data.sheetOrder[0] || ""];
  if (!sheet) return "";
  const rows = sheetRows(sheet);
  const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
  // Only rows shorter than the widest are padded, so a file opened and saved comes back the same.
  return serializeCsv(
    rows.map((row) => (row.length ? row : Array.from({ length: Math.min(1, width) }, () => ""))),
    delimiter,
  );
}
