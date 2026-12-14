// A doc in Files is a plain Markdown file. These helpers move it between Markdown and the
// editor's HTML, and export it as a Word document or a page to print.

import { marked, Renderer } from "marked";
import { createContentTurndownService } from "./contentMarkdown";

export const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A doc's title: its file name without the Markdown extension. */
export function markdownDocName(filename: string): string {
  return filename.replace(/\.(md|markdown)$/i, "");
}

/**
 * Why this Markdown has to be edited as text: the doc editor would drop or rewrite what it
 * cannot show. Null when the editor keeps all of it.
 */
export function markdownTextOnlyReason(markdown: string): string | null {
  const text = markdown.replace(/\r\n?/g, "\n");
  if (/^---\n[\s\S]*?\n---(\n|$)/.test(text)) return "It starts with front matter";

  // Code is kept as it is, so what looks like a table or a tag inside it does not count.
  let fence = "";
  const prose = text
    .split("\n")
    .filter((line) => {
      const mark = /^ {0,3}(```|~~~)/.exec(line)?.[1] || "";
      if (fence) {
        if (mark === fence) fence = "";
        return false;
      }
      fence = mark;
      return !mark;
    })
    .join("\n")
    .replace(/`[^`\n]*`/g, "");

  if (/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/m.test(prose)) return "It has a table";
  if (/!\[[^\]\n]*\]\([^)\n]*\)/.test(prose)) return "It has a picture";
  if (/\[\^[^\]\n]+\]/.test(prose)) return "It has footnotes";
  if (/^ {0,3}#{4,6}\s+\S/m.test(prose)) return "It has a heading smaller than the editor's three sizes";
  if (/^ {0,3}\[[^\]\n]+\]:\s+\S/m.test(prose)) return "It has reference links";
  if (/<(?!https?:|mailto:)\/?[a-z][a-z0-9-]*(\s[^<>]*)?\/?>/i.test(prose.replace(/<\/?u>/gi, ""))) {
    return "It has HTML";
  }
  return null;
}

