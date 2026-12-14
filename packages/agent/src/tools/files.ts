import type { AgentTool, AgentToolContext } from "../types";
import { domainTool, ok, optionalNumber, optionalString, requiredString, services } from "./common";

const READABLE_TYPES = new Set(["text", "markdown", "csv"]);

function files(context: AgentToolContext) {
  const service = services(context).files;
  if (!service) throw new Error("Files is unavailable.");
  return service;
}

// Files: the assistant finds the owner's files and reads text ones. It never uploads, moves, renames or deletes.
export function filesTools(): AgentTool[] {
  return [
    domainTool("core.files.search", async (args, context) => {
      const result = await files(context).search({ query: optionalString(args.query), folder: optionalString(args.folder), limit: optionalNumber(args.limit) });
      return ok({ files: result.files.map(file => ({ ...file, canRead: READABLE_TYPES.has(file.type) })), shown: result.files.length });
    }),
    domainTool("core.files.read", async (args, context) => ok(await files(context).read(requiredString(args.fileId, "File ID"), { maxChars: optionalNumber(args.maxChars) }))),
  ];
}
