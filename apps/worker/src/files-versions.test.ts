import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  completeDriveMultipartUpload,
  createDriveMultipartUpload,
  deleteDriveFile,
  deleteDriveFileVersion,
  editDriveSheetCells,
  getDriveFileContentResponse,
  getDriveFileVersionContentResponse,
  listDriveFileVersions,
  listDriveItems,
  purgeDriveTrash,
  readDriveFileText,
  restoreDriveFileVersion,
  saveDriveFileSheet,
  saveDriveFileText,
  searchDriveFiles,
  uploadDriveFiles,
  uploadDriveMultipartPart,
} from "./files";
import { sqliteD1 } from "./test-support/sqlite-d1";
import type { Env } from "./types";

const migration = (name: string) =>
  readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8");

// drive_files as 0088 rebuilt it (only ready files hold a name), without that migration's table copying.
const filesTable = /CREATE TABLE drive_files_0088_new \([\s\S]*?\n\);/
  .exec(migration("0088_drive_files_reuse_trashed_names"))![0]
  .replace("drive_files_0088_new", "drive_files");

// The two large-upload tables from 0029, without the unrelated tables beside them.
const multipartTables = migration("0029_social_media_delivery")
  .match(/CREATE TABLE IF NOT EXISTS drive_multipart_(?:uploads|parts) \([\s\S]*?\n\);/g)!
  .join("\n");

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
  ${multipartTables}
