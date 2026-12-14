import type { AgentFilesServices } from "../../../packages/agent/src/tools/services";
import { editDriveSheetCells, readDriveFileText, searchDriveFiles } from "./files";
import type { Env } from "./types";

/** Files for the assistant: find the owner's files, read text ones and sheets, and change cells in sheets. It never uploads, moves, renames or deletes. */
export function createAgentFilesServices(env: Env, ownerId: string): AgentFilesServices {
  // DriveInputError messages are written for the owner, so they reach the model as the tool's error unchanged.
  return {
    search: (input) => searchDriveFiles(env, ownerId, { q: input.query, folder: input.folder, limit: input.limit }),
    read: (fileId, options) => readDriveFileText(env, ownerId, fileId, { maxChars: options.maxChars }),
    editCells: (fileId, cells) => editDriveSheetCells(env, ownerId, fileId, cells),
  };
}
