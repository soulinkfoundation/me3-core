// Reads an .xlsx workbook as text and changes single cells in place, for the assistant.
// An .xlsx file is a zip of XML; only the cells asked for are rewritten, so the rest of the
// file (formatting, other tabs, charts) is carried over untouched.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export class XlsxError extends Error {}

export type XlsxCellEdit = {
  /** The tab's name; the first tab when left out. */
  sheet?: string | null;
  /** A cell name such as B7. */
  cell: string;
  /** What the cell should hold; null empties it. Ignored when `formula` is given. */
  value?: string | number | boolean | null;
  /** A formula, with or without its leading "=". */
  formula?: string | null;
};

type Files = Record<string, Uint8Array>;

function open(bytes: Uint8Array): Files {
  let files: Files;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new XlsxError("This file could not be read as an Excel workbook.");
  }
  if (!files["xl/workbook.xml"]) throw new XlsxError("This file could not be read as an Excel workbook.");
  return files;
}

const decode = (value: string) =>
  value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_all, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_all, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");

const encode = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    // Characters XML does not allow would make the whole file unreadable.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

const attribute = (tag: string, name: string) =>
  decode(new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? "");

/** The tabs in order, each with the path of its XML inside the zip. */
function sheetList(files: Files): Array<{ name: string; path: string }> {
  const workbook = strFromU8(files["xl/workbook.xml"]!);
  const rels = files["xl/_rels/workbook.xml.rels"] ? strFromU8(files["xl/_rels/workbook.xml.rels"]) : "";
  const targets = new Map<string, string>();
  for (const rel of rels.match(/<Relationship\b[^>]*>/g) || []) {
    targets.set(attribute(rel, "Id"), attribute(rel, "Target"));
  }
  const sheets: Array<{ name: string; path: string }> = [];
  for (const tag of workbook.match(/<(?:\w+:)?sheet\b[^>]*>/g) || []) {
    const target = targets.get(attribute(tag, "r:id") || attribute(tag, "\\w+:id")) || "";
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
    if (target && files[path]) sheets.push({ name: attribute(tag, "name"), path });
  }
  if (sheets.length === 0) throw new XlsxError("This workbook has no sheets that can be read.");
  return sheets;
}

function sharedStrings(files: Files): string[] {
  const source = files["xl/sharedStrings.xml"];
  if (!source) return [];
  const xml = strFromU8(source);
  return (xml.match(/<(?:\w+:)?si\b[^>]*>[\s\S]*?<\/(?:\w+:)?si>|<(?:\w+:)?si\b[^>]*\/>/g) || []).map((item) =>
    textRuns(item.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "")),
  );
}

const textRuns = (xml: string) =>
  (xml.match(/<(?:\w+:)?t\b[^>]*>[\s\S]*?<\/(?:\w+:)?t>/g) || [])
    .map((run) => decode(run.replace(/^<[^>]*>/, "").replace(/<\/[^>]*>$/, "")))
    .join("");

const CELL = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
const ROW = /<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g;
const inner = (xml: string, tag: string) =>
  new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`).exec(xml)?.[1];

/**
 * Every tab as text: one line a row, each filled cell as "B3: 3.5 (=SUM(B2:B2))". Stops at
 * `maxChars`.
 */
export function xlsxText(
  bytes: Uint8Array,
  maxChars = 80_000,
): { text: string; truncated: boolean; sheets: string[] } {
  const files = open(bytes);
  const strings = sharedStrings(files);
  const sheets = sheetList(files);
  const parts: string[] = [];
  let length = 0;
  let truncated = false;

  for (const sheet of sheets) {
    const lines = [`# ${sheet.name}`];
    const xml = strFromU8(files[sheet.path]!);
    for (const row of xml.matchAll(ROW)) {
      const cells: string[] = [];
      for (const cell of (row[2] || "").matchAll(CELL)) {
        const name = attribute(cell[1]!, "r");
        const type = attribute(cell[1]!, "t");
        const body = cell[2] || "";
        const raw = inner(body, "v");
        let value = "";
        if (type === "inlineStr") value = textRuns(body);
        else if (raw === undefined) value = "";
        else if (type === "s") value = strings[Number(raw)] ?? "";
        else if (type === "b") value = raw === "1" ? "TRUE" : "FALSE";
        else value = decode(raw);
        const formulaBody = inner(body, "f");
        const formula = formulaBody ? `=${decode(formulaBody)}` : "";
        if (value === "" && !formula) continue;
        if (!formula) cells.push(`${name}: ${value}`);
        else if (value !== "") cells.push(`${name}: ${value} (${formula})`);
        else cells.push(`${name}: (${formula}, not worked out yet)`);
      }
      if (cells.length) lines.push(cells.join("\t"));
      length += (cells.join("\t").length || 0) + 1;
      if (length > maxChars) break;
    }
    parts.push(lines.join("\n"));
    if (length > maxChars) break;
  }

  let text = parts.join("\n\n");
  if (text.length > maxChars) {
    text = text.slice(0, maxChars);
    truncated = true;
  }
  return { text, truncated, sheets: sheets.map((sheet) => sheet.name) };
}

