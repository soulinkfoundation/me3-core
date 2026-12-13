import { ApiError, api } from "../api";
import { uploadDriveFiles } from "./drive-upload";
import { fetchAllJournalArticles } from "./journalNotesList";

// Imports a folder picked in the browser (an Obsidian vault or any folder of Markdown).
// A folder with top-level "Notes" and "Files" folders is read as laid out for ME3:
//   Notes/<project>/<note folder>/<title>.md   Files/<any folders>/<file>
// Any other folder is read as is: Markdown becomes notes, everything else goes to Files.
// For notes the first folder names the project and the rest the note folder ("a / b"),
// since notes sit at most one folder deep inside a project. Running it again skips
// notes and files that are already there, so a stopped import can simply be rerun.

export type ImportFile = Pick<File, "name" | "size"> & { webkitRelativePath: string };

export type PlannedNote<F extends ImportFile = ImportFile> = {
  file: F;
  path: string;
  project: string | null;
  folder: string | null;
  title: string;
};

export type PlannedFile<F extends ImportFile = ImportFile> = {
  file: F;
  path: string;
  folders: string[];
};

export type FolderImportPlan<F extends ImportFile = ImportFile> = {
  rootName: string;
  layout: "staged" | "as-is";
  notes: PlannedNote<F>[];
  files: PlannedFile<F>[];
  projects: string[];
};

const MARKDOWN = /\.(md|markdown|mdown)$/i;
const SKIPPED_NAMES = new Set([".ds_store", "thumbs.db", "desktop.ini"]);

function segmentsOf(file: ImportFile): string[] {
  return (file.webkitRelativePath || file.name).split("/").filter(Boolean);
}

function hidden(segments: string[]): boolean {
  return segments.some((segment) => segment.startsWith(".") || SKIPPED_NAMES.has(segment.toLowerCase()));
}

// Two folder levels name the note folder ("Old writing / atmom"); deeper folders are folded into it.
const NOTE_FOLDER_LEVELS = 2;

function notePlacement(dirs: string[]): { project: string | null; folder: string | null; folded: string[] } {
  return {
    project: dirs[0] ?? null,
    folder: dirs.slice(1, 1 + NOTE_FOLDER_LEVELS).join(" / ") || null,
    folded: dirs.slice(1 + NOTE_FOLDER_LEVELS),
  };
}

// Notes that end up with the same title in one folder would be skipped as already imported,
// so later ones get the folder they were folded out of, or a number.
function uniqueTitles(notes: Array<PlannedNote & { folded: string[] }>): void {
  const taken = new Set<string>();
  const slot = (note: PlannedNote) => [note.project, note.folder, note.title.toLowerCase()].join("\u0000");
  for (const note of notes) {
    if (taken.has(slot(note)) && note.folded.length) note.title = `${note.title} (${note.folded.join(" / ")})`;
    for (let n = 2; taken.has(slot(note)); n += 1) note.title = `${note.title.replace(/ \(\d+\)$/, "")} (${n})`;
    taken.add(slot(note));
  }
}

export function planFolderImport<F extends ImportFile>(files: readonly F[]): FolderImportPlan<F> {
  const entries = files
    .map((file) => ({ file, segments: segmentsOf(file) }))
    .filter(({ segments }) => segments.length > 1 && !hidden(segments.slice(1)));
  const rootName = entries[0]?.segments[0] ?? "Import";
  const topLevel = (segments: string[]) => segments.length > 2 ? segments[1]!.toLowerCase() : "";
  const staged = entries.some(({ segments }) => ["notes", "files"].includes(topLevel(segments)));
  const notes: Array<PlannedNote<F> & { folded: string[] }> = [];
  const planned: PlannedFile<F>[] = [];

  for (const { file, segments } of entries) {
    const inner = segments.slice(1);
    const path = inner.join("/");
    const name = inner[inner.length - 1]!;
    if (staged) {
      const area = inner[0]!.toLowerCase();
      if (inner.length < 2 || (area !== "notes" && area !== "files")) continue;
      const dirs = inner.slice(1, -1);
      if (area === "notes" && MARKDOWN.test(name)) {
        notes.push({ file, path, ...notePlacement(dirs), title: name.replace(MARKDOWN, "") });
      } else {
        planned.push({ file, path, folders: area === "files" ? dirs : ["Notes attachments", ...dirs] });
      }
      continue;
    }
    const dirs = inner.slice(0, -1);
    if (MARKDOWN.test(name)) notes.push({ file, path, ...notePlacement(dirs), title: name.replace(MARKDOWN, "") });
    else planned.push({ file, path, folders: [rootName, ...dirs] });
  }

  const byPath = (a: { path: string }, b: { path: string }) => a.path.localeCompare(b.path);
  notes.sort(byPath);
  planned.sort(byPath);
  uniqueTitles(notes);
  const projects = [...new Set(notes.map((note) => note.project).filter((name): name is string => Boolean(name)))];
  return {
    rootName,
    layout: staged ? "staged" : "as-is",
    notes: notes.map(({ folded: _folded, ...note }) => note),
    files: planned,
    projects,
  };
}

