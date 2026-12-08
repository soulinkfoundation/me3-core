import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyJournalAgentEdits } from "@me3-core/plugin-journal";
import { runAgentTurn, createD1TurnStore, decideAgentApproval } from "../../../packages/agent/src/index";
import { createDomainTools } from "../../../packages/agent/src/tools/index";
import type { AgentModel } from "../../../packages/agent/src/types";
import { updateJournalDay, getJournalDay } from "./journal";
import type { Env } from "./types";

const databases: DatabaseSync[] = [];
afterEach(() => databases.splice(0).forEach(db => db.close()));

const NOTE_ID = `article_${"1".repeat(36)}`;

function fixture() {
  const raw = new DatabaseSync(":memory:");
  databases.push(raw);
  const migrations = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(migrations).filter(name => name.endsWith(".sql")).sort()) {
    raw.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  raw.exec("INSERT INTO owner_profile(id, username) VALUES ('alice','alice'), ('bob','bob')");
  const env = { DB: { prepare(sql: string) {
    const bound = (values: (string | number | null)[]) => ({
      async first() { return raw.prepare(sql).get(...values) || null; },
      async all() { return { results: raw.prepare(sql).all(...values) }; },
      async run() {
        const before = Number(raw.prepare("SELECT total_changes() AS changes").get()?.changes);
        raw.prepare(sql).run(...values);
        return { meta: { changes: Number(raw.prepare("SELECT total_changes() AS changes").get()?.changes) - before } };
      },
    });
    return { ...bound([]), bind: (...values: (string | number | null)[]) => bound(values) };
  } } } as unknown as Env;
  const addNote = (body: string, format = "html", owner = "alice", id = NOTE_ID) => raw.prepare(
    "INSERT INTO journal_articles (id, user_id, title, body, body_format, revision, created_at, updated_at) VALUES (?, ?, 'On freedom', ?, ?, 1, '2026-12-01T09:00:00Z', '2026-12-01T09:00:00Z')",
  ).run(id, owner, body, format);
  const outputs: unknown[] = [];
  const run = vi.fn(async () => outputs.shift() || { response: "Done." });
  const call = (name: string, args: Record<string, unknown>, id = name) => ({ tool_calls: [{ id, name, arguments: args }] });
  const read = (noteId = NOTE_ID) => call("core_journal_notes_read", { noteId });
  const save = (args: Record<string, unknown>, id?: string) => call("core_journal_notes_save", { noteId: NOTE_ID, expectedRevision: 1, ...args }, id);
  const model: AgentModel = { id: "scripted-fixture", async step({ onDelta }) {
    const next = await run() as { response?: string; tool_calls?: Array<{ id: string; name: string; arguments: Record<string, unknown> }> };
    if (next.response) await onDelta(next.response);
    return { text: next.response || "", toolCalls: next.tool_calls || [], usage: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, estimatedCostUsd: 0 } };
  } };
  const send = (requestId = "note-save") => runAgentTurn({ model, tools: createDomainTools(),
    store: createD1TurnStore(env.DB, { ownerId: "alice", threadId: "notes-thread", turnId: requestId, requestId }),
    context: { db: env.DB, ownerId: "alice", threadId: "notes-thread", turnId: requestId, requestId, ownerTimezone: "Europe/Dublin",
      enabledPluginIds: new Set(["me3.journal"]), messageText: "Fix the obvious errors in my article." },
    messages: [{ role: "user" as const, content: "Fix the obvious errors in my article." }],
  });
  const note = (id = NOTE_ID) => raw.prepare("SELECT title, body, body_format, revision FROM journal_articles WHERE id = ?").get(id);
  const notes = () => raw.prepare("SELECT * FROM journal_articles ORDER BY user_id, id").all();
  const saveError = () => String(raw.prepare("SELECT json_extract(result_json, '$.error') AS error FROM me3_agent_tool_receipts WHERE tool_name = 'core_journal_notes_save'").get()?.error);
  return { raw, env, outputs, call, read, save, send, addNote, note, notes, saveError };
}