/** Markdown as the HTML the doc editor loads. */
export function markdownToDocHtml(markdown: string): string {
  const html = marked.parse(markdown.replace(/\r\n?/g, "\n"), { gfm: true, async: false }) as string;
  const body = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;

  for (const blocked of Array.from(body.querySelectorAll("script, style, iframe, object, embed"))) {
    blocked.remove();
  }

  // The editor's task list has its own shape; a list with any checkbox becomes one.
  for (const list of Array.from(body.querySelectorAll("ul"))) {
    const items = Array.from(list.children).filter((child) => child.tagName === "LI");
    const boxes = items.map((item) => item.querySelector(":scope > input[type=checkbox], :scope > p > input[type=checkbox]"));
    if (!boxes.some(Boolean)) continue;
    list.setAttribute("data-type", "taskList");
    items.forEach((item, index) => {
      const box = boxes[index] as HTMLInputElement | null;
      const checked = Boolean(box?.hasAttribute("checked"));
      box?.remove();
      const first = item.firstChild;
      if (first?.nodeType === Node.TEXT_NODE) first.nodeValue = (first.nodeValue || "").replace(/^\s+/, "");
      const content = item.querySelector(":scope > p") ? item.innerHTML : `<p>${item.innerHTML}</p>`;
      item.setAttribute("data-type", "taskItem");
      item.setAttribute("data-checked", checked ? "true" : "false");
      item.innerHTML = `<label><input type="checkbox"${checked ? " checked" : ""}><span></span></label><div>${content.replace(/<p>\s+/, "<p>")}</div>`;
    });
  }
  return body.innerHTML.trim();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Markdown as HTML that is safe to show: HTML written in the file is shown as text, links
 * keep only web, mail and phone addresses, and pictures only load from https.
 */
export function markdownToPreviewHtml(markdown: string): string {
  const renderer = new Renderer();
  renderer.html = (token) => escapeHtml(token.text);
  const html = marked.parse(markdown.replace(/\r\n?/g, "\n"), { gfm: true, async: false, renderer }) as string;
  const body = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
  for (const blocked of Array.from(body.querySelectorAll("script, style, iframe, object, embed, form"))) {
    blocked.remove();
  }
  for (const element of Array.from(body.querySelectorAll("*"))) {
    for (const attribute of Array.from(element.attributes)) {
      if (/^on/i.test(attribute.name) || attribute.name === "style") element.removeAttribute(attribute.name);
    }
  }
  for (const link of Array.from(body.querySelectorAll("a"))) {
    const href = link.getAttribute("href") || "";
    if (/^(https?:|mailto:|tel:)/i.test(href)) {
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
    } else if (!href.startsWith("#")) {
      link.replaceWith(...Array.from(link.childNodes));
    }
  }
  for (const image of Array.from(body.querySelectorAll("img"))) {
    if (/^https:/i.test(image.getAttribute("src") || "")) {
      image.setAttribute("loading", "lazy");
      image.setAttribute("referrerpolicy", "no-referrer");
    } else {
      image.replaceWith(image.getAttribute("alt") || "");
    }
  }
  return body.innerHTML;
}

let turndown: ReturnType<typeof createContentTurndownService> | null = null;

function docTurndown() {
  if (turndown) return turndown;
  const service = createContentTurndownService();
  service.options.codeBlockStyle = "fenced";
  service.options.hr = "---";
  service.keep(["u"]);

  service.addRule("strike", {
    filter: ["s", "del", "strike"] as unknown as (keyof HTMLElementTagNameMap)[],
    replacement: (content) => (content ? `~~${content}~~` : ""),
  });

  // One space after the marker and no blank lines between the items of a simple list.
  service.addRule("docListItem", {
    filter: (node) => node.nodeName === "LI" && node.getAttribute("data-type") !== "taskItem",
    replacement(content, node) {
      const parent = node.parentNode as HTMLElement | null;
      let marker = "- ";
      if (parent?.nodeName === "OL") {
        const start = Number(parent.getAttribute("start") || 1);
        const index = Array.from(parent.children).filter((child) => child.nodeName === "LI").indexOf(node as Element);
        marker = `${start + index}. `;
      }
      const blocks = Array.from((node as Element).children).filter(
        (child) => !["UL", "OL"].includes(child.nodeName),
      ).length;
      let body = content.replace(/^\n+/, "").replace(/\n+$/, "");
      if (blocks <= 1) body = body.replace(/\n{2,}/g, "\n");
      return `${marker}${body.replace(/\n/g, `\n${" ".repeat(marker.length)}`)}\n`;
    },
  });
  service.addRule("docList", {
    filter: (node) =>
      (node.nodeName === "UL" || node.nodeName === "OL") && node.getAttribute("data-type") !== "taskList",
    replacement(content, node) {
      const nested = node.parentNode?.nodeName === "LI";
      const body = content.replace(/^\n+/, "").replace(/\n+$/, "");
      return nested ? `\n${body}` : `\n\n${body}\n\n`;
    },
  });

  service.addRule("docTable", {
    filter: "table",
    replacement(_content, node) {
      const rows = Array.from((node as HTMLTableElement).querySelectorAll("tr")).map((row) =>
        Array.from(row.children)
          .filter((cell) => cell.nodeName === "TD" || cell.nodeName === "TH")
          .map((cell) =>
            docHtmlToMarkdown(cell.innerHTML).replace(/\s*\n+\s*/g, " ").replace(/\|/g, "\\|").trim(),
          ),
      );
      const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
      if (!width) return "";
      const line = (cells: string[]) =>
        `| ${Array.from({ length: width }, (_, index) => cells[index] || "").join(" | ")} |`;
      const [head, ...rest] = rows;
      return `\n\n${[line(head || []), line(Array.from({ length: width }, () => "---")), ...rest.map(line)].join("\n")}\n\n`;
    },
  });

  turndown = service;
  return service;
}

/** The editor's HTML as Markdown. */
export function docHtmlToMarkdown(html: string): string {
  return docTurndown()
    .turndown(html)
    .replace(/[ \t]+$/gm, (spaces) => (spaces.length >= 2 ? "  " : ""))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

type RunMarks = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; code?: boolean };

/** The editor's HTML as a Word document: headings, text marks, links, lists, quotes and code. */
export async function docHtmlToDocx(html: string): Promise<Blob> {
  const body = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
  const paragraphs: string[] = [];
  const links: string[] = [];
  // Each numbered list gets its own numbering so it starts again from 1.
  let numberedLists = 0;

  const runXml = (text: string, marks: RunMarks) => {
    if (!text) return "";
    const props =
      (marks.bold ? "<w:b/>" : "") +
      (marks.italic ? "<w:i/>" : "") +
      (marks.strike ? "<w:strike/>" : "") +
      (marks.underline ? '<w:u w:val="single"/>' : "") +
      (marks.code ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>' : "");
    return text
      .split("\n")
      .map(
        (line, index) =>
          `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}${index ? "<w:br/>" : ""}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`,
      )
      .join("");
  };

  const inlineXml = (node: Node, marks: RunMarks, keepBreaks = false): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue || "";
      return runXml(keepBreaks ? text : text.replace(/\s*\n\s*/g, " "), marks);
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const element = node as HTMLElement;
    const tag = element.tagName.toLowerCase();
    if (tag === "br") return "<w:r><w:br/></w:r>";
    if (tag === "input" || tag === "label" || tag === "ul" || tag === "ol") return "";
    const next: RunMarks = {
      ...marks,
      ...(tag === "strong" || tag === "b" ? { bold: true } : {}),
      ...(tag === "em" || tag === "i" ? { italic: true } : {}),
      ...(tag === "u" ? { underline: true } : {}),
      ...(tag === "s" || tag === "del" || tag === "strike" ? { strike: true } : {}),
      ...(tag === "code" ? { code: true } : {}),
    };
    const inner = Array.from(element.childNodes)
      .map((child) => inlineXml(child, next, keepBreaks))
      .join("");
    const href = tag === "a" ? element.getAttribute("href") || "" : "";
    if (inner && /^(https?:|mailto:)/i.test(href)) {
      links.push(href);
      return `<w:hyperlink r:id="rLink${links.length}">${inner}</w:hyperlink>`;
    }
    return inner;
  };

  const paragraph = (inner: string, props = "") => {
    paragraphs.push(`<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${inner}</w:p>`);
  };

  /** The text an element holds itself, leaving out lists nested inside it. */
  const ownInline = (element: Element, marks: RunMarks = {}): string =>
    Array.from(element.childNodes)
      .map((child) =>
        child.nodeType === Node.ELEMENT_NODE && ["P", "DIV"].includes((child as Element).tagName)
          ? ownInline(child as Element, marks)
          : inlineXml(child, marks),
      )
      .join("");

  const list = (element: Element, level: number) => {
    const tasks = element.getAttribute("data-type") === "taskList";
    const numId = element.tagName === "OL" ? 2 + (numberedLists += 1) : 1;
    for (const item of Array.from(element.children)) {
      if (item.tagName !== "LI") continue;
      const depth = Math.min(level, 8);
      if (tasks) {
        const box = item.getAttribute("data-checked") === "true" ? "☑ " : "☐ ";
        paragraph(
          runXml(box, {}) + ownInline(item),
          `<w:ind w:left="${360 * (depth + 1)}" w:hanging="360"/>`,
        );
      } else {
        paragraph(
          ownInline(item),
          `<w:numPr><w:ilvl w:val="${depth}"/><w:numId w:val="${numId}"/></w:numPr>`,
        );
      }
      for (const nested of Array.from(item.querySelectorAll(":scope > ul, :scope > ol, :scope > div > ul, :scope > div > ol"))) {
        list(nested, level + 1);
      }
    }
  };

  const blocks = (container: Element, quoted = false) => {
    for (const child of Array.from(container.children)) {
      const tag = child.tagName.toLowerCase();
      const heading = /^h([1-6])$/.exec(tag);
      if (heading) {
        paragraph(ownInline(child), `<w:pStyle w:val="Heading${Math.min(3, Number(heading[1]))}"/>`);
      } else if (tag === "ul" || tag === "ol") {
        list(child, 0);
      } else if (tag === "blockquote") {
        blocks(child, true);
      } else if (tag === "pre") {
        paragraph(
          runXml((child.textContent || "").replace(/\n$/, ""), { code: true }),
          '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>',
        );
      } else if (tag === "hr") {
        paragraph("", '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr>');
      } else if (tag === "table") {
        for (const row of Array.from(child.querySelectorAll("tr"))) {
          paragraph(
            Array.from(row.children)
              .map((cell) => ownInline(cell))
              .join(runXml("\t", {})),
          );
        }
      } else if (tag === "div") {
        blocks(child, quoted);
      } else {
        const inner = ownInline(child, quoted ? { italic: true } : {});
        paragraph(inner, quoted ? '<w:ind w:left="720"/>' : "");
      }
    }
  };
  blocks(body);

  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const level = (index: number, format: "bullet" | "decimal") =>
    `<w:lvl w:ilvl="${index}"><w:start w:val="1"/><w:numFmt w:val="${format}"/>` +
    `<w:lvlText w:val="${format === "bullet" ? "•" : `%${index + 1}.`}"/><w:lvlJc w:val="left"/>` +
    `<w:pPr><w:ind w:left="${720 * (index + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
  const abstract = (id: number, format: "bullet" | "decimal") =>
    `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>` +
    `${Array.from({ length: 9 }, (_, index) => level(index, format)).join("")}</w:abstractNum>`;
  const numbering =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${W}>` +
    abstract(1, "bullet") +
    abstract(2, "decimal") +
    '<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>' +
    Array.from(
      { length: numberedLists },
      (_, index) =>
        `<w:num w:numId="${index + 3}"><w:abstractNumId w:val="2"/>` +
        '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>',
    ).join("") +
    "</w:numbering>";

  const headingStyle = (index: number, size: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${index}"><w:name w:val="heading ${index}"/>` +
    '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
    `<w:pPr><w:keepNext/><w:spacing w:before="${index === 1 ? 360 : 240}" w:after="120"/><w:outlineLvl w:val="${index - 1}"/></w:pPr>` +
    `<w:rPr><w:b/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
  const styles =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}>` +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>' +
    '<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    headingStyle(1, 40) +
    headingStyle(2, 32) +
    headingStyle(3, 26) +
    "</w:styles>";

  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W} ${R}><w:body>` +
    (paragraphs.join("") || "<w:p/>") +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>' +
    "</w:body></w:document>";

  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
      "</Types>",
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="rStyles" Type="${REL}/styles" Target="styles.xml"/>` +
      `<Relationship Id="rNumbering" Type="${REL}/numbering" Target="numbering.xml"/>` +
      links
        .map(
          (href, index) =>
            `<Relationship Id="rLink${index + 1}" Type="${REL}/hyperlink" Target="${escapeXml(href)}" TargetMode="External"/>`,
        )
        .join("") +
      "</Relationships>",
  );
  zip.file("word/document.xml", documentXml);
  zip.file("word/styles.xml", styles);
  zip.file("word/numbering.xml", numbering);
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return new Blob([bytes as BlobPart], { type: DOCX_MIME_TYPE });
}