`;

function createEnv() {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  const parts = new Map<string, Uint8Array[]>();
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
    async createMultipartUpload(key: string) {
      parts.set(key, []);
      return { uploadId: `r2-${key}`, abort: async () => void parts.delete(key) };
    },
    resumeMultipartUpload(key: string) {
      return {
        async uploadPart(partNumber: number, body: ReadableStream) {
          parts.get(key)![partNumber - 1] = new Uint8Array(await new Response(body).arrayBuffer());
          return { partNumber, etag: `part-${partNumber}` };
        },
        async complete() {
          const bytes = new Uint8Array(await new Blob(parts.get(key) as BlobPart[]).arrayBuffer());
          objects.set(key, { bytes, contentType: "" });
          return { size: bytes.byteLength, httpEtag: `"multipart-${bytes.byteLength}"` };
        },
        abort: async () => void parts.delete(key),
      };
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

const fileText = async (env: Env, fileId: string) =>
  (await getDriveFileContentResponse(env, "owner", fileId)).text();

const versions = async (env: Env, fileId: string) => (await listDriveFileVersions(env, "owner", fileId)).versions;

async function replaceUpload(env: Env, name: string, text: string) {
  const form = new FormData();
  form.set("files", new File([text], name, { type: "text/plain" }));
  form.set("onConflict", "replace");
  return (await uploadDriveFiles(env, "owner", form)).files[0]!;
}

describe("Files version history", () => {
  it("keeps what a save replaced, newest first", async () => {
    const { env } = createEnv();
    const file = await upload(env, "plan.txt", "one");
    await saveDriveFileText(env, "owner", file.id, "two two", {});
    await saveDriveFileText(env, "owner", file.id, "three", {});

    const list = await versions(env, file.id);
    expect(list.map((version) => version.size)).toEqual([7, 3]);
    expect(list[0]!.savedAt).toBeTruthy();
    const older = await getDriveFileVersionContentResponse(env, "owner", file.id, list[1]!.id);
    expect(await older.text()).toBe("one");
    expect(await fileText(env, file.id)).toBe("three");
  });

  it("adds no version when a save changes nothing", async () => {
    const { env, objects } = createEnv();
    const file = await upload(env, "plan.txt", "same");
    await saveDriveFileText(env, "owner", file.id, "same", {});
    expect(await versions(env, file.id)).toEqual([]);
    expect(objects.size).toBe(1);
  });

  it("restores a version without losing what it replaced", async () => {
    const { env } = createEnv();
    const file = await upload(env, "plan.txt", "first draft");
    await saveDriveFileText(env, "owner", file.id, "second draft", {});
    const [first] = await versions(env, file.id);

    const restored = await restoreDriveFileVersion(env, "owner", file.id, first!.id);
    expect(restored.file.size).toBe(11);
    expect(await fileText(env, file.id)).toBe("first draft");
    expect((await listDriveItems(env, "owner", { q: "first draft" })).files.map((item) => item.id)).toEqual([file.id]);
    const after = await versions(env, file.id);
    expect(after).toHaveLength(1);
    expect(await (await getDriveFileVersionContentResponse(env, "owner", file.id, after[0]!.id)).text()).toBe("second draft");
  });

  it("makes a re-upload a new version of the same file when asked to replace", async () => {
    const { env } = createEnv();
    const file = await upload(env, "plan.txt", "old upload");

    const replaced = await replaceUpload(env, "plan.txt", "new upload!");
    expect(replaced.id).toBe(file.id);
    expect(replaced.size).toBe(11);
    expect(await fileText(env, file.id)).toBe("new upload!");
    expect((await listDriveItems(env, "owner", {})).files).toHaveLength(1);
    const list = await versions(env, file.id);
    expect(list).toHaveLength(1);
    expect(await (await getDriveFileVersionContentResponse(env, "owner", file.id, list[0]!.id)).text()).toBe("old upload");
  });

  it("makes a large re-upload a new version of the same file", async () => {
    const { env, db } = createEnv();
    const file = await upload(env, "clip.txt", "old clip");
    const text = "a much longer new clip";

    const { upload: started } = await createDriveMultipartUpload(env, "owner", {
      filename: "clip.txt",
      size: text.length,
      mimeType: "text/plain",
      onConflict: "replace",
    });
    await uploadDriveMultipartPart(env, "owner", started.id, "1", new Blob([text]).stream(), {
      contentLength: String(text.length),
      contentRange: `bytes 0-${text.length - 1}/${text.length}`,
    });
    const done = await completeDriveMultipartUpload(env, "owner", started.id);
    expect(done.file.id).toBe(file.id);
    expect(done.file.size).toBe(text.length);
    expect(await fileText(env, file.id)).toBe(text);
    const list = await versions(env, file.id);
    expect(list).toHaveLength(1);
    expect(await (await getDriveFileVersionContentResponse(env, "owner", file.id, list[0]!.id)).text()).toBe("old clip");
    // Asking again gives the same file, and no half-made file is left behind.
    expect((await completeDriveMultipartUpload(env, "owner", started.id)).file.id).toBe(file.id);
    const rows = await db.prepare("SELECT COUNT(*) AS n FROM drive_files").first<{ n: number }>();
    expect(rows!.n).toBe(1);
  });

  it("still refuses a same-named upload that did not ask to replace", async () => {
    const { env } = createEnv();
    await upload(env, "plan.txt", "old");
    await expect(upload(env, "plan.txt", "new")).rejects.toMatchObject({ status: 409 });
  });

  it("deletes one version and its contents, and only for the file it belongs to", async () => {
    const { env, objects } = createEnv();
    const file = await upload(env, "plan.txt", "one");
    const other = await upload(env, "other.txt", "other");
    await saveDriveFileText(env, "owner", file.id, "two", {});
    const [version] = await versions(env, file.id);
    expect(objects.size).toBe(3);

    await expect(deleteDriveFileVersion(env, "owner", other.id, version!.id)).rejects.toMatchObject({ status: 404 });
    await expect(restoreDriveFileVersion(env, "owner", other.id, version!.id)).rejects.toMatchObject({ status: 404 });
    await deleteDriveFileVersion(env, "owner", file.id, version!.id);
    expect(await versions(env, file.id)).toEqual([]);
    expect(objects.size).toBe(2);
    expect(await fileText(env, file.id)).toBe("two");
  });

  it("removes a file's versions when it is deleted for good", async () => {
    const { env, db, objects } = createEnv();
    const file = await upload(env, "plan.txt", "one");
    await saveDriveFileText(env, "owner", file.id, "two", {});
    await deleteDriveFile(env, "owner", file.id);
    expect(objects.size).toBe(2);

    await purgeDriveTrash(env, "owner", { fileId: file.id });
    expect(objects.size).toBe(0);
    const left = await db.prepare("SELECT COUNT(*) AS n FROM drive_file_versions").first<{ n: number }>();
    expect(left!.n).toBe(0);
  });

  it("keeps contents the assistant still uses when their version is deleted", async () => {
    const { env, db, objects } = createEnv();
    const file = await upload(env, "shared.txt", "original");
    const key = [...objects.keys()][0]!;
    await db.prepare("INSERT INTO assistant_attachments (id, owner_id, storage_key, status) VALUES ('a', 'owner', ?, 'ready')").bind(key).run();
    await saveDriveFileText(env, "owner", file.id, "edited", {});
    const [version] = await versions(env, file.id);

    await deleteDriveFileVersion(env, "owner", file.id, version!.id);
    expect(new TextDecoder().decode(objects.get(key)!.bytes)).toBe("original");
  });

  it("keeps the newest 100 versions of a file", async () => {
    const { env, objects } = createEnv();
    const file = await upload(env, "busy.txt", "v0");
    for (let index = 1; index <= 102; index += 1) {
      await saveDriveFileText(env, "owner", file.id, `v${index}`, {});
    }
    const list = await versions(env, file.id);
    expect(list).toHaveLength(100);
    expect(objects.size).toBe(101);
    expect(await (await getDriveFileVersionContentResponse(env, "owner", file.id, list[0]!.id)).text()).toBe("v101");
    expect(await (await getDriveFileVersionContentResponse(env, "owner", file.id, list[99]!.id)).text()).toBe("v2");
  });

  it("keeps one version for a run of autosaves from the same editing session", async () => {
    const { env, objects } = createEnv();
    const file = await upload(env, "doc.md", "start");
    for (const text of ["start a", "start ab", "start abc"]) {
      await saveDriveFileText(env, "owner", file.id, text, { editSession: "session-0001" });
    }

    const list = await versions(env, file.id);
    expect(list).toHaveLength(1);
    expect(await (await getDriveFileVersionContentResponse(env, "owner", file.id, list[0]!.id)).text()).toBe("start");
    expect(await fileText(env, file.id)).toBe("start abc");
    // The in-between autosaves are not left behind in storage.
    expect(objects.size).toBe(2);
  });

  it("starts a new version when an editing session has run for ten minutes", async () => {
    const { env, db } = createEnv();
    const file = await upload(env, "doc.md", "start");
    await saveDriveFileText(env, "owner", file.id, "first", { editSession: "session-0001" });
    await db.prepare("UPDATE drive_file_versions SET created_at = datetime('now', '-11 minutes')").run();
    await saveDriveFileText(env, "owner", file.id, "second", { editSession: "session-0001" });

    expect(await versions(env, file.id)).toHaveLength(2);
  });

  it("keeps a version for each editing session and for every plain save", async () => {
    const { env } = createEnv();
    const file = await upload(env, "doc.md", "start");
    await saveDriveFileText(env, "owner", file.id, "one", { editSession: "session-0001" });
    await saveDriveFileText(env, "owner", file.id, "two", { editSession: "session-0002" });
    await saveDriveFileText(env, "owner", file.id, "three", {});
    await saveDriveFileText(env, "owner", file.id, "four", {});

    expect(await versions(env, file.id)).toHaveLength(4);
  });

  it("keeps a restored version when the same session goes on editing", async () => {
    const { env } = createEnv();
    const file = await upload(env, "doc.md", "start");
    await saveDriveFileText(env, "owner", file.id, "draft", { editSession: "session-0001" });
    const [first] = await versions(env, file.id);
    await restoreDriveFileVersion(env, "owner", file.id, first!.id);
    await saveDriveFileText(env, "owner", file.id, "start again", { editSession: "session-0001" });

    const texts = await Promise.all(
      (await versions(env, file.id)).map(async (version) =>
        (await getDriveFileVersionContentResponse(env, "owner", file.id, version.id)).text(),
      ),
    );
    expect(texts.sort()).toEqual(["draft", "start"]);
  });

  it("takes an empty Markdown file, which is how a new doc starts", async () => {
    const { env } = createEnv();
    const file = await upload(env, "Untitled doc.md", "");
    expect(file.previewKind).toBe("markdown");
    await saveDriveFileText(env, "owner", file.id, "# Hello", { editSession: "session-0001" });
    expect(await fileText(env, file.id)).toBe("# Hello");
  });

  async function sheetBytes(cost: number): Promise<ArrayBuffer> {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Costs");
    sheet.getCell("A1").value = "Teapot";
    sheet.getCell("B1").value = cost;
    sheet.getCell("B2").value = { formula: "B1*2", result: cost * 2 };
    return (await book.xlsx.writeBuffer()) as ArrayBuffer;
  }

  async function uploadSheet(env: Env, name = "budget.xlsx") {
    const form = new FormData();
    form.set("files", new File([await sheetBytes(12)], name));
    return (await uploadDriveFiles(env, "owner", form)).files[0]!;
  }

  it("saves a sheet as a new version and makes its cells searchable", async () => {
    const { env } = createEnv();
    const file = await uploadSheet(env);
    const saved = await saveDriveFileSheet(env, "owner", file.id, await sheetBytes(15), { ifMatch: file.etag });

    expect(saved.file.id).toBe(file.id);
    expect(await versions(env, file.id)).toHaveLength(1);
    const found = await searchDriveFiles(env, "owner", { q: "Teapot" });
    expect(found.files.map((match) => match.id)).toEqual([file.id]);
  });

  it("refuses a sheet save that is stale, not a workbook, or for another kind of file", async () => {
    const { env } = createEnv();
    const file = await uploadSheet(env);
    await expect(
      saveDriveFileSheet(env, "owner", file.id, await sheetBytes(15), { ifMatch: '"other"' }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      saveDriveFileSheet(env, "owner", file.id, new TextEncoder().encode("not a workbook").buffer as ArrayBuffer, {}),
    ).rejects.toMatchObject({ status: 400 });
    const text = await upload(env, "notes.txt", "hello");
    await expect(saveDriveFileSheet(env, "owner", text.id, await sheetBytes(1), {})).rejects.toMatchObject({
      status: 415,
    });
    expect(await versions(env, file.id)).toHaveLength(0);
  });

  it("lets the assistant read a sheet and change cells, keeping the version before", async () => {
    const { env } = createEnv();
    const file = await uploadSheet(env);
    expect((await readDriveFileText(env, "owner", file.id)).text).toBe(
      "# Costs\nA1: Teapot\tB1: 12\nB2: 24 (=B1*2)",
    );

    const result = await editDriveSheetCells(env, "owner", file.id, [
      { cell: "B1", value: 20 },
      { sheet: "Costs", cell: "A3", value: "Checked" },
    ]);
    expect(result.changed).toBe(2);
    const after = (await readDriveFileText(env, "owner", file.id)).text;
    expect(after).toContain("B1: 20");
    expect(after).toContain("A3: Checked");
    expect(after).toContain("B2: (=B1*2, not worked out yet)");
    expect(await versions(env, file.id)).toHaveLength(1);

    const text = await upload(env, "notes.txt", "hello");
    await expect(editDriveSheetCells(env, "owner", text.id, [{ cell: "A1", value: 1 }])).rejects.toMatchObject({
      status: 415,
    });
    await expect(editDriveSheetCells(env, "owner", file.id, [])).rejects.toMatchObject({ status: 400 });
  });
});