describe("the agent saving Notes", () => {
  it("fixes named words in an HTML note and keeps its formatting", async () => {
    const f = fixture();
    f.addNote("<h2>Freedom</h2><p>Freedom is it's <strong>default</strong> state, shennanigins &amp; all.</p><p>We&nbsp;give it a way.</p>");
    f.addNote("<p>Freedom is it's default state</p>", "html", "bob", `article_${"2".repeat(36)}`);
    f.outputs.push(f.read(), f.save({ mode: "edit", edits: [
      { find: "Freedom is it's", replace: "Freedom is its" },
      { find: "shennanigins & all", replace: "shenanigans & all" },
      { find: "We give it a way", replace: "We give it away" },
    ] }), { response: "Fixed." });
    await f.send();
    expect(f.note()).toMatchObject({ title: "On freedom", body_format: "html", revision: 2,
      body: "<h2>Freedom</h2><p>Freedom is its <strong>default</strong> state, shenanigans &amp; all.</p><p>We give it away.</p>" });
    expect(f.note(`article_${"2".repeat(36)}`)).toMatchObject({ body: "<p>Freedom is it's default state</p>", revision: 1 });
    expect(f.raw.prepare("SELECT body FROM owner_content_search WHERE user_id = 'alice' AND source_id = ?").get(NOTE_ID)?.body).toContain("shenanigans");
  });

  it("changes nothing when one edit does not match exactly once", async () => {
    const f = fixture();
    f.addNote("<p>its here and its there</p>");
    const before = f.notes();
    f.outputs.push(f.read(), f.save({ mode: "edit", edits: [{ find: "here", replace: "near" }, { find: "its", replace: "it's" }] }), { response: "Which one?" });
    await f.send();
    expect(f.notes()).toEqual(before);
    expect(f.saveError()).toContain("appears 2 times");
  });

  it("appends a paragraph and keeps the note's format", async () => {
    const f = fixture();
    f.addNote("<p>Start.</p>");
    f.outputs.push(f.read(), f.save({ mode: "append", body: "More <to> say." }), { response: "Added." });
    await f.send();
    expect(f.note()).toMatchObject({ body: "<p>Start.</p>\n<p>More &lt;to&gt; say.</p>", body_format: "html", revision: 2 });
  });

  it("does not append twice when the model retries with the new revision", async () => {
    const f = fixture();
    f.addNote("Start.", "plain_text");
    f.outputs.push(f.read(), f.save({ mode: "append", body: "Once." }, "first"), f.read(),
      f.save({ mode: "append", body: "Once.", expectedRevision: 2 }, "retry"), { response: "Added once." });
    await f.send();
    expect(f.note()).toMatchObject({ body: "Start.\n\nOnce.", revision: 2 });
  });

  it("replaces a whole note only after the owner approves", async () => {
    const f = fixture();
    f.addNote("<p>Old.</p>");
    f.outputs.push(f.read(), f.save({ mode: "replace", body: "New." }), { response: "Replaced." });
    const pending = await f.send();
    expect(pending.status).toBe("needs_approval");
    expect(f.note()).toMatchObject({ body: "<p>Old.</p>", revision: 1 });
    await decideAgentApproval(f.env.DB, "alice", pending.approvalId!, "approved");
    await f.send();
    expect(f.note()).toMatchObject({ title: "On freedom", body: "New.", body_format: "plain_text", revision: 2 });
  });

  it("creates one note and does not make a second on replay", async () => {
    const f = fixture();
    const create = () => f.call("core_journal_notes_save", { mode: "create", title: "Ideas", body: "First idea.", expectedRevision: null });
    f.outputs.push(create(), { response: "Saved." });
    await f.send();
    f.outputs.push(create(), { response: "Saved." });
    await f.send();
    expect(f.notes()).toHaveLength(1);
    expect(f.notes()[0]).toMatchObject({ user_id: "alice", title: "Ideas", body: "First idea.", body_format: "plain_text", revision: 1 });
  });

  it("refuses an unread note, a stale revision and another owner's note", async () => {
    const f = fixture();
    f.addNote("<p>Mine.</p>");
    f.addNote("<p>Bob's.</p>", "html", "bob", `article_${"2".repeat(36)}`);
    const before = f.notes();
    const edits = [{ find: "Mine", replace: "Ours" }];
    f.outputs.push(f.save({ mode: "edit", edits }), { response: "I need to read it first." });
    await f.send("unread");
    expect(f.saveError()).toContain("Read");
    f.outputs.push(f.read(), f.save({ mode: "edit", edits, expectedRevision: 4 }), { response: "It changed." });
    await f.send("stale");
    f.outputs.push(f.read(`article_${"2".repeat(36)}`), f.save({ noteId: `article_${"2".repeat(36)}`, mode: "edit", edits: [{ find: "Bob's", replace: "Mine" }] }), { response: "Not found." });
    await f.send("other-owner");
    expect(f.notes()).toEqual(before);
  });
});

describe("the agent editing a daily Journal entry", () => {
  it("fixes named words and keeps the rest of the day", async () => {
    const f = fixture();
    await updateJournalDay(f.env, "alice", "2026-12-08", { title: "Keep", body: "<p>A <em>slow</em> mornign.</p>", bodyFormat: "html" });
    f.outputs.push(f.call("core_journal_read", { mode: "date", date: "2026-12-08" }),
      f.call("core_journal_save", { date: "2026-12-08", mode: "edit", edits: [{ find: "mornign", replace: "morning" }], expectedRevision: 1 }), { response: "Fixed." });
    await f.send();
    expect((await getJournalDay(f.env, "alice", "2026-12-08")).entry).toMatchObject({ title: "Keep", body: "<p>A <em>slow</em> morning.</p>", bodyFormat: "html", revision: 2 });
  });
});

describe("find-and-replace edits", () => {
  it("never touches HTML tags or attributes and escapes the new words", () => {
    expect(applyJournalAgentEdits('<p class="note"><a href="/note">note</a></p>', "html", [{ find: "note", replace: "a < b" }]))
      .toBe('<p class="note"><a href="/note">a &lt; b</a></p>');
  });

  it("matches curly marks typed straight, in plain text too", () => {
    expect(applyJournalAgentEdits("a soul’s cost (1+1)", "markdown", [{ find: "soul's cost (1+1)", replace: "$& soul" }])).toBe("a $& soul");
  });

  it("rejects an empty list", () => {
    expect(() => applyJournalAgentEdits("x", "plain_text", [])).toThrow("1 to 50");
  });
});