/** A whole page for the browser to print, which is also how a doc is saved as a PDF. */
export function docPrintHtml(html: string, title: string): string {
  const safeTitle = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${safeTitle}</title><style>
@page { margin: 2cm; }
body { font: 11pt/1.5 Georgia, "Times New Roman", serif; color: #111; margin: 0; }
h1 { font-size: 20pt; margin: 0 0 12pt; }
h2 { font-size: 15pt; margin: 18pt 0 8pt; }
h3 { font-size: 12pt; margin: 14pt 0 6pt; }
h1, h2, h3 { font-family: Helvetica, Arial, sans-serif; line-height: 1.25; break-after: avoid; }
p, ul, ol, blockquote, pre { margin: 0 0 9pt; }
ul, ol { padding-left: 20pt; }
ul[data-type="taskList"] { list-style: none; padding-left: 0; }
ul[data-type="taskList"] li { display: flex; gap: 6pt; }
ul[data-type="taskList"] li > div { flex: 1; }
ul[data-type="taskList"] p { margin: 0; }
blockquote { border-left: 2pt solid #999; padding-left: 10pt; color: #333; }
pre { background: #f2f2f2; padding: 8pt; white-space: pre-wrap; font: 9.5pt/1.4 Menlo, Consolas, monospace; }
code { font-family: Menlo, Consolas, monospace; font-size: 0.92em; }
a { color: inherit; }
hr { border: 0; border-top: 1pt solid #999; margin: 14pt 0; }
</style></head><body>${html}</body></html>`;
}

/** Opens the browser's print dialog for a doc; "Save as PDF" there makes the PDF. */
export function printDoc(html: string, title: string): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  frame.srcdoc = docPrintHtml(html, title);
  frame.addEventListener("load", () => {
    const view = frame.contentWindow;
    if (!view) return frame.remove();
    view.addEventListener("afterprint", () => frame.remove());
    view.focus();
    view.print();
  });
  document.body.appendChild(frame);
}
