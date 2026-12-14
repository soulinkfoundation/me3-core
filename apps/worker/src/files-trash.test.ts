import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createDriveFolder,
  deleteDriveFile,
  deleteDriveFolder,
  getDriveFileContentResponse,
  listDriveFolders,
  listDriveItems,
  listDriveTrash,
  purgeDriveTrash,
  purgeExpiredDriveTrash,
  readDriveFileText,
  restoreDriveFile,
  restoreDriveFolder,
  saveDriveFileText,
  searchDriveFiles,
  uploadDriveFiles,
} from "./files";
import { sqliteD1 } from "./test-support/sqlite-d1";
import type { Env } from "./types";

const migration = (name: string) =>
  readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8");

// drive_files as 0088 rebuilt it (only ready files hold a name), without that migration's table copying.
const filesTable = /CREATE TABLE drive_files_0088_new \([\s\S]*?\n\);/
  .exec(migration("0088_drive_files_reuse_trashed_names"))![0]
  .replace("drive_files_0088_new", "drive_files");

const SCHEMA = `
  CREATE TABLE owner_profile (id TEXT PRIMARY KEY);
  INSERT INTO owner_profile (id) VALUES ('owner');
  CREATE TABLE assistant_attachments (id TEXT PRIMARY KEY, owner_id TEXT, storage_key TEXT, status TEXT);
  ${migration("0012_drive_files")}
  DROP TABLE drive_files;
  ${filesTable}
  CREATE UNIQUE INDEX idx_drive_files_root_filename ON drive_files(owner_id, filename)
    WHERE folder_id IS NULL AND status = 'ready';
  CREATE UNIQUE INDEX idx_drive_files_folder_filename ON drive_files(owner_id, folder_id, filename)
    WHERE folder_id IS NOT NULL AND status = 'ready';
  ${migration("0115_drive_trash")}
  ${migration("0116_drive_file_versions")}
`;

