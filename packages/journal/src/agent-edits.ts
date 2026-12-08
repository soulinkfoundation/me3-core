import type { JournalBodyFormat } from "./schema";

// Small find-and-replace fixes for Journal days and Notes. The stored body keeps its
// formatting: in HTML only the text between tags is searched and changed.

export type JournalAgentEdit = { find: string; replace: string };

const MAX_EDITS = 50;

export function applyJournalAgentEdits(body: string, format: JournalBodyFormat, edits: unknown): string {
  if (!Array.isArray(edits) || edits.length < 1 || edits.length > MAX_EDITS) {
    throw new Error(`edits must list 1 to ${MAX_EDITS} changes.`);
  }
  const html = format === "html";
  let parts = html ? body.split(/(<[^>]*>)/u) : [body];
  for (const edit of edits as Array<Partial<JournalAgentEdit>>) {
    if (!edit || typeof edit.find !== "string" || typeof edit.replace !== "string" || !edit.find.trim()) {
      throw new Error("Each edit needs find and replace text.");
    }
    if (edit.find === edit.replace) throw new Error(`"${edit.find}" is the same before and after.`);
    const { find, replace } = edit as JournalAgentEdit;
    const pattern = () => new RegExp(findPattern(find, html), "gu");
    // With HTML, odd parts are tags and are never searched.
    const isText = (index: number) => !html || index % 2 === 0;
    const count = parts.reduce((total, part, index) => total + (isText(index) ? [...part.matchAll(pattern())].length : 0), 0);
    if (count === 0) {
      throw new Error(`Could not find "${find}". Copy the words exactly as read, from one paragraph and without crossing bold, italic or link boundaries.`);
    }
    if (count > 1) throw new Error(`"${find}" appears ${count} times. Include more of the surrounding words so it matches once.`);
    const replacement = html ? replace.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/gu, "<br>") : replace;
    parts = parts.map((part, index) => isText(index) ? part.replace(pattern(), () => replacement) : part);
    if (html) parts = parts.join("").split(/(<[^>]*>)/u);
  }
  return parts.join("");
}

function findPattern(find: string, html: boolean): string {
  return [...find].map((char) => {
    // The reader may have typed a straight mark where the writing has a curly one.
    if (char === "'" || char === "’") return html ? "(?:'|’|&#39;|&apos;)" : "['’]";
    if (char === "\"" || char === "“" || char === "”") return html ? "(?:\"|“|”|&quot;)" : "[\"“”]";
    if (!html) return char.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    if (char === " " || char === " ") return "(?: |\\u00a0|&nbsp;)";
    if (char === "&") return "&amp;";
    if (char === "<") return "&lt;";
    if (char === ">") return "&gt;";
    return char.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  }).join("");
}

export function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
