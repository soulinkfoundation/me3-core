// Reads Word (.docx) and Excel (.xlsx) files in the browser for Files previews.
// Both formats are zip archives of XML, so the zip library the app already ships is enough.

type Zip = { file(path: string): { async(type: "string"): Promise<string> } | null };

async function openZip(buffer: ArrayBuffer, kind: string): Promise<Zip> {
  try {
    const { default: JSZip } = await import("jszip");
    return (await JSZip.loadAsync(buffer)) as unknown as Zip;
  } catch {
    throw new Error(`This file could not be read as ${kind}.`);
  }
}

async function readXml(zip: Zip, path: string): Promise<Document | null> {
  const entry = zip.file(path);
  if (!entry) return null;
  const parsed = new DOMParser().parseFromString(await entry.async("string"), "application/xml");
  return parsed.getElementsByTagName("parsererror").length ? null : parsed;
}

const kids = (node: Element, name?: string) =>
  Array.from(node.children).filter((child) => !name || child.localName === name);
const kid = (node: Element | undefined | null, name: string) =>
  (node && kids(node, name)[0]) || null;
/** Every descendant with this local name, in document order, whatever its namespace prefix. */
function all(node: Element | Document, name: string): Element[] {
  const found: Element[] = [];
  const walk = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      if (child.localName === name) found.push(child);
      walk(child);
    }
  };
  const root = "documentElement" in node ? node.documentElement : node;
  if (root) {
    if ("documentElement" in node && root.localName === name) found.push(root);
    walk(root);
  }
  return found;
}
/** An attribute by local name, whatever its namespace prefix (w:val, r:id, plain Id). */
const attr = (node: Element | null, name: string) => {
  if (!node) return "";
  for (const attribute of Array.from(node.attributes)) {
    if (attribute.name.split(":").pop() === name) return attribute.value;
  }
  return "";
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function relationships(zip: Zip, path: string): Promise<Map<string, string>> {
  const xml = await readXml(zip, path);
  const map = new Map<string, string>();
  for (const rel of xml ? all(xml, "Relationship") : []) map.set(attr(rel, "Id"), attr(rel, "Target"));
  return map;
}

/**
 * A Word document as simple HTML: headings, paragraphs, bold/italic/underline, lists,
 * tables and web links. Text is escaped and only http, https and mailto links are kept,
 * so the result carries nothing from the file that can run. Pictures are left out.
 */
export async function docxToHtml(buffer: ArrayBuffer): Promise<string> {
  const kind = "a Word document";
  const zip = await openZip(buffer, kind);
  const document = await readXml(zip, "word/document.xml");
  const body = document && all(document, "body")[0];
  if (!body) throw new Error(`This file could not be read as ${kind}.`);

  const links = await relationships(zip, "word/_rels/document.xml.rels");
  const numbering = await readXml(zip, "word/numbering.xml");
  const listKinds = new Map<string, "ul" | "ol">();
  if (numbering) {
    const formats = new Map<string, string>();
    for (const abstract of all(numbering, "abstractNum")) {
      formats.set(attr(abstract, "abstractNumId"), attr(kid(kid(abstract, "lvl"), "numFmt"), "val"));
    }
    for (const num of all(numbering, "num")) {
      const format = formats.get(attr(kid(num, "abstractNumId"), "val")) || "bullet";
      listKinds.set(attr(num, "numId"), format === "bullet" || format === "none" ? "ul" : "ol");
    }
  }

  const on = (props: Element | null, name: string) => {
    const flag = kid(props, name);
    if (!flag) return false;
    const value = attr(flag, "val");
    return value !== "0" && value !== "false" && value !== "none";
  };

  function run(node: Element): string {
    let html = "";
    for (const child of kids(node)) {
      if (child.localName === "t") html += escapeHtml(child.textContent || "");
      else if (child.localName === "tab") html += "\t";
      else if (child.localName === "br" || child.localName === "cr") html += "<br>";
    }
    if (!html) return "";
    const props = kid(node, "rPr");
    if (on(props, "u")) html = `<u>${html}</u>`;
    if (on(props, "i")) html = `<em>${html}</em>`;
    if (on(props, "b")) html = `<strong>${html}</strong>`;
    return html;
  }

  function inline(node: Element): string {
    let html = "";
    for (const child of kids(node)) {
      if (child.localName === "r") html += run(child);
      else if (child.localName === "hyperlink") {
        const inner = inline(child);
        const target = links.get(attr(child, "id")) || "";
        html += /^(https?:|mailto:)/i.test(target)
          ? `<a href="${escapeHtml(target).replace(/"/g, "&quot;")}" rel="noopener noreferrer" target="_blank">${inner}</a>`
          : inner;
      } else if (["ins", "smartTag", "sdt", "sdtContent", "fldSimple"].includes(child.localName)) {
        html += inline(child);
      }
    }
    return html;
  }

  function blocks(container: Element): string {
    let html = "";
    let openList: { tag: "ul" | "ol"; id: string } | null = null;
    const closeList = () => {
      if (openList) html += `</${openList.tag}>`;
      openList = null;
    };
    for (const child of kids(container)) {
      if (child.localName === "sdt") {
        closeList();
        const content = kid(child, "sdtContent");
        if (content) html += blocks(content);
      } else if (child.localName === "tbl") {
        closeList();
        const rows = kids(child, "tr")
          .map((row) => `<tr>${kids(row, "tc").map((cell) => `<td>${blocks(cell)}</td>`).join("")}</tr>`)
          .join("");
        html += `<table><tbody>${rows}</tbody></table>`;
      } else if (child.localName === "p") {
        const text = inline(child);
        if (!text) continue;
        const props = kid(child, "pPr");
        const numId = attr(kid(kid(props, "numPr"), "numId"), "val");
        if (numId && numId !== "0") {
          const tag = listKinds.get(numId) || "ul";
          if (!openList || openList.id !== numId) {
            closeList();
            openList = { tag, id: numId };
            html += `<${tag}>`;
          }
          html += `<li>${text}</li>`;
          continue;
        }
        closeList();
        const style = attr(kid(props, "pStyle"), "val");
        const heading = /^heading\s*([1-6])$/i.exec(style);
        const tag = /^title$/i.test(style) ? "h1" : heading ? `h${heading[1]}` : "p";
        html += `<${tag}>${text}</${tag}>`;
      }
    }
    closeList();
    return html;
  }

  return blocks(body);
}

export type XlsxSheet = { name: string; rows: string[][]; truncated: boolean };

const BUILT_IN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

function columnIndex(reference: string): number {
  let index = 0;
  for (const char of reference.toUpperCase()) {
    const code = char.charCodeAt(0);
    if (code < 65 || code > 90) break;
    index = index * 26 + (code - 64);
  }
  return index - 1;
}

function formatSerialDate(serial: number): string {
  const date = new Date(Math.round((serial - 25569) * 86_400_000));
  if (Number.isNaN(date.getTime())) return String(serial);
  const iso = date.toISOString();
  const time = iso.slice(11, 16);
  if (serial < 1) return time;
  return Number.isInteger(serial) ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${time}`;
}

/** Every sheet of an Excel workbook as rows of text, in workbook order. Formulas show their last saved value. */
export async function readXlsxSheets(
  buffer: ArrayBuffer,
  options: { maxRows?: number; maxColumns?: number } = {},
): Promise<XlsxSheet[]> {
  const kind = "an Excel workbook";
  const maxRows = options.maxRows ?? 2000;
  const maxColumns = options.maxColumns ?? 100;
  const zip = await openZip(buffer, kind);
  const workbook = await readXml(zip, "xl/workbook.xml");
  if (!workbook) throw new Error(`This file could not be read as ${kind}.`);
  const targets = await relationships(zip, "xl/_rels/workbook.xml.rels");

  const shared: string[] = [];
  const sharedXml = await readXml(zip, "xl/sharedStrings.xml");
  for (const item of sharedXml ? all(sharedXml, "si") : []) {
    // Phonetic guides (rPh) repeat the text; leave them out.
    shared.push(
      all(item, "t")
        .filter((text) => text.parentElement?.localName !== "rPh")
        .map((text) => text.textContent || "")
        .join(""),
    );
  }

  const dateStyles = new Set<number>();
  const styles = await readXml(zip, "xl/styles.xml");
  if (styles) {
    const custom = new Map<number, string>();
    for (const format of all(styles, "numFmt")) custom.set(Number(attr(format, "numFmtId")), attr(format, "formatCode"));
    const cellFormats = kid(styles.documentElement, "cellXfs");
    kids(cellFormats as Element, "xf").forEach((format, index) => {
      const id = Number(attr(format, "numFmtId"));
      const code = (custom.get(id) || "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
      if (BUILT_IN_DATE_FORMATS.has(id) || /[dmyhs]/i.test(code)) dateStyles.add(index);
    });
  }

  const sheets: XlsxSheet[] = [];
  for (const sheet of all(workbook, "sheet")) {
    const target = targets.get(attr(sheet, "id")) || "";
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
    const xml = target ? await readXml(zip, path) : null;
    const rows: string[][] = [];
    let truncated = false;
    let nextRow = 0;
    for (const row of xml ? all(xml, "row") : []) {
      const rowIndex = Number(attr(row, "r")) > 0 ? Number(attr(row, "r")) - 1 : nextRow;
      nextRow = rowIndex + 1;
      if (rowIndex >= maxRows) {
        truncated = true;
        break;
      }
      while (rows.length <= rowIndex) rows.push([]);
      const cells = rows[rowIndex]!;
      let nextColumn = 0;
      for (const cell of kids(row, "c")) {
        const reference = attr(cell, "r");
        const column = reference ? columnIndex(reference) : nextColumn;
        nextColumn = column + 1;
        if (column < 0 || column >= maxColumns) {
          truncated ||= column >= maxColumns;
          continue;
        }
        const type = attr(cell, "t");
        const raw = kid(cell, "v")?.textContent ?? "";
        let value = raw;
        if (type === "s") value = shared[Number(raw)] ?? "";
        else if (type === "inlineStr") value = all(cell, "t").map((text) => text.textContent || "").join("");
        else if (type === "b") value = raw === "1" ? "TRUE" : "FALSE";
        else if (!type || type === "n") {
          const number = Number(raw);
          if (raw !== "" && Number.isFinite(number) && dateStyles.has(Number(attr(cell, "s") || -1))) {
            value = formatSerialDate(number);
          }
        }
        while (cells.length < column) cells.push("");
        cells[column] = value;
      }
    }
    sheets.push({ name: attr(sheet, "name") || `Sheet ${sheets.length + 1}`, rows, truncated });
  }
  if (sheets.length === 0) throw new Error(`This file could not be read as ${kind}.`);
  return sheets;
}