function createEnv() {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  const bucket = {
    async put(key: string, value: ArrayBuffer | string, options?: { httpMetadata?: { contentType?: string } }) {
      const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
      objects.set(key, { bytes, contentType: options?.httpMetadata?.contentType || "" });
      return { httpEtag: `"etag-${objects.size}-${bytes.byteLength}-${Math.random()}"` };
    },
    async get(key: string) {
      const object = objects.get(key);
      if (!object) return null;
      return {
        size: object.bytes.byteLength,
        httpEtag: '"etag"',
        body: object.bytes,
        writeHttpMetadata(headers: Headers) {
          if (object.contentType) headers.set("Content-Type", object.contentType);
        },
        text: async () => new TextDecoder().decode(object.bytes),
        arrayBuffer: async () => object.bytes.buffer,
      };
    },
    async head(key: string) {
      return objects.has(key) ? { size: objects.get(key)!.bytes.byteLength } : null;
    },
    async delete(keys: string | string[]) {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
  };
  const db = sqliteD1(SCHEMA);
  const env = { DB: db, SITE_ASSETS: bucket } as unknown as Env;
  return { env, db, objects };
}

async function upload(env: Env, name: string, text: string, folderId?: string) {
  const form = new FormData();
  form.set("files", new File([text], name, { type: name.endsWith(".csv") ? "text/csv" : "text/plain" }));
  if (folderId) form.set("folderId", folderId);
  return (await uploadDriveFiles(env, "owner", form)).files[0]!;
}

const folder = async (env: Env, name: string, parentId: string | null = null) =>
  (await createDriveFolder(env, "owner", { name, parentId })).folder;

const fileText = async (env: Env, fileId: string) =>
  (await getDriveFileContentResponse(env, "owner", fileId)).text();

const age = (db: D1Database, table: string, id: string, days: number) =>
  db.prepare(`UPDATE ${table} SET trashed_at = datetime('now', ?) WHERE id = ?`).bind(`-${days} days`, id).run();

describe("Files Trash", () => {
  it("keeps a deleted file's contents and gives them back on restore", async () => {
    const { env, objects } = createEnv();
    const file = await upload(env, "plan.txt", "the plan");

    await deleteDriveFile(env, "owner", file.id);
    expect(objects.size).toBe(1);
    expect((await listDriveItems(env, "owner", {})).files).toEqual([]);
    const trash = await listDriveTrash(env, "owner");
    expect(trash.files.map((item) => item.filename)).toEqual(["plan.txt"]);
    expect(trash.files[0]!.trashedAt).toBeTruthy();

    await restoreDriveFile(env, "owner", file.id);
    expect((await listDriveItems(env, "owner", {})).files.map((item) => item.filename)).toEqual(["plan.txt"]);
    expect(await fileText(env, file.id)).toBe("the plan");
    expect((await listDriveTrash(env, "owner")).files).toEqual([]);
  });

  it("renames a restored file when its name was taken meanwhile", async () => {
    const { env } = createEnv();
    const first = await upload(env, "plan.txt", "old");
    await deleteDriveFile(env, "owner", first.id);
    await upload(env, "plan.txt", "new");

    const restored = await restoreDriveFile(env, "owner", first.id);
    expect(restored.file.filename).toBe("plan (2).txt");
    expect(await fileText(env, first.id)).toBe("old");
  });

  it("deleting a folder for good takes the files deleted from it earlier", async () => {
    const { env } = createEnv();
    const work = await folder(env, "Work");
    const file = await upload(env, "plan.txt", "x", work.id);
    await deleteDriveFile(env, "owner", file.id);
    await deleteDriveFolder(env, "owner", work.id);
    await purgeDriveTrash(env, "owner", { folderId: work.id });

    const restored = await restoreDriveFile(env, "owner", file.id).catch((error) => error);
    expect(restored).toBeInstanceOf(Error);
  });

  it("deleting a folder frees its name and restore brings back the whole folder", async () => {
    const { env } = createEnv();
    const work = await folder(env, "Work");
    const drafts = await folder(env, "Drafts", work.id);
    const inner = await folder(env, "Old", drafts.id);
    const kept = await upload(env, "a.txt", "a", drafts.id);
    const deep = await upload(env, "b.txt", "b", inner.id);
    const earlier = await upload(env, "gone.txt", "gone", drafts.id);
    await deleteDriveFile(env, "owner", earlier.id);

    await deleteDriveFolder(env, "owner", drafts.id);
    // The name is free again under the same parent.
    const replacement = await folder(env, "Drafts", work.id);
    expect((await listDriveFolders(env, "owner")).folders.map((item) => item.name).sort()).toEqual(["Drafts", "Work"]);

    // Trash shows the folder once, under its own name, not its contents.
    const trash = await listDriveTrash(env, "owner");
    expect(trash.folders.map((item) => item.name)).toEqual(["Drafts"]);
    expect(trash.files).toEqual([]);

    const restored = await restoreDriveFolder(env, "owner", drafts.id);
    expect(restored.folder.name).toBe("Drafts (2)");
    expect(restored.folder.parentId).toBe(work.id);
    const folders = (await listDriveFolders(env, "owner")).folders;
    expect(folders.map((item) => item.path).sort()).toEqual(["Work", "Work/Drafts", "Work/Drafts-(2)", "Work/Drafts-(2)/Old"]);
    expect((await listDriveItems(env, "owner", { folderId: drafts.id })).files.map((item) => item.id)).toEqual([kept.id]);
    expect(await fileText(env, deep.id)).toBe("b");
    expect(replacement.id).not.toBe(drafts.id);
    // The file deleted on its own before the folder stays in Trash.
    expect((await listDriveTrash(env, "owner")).files.map((item) => item.id)).toEqual([earlier.id]);
  });

  it("restores a folder to the top level when its parent is in Trash", async () => {
    const { env } = createEnv();
    const work = await folder(env, "Work");
    const drafts = await folder(env, "Drafts", work.id);
    await deleteDriveFolder(env, "owner", drafts.id);
    await deleteDriveFolder(env, "owner", work.id);

    // Only the outer folder is listed while both are in Trash.
    expect((await listDriveTrash(env, "owner")).folders.map((item) => item.name)).toEqual(["Work"]);
    await restoreDriveFolder(env, "owner", work.id);
    expect((await listDriveTrash(env, "owner")).folders.map((item) => item.name)).toEqual(["Drafts"]);
  });

  it("removes contents for good after 30 days and not before", async () => {
    const { env, db, objects } = createEnv();
    const old = await upload(env, "old.txt", "old");
    const recent = await upload(env, "recent.txt", "recent");
    const stale = await folder(env, "Stale");
    const inside = await upload(env, "inside.txt", "inside", stale.id);
    await deleteDriveFile(env, "owner", old.id);
    await deleteDriveFile(env, "owner", recent.id);
    await deleteDriveFolder(env, "owner", stale.id);
    await age(db, "drive_files", old.id, 31);
    await age(db, "drive_files", recent.id, 29);
    await age(db, "drive_folders", stale.id, 31);
    await age(db, "drive_files", inside.id, 31);

    await purgeExpiredDriveTrash(env);

    expect(objects.size).toBe(1);
    const trash = await listDriveTrash(env, "owner");
    expect(trash.files.map((item) => item.id)).toEqual([recent.id]);
    expect(trash.folders).toEqual([]);
    await expect(restoreDriveFile(env, "owner", old.id)).rejects.toThrow();
    await expect(restoreDriveFolder(env, "owner", stale.id)).rejects.toThrow();
  });

  it("deletes one item for good, or empties Trash", async () => {
    const { env, objects } = createEnv();
    const one = await upload(env, "one.txt", "1");
    const two = await upload(env, "two.txt", "2");
    const box = await folder(env, "Box");
    await upload(env, "three.txt", "3", box.id);
    const live = await upload(env, "live.txt", "live");
    for (const id of [one.id, two.id]) await deleteDriveFile(env, "owner", id);
    await deleteDriveFolder(env, "owner", box.id);

    await purgeDriveTrash(env, "owner", { fileId: one.id });
    expect(objects.size).toBe(3);
    expect((await listDriveTrash(env, "owner")).files.map((item) => item.id)).toEqual([two.id]);

    const result = await purgeDriveTrash(env, "owner", {});
    expect(result.done).toBe(true);
    expect(objects.size).toBe(1);
    expect(await listDriveTrash(env, "owner")).toMatchObject({ files: [], folders: [] });
    expect(await fileText(env, live.id)).toBe("live");
  });

  it("never deletes a live file through a Trash delete", async () => {
    const { env, objects } = createEnv();
    const live = await upload(env, "live.txt", "live");
    await expect(purgeDriveTrash(env, "owner", { fileId: live.id })).rejects.toThrow();
    expect(objects.size).toBe(1);
  });

  it("keeps contents the assistant still uses when a file is purged", async () => {
    const { env, db, objects } = createEnv();
    const file = await upload(env, "shared.txt", "shared");
    const key = [...objects.keys()][0]!;
    await db.prepare("INSERT INTO assistant_attachments (id, owner_id, storage_key, status) VALUES ('a', 'owner', ?, 'ready')").bind(key).run();
    await deleteDriveFile(env, "owner", file.id);
    await purgeDriveTrash(env, "owner", {});
    expect(objects.has(key)).toBe(true);
    expect((await listDriveTrash(env, "owner")).files).toEqual([]);
  });

  it("offers folders deleted before Trash existed, and drops files whose contents are already gone", async () => {
    const { env, db, objects } = createEnv();
    const legacy = await folder(env, "Legacy");
    const kept = await upload(env, "kept.txt", "kept", legacy.id);
    const gone = await upload(env, "gone.txt", "gone", legacy.id);
    // The state the old delete left behind, then the migration's backfill.
    const goneKey = [...objects.keys()].find((key) => key.includes("gone.txt"))!;
    objects.delete(goneKey);
    await db.prepare("UPDATE drive_files SET status = 'trashed'").run();
    await db.prepare("UPDATE drive_folders SET status = 'trashed'").run();
    await db.prepare(
      "UPDATE drive_folders SET trashed_name = name, name = id, trashed_at = CURRENT_TIMESTAMP WHERE status = 'trashed' AND trashed_at IS NULL",
    ).run();

    expect((await listDriveTrash(env, "owner")).folders.map((item) => item.name)).toEqual(["Legacy"]);
    await restoreDriveFolder(env, "owner", legacy.id);
    expect((await listDriveItems(env, "owner", { folderId: legacy.id })).files.map((item) => item.id)).toEqual([kept.id]);
    await expect(restoreDriveFile(env, "owner", gone.id)).rejects.toThrow();
  });
});

describe("Saving a text file", () => {
  it("replaces the contents, size and searchable text", async () => {
    const { env } = createEnv();
    const file = await upload(env, "notes.csv", "a,b\n1,2");

    const saved = await saveDriveFileText(env, "owner", file.id, "a,b\n1,2\n3,4\n", { ifMatch: file.etag });
    expect(saved.file.size).toBe(12);
    expect(saved.file.etag).not.toBe(file.etag);
    expect(await fileText(env, file.id)).toBe("a,b\n1,2\n3,4\n");
    expect((await listDriveItems(env, "owner", { q: "3,4" })).files.map((item) => item.id)).toEqual([file.id]);
  });

  it("refuses to overwrite a newer version", async () => {
    const { env } = createEnv();
    const file = await upload(env, "notes.txt", "one");
    await saveDriveFileText(env, "owner", file.id, "two", { ifMatch: file.etag });
    await expect(saveDriveFileText(env, "owner", file.id, "three", { ifMatch: file.etag })).rejects.toMatchObject({ status: 409 });
    expect(await fileText(env, file.id)).toBe("two");
  });

  it("refuses files that are not text", async () => {
    const { env } = createEnv();
    const form = new FormData();
    form.set("files", new File([new Uint8Array([1, 2, 3])], "photo.png", { type: "image/png" }));
    const image = (await uploadDriveFiles(env, "owner", form)).files[0]!;
    await expect(saveDriveFileText(env, "owner", image.id, "text", {})).rejects.toMatchObject({ status: 415 });
  });

  it("leaves the assistant's copy alone when the file shares its storage", async () => {
    const { env, db, objects } = createEnv();
    const file = await upload(env, "shared.txt", "original");
    const key = [...objects.keys()][0]!;
    await db.prepare("INSERT INTO assistant_attachments (id, owner_id, storage_key, status) VALUES ('a', 'owner', ?, 'ready')").bind(key).run();
    await saveDriveFileText(env, "owner", file.id, "edited", {});
    expect(new TextDecoder().decode(objects.get(key)!.bytes)).toBe("original");
    expect(await fileText(env, file.id)).toBe("edited");
  });
});

describe("Finding files", () => {
  it("searches inside subfolders from the folder you are in", async () => {
    const { env } = createEnv();
    const work = await folder(env, "Work");
    const deep = await folder(env, "Deep", work.id);
    const other = await folder(env, "Other");
    const target = await upload(env, "budget.txt", "x", deep.id);
    const elsewhere = await upload(env, "budget-2.txt", "x", other.id);
    const trashed = await upload(env, "budget-old.txt", "x", deep.id);
    await deleteDriveFile(env, "owner", trashed.id);

    expect((await listDriveItems(env, "owner", { q: "budget" })).files.map((item) => item.id).sort()).toEqual([target.id, elsewhere.id].sort());
    expect((await listDriveItems(env, "owner", { q: "budget", folderId: work.id })).files.map((item) => item.id)).toEqual([target.id]);
    // Without a search, a folder lists only what is directly in it.
    expect((await listDriveItems(env, "owner", { folderId: work.id })).files).toEqual([]);
  });

  it("gives the assistant matches with their folder, and a file's text", async () => {
    const { env } = createEnv();
    const work = await folder(env, "Work");
    const file = await upload(env, "budget.txt", "rent 900\nfood 300", work.id);
    await upload(env, "other.txt", "nothing");

    const found = await searchDriveFiles(env, "owner", { q: "rent" });
    expect(found.files).toEqual([expect.objectContaining({ id: file.id, filename: "budget.txt", folder: "Work" })]);
    expect((await searchDriveFiles(env, "owner", { folder: "work" })).files.map((item) => item.id)).toEqual([file.id]);

    const read = await readDriveFileText(env, "owner", file.id, { maxChars: 8 });
    expect(read).toMatchObject({ filename: "budget.txt", text: "rent 900", truncated: true });
  });
});
