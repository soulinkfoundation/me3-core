import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { docxToHtml, readXlsxSheets } from "./officeDocuments";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

async function docx(body: string, rels = "", numbering = ""): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file("word/document.xml", `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`);
  if (rels) {
    zip.file(
      "word/_rels/document.xml.rels",
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`,
    );
  }
  if (numbering) zip.file("word/numbering.xml", `<?xml version="1.0"?><w:numbering ${W}>${numbering}</w:numbering>`);
  return zip.generateAsync({ type: "arraybuffer" });
}

const p = (text: string, props = "", runProps = "") =>
  `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}<w:r>${runProps ? `<w:rPr>${runProps}</w:rPr>` : ""}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

describe("docxToHtml", () => {
  it("turns headings, emphasis and paragraphs into plain HTML", async () => {
    const html = await docxToHtml(
      await docx(
        p("Plan", '<w:pStyle w:val="Title"/>') +
          p("Goals", '<w:pStyle w:val="Heading2"/>') +
          `<w:p><w:r><w:t xml:space="preserve">Ship </w:t></w:r><w:r><w:rPr><w:b/><w:i/></w:rPr><w:t>soon</w:t></w:r><w:r><w:rPr><w:b w:val="0"/></w:rPr><w:t>.</w:t></w:r></w:p>`,
      ),
    );
    expect(html).toBe("<h1>Plan</h1><h2>Goals</h2><p>Ship <strong><em>soon</em></strong>.</p>");
  });

  it("escapes text so a document cannot inject markup", async () => {
    const html = await docxToHtml(await docx(p("&lt;script&gt;alert(1)&lt;/script&gt; &amp; more")));
    expect(html).toBe("<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; more</p>");
  });

  it("groups list paragraphs, numbered or bulleted, and closes the list after them", async () => {
    const numbering =
      '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>' +
      '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>' +
      '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>';
    const item = (text: string, numId: number) => p(text, `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>`);
    const html = await docxToHtml(await docx(item("a", 1) + item("b", 1) + item("one", 2) + p("after"), "", numbering));
    expect(html).toBe("<ul><li>a</li><li>b</li></ul><ol><li>one</li></ol><p>after</p>");
  });

  it("keeps web and email links and drops any other kind", async () => {
    const rels =
      '<Relationship Id="r1" Type="hyperlink" Target="https://me3.app/a?b=1&amp;c=2" TargetMode="External"/>' +
      '<Relationship Id="r2" Type="hyperlink" Target="javascript:alert(1)" TargetMode="External"/>';
    const link = (id: string, text: string) => `<w:hyperlink r:id="${id}"><w:r><w:t>${text}</w:t></w:r></w:hyperlink>`;
    const html = await docxToHtml(await docx(`<w:p>${link("r1", "site")}${link("r2", "bad")}</w:p>`, rels));
    expect(html).toBe('<p><a href="https://me3.app/a?b=1&amp;c=2" rel="noopener noreferrer" target="_blank">site</a>bad</p>');
  });

  it("renders tables, line breaks and tabs, and skips empty paragraphs", async () => {
    const cell = (text: string) => `<w:tc>${p(text)}</w:tc>`;
    const html = await docxToHtml(
      await docx(
        `<w:tbl><w:tr>${cell("A")}${cell("B")}</w:tr></w:tbl><w:p/>` +
          "<w:p><w:r><w:t>one</w:t><w:br/><w:t>two</w:t><w:tab/><w:t>three</w:t></w:r></w:p>",
      ),
    );
    expect(html).toBe("<table><tbody><tr><td><p>A</p></td><td><p>B</p></td></tr></tbody></table><p>one<br>two\tthree</p>");
  });

  it("says so when the file is not a Word document", async () => {
    await expect(docxToHtml(new TextEncoder().encode("not a zip").buffer as ArrayBuffer)).rejects.toThrow(/Word document/);
    const zip = new JSZip();
    zip.file("hello.txt", "hi");
    await expect(docxToHtml(await zip.generateAsync({ type: "arraybuffer" }))).rejects.toThrow(/Word document/);
  });
});

const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

async function xlsx(sheets: Array<{ name: string; rows: string }>, shared: string[] = [], styles = ""): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file(
    "xl/workbook.xml",
    `<workbook ${S}><sheets>${sheets.map((sheet, index) => `<sheet name="${sheet.name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}</Relationships>`,
  );
  sheets.forEach((sheet, index) =>
    zip.file(`xl/worksheets/sheet${index + 1}.xml`, `<worksheet ${S}><sheetData>${sheet.rows}</sheetData></worksheet>`),
  );
  if (shared.length) {
    zip.file("xl/sharedStrings.xml", `<sst ${S}>${shared.map((text) => `<si><t>${text}</t></si>`).join("")}</sst>`);
  }
  if (styles) zip.file("xl/styles.xml", `<styleSheet ${S}>${styles}</styleSheet>`);
  return zip.generateAsync({ type: "arraybuffer" });
}

describe("readXlsxSheets", () => {
  it("reads every sheet in workbook order with text, numbers and true/false", async () => {
    const sheets = await readXlsxSheets(
      await xlsx(
        [
          { name: "People", rows: '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Jo</t></is></c><c r="B2"><v>42.5</v></c></row>' },
          { name: "Flags", rows: '<row r="1"><c r="A1" t="b"><v>1</v></c><c r="B1" t="str"><v>sum</v></c></row>' },
        ],
        ["Name", "Age"],
      ),
    );
    expect(sheets).toEqual([
      { name: "People", rows: [["Name", "Age"], ["Jo", "42.5"]], truncated: false },
      { name: "Flags", rows: [["TRUE", "sum"]], truncated: false },
    ]);
  });

  it("keeps cells in their own columns and rows when some are empty", async () => {
    const [sheet] = await readXlsxSheets(
      await xlsx([{ name: "Gaps", rows: '<row r="1"><c r="C1"><v>3</v></c></row><row r="3"><c r="A3"><v>1</v></c><c r="AA3"><v>27</v></c></row>' }]),
    );
    expect(sheet!.rows[0]).toEqual(["", "", "3"]);
    expect(sheet!.rows[1]).toEqual([]);
    expect(sheet!.rows[2]![0]).toBe("1");
    expect(sheet!.rows[2]![26]).toBe("27");
  });

  it("shows date cells as dates, not serial numbers", async () => {
    const styles = '<numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs>';
    const [sheet] = await readXlsxSheets(
      await xlsx([{ name: "Dates", rows: '<row r="1"><c r="A1" s="1"><v>46005</v></c><c r="B1" s="2"><v>46005.5</v></c><c r="C1" s="0"><v>46005</v></c></row>' }], [], styles),
    );
    expect(sheet!.rows[0]).toEqual(["2025-12-14", "2025-12-14 12:00", "46005"]);
  });

  it("stops at the row limit and says the sheet was cut short", async () => {
    const rows = Array.from({ length: 5 }, (_, index) => `<row r="${index + 1}"><c r="A${index + 1}"><v>${index}</v></c></row>`).join("");
    const [sheet] = await readXlsxSheets(await xlsx([{ name: "Long", rows }]), { maxRows: 3 });
    expect(sheet!.rows).toHaveLength(3);
    expect(sheet!.truncated).toBe(true);
  });

  it("says so when the file is not an Excel workbook", async () => {
    await expect(readXlsxSheets(new TextEncoder().encode("nope").buffer as ArrayBuffer)).rejects.toThrow(/Excel/);
  });
});