function cellPosition(name: string): { row: number; column: number; name: string } {
  const match = /^([A-Za-z]{1,3})([1-9]\d{0,6})$/.exec(name.trim());
  if (!match) throw new XlsxError(`"${name}" is not a cell name. Use a name such as B7.`);
  let column = 0;
  for (const letter of match[1]!.toUpperCase()) column = column * 26 + (letter.charCodeAt(0) - 64);
  const row = Number(match[2]);
  if (column > 16384 || row > 1048576) throw new XlsxError(`${name} is outside the sheet.`);
  return { row, column, name: `${match[1]!.toUpperCase()}${row}` };
}

const columnOf = (cellName: string) => cellPosition(cellName.replace(/\$/g, "")).column;

function cellXml(name: string, style: string, edit: XlsxCellEdit): string {
  const open = `<c r="${name}"${style ? ` s="${style}"` : ""}`;
  const formula = (edit.formula || "").trim().replace(/^=/, "");
  if (formula) return `${open}><f>${encode(formula)}</f></c>`;
  const value = edit.value;
  if (value === null || value === undefined || value === "") return style ? `${open}/>` : "";
  if (typeof value === "boolean") return `${open} t="b"><v>${value ? 1 : 0}</v></c>`;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new XlsxError(`${name} was given a number a sheet cannot hold.`);
    return `${open}><v>${value}</v></c>`;
  }
  const text = String(value);
  if (text.length > 32_767) throw new XlsxError(`${name} was given more text than a cell can hold.`);
  return `${open} t="inlineStr"><is><t xml:space="preserve">${encode(text)}</t></is></c>`;
}

function setCell(xml: string, edit: XlsxCellEdit): string {
  const at = cellPosition(edit.cell);
  if (/<\w+:sheetData\b/.test(xml)) {
    throw new XlsxError("This workbook is written in a way ME3 cannot change yet. Open it in Files and save it first.");
  }

  if (/<(?:\w+:)?sheetData\b[^>]*\/>/.test(xml)) {
    xml = xml.replace(/<((?:\w+:)?sheetData)\b([^>]*)\/>/, "<$1$2></$1>");
  }
  const data = /<(?:\w+:)?sheetData\b[^>]*>/.exec(xml);
  const dataEnd = xml.search(/<\/(?:\w+:)?sheetData>/);
  if (!data || dataEnd < 0) throw new XlsxError("This sheet could not be changed.");

  // Find the row, or where it belongs among the rows that are there.
  let rowStart = -1;
  let rowEnd = -1;
  let rowOpen = "";
  let rowBody = "";
  let insertAt = dataEnd;
  const rows = new RegExp(ROW.source, "g");
  rows.lastIndex = data.index + data[0].length;
  for (let match = rows.exec(xml); match && match.index < dataEnd; match = rows.exec(xml)) {
    const number = Number(attribute(match[1]!, "r"));
    if (number === at.row) {
      rowStart = match.index;
      rowEnd = match.index + match[0].length;
      rowOpen = match[1]!;
      rowBody = match[2] || "";
      break;
    }
    if (number > at.row) {
      insertAt = match.index;
      break;
    }
  }

  if (rowStart < 0) {
    const cell = cellXml(at.name, "", edit);
    if (!cell) return xml;
    return `${xml.slice(0, insertAt)}<row r="${at.row}">${cell}</row>${xml.slice(insertAt)}`;
  }

  let replaced = false;
  let before = -1;
  let body = rowBody;
  const cells = new RegExp(CELL.source, "g");
  for (let match = cells.exec(rowBody); match; match = cells.exec(rowBody)) {
    const name = attribute(match[1]!, "r");
    if (name === at.name) {
      const next = cellXml(at.name, attribute(match[1]!, "s"), edit);
      body = rowBody.slice(0, match.index) + next + rowBody.slice(match.index + match[0].length);
      replaced = true;
      break;
    }
    if (name && columnOf(name) > at.column) {
      before = match.index;
      break;
    }
  }
  if (!replaced) {
    const cell = cellXml(at.name, "", edit);
    body = before < 0 ? rowBody + cell : rowBody.slice(0, before) + cell + rowBody.slice(before);
  }
  // "spans" only hints at which columns the row fills, and may now be wrong.
  const openTag = rowOpen.replace(/\s+spans="[^"]*"/, "");
  return `${xml.slice(0, rowStart)}<row${openTag}>${body}</row>${xml.slice(rowEnd)}`;
}

