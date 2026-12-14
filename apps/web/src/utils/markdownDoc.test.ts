import { describe, expect, it } from "vitest";
import {
  docHtmlToDocx,
  docHtmlToMarkdown,
  docPrintHtml,
  markdownDocName,
  markdownTextOnlyReason,
  markdownToDocHtml,
  markdownToPreviewHtml,
} from "./markdownDoc";
import { docxToHtml } from "./officeDocuments";

const roundTrip = (markdown: string) => docHtmlToMarkdown(markdownToDocHtml(markdown));

describe("Markdown docs", () => {
  it("keeps headings, marks, links and rules through the editor and back", () => {
    const markdown = [
      "# Plan",
      "",
      "Some **bold**, _italic_ and ~~struck~~ words with `code` and a [link](https://example.com).",
      "",
      "## Next",
      "",
      "---",
      "",
      "> A quote",
    ].join("\n");
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it("joins the wrapped lines of a paragraph instead of splitting them", () => {
    expect(roundTrip("one line\nwrapped onto a second\n\nnext paragraph")).toBe(
      "one line wrapped onto a second\n\nnext paragraph",
    );
  });

  it("keeps bulleted, numbered and nested lists", () => {
    const markdown = ["- one", "- two", "  - inner", "- three", "", "1. first", "2. second"].join("\n");
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it("turns task lines into the editor's task list and back", () => {
    const html = markdownToDocHtml("- [ ] buy milk\n- [x] post letter");
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('data-checked="true"');
    expect(docHtmlToMarkdown(html)).toBe("- [ ] buy milk\n- [x] post letter");
  });

  it("keeps a code block fenced, with its language", () => {
    const markdown = "```js\nconst a = 1;\n  indented();\n```";
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it("writes a table from a Word document as a Markdown table", () => {
    const markdown = docHtmlToMarkdown(
      "<table><tr><td><p>Name</p></td><td><p>Price</p></td></tr><tr><td><p>Tea</p></td><td><p>3 | 4</p></td></tr></table>",
    );
    expect(markdown).toBe("| Name | Price |\n| --- | --- |\n| Tea | 3 \\| 4 |");
  });

  it("says why a doc the editor cannot keep whole opens as text", () => {
    expect(markdownTextOnlyReason("# Plain\n\n- list\n\n```\n| not | a table |\n<b>code</b>\n```")).toBeNull();
    expect(markdownTextOnlyReason("| a | b |\n| --- | --- |\n| 1 | 2 |")).toMatch(/table/i);
    expect(markdownTextOnlyReason("![chart](chart.png)")).toMatch(/picture/i);
    expect(markdownTextOnlyReason("<details>more</details>")).toMatch(/HTML/);
    expect(markdownTextOnlyReason("---\ntitle: x\n---\n\nBody")).toMatch(/front matter/i);
    expect(markdownTextOnlyReason("#### Small heading")).toMatch(/heading/i);
    expect(markdownTextOnlyReason("See the note.[^1]\n\n[^1]: Here.")).toMatch(/footnote/i);
  });

  it("names a doc after its file, and a file after its doc", () => {
    expect(markdownDocName("Trip plan.md")).toBe("Trip plan");
    expect(markdownDocName("notes.MARKDOWN")).toBe("notes");
    expect(markdownDocName("readme")).toBe("readme");
  });

  it("exports a Word document that reads back with its structure", async () => {
    const html = markdownToDocHtml(
      [
        "# Title",
        "",
        "A **bold** word and a [link](https://example.com/a?b=1&c=2).",
        "",
        "- one",
        "- two",
        "",
        "1. first",
        "",
        "- [x] done",
      ].join("\n"),
    );
    const blob = await docHtmlToDocx(html);
    expect(blob.type).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    const back = await docxToHtml(await blob.arrayBuffer());
    expect(back).toContain("<h1>Title</h1>");
    expect(back).toContain("<strong>bold</strong>");
    expect(back).toContain('href="https://example.com/a?b=1&amp;c=2"');
    expect(back).toMatch(/<ul>\s*<li>one<\/li>\s*<li>two<\/li>\s*<\/ul>/);
    expect(back).toMatch(/<ol>\s*<li>first<\/li>\s*<\/ol>/);
    expect(back).toContain("☑ done");
  });

  it("builds a page to print with the title escaped", () => {
    const page = docPrintHtml("<p>Body</p>", "Costs <2026>");
    expect(page).toContain("<title>Costs &lt;2026&gt;</title>");
    expect(page).toContain("<p>Body</p>");
  });

  it("previews Markdown with escapes and tables, and nothing that can run", () => {
    expect(markdownToPreviewHtml("5 \\* 3 and \\# not a heading")).toContain("5 * 3 and # not a heading");
    expect(markdownToPreviewHtml("| a | b |\n| --- | --- |\n| 1 | 2 |")).toContain("<table>");

    const unsafe = markdownToPreviewHtml(
      '<script>alert(1)</script>\n\n<img src=x onerror="alert(2)">\n\n[go](javascript:alert(3)) [ok](https://example.com)\n\n![pic](javascript:alert(4))',
    );
    const body = new DOMParser().parseFromString(unsafe, "text/html").body;
    expect(body.querySelector("script")).toBeNull();
    expect(body.querySelector("[onerror]")).toBeNull();
    expect(Array.from(body.querySelectorAll("a")).map((link) => link.getAttribute("href"))).toEqual([
      "https://example.com",
    ]);
    expect(body.querySelector("img")).toBeNull();
    expect(body.textContent).toContain("<script>alert(1)</script>");
  });
});