export type FolderImportProgress = { done: number; total: number; current: string };
export type FolderImportResult = {
  notesCreated: number;
  filesUploaded: number;
  skipped: number;
  projectsCreated: string[];
  failures: Array<{ path: string; message: string }>;
};

type Project = { id: string; name: string };
type NoteFolder = { id: string; name: string; projectId: string | null };
type NoteSummary = { title: string | null; projectId?: string | null; folderId?: string | null };
type DriveFolder = { id: string; name: string; parentId: string | null };

const key = (...parts: Array<string | null | undefined>) => parts.map((part) => (part ?? "").trim().toLowerCase()).join("\u0000");
const message = (error: unknown) => error instanceof Error ? error.message : "Import failed";

export async function runFolderImport(
  plan: FolderImportPlan<ImportFile & File>,
  onProgress: (progress: FolderImportProgress) => void,
  signal?: AbortSignal,
): Promise<FolderImportResult> {
  const result: FolderImportResult = { notesCreated: 0, filesUploaded: 0, skipped: 0, projectsCreated: [], failures: [] };
  const total = plan.notes.length + plan.files.length;
  let done = 0;
  const step = (current: string) => onProgress({ done: ++done, total, current });

  const [projectList, folderList, noteList, driveList] = await Promise.all([
    plan.projects.length ? api.get<{ projects: Project[] }>("/mission-control/projects").then((r) => r.projects || []) : Promise.resolve([] as Project[]),
    plan.notes.length ? api.get<{ folders: NoteFolder[] }>("/journal/folders").then((r) => r.folders || []) : Promise.resolve([] as NoteFolder[]),
    plan.notes.length ? fetchAllJournalArticles<NoteSummary>("preview=1") : Promise.resolve([] as NoteSummary[]),
    plan.files.length ? api.get<{ folders: DriveFolder[] }>("/files/folders").then((r) => r.folders || []) : Promise.resolve([] as DriveFolder[]),
  ]);

  const projects = new Map(projectList.map((project) => [key(project.name), project.id]));
  const noteFolders = new Map(folderList.map((folder) => [key(folder.projectId, folder.name), folder.id]));
  const existingNotes = new Set(noteList.map((note) => key(note.projectId, note.folderId, note.title)));
  const driveFolders = new Map(driveList.map((folder) => [key(folder.parentId, folder.name), folder.id]));

  async function projectId(name: string | null): Promise<string | null> {
    if (!name) return null;
    const known = projects.get(key(name));
    if (known) return known;
    const response = await api.post<{ project: Project }>("/mission-control/projects", { name });
    projects.set(key(name), response.project.id);
    result.projectsCreated.push(name);
    return response.project.id;
  }

  async function noteFolderId(project: string | null, name: string | null): Promise<string | null> {
    if (!name) return null;
    const known = noteFolders.get(key(project, name));
    if (known) return known;
    const response = await api.post<{ folder: NoteFolder }>("/journal/folders", { name, projectId: project });
    noteFolders.set(key(project, name), response.folder.id);
    return response.folder.id;
  }

  async function driveFolderId(path: string[]): Promise<string | null> {
    let parentId: string | null = null;
    for (const name of path) {
      const known = driveFolders.get(key(parentId, name));
      if (known) { parentId = known; continue; }
      const response: { folder: DriveFolder } = await api.post("/files/folders", { name, parentId });
      driveFolders.set(key(parentId, name), response.folder.id);
      parentId = response.folder.id;
    }
    return parentId;
  }

  for (const note of plan.notes) {
    signal?.throwIfAborted();
    try {
      const project = await projectId(note.project);
      const folder = await noteFolderId(project, note.folder);
      if (existingNotes.has(key(project, folder, note.title))) result.skipped += 1;
      else {
        const body = await note.file.text();
        await api.post("/journal/articles", { title: note.title, body, bodyFormat: "markdown", projectId: project, folderId: folder });
        existingNotes.add(key(project, folder, note.title));
        result.notesCreated += 1;
      }
    } catch (error) {
      result.failures.push({ path: note.path, message: message(error) });
    }
    step(note.path);
  }

  for (const entry of plan.files) {
    signal?.throwIfAborted();
    try {
      const folderId = await driveFolderId(entry.folders);
      await uploadDriveFiles([entry.file], { folderId });
      result.filesUploaded += 1;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) result.skipped += 1;
      else result.failures.push({ path: entry.path, message: message(error) });
    }
    step(entry.path);
  }

  return result;
}
