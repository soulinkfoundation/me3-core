import { readJournalEntriesForAgent, readJournalNotesForAgent, saveJournalDayForAgent, saveJournalNoteForAgent, type JournalAgentEntry, type JournalAgentNoteSaveInput, type JournalAgentNoteSummary, type JournalAgentNotesReadInput, type JournalAgentReadInput } from "@me3-core/plugin-journal";
import { CORE_CHAT_CAPABILITIES } from "../../../agent-chat/src/capabilities";
import type { JsonSchema } from "../types";
import { domainTool, ok, requiredString } from "./common";
import { approval, rememberTargets, requireTarget } from "./targets";

// The capability contract only describes flat arrays, so the tool carries the shape of one edit.
const EDITS = {
  type: "array",
  minItems: 1,
  maxItems: 50,
  description: "edit only: the changes to make, each matching exactly one place in the writing.",
  items: {
    type: "object",
    required: ["find", "replace"],
    properties: {
      find: { type: "string", description: "The existing words exactly as read, with enough surrounding words to match once. Stay inside one paragraph and one run of formatting." },
      replace: { type: "string", description: "The words to put in their place. Empty removes them." },
    },
    additionalProperties: false,
  },
};
function withEdits(id: string): JsonSchema {
  const schema = CORE_CHAT_CAPABILITIES.find(capability => capability.id === id)!.inputSchema as JsonSchema;
  return { ...schema, properties: { ...(schema.properties as Record<string, unknown>), edits: EDITS } };
}
const saveOptions = (id: string) => ({
  parameters: withEdits(id),
  idempotencyArguments: (args: Record<string, unknown>) => { const { expectedRevision: _revision, ...semantic } = args; return semantic; },
});

export function journalTools() {
  return [
    domainTool("core.journal.read", async (args, context) => {
      const result = await readJournalEntriesForAgent(context.db, context.ownerId, args as JournalAgentReadInput);
      await rememberTargets(context, "journal day", result.entries.map(entry => ({ ...entry, id: entry.date })));
      return ok(result);
    }),
    domainTool("core.journal.notes.read", async (args, context) => {
      const result = await readJournalNotesForAgent(context.db, context.ownerId, args as JournalAgentNotesReadInput);
      await rememberTargets(context, "note", result.notes, note => note.title);
      return ok(result);
    }),
    domainTool("core.journal.save", async (args, context) => {
      const date = requiredString(args.date, "Journal date");
      const mode = args.mode as "create" | "append" | "replace" | "edit";
      if (!["create", "append", "replace", "edit"].includes(mode)) throw new Error("Invalid journal save mode.");
      if (mode !== "create") {
        const expected = await requireTarget<JournalAgentEntry>(context, "journal day", date);
        if (args.expectedRevision !== expected.revision) throw new Error("Journal revision must match the previously read day.");
        if (mode === "replace") {
          const pending = approval(context, "Replace journal entry", `Replace the journal body for ${date}`, { target: expected, targetDomain: "journal day", replacementBody: args.body });
          if (pending) return pending;
        }
      }
      context.signal.throwIfAborted();
      const result = await saveJournalDayForAgent(context.db, context.ownerId, args as Parameters<typeof saveJournalDayForAgent>[2], context.idempotencyKey);
      const { metadata: _metadata, ...entry } = result.entry;
      await rememberTargets(context, "journal day", [{ ...entry, id: entry.date }]);
      return ok({ entry, mode });
    }, saveOptions("core.journal.save")),
    domainTool("core.journal.notes.save", async (args, context) => {
      const mode = args.mode as JournalAgentNoteSaveInput["mode"];
      if (!["create", "append", "replace", "edit"].includes(mode)) throw new Error("Invalid note save mode.");
      if (mode !== "create") {
        const noteId = requiredString(args.noteId, "Note id");
        const expected = await requireTarget<JournalAgentNoteSummary>(context, "note", noteId);
        if (args.expectedRevision !== expected.revision) throw new Error("Note revision must match the previously read note.");
        if (mode === "replace") {
          const pending = approval(context, "Replace note", `Replace the whole of ${expected.title ? `"${expected.title}"` : "this note"}`, { target: expected, targetDomain: "note", replacementBody: args.body });
          if (pending) return pending;
        }
      }
      context.signal.throwIfAborted();
      const { note } = await saveJournalNoteForAgent(context.db, context.ownerId, args as JournalAgentNoteSaveInput, context.idempotencyKey);
      await rememberTargets(context, "note", [note], saved => saved.title);
      return ok({ note, mode });
    }, saveOptions("core.journal.notes.save")),
  ];
}
