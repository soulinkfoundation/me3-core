import type { AgentTool, AgentToolContext } from "../types";
import type { FileCellEdit } from "./services";
import { domainTool, ok, optionalNumber, optionalString, requiredString, services } from "./common";

const READABLE_TYPES = new Set(["text", "markdown", "csv"]);

function files(context: AgentToolContext) {
  const service = services(context).files;
  if (!service) throw new Error("Files is unavailable.");
  return service;
}

// Files: the assistant finds the owner's files, reads text ones and sheets, and changes cells in sheets.
// It never uploads, moves, renames or deletes.
export function filesTools(): AgentTool[] {
  return [
    domainTool("core.files.search", async (args, context) => {
      const result = await files(context).search({ query: optionalString(args.query), folder: optionalString(args.folder), limit: optionalNumber(args.limit) });
      return ok({ files: result.files.map(file => ({ ...file, canRead: READABLE_TYPES.has(file.type) || /\.xlsx$/i.test(file.filename) })), shown: result.files.length });
    }),
    domainTool("core.files.read", async (args, context) => ok(await files(context).read(requiredString(args.fileId, "File ID"), { maxChars: optionalNumber(args.maxChars) }))),
    domainTool("core.files.edit_cells", async (args, context) => ok(await files(context).editCells(requiredString(args.fileId, "File ID"), cellEdits(args.cells)))),
  ];
}

/** "Costs!B7 = 950" as a cell edit: a number, TRUE/FALSE, a formula, text, or nothing to empty the cell. */
export function parseCellEdit(entry: string): FileCellEdit {
  const match = /^\s*(?:(.+)!)?\s*\$?([A-Za-z]{1,3})\$?(\d+)\s*=\s?([\s\S]*)$/.exec(entry);
  if (!match) throw new Error(`"${entry}" is not a cell change. Write it as "B7 = 950".`);
  const sheet = (match[1] || "").trim().replace(/^'([\s\S]*)'$/, "$1") || undefined;
  const cell = `${match[2]!.toUpperCase()}${match[3]}`;
  const raw = match[4]!.replace(/\s+$/, "");
  if (raw === "") return { sheet, cell, value: null };
  if (raw.startsWith("=") && raw.length > 1) return { sheet, cell, formula: raw };
  if (raw.startsWith("'")) return { sheet, cell, value: raw.slice(1) };
  if (/^(true|false)$/i.test(raw)) return { sheet, cell, value: raw.toLowerCase() === "true" };
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(raw)) return { sheet, cell, value: Number(raw) };
  return { sheet, cell, value: raw };
}

function cellEdits(input: unknown): FileCellEdit[] {
  if (!Array.isArray(input) || input.length === 0) throw new Error("Give at least one cell to change.");
  return input.map((item) => parseCellEdit(typeof item === "string" ? item : ""));
}