/** Results worked out before the edit may be wrong now, so they are dropped until recalculated. */
function dropFormulaResults(xml: string): string {
  return xml.replace(new RegExp(CELL.source, "g"), (cell, attributes: string, body?: string) => {
    if (!body || !/<(?:\w+:)?f\b/.test(body)) return cell;
    const kept = body.replace(/<(?:\w+:)?v\b[^>]*>[\s\S]*?<\/(?:\w+:)?v>|<(?:\w+:)?v\b[^>]*\/>/g, "");
    return `<c${attributes.replace(/\s+t="[^"]*"/, "")}>${kept}</c>`;
  });
}

/** The workbook with these cells changed. Formulas are recalculated when it is next opened. */
export function editXlsxCells(bytes: Uint8Array, edits: XlsxCellEdit[]): Uint8Array {
  const files = open(bytes);
  const sheets = sheetList(files);
  const changed = new Map<string, string>();

  for (const edit of edits) {
    const wanted = (edit.sheet || "").trim();
    const sheet = wanted
      ? sheets.find((candidate) => candidate.name.toLowerCase() === wanted.toLowerCase())
      : sheets[0];
    if (!sheet) {
      throw new XlsxError(
        `This workbook has no tab called "${wanted}". Its tabs are: ${sheets.map((each) => each.name).join(", ")}.`,
      );
    }
    const xml = changed.get(sheet.path) ?? strFromU8(files[sheet.path]!);
    changed.set(sheet.path, setCell(xml, edit));
  }

  for (const sheet of sheets) {
    const xml = changed.get(sheet.path) ?? strFromU8(files[sheet.path]!);
    files[sheet.path] = strToU8(dropFormulaResults(xml));
  }

  // The calculation chain lists formula cells in order; without it Excel builds a new one.
  if (files["xl/calcChain.xml"]) {
    delete files["xl/calcChain.xml"];
    const types = files["[Content_Types].xml"];
    if (types) {
      files["[Content_Types].xml"] = strToU8(
        strFromU8(types).replace(/<Override\b[^>]*PartName="\/xl\/calcChain\.xml"[^>]*\/>/, ""),
      );
    }
    const rels = files["xl/_rels/workbook.xml.rels"];
    if (rels) {
      files["xl/_rels/workbook.xml.rels"] = strToU8(
        strFromU8(rels).replace(/<Relationship\b[^>]*Target="calcChain\.xml"[^>]*\/>/, ""),
      );
    }
  }

  // Ask whatever opens the file next to work every formula out again.
  let workbook = strFromU8(files["xl/workbook.xml"]!);
  if (/<(?:\w+:)?calcPr\b[^>]*\/>/.test(workbook)) {
    workbook = workbook.replace(/<((?:\w+:)?calcPr)\b([^>]*)\/>/, (_all, tag: string, attributes: string) => {
      return `<${tag}${attributes.replace(/\s+fullCalcOnLoad="[^"]*"/, "")} fullCalcOnLoad="1"/>`;
    });
  } else {
    const after = /<(?:\w+:)?(?:oleSize|customWorkbookViews|pivotCaches|smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)\b|<\/(?:\w+:)?workbook>/.exec(
      workbook,
    );
    if (after) {
      workbook = `${workbook.slice(0, after.index)}<calcPr fullCalcOnLoad="1"/>${workbook.slice(after.index)}`;
    }
  }
  files["xl/workbook.xml"] = strToU8(workbook);

  return zipSync(files, { level: 6 });
}
