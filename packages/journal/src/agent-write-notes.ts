import { applyJournalAgentEdits, escapeHtml, type JournalAgentEdit } from "./agent-edits";
import { JournalConflictError } from "./day";
import { htmlToText, readJournalNotesForAgent, MAX_AGENT_NOTE_BODY_CHARS, type JournalAgentNoteSummary } from "./agent-read-notes";
import { normalizeJournalBodyFormat, type JournalBodyFormat } from "./schema";

// The agent's writes to Notes mirror its writes to daily Journal entries (agent-write.ts):
// create, append, replace and small edits, each against the revision that was read.

type NotesWriteDb = {
  prepare(sql: string): { bind(...values: unknown[]): {
    first<T = unknown>(): Promise<T | null>;
    all<T = unknown>(): Promise<{ results?: T[] }>;
    run(): Promise<{ meta?: { changes?: number } }>;
  } };
};

export type JournalAgentNoteSaveInput = {
  noteId?: string;
  mode: "create" | "append" | "replace" | "edit";
  body?: string;
  edits?: JournalAgentEdit[];
  title?: string;
  bodyFormat?: "plain_text" | "markdown";
  expectedRevision: number | null;
};

const MAX_NOTE_BODY_CHARS = 1_000_000;

export async function saveJournalNoteForAgent(
  db: NotesWriteDb,
  userId: string,
  input: JournalAgentNoteSaveInput,
  writeId: string,
): Promise<{ note: JournalAgentNoteSummary }> {
  if (!["create", "append", "replace", "edit"].includes(input.mode)) throw new Error("Invalid note save mode.");
  if (input.mode !== "edit" && (typeof input.body !== "string" || !input.body.trim())) throw new Error("Note body must not be empty.");
  if (input.title !== undefined && (typeof input.title !== "string" || input.title.length > 180)) throw new Error("Note title must be at most 180 characters.");
  if (input.bodyFormat && !["plain_text", "markdown"].includes(input.bodyFormat)) throw new Error("Note save bodyFormat must be plain_text or markdown.");
  if (input.expectedRevision !== null && (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1)) {
    throw new Error("Note expectedRevision must be a saved positive revision or null for create.");
  }
  const now = new Date().toISOString();
  const title = input.title?.trim() || null;

  if (input.mode === "create") {
    if (input.noteId !== undefined || input.expectedRevision !== null) throw new Error("Create a note without noteId and with expectedRevision null.");
    // The id comes from the write, so a retry before the tool receipt finds the note instead of making a second one.
    const id = await noteIdForWrite(userId, writeId);
    const existing = await db.prepare(`SELECT id FROM journal_articles WHERE user_id = ? AND id = ?`).bind(userId, id).first();
    if (!existing) {
      await db.prepare(
        `INSERT INTO journal_articles (id, user_id, title, body, body_format, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      ).bind(id, userId, title, requireSize(input.body!), input.bodyFormat || "plain_text", now, now).run();
    }
    return summary(db, userId, id);
  }

  if (typeof input.noteId !== "string" || !/^article_[0-9a-f-]{36}$/.test(input.noteId)) throw new Error("Note id is invalid.");
  const row = await db.prepare(`SELECT title, body, body_format, revision FROM journal_articles WHERE user_id = ? AND id = ?`)
    .bind(userId, input.noteId).first<{ title: string | null; body: string; body_format: string; revision: number }>();
  if (!row) throw new Error("Note not found.");
  if (input.expectedRevision === null || row.revision !== input.expectedRevision) throw new JournalConflictError();

  let bodyFormat: JournalBodyFormat = normalizeJournalBodyFormat(row.body_format) || "html";
  let body: string;
  if (input.mode === "edit") {
    body = applyJournalAgentEdits(row.body, bodyFormat, input.edits);
  } else if (input.mode === "append") {
    const addition = bodyFormat === "html" ? `<p>${escapeHtml(input.body!).replace(/\n/g, "<br>")}</p>` : input.body!;
    body = row.body + (row.body ? bodyFormat === "html" ? "\n" : "\n\n" : "") + addition;
  } else {
    // The agent only ever read the first part of a very long note, so it cannot rewrite the whole of it.
    const readable = bodyFormat === "html" ? htmlToText(row.body) : row.body;
    if (readable.length > MAX_AGENT_NOTE_BODY_CHARS) throw new Error("This note is too long to replace in one go. Use edit mode for specific changes.");
    bodyFormat = input.bodyFormat || "plain_text";
    body = input.body!;
  }
  const result = await db.prepare(
    `UPDATE journal_articles SET title = ?, body = ?, body_format = ?, updated_at = ?, revision = revision + 1
     WHERE user_id = ? AND id = ? AND revision = ?`,
  ).bind(input.title === undefined ? row.title : title, requireSize(body), bodyFormat, now, userId, input.noteId, input.expectedRevision).run();
  // D1 counts the search-index trigger writes too; zero means the conditional write lost.
  if ((result.meta?.changes || 0) < 1) throw new JournalConflictError();
  return summary(db, userId, input.noteId);
}

function requireSize(body: string) {
  if (body.length > MAX_NOTE_BODY_CHARS) throw new Error("Note body must be at most 1 MB.");
  return body;
}

async function summary(db: NotesWriteDb, userId: string, id: string) {
  const { notes } = await readJournalNotesForAgent(db, userId, { noteId: id });
  const { body: _body, bodyFormat: _format, bodyTruncated: _truncated, ...note } = notes[0] as JournalAgentNoteSummary & Record<string, unknown>;
  return { note: note as JournalAgentNoteSummary };
}

async function noteIdForWrite(userId: string, writeId: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${userId}\n${writeId}`));
  const hex = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
  return `article_${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
