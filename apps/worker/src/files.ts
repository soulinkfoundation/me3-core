import { assertStorageRoom, noteStorageWrite, StorageFullError } from "./storage-usage";
import type { Env } from "./types";
import { XlsxError, editXlsxCells, xlsxText, type XlsxCellEdit } from "./xlsx";

export type DrivePreviewKind =
  | "image"
  | "pdf"
  | "text"
  | "markdown"
  | "csv"
  | "spreadsheet"
  | "download";

export type DriveFolder = {
  id: string;
  ownerId: string;
  parentId: string | null;
  name: string;
  path: string;
  status: "active" | "trashed";
  createdAt: string;
  updatedAt: string;
  /** Set while the folder is in Trash. */
  trashedAt?: string;
};

export type DriveFile = {
  id: string;
  ownerId: string;
  folderId: string | null;
  filename: string;
  mimeType: string;
  size: number;
  etag: string | null;
  sha256: string | null;
  status: "uploading" | "ready" | "trashed" | "failed";
  previewKind: DrivePreviewKind;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  /** Set while the file is in Trash. */
  trashedAt?: string;
};

export type DriveItems = {
  ok: true;
  folderId: string | null;
  q: string;
  folders: DriveFolder[];
  files: DriveFile[];
};

export type DriveMultipartUpload = {
  id: string;
  fileId: string;
  filename: string;
  mimeType: string;
  partSize: number;
  totalSize: number;
  status: "uploading" | "completed" | "aborted" | "failed";
  expiresAt: string;
  uploadedParts: Array<{ partNumber: number; etag: string; size: number }>;
};

export type DrivePreview =
  | {
      ok: true;
      file: DriveFile;
      previewKind: "image" | "pdf" | "download" | "spreadsheet";
      truncated: false;
    }
  | {
      ok: true;
      file: DriveFile;
      previewKind: "text" | "markdown" | "csv";
      text: string;
      truncated: boolean;
    };

async function requireStorageRoom(env: Env, bytes: number) {
  try {
    await assertStorageRoom(env, bytes);
  } catch (error) {
    if (error instanceof StorageFullError) throw new DriveInputError(error.message, 413);
    throw error;
  }
}

export class DriveInputError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = "DriveInputError";
  }
}

type DriveFolderRow = {
  id: string;
  owner_id: string;
  parent_id: string | null;
  name: string;
  path: string;
  status: "active" | "trashed";
  created_at: string;
  updated_at: string;
  trashed_at?: string | null;
  trashed_name?: string | null;
  trash_batch?: string | null;
};

type DriveFileRow = {
  id: string;
  owner_id: string;
  folder_id: string | null;
  filename: string;
  mime_type: string;
  size: number | string;
  storage_key: string;
  etag: string | null;
  sha256: string | null;
  status: "uploading" | "ready" | "trashed" | "failed";
  preview_kind: DrivePreviewKind;
  extracted_text: string | null;
  metadata_json: string | null;
  created_at: string;
  updated_at: string;
  trashed_at?: string | null;
  trash_batch?: string | null;
};

type DriveFileVersionRow = {
  id: string;
  file_id: string;
  owner_id: string;
  storage_key: string;
  size: number | string;
  etag: string | null;
  sha256: string | null;
  mime_type: string;
  saved_at: string;
};

type DriveMultipartUploadRow = {
  id: string;
  file_id: string;
  owner_id: string;
  filename: string;
  mime_type: string;
  storage_key: string;
  r2_upload_id: string;
  part_size: number | string;
  total_size: number | string;
  status: DriveMultipartUpload["status"];
  expires_at: string;
};

type DriveMultipartPartRow = {
  part_number: number | string;
  etag: string;
  size: number | string;
};

const MAX_DRIVE_UPLOAD_BYTES = 50 * 1024 * 1024;
export const DRIVE_MULTIPART_PART_BYTES = 10 * 1024 * 1024;
export const MAX_DRIVE_MULTIPART_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;
const DRIVE_MULTIPART_EXPIRY_MS = 24 * 60 * 60 * 1000;
const MAX_PREVIEW_BYTES = 512 * 1024;
// Thumbnails are made once, on first request, and kept beside the bucket's drive files.
const THUMBNAIL_WIDTH = 480;
const THUMBNAIL_QUALITY = 75;
const THUMBNAIL_MAX_SOURCE_BYTES = 70 * 1024 * 1024;
const THUMBNAIL_FALLBACK_MAX_BYTES = 12 * 1024 * 1024;
// A file's bytes never change under the same id, so its thumbnail can be cached for good.
const THUMBNAIL_CACHE_CONTROL = "private, max-age=31536000, immutable";
const MAX_EXTRACTED_TEXT_CHARS = 80_000;
// Text, Markdown and CSV files up to this size can be edited in Files.
export const MAX_EDITABLE_TEXT_BYTES = 5 * 1024 * 1024;
export const TRASH_RETENTION_DAYS = 30;
/** Past this many, a file's oldest versions are removed as new ones arrive. */
export const MAX_VERSIONS_PER_FILE = 100;
const SEARCH_RESULT_LIMIT = 200;
const PURGE_BATCH_FILES = 200;
const PURGE_MAX_FILES_PER_CALL = 1000;
const LEGACY_RESTORE_CHECK_LIMIT = 300;
const ID_CHUNK = 50;
const FOLDER_COLUMNS =
  "id, owner_id, parent_id, name, path, status, created_at, updated_at, trashed_at, trashed_name, trash_batch";
const FILE_COLUMNS =
  `id, owner_id, folder_id, filename, mime_type, size, storage_key, etag, sha256, status,
   preview_kind, extracted_text, metadata_json, created_at, updated_at, trashed_at, trash_batch`;
const MAX_NAME_LENGTH = 160;
const ROOT_FOLDER_ID: string | null = null;

const TEXT_EXTENSIONS = new Set([
  ".txt",
  ".json",
  ".xml",
  ".log",
  ".html",
  ".css",
  ".js",
  ".ts",
  ".tsx",
  ".vue",
  ".yml",
  ".yaml",
]);

const MARKDOWN_EXTENSIONS = new Set([".md", ".markdown", ".mdown"]);
const CSV_EXTENSIONS = new Set([".csv", ".tsv"]);
const SPREADSHEET_EXTENSIONS = new Set([".xls", ".xlsx", ".ods"]);

const SPREADSHEET_MIME_TYPES = new Set([
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.oasis.opendocument.spreadsheet",
]);

export function getDriveStatus(env: Env) {
  return {
    ok: true,
    r2Available: Boolean(env.SITE_ASSETS),
    binding: "SITE_ASSETS" as const,
  };
}

export async function listDriveFolders(
  env: Env,
  ownerId: string,
): Promise<{ ok: true; folders: DriveFolder[] }> {
  const result = await env.DB.prepare(
    `SELECT id, owner_id, parent_id, name, path, status, created_at, updated_at
     FROM drive_folders
     WHERE owner_id = ? AND status = 'active'
     ORDER BY path COLLATE NOCASE ASC, name COLLATE NOCASE ASC`,
  )
    .bind(ownerId)
    .all<DriveFolderRow>();

  return { ok: true, folders: (result.results || []).map(serializeFolder) };
}

export async function createDriveFolder(
  env: Env,
  ownerId: string,
  input: unknown,
): Promise<{ ok: true; folder: DriveFolder }> {
  const body = assertRecord(input, "Folder payload is required");
  const name = normalizeDriveName(body.name, "Folder name");
  const parentId = normalizeOptionalId(body.parentId);
  const parent = parentId ? await requireActiveFolder(env, ownerId, parentId) : null;
  await assertFolderNameAvailable(env, ownerId, parentId, name);

  const id = crypto.randomUUID();
  const path = childFolderPath(parent?.path || "", name);

  try {
    await env.DB.prepare(
      `INSERT INTO drive_folders
         (id, owner_id, parent_id, name, path, status)
       VALUES (?, ?, ?, ?, ?, 'active')`,
    )
      .bind(id, ownerId, parentId, name, path)
      .run();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new DriveInputError("A folder with that name already exists here.", 409);
    }
    throw error;
  }

  const folder = await requireActiveFolder(env, ownerId, id);
  return { ok: true, folder: serializeFolder(folder) };
}

export async function updateDriveFolder(
  env: Env,
  ownerId: string,
  folderIdInput: string,
  input: unknown,
): Promise<{ ok: true; folder: DriveFolder }> {
  const folderId = normalizeRequiredId(folderIdInput, "Folder id");
  const body = assertRecord(input, "Folder payload is required");
  const current = await requireActiveFolder(env, ownerId, folderId);

  const name = Object.prototype.hasOwnProperty.call(body, "name")
    ? normalizeDriveName(body.name, "Folder name")
    : current.name;
  const parentSpecified = Object.prototype.hasOwnProperty.call(body, "parentId");
  const parentId = parentSpecified
    ? normalizeOptionalId(body.parentId)
    : current.parent_id;

  if (parentId === current.id) {
    throw new DriveInputError("A folder cannot be moved inside itself.");
  }

  const parent = parentId ? await requireActiveFolder(env, ownerId, parentId) : null;
  if (parent && (parent.path === current.path || parent.path.startsWith(`${current.path}/`))) {
    throw new DriveInputError("A folder cannot be moved inside one of its subfolders.");
  }

  if (name !== current.name || parentId !== current.parent_id) {
    await assertFolderNameAvailable(env, ownerId, parentId, name, current.id);
  }

  const nextPath = childFolderPath(parent?.path || "", name);
  const oldPath = current.path;

  await env.DB.prepare(
    `UPDATE drive_folders
     SET parent_id = ?, name = ?, path = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND owner_id = ? AND status = 'active'`,
  )
    .bind(parentId, name, nextPath, current.id, ownerId)
    .run();

  if (nextPath !== oldPath) {
    await env.DB.prepare(
      `UPDATE drive_folders
       SET path = ? || substr(path, ?), updated_at = CURRENT_TIMESTAMP
       WHERE owner_id = ? AND status = 'active' AND id != ? AND path LIKE ?`,
    )
      .bind(nextPath, oldPath.length + 1, ownerId, current.id, `${oldPath}/%`)
      .run();
  }

  const folder = await requireActiveFolder(env, ownerId, current.id);
  return { ok: true, folder: serializeFolder(folder) };
}

/** Moves a folder and everything in it to Trash. Nothing is removed from storage. */
export async function deleteDriveFolder(
  env: Env,
  ownerId: string,
  folderIdInput: string,
): Promise<{ ok: true; folderId: string }> {
  const folderId = normalizeRequiredId(folderIdInput, "Folder id");
  const folder = await requireActiveFolder(env, ownerId, folderId);
  const trashedAt = new Date().toISOString();
  // Everything that goes to Trash in this one delete shares a batch, so restore brings back exactly that.
  const batch = crypto.randomUUID();
  const ids = (await folderSubtree(env, ownerId, folder.id, "child.status = 'active'")).map(
    (row) => row.id,
  );

  for (const chunk of chunks(ids, ID_CHUNK)) {
    await env.DB.prepare(
      `UPDATE drive_files
       SET status = 'trashed', trashed_at = ?, trash_batch = ?, updated_at = CURRENT_TIMESTAMP
       WHERE owner_id = ? AND status != 'trashed' AND folder_id IN (${placeholders(chunk)})`,
    )
      .bind(trashedAt, batch, ownerId, ...chunk)
      .run();
    // A folder in Trash gives up its name so a new folder can take it.
    await env.DB.prepare(
      `UPDATE drive_folders
       SET status = 'trashed', trashed_at = ?, trash_batch = ?, trashed_name = name, name = id,
           updated_at = CURRENT_TIMESTAMP
       WHERE owner_id = ? AND status = 'active' AND id IN (${placeholders(chunk)})`,
    )
      .bind(trashedAt, batch, ownerId, ...chunk)
      .run();
  }

  return { ok: true, folderId: folder.id };
}

export async function listDriveItems(
  env: Env,
  ownerId: string,
  options: { folderId?: string | null; q?: string | null },
): Promise<DriveItems> {
  const folderId = normalizeOptionalId(options.folderId);
  if (folderId) await requireActiveFolder(env, ownerId, folderId);

  const q = normalizeSearchQuery(options.q);
  const like = q ? `%${escapeSqlLike(q)}%` : "";

  // A search looks through every subfolder of the open folder; browsing lists one level.
  const folderRows = like
    ? await searchDriveFolderRows(env, ownerId, folderId, like)
    : await queryDriveFolders(env, ownerId, folderId, like);
  const fileRows = like
    ? await searchDriveFileRows(env, ownerId, folderId, like)
    : await queryDriveFiles(env, ownerId, folderId, like);

  return {
    ok: true,
    folderId,
    q,
    folders: folderRows.map(serializeFolder),
    files: fileRows.map(serializeFile),
  };
}

export async function uploadDriveFiles(
  env: Env,
  ownerId: string,
  form: FormData,
): Promise<{ ok: true; files: DriveFile[] }> {
  if (!env.SITE_ASSETS) {
    throw new DriveInputError("File storage is not configured.", 503);
  }

  const folderId = normalizeOptionalId(form.get("folderId"));
  const folder = folderId ? await requireActiveFolder(env, ownerId, folderId) : null;
  const renameOnConflict = form.get("onConflict") === "rename";
  const replaceOnConflict = form.get("onConflict") === "replace";
  const entries = [...form.getAll("files"), ...form.getAll("file")];
  const files = entries.filter((entry): entry is File => entry instanceof File);
  if (files.length === 0) throw new DriveInputError("Choose at least one file.");
  await requireStorageRoom(env, files.reduce((total, file) => total + file.size, 0));

  const uploaded: DriveFile[] = [];
  for (const [index, file] of files.entries()) {
    const requestedName = normalizeFilename(file.name || `file-${index + 1}`);
    if (file.size > MAX_DRIVE_UPLOAD_BYTES) {
      throw new DriveInputError(`${requestedName} is larger than ${formatByteLimit(MAX_DRIVE_UPLOAD_BYTES)}.`, 413);
    }

    // Replacing keeps the file and its id: the upload becomes its contents and the old ones a version.
    const existing = replaceOnConflict
      ? await findReadyFileByName(env, ownerId, folderId, requestedName)
      : null;
    if (existing) {
      const buffer = await file.arrayBuffer();
      const sha256 = await sha256Hex(buffer);
      if (sha256 !== existing.sha256) {
        const mimeType = normalizeFileMimeType(file.type, existing.filename);
        const previewKind = classifyPreviewKind(existing.filename, mimeType);
        const storageKey = nextContentStorageKey(ownerId, existing.id);
        noteStorageWrite(buffer.byteLength);
        const object = await env.SITE_ASSETS.put(storageKey, buffer, {
          httpMetadata: { contentType: mimeType },
          customMetadata: {
            ownerId,
            folderId: folderId || "",
            fileId: existing.id,
            filename: existing.filename,
          },
          sha256,
        });
        await replaceFileContents(env, existing, {
          storageKey,
          size: file.size,
          etag: object?.httpEtag || object?.etag || null,
          sha256,
          mimeType,
          previewKind,
          extractedText: shouldExtractText(previewKind, file.size)
            ? (await file.text()).slice(0, MAX_EXTRACTED_TEXT_CHARS)
            : null,
        });
      }
      uploaded.push(serializeFile(await requireReadyFileRow(env, ownerId, existing.id)));
      continue;
    }

    const filename = renameOnConflict
      ? await availableFileName(env, ownerId, folderId, requestedName)
      : requestedName;
    if (!renameOnConflict) await assertFileNameAvailable(env, ownerId, folderId, filename);

    const id = crypto.randomUUID();
    const mimeType = normalizeFileMimeType(file.type, filename);
    const previewKind = classifyPreviewKind(filename, mimeType);
    const buffer = await file.arrayBuffer();
    const sha256 = await sha256Hex(buffer);
    const extractedText = shouldExtractText(previewKind, file.size)
      ? (await file.text()).slice(0, MAX_EXTRACTED_TEXT_CHARS)
      : null;
    const storageKey = buildDriveStorageKey(ownerId, folder?.path || "", id, filename);
    const metadata = {
      ownerId,
      folderId: folderId || "",
      filename,
      source: "files-browser",
    };

    noteStorageWrite(buffer.byteLength);
    const object = await env.SITE_ASSETS.put(storageKey, buffer, {
      httpMetadata: {
        contentType: mimeType,
      },
      customMetadata: {
        ownerId,
        folderId: folderId || "",
        fileId: id,
        filename,
      },
      sha256,
    });

    try {
      await env.DB.prepare(
        `INSERT INTO drive_files
           (id, owner_id, folder_id, filename, mime_type, size, storage_key, etag, sha256,
            status, preview_kind, extracted_text, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?, ?)`,
      )
        .bind(
          id,
          ownerId,
          folderId,
          filename,
          mimeType,
          file.size,
          storageKey,
          object?.httpEtag || object?.etag || null,
          sha256,
          previewKind,
          extractedText,
          JSON.stringify(metadata),
        )
        .run();
    } catch (error) {
      await env.SITE_ASSETS.delete(storageKey).catch(() => undefined);
      if (isUniqueConstraintError(error)) {
        throw new DriveInputError("A file with that name already exists here.", 409);
      }
      throw error;
    }

    uploaded.push(serializeFile(await requireReadyFileRow(env, ownerId, id)));
  }

  return { ok: true, files: uploaded };
}

export async function createDriveMultipartUpload(
  env: Env,
  ownerId: string,
  input: unknown,
): Promise<{ ok: true; upload: DriveMultipartUpload }> {
  if (!env.SITE_ASSETS) {
    throw new DriveInputError("File storage is not configured.", 503);
  }

  const body = assertRecord(input, "Multipart upload payload is required");
  const requestedName = normalizeFilename(body.filename);
  const folderId = normalizeOptionalId(body.folderId);
  const renameOnConflict = body.onConflict === "rename";
  // Replacing: the upload is stored beside the file and becomes its contents when it completes.
  const replaces =
    body.onConflict === "replace"
      ? await findReadyFileByName(env, ownerId, folderId, requestedName)
      : null;
  const filename = replaces
    ? replaces.filename
    : renameOnConflict
      ? await availableFileName(env, ownerId, folderId, requestedName)
      : requestedName;
  const folder = folderId ? await requireActiveFolder(env, ownerId, folderId) : null;
  const totalSize = normalizePositiveInteger(body.size, "File size");
  if (totalSize > MAX_DRIVE_MULTIPART_UPLOAD_BYTES) {
    throw new DriveInputError(
      `${filename} is larger than ${formatByteLimit(MAX_DRIVE_MULTIPART_UPLOAD_BYTES)}.`,
      413,
    );
  }
  if (!renameOnConflict && !replaces) await assertFileNameAvailable(env, ownerId, folderId, filename);
  await requireStorageRoom(env, totalSize);
  noteStorageWrite(totalSize);

  const fileId = crypto.randomUUID();
  const uploadId = crypto.randomUUID();
  const mimeType = normalizeFileMimeType(
    typeof body.mimeType === "string" ? body.mimeType : undefined,
    filename,
  );
  const storageKey = buildDriveStorageKey(ownerId, folder?.path || "", fileId, filename);
  const expiresAt = new Date(Date.now() + DRIVE_MULTIPART_EXPIRY_MS).toISOString();
  const multipart = await env.SITE_ASSETS.createMultipartUpload(storageKey, {
    httpMetadata: { contentType: mimeType },
    customMetadata: {
      ownerId,
      folderId: folderId || "",
      fileId,
      filename,
    },
  });

  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO drive_files
           (id, owner_id, folder_id, filename, mime_type, size, storage_key, status,
            preview_kind, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'uploading', ?, ?)`,
      ).bind(
        fileId,
        ownerId,
        folderId,
        filename,
        mimeType,
        totalSize,
        storageKey,
        classifyPreviewKind(filename, mimeType),
        JSON.stringify({
          ownerId,
          folderId: folderId || "",
          filename,
          source: "files-browser-multipart",
          ...(replaces ? { replacesFileId: replaces.id } : {}),
        }),
      ),
      env.DB.prepare(
        `INSERT INTO drive_multipart_uploads
           (id, file_id, owner_id, storage_key, r2_upload_id, part_size, total_size,
            status, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'uploading', ?)`,
      ).bind(
        uploadId,
        fileId,
        ownerId,
        storageKey,
        multipart.uploadId,
        DRIVE_MULTIPART_PART_BYTES,
        totalSize,
        expiresAt,
      ),
    ]);
  } catch (error) {
    await multipart.abort().catch(() => undefined);
    if (isUniqueConstraintError(error)) {
      throw new DriveInputError("A file with that name already exists here.", 409);
    }
    throw error;
  }

  return {
    ok: true,
    upload: {
      id: uploadId,
      fileId,
      filename,
      mimeType,
      partSize: DRIVE_MULTIPART_PART_BYTES,
      totalSize,
      status: "uploading",
      expiresAt,
      uploadedParts: [],
    },
  };
}

export async function getDriveMultipartUpload(
  env: Env,
  ownerId: string,
  uploadIdInput: string,
): Promise<{ ok: true; upload: DriveMultipartUpload }> {
  const uploadId = normalizeRequiredId(uploadIdInput, "Upload id");
  const row = await requireMultipartUploadRow(env, ownerId, uploadId);
  return { ok: true, upload: await serializeMultipartUpload(env, row) };
}

export async function uploadDriveMultipartPart(
  env: Env,
  ownerId: string,
  uploadIdInput: string,
  partNumberInput: string,
  body: ReadableStream,
  options: { contentLength?: string | null; contentRange?: string | null },
): Promise<{ ok: true; part: { partNumber: number; etag: string; size: number } }> {
  if (!env.SITE_ASSETS) {
    throw new DriveInputError("File storage is not configured.", 503);
  }
  const uploadId = normalizeRequiredId(uploadIdInput, "Upload id");
  const partNumber = normalizePartNumber(partNumberInput);
  const row = await requireActiveMultipartUploadRow(env, ownerId, uploadId);
  const totalSize = Number(row.total_size);
  const partSize = Number(row.part_size);
  const expectedStart = (partNumber - 1) * partSize;
  if (expectedStart >= totalSize) throw new DriveInputError("Upload part is outside the file.");
  const expectedSize = Math.min(partSize, totalSize - expectedStart);
  const contentLength = normalizePositiveInteger(options.contentLength, "Content-Length");
  if (contentLength !== expectedSize) {
    throw new DriveInputError(`Upload part ${partNumber} must contain ${expectedSize} bytes.`);
  }
  const expectedRange = `bytes ${expectedStart}-${expectedStart + expectedSize - 1}/${totalSize}`;
  if (options.contentRange?.trim() !== expectedRange) {
    throw new DriveInputError(`Content-Range must be ${expectedRange}.`);
  }

  const multipart = env.SITE_ASSETS.resumeMultipartUpload(row.storage_key, row.r2_upload_id);
  const part = await multipart.uploadPart(partNumber, body);
  await env.DB.prepare(
    `INSERT INTO drive_multipart_parts (upload_id, part_number, etag, size)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(upload_id, part_number) DO UPDATE SET
       etag = excluded.etag,
       size = excluded.size,
       updated_at = CURRENT_TIMESTAMP`,
  )
    .bind(uploadId, part.partNumber, part.etag, contentLength)
    .run();
  await env.DB.prepare(
    `UPDATE drive_multipart_uploads SET updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND owner_id = ? AND status = 'uploading'`,
  )
    .bind(uploadId, ownerId)
    .run();

  return { ok: true, part: { partNumber: part.partNumber, etag: part.etag, size: contentLength } };
}

export async function completeDriveMultipartUpload(
  env: Env,
  ownerId: string,
  uploadIdInput: string,
): Promise<{ ok: true; file: DriveFile }> {
  if (!env.SITE_ASSETS) {
    throw new DriveInputError("File storage is not configured.", 503);
  }
  const uploadId = normalizeRequiredId(uploadIdInput, "Upload id");
  const row = await requireMultipartUploadRow(env, ownerId, uploadId);
  if (row.status === "completed") {
    return { ok: true, file: serializeFile(await requireReadyFileRow(env, ownerId, row.file_id)) };
  }
  assertActiveMultipartUpload(row);
  const parts = await listMultipartPartRows(env, uploadId);
  const partSize = Number(row.part_size);
  const totalSize = Number(row.total_size);
  const expectedCount = Math.ceil(totalSize / partSize);
  if (parts.length !== expectedCount) {
    throw new DriveInputError(`Upload is incomplete (${parts.length} of ${expectedCount} parts).`, 409);
  }
  for (const [index, part] of parts.entries()) {
    const expectedPartNumber = index + 1;
    const expectedSize = Math.min(partSize, totalSize - index * partSize);
    if (Number(part.part_number) !== expectedPartNumber || Number(part.size) !== expectedSize) {
      throw new DriveInputError(`Upload part ${expectedPartNumber} is incomplete.`, 409);
    }
  }

  const multipart = env.SITE_ASSETS.resumeMultipartUpload(row.storage_key, row.r2_upload_id);
  let object: R2Object;
  try {
    object = await multipart.complete(
      parts.map((part) => ({ partNumber: Number(part.part_number), etag: part.etag })),
    );
  } catch (error) {
    const existing = await env.SITE_ASSETS.head(row.storage_key);
    if (!existing || existing.size !== totalSize) throw error;
    object = existing;
  }
  if (object.size !== totalSize) {
    throw new DriveInputError("Completed upload size does not match the selected file.", 409);
  }

  const pending = await env.DB.prepare(
    `SELECT mime_type, metadata_json FROM drive_files
     WHERE id = ? AND owner_id = ? AND status = 'uploading'`,
  )
    .bind(row.file_id, ownerId)
    .first<{ mime_type: string; metadata_json: string | null }>();
  const replacesFileId = parseMetadataJson(pending?.metadata_json ?? null).replacesFileId;
  const target =
    pending && typeof replacesFileId === "string"
      ? await requireReadyFileRow(env, ownerId, replacesFileId).catch(() => null)
      : null;
  if (pending && target) {
    // The upload becomes the existing file's contents; its own half-made file row goes away.
    await replaceFileContents(
      env,
      target,
      {
        storageKey: row.storage_key,
        size: totalSize,
        etag: object.httpEtag || object.etag || null,
        sha256: null,
        mimeType: pending.mime_type,
        previewKind: classifyPreviewKind(target.filename, pending.mime_type),
        extractedText: null,
      },
      [
        // One upload record per file: an older finished one for this file makes way.
        env.DB.prepare("DELETE FROM drive_multipart_uploads WHERE file_id = ? AND id != ?").bind(
          target.id,
          uploadId,
        ),
        env.DB.prepare(
          `UPDATE drive_multipart_uploads
           SET file_id = ?, status = 'completed', updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND owner_id = ? AND status = 'uploading'`,
        ).bind(target.id, uploadId, ownerId),
        env.DB.prepare("DELETE FROM drive_files WHERE id = ? AND owner_id = ? AND status = 'uploading'").bind(
          row.file_id,
          ownerId,
        ),
      ],
    );
    return { ok: true, file: serializeFile(await requireReadyFileRow(env, ownerId, target.id)) };
  }

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE drive_files
       SET status = 'ready', etag = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND owner_id = ? AND status = 'uploading'`,
    ).bind(object.httpEtag || object.etag || null, row.file_id, ownerId),
    env.DB.prepare(
      `UPDATE drive_multipart_uploads
       SET status = 'completed', updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND owner_id = ? AND status = 'uploading'`,
    ).bind(uploadId, ownerId),
  ]);

  return { ok: true, file: serializeFile(await requireReadyFileRow(env, ownerId, row.file_id)) };
}

export async function abortDriveMultipartUpload(
  env: Env,
  ownerId: string,
  uploadIdInput: string,
): Promise<{ ok: true; uploadId: string }> {
  if (!env.SITE_ASSETS) {
    throw new DriveInputError("File storage is not configured.", 503);
  }
  const uploadId = normalizeRequiredId(uploadIdInput, "Upload id");
  const row = await requireMultipartUploadRow(env, ownerId, uploadId);
  if (row.status === "uploading") {
    await env.SITE_ASSETS.resumeMultipartUpload(row.storage_key, row.r2_upload_id).abort();
  }
  await env.DB.prepare("DELETE FROM drive_files WHERE id = ? AND owner_id = ? AND status = 'uploading'")
    .bind(row.file_id, ownerId)
    .run();
  return { ok: true, uploadId };
}

export async function updateDriveFile(
  env: Env,
  ownerId: string,
  fileIdInput: string,
  input: unknown,
): Promise<{ ok: true; file: DriveFile }> {
  const fileId = normalizeRequiredId(fileIdInput, "File id");
  const body = assertRecord(input, "File payload is required");
  const current = await requireReadyFileRow(env, ownerId, fileId);

  const filename = Object.prototype.hasOwnProperty.call(body, "filename")
    ? normalizeFilename(body.filename)
    : current.filename;
  const folderSpecified = Object.prototype.hasOwnProperty.call(body, "folderId");
  const folderId = folderSpecified
    ? normalizeOptionalId(body.folderId)
    : current.folder_id;
  const folder = folderId ? await requireActiveFolder(env, ownerId, folderId) : null;

  if (filename !== current.filename || folderId !== current.folder_id) {
    await assertFileNameAvailable(env, ownerId, folderId, filename, current.id);
  }

  const isSharedAssistantAsset = await isAssistantAttachmentStorageKey(
    env,
    ownerId,
    current.storage_key,
  );
  const wantedStorageKey = buildDriveStorageKey(ownerId, folder?.path || "", current.id, filename);
  // An earlier version of this file may still live under the name it had then; never write over it.
  const nextStorageKey =
    isSharedAssistantAsset ||
    (wantedStorageKey !== current.storage_key &&
      (await isVersionStorageKey(env, ownerId, wantedStorageKey)))
      ? current.storage_key
      : wantedStorageKey;
  const storageKeyChanged = nextStorageKey !== current.storage_key;
  let copiedToNextKey = false;

  if (storageKeyChanged) {
    if (!env.SITE_ASSETS) {
      throw new DriveInputError("File storage is not configured.", 503);
    }
    const object = await env.SITE_ASSETS.get(current.storage_key);
    if (!object) throw new DriveInputError("File bytes were not found.", 404);
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    await env.SITE_ASSETS.put(nextStorageKey, await object.arrayBuffer(), {
      httpMetadata: {
        contentType: headers.get("Content-Type") || current.mime_type,
      },
      customMetadata: {
        ownerId,
        folderId: folderId || "",
        fileId: current.id,
        filename,
      },
      sha256: current.sha256 || undefined,
    });
    copiedToNextKey = true;
  }

  const mimeType =
    filename === current.filename
      ? current.mime_type
      : normalizeFileMimeType(current.mime_type, filename);
  const previewKind = classifyPreviewKind(filename, mimeType);

  try {
    await env.DB.prepare(
      `UPDATE drive_files
       SET folder_id = ?, filename = ?, mime_type = ?, storage_key = ?,
           preview_kind = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND owner_id = ? AND status = 'ready'`,
    )
      .bind(folderId, filename, mimeType, nextStorageKey, previewKind, current.id, ownerId)
      .run();
  } catch (error) {
    if (copiedToNextKey) await env.SITE_ASSETS?.delete(nextStorageKey).catch(() => undefined);
    if (isUniqueConstraintError(error)) {
      throw new DriveInputError("A file with that name already exists here.", 409);
    }
    throw error;
  }

  if (storageKeyChanged) {
    await env.SITE_ASSETS?.delete(current.storage_key).catch(() => undefined);
  }

  return { ok: true, file: serializeFile(await requireReadyFileRow(env, ownerId, current.id)) };
}

/** Moves a file to Trash. Its contents stay in storage until it is restored or purged. */
export async function deleteDriveFile(
  env: Env,
  ownerId: string,
  fileIdInput: string,
): Promise<{ ok: true; fileId: string }> {
  const fileId = normalizeRequiredId(fileIdInput, "File id");
  await requireReadyFileRow(env, ownerId, fileId);

  const result = await env.DB.prepare(
    `UPDATE drive_files
     SET status = 'trashed', trashed_at = ?, trash_batch = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND owner_id = ? AND status = 'ready'`,
  )
    .bind(new Date().toISOString(), crypto.randomUUID(), fileId, ownerId)
    .run();

  if ((result.meta?.changes || 0) === 0) {
    throw new DriveInputError("File not found.", 404);
  }

  return { ok: true, fileId };
}

/**
 * What the owner sees in Trash: each deleted file or folder once. A folder's contents
 * travel with it, so they are not listed on their own.
 */
export async function listDriveTrash(
  env: Env,
  ownerId: string,
): Promise<{ ok: true; retentionDays: number; folders: DriveFolder[]; files: DriveFile[] }> {
  const folders = await env.DB.prepare(
    `SELECT ${FOLDER_COLUMNS} FROM drive_folders
     WHERE owner_id = ? AND status = 'trashed' AND trashed_at IS NOT NULL AND purged_at IS NULL
       AND (parent_id IS NULL OR parent_id IN (
         SELECT id FROM drive_folders WHERE owner_id = ? AND status = 'active'))
     ORDER BY trashed_at DESC, trashed_name COLLATE NOCASE ASC`,
  )
    .bind(ownerId, ownerId)
    .all<DriveFolderRow>();
  const files = await env.DB.prepare(
    `SELECT ${FILE_COLUMNS} FROM drive_files
     WHERE owner_id = ? AND status = 'trashed' AND trashed_at IS NOT NULL AND purged_at IS NULL
       AND (folder_id IS NULL OR folder_id IN (
         SELECT id FROM drive_folders WHERE owner_id = ? AND status = 'active'))
     ORDER BY trashed_at DESC, filename COLLATE NOCASE ASC`,
  )
    .bind(ownerId, ownerId)
    .all<DriveFileRow>();

  return {
    ok: true,
    retentionDays: TRASH_RETENTION_DAYS,
    folders: (folders.results || []).map(serializeFolder),
    files: (files.results || []).map(serializeFile),
  };
}

/** Puts a file back where it was, or at the top level when its folder is no longer there. */
export async function restoreDriveFile(
  env: Env,
  ownerId: string,
  fileIdInput: string,
): Promise<{ ok: true; file: DriveFile }> {
  const fileId = normalizeRequiredId(fileIdInput, "File id");
  const row = await requireTrashedFileRow(env, ownerId, fileId);
  if (!env.SITE_ASSETS) throw new DriveInputError("File storage is not configured.", 503);

  if (!(await env.SITE_ASSETS.head(row.storage_key))) {
    await markFilesPurged(env, [row.id]);
    throw new DriveInputError("This file's contents were already removed.", 404);
  }

  const folder = row.folder_id ? await findActiveFolder(env, ownerId, row.folder_id) : null;
  const folderId = folder?.id ?? null;
  const filename = await availableFileName(env, ownerId, folderId, row.filename);
  await env.DB.prepare(
    `UPDATE drive_files
     SET status = 'ready', trashed_at = NULL, trash_batch = NULL, folder_id = ?, filename = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND owner_id = ? AND status = 'trashed'`,
  )
    .bind(folderId, filename, row.id, ownerId)
    .run();

  return { ok: true, file: serializeFile(await requireReadyFileRow(env, ownerId, row.id)) };
}

/**
 * Puts a folder back with everything that went to Trash with it. Items deleted from it
 * on their own beforehand stay in Trash.
 */
export async function restoreDriveFolder(
  env: Env,
  ownerId: string,
  folderIdInput: string,
): Promise<{ ok: true; folder: DriveFolder }> {
  const folderId = normalizeRequiredId(folderIdInput, "Folder id");
  const root = await requireTrashedFolderRow(env, ownerId, folderId);
  // Folders deleted before Trash existed have no batch; they come back with their old contents.
  const batch = root.trash_batch ?? null;

  const parent = root.parent_id ? await findActiveFolder(env, ownerId, root.parent_id) : null;
  const parentId = parent?.id ?? null;
  const rootName = await availableFolderName(
    env,
    ownerId,
    parentId,
    root.trashed_name || root.name,
  );

  const rows = await folderSubtree(
    env,
    ownerId,
    root.id,
    "child.status = 'trashed' AND child.purged_at IS NULL AND child.trash_batch IS ?",
    [batch],
  );
  const paths = new Map<string, string>([[root.id, childFolderPath(parent?.path || "", rootName)]]);
  // folderSubtree returns parents before their children.
  for (const row of rows) {
    if (row.id === root.id) continue;
    const parentPath = paths.get(row.parent_id || "") || "";
    paths.set(row.id, childFolderPath(parentPath, row.trashed_name || row.name));
  }

  for (const row of rows) {
    const isRoot = row.id === root.id;
    await env.DB.prepare(
      `UPDATE drive_folders
       SET status = 'active', trashed_at = NULL, trash_batch = NULL, trashed_name = NULL,
           parent_id = ?, name = ?,
           path = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND owner_id = ? AND status = 'trashed'`,
    )
      .bind(
        isRoot ? parentId : row.parent_id,
        isRoot ? rootName : row.trashed_name || row.name,
        paths.get(row.id) as string,
        row.id,
        ownerId,
      )
      .run();
  }

  const ids = rows.map((row) => row.id);
  for (const chunk of chunks(ids, ID_CHUNK)) {
    await env.DB.prepare(
      `UPDATE drive_files
       SET status = 'ready', trashed_at = NULL, trash_batch = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE owner_id = ? AND status = 'trashed' AND purged_at IS NULL AND trash_batch = ?
         AND folder_id IN (${placeholders(chunk)})`,
    )
      .bind(ownerId, batch, ...chunk)
      .run();
  }
  if (batch === null) await restoreLegacyFolderFiles(env, ownerId, ids);

  return { ok: true, folder: serializeFolder(await requireActiveFolder(env, ownerId, root.id)) };
}

/**
 * Files in folders deleted before Trash existed carry no Trash date. Their contents are
 * usually still in storage; any that are not are marked gone instead of coming back empty.
 */
async function restoreLegacyFolderFiles(env: Env, ownerId: string, folderIds: string[]) {
  let checked = 0;
  for (const chunk of chunks(folderIds, ID_CHUNK)) {
    const result = await env.DB.prepare(
      `SELECT ${FILE_COLUMNS} FROM drive_files
       WHERE owner_id = ? AND status = 'trashed' AND purged_at IS NULL AND trashed_at IS NULL
         AND folder_id IN (${placeholders(chunk)})`,
    )
      .bind(ownerId, ...chunk)
      .all<DriveFileRow>();
    for (const row of result.results || []) {
      const present =
        checked++ >= LEGACY_RESTORE_CHECK_LIMIT ||
        Boolean(await env.SITE_ASSETS?.head(row.storage_key));
      if (!present) {
        await markFilesPurged(env, [row.id]);
        continue;
      }
      const filename = await availableFileName(env, ownerId, row.folder_id, row.filename);
      await env.DB.prepare(
        `UPDATE drive_files
         SET status = 'ready', filename = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND owner_id = ? AND status = 'trashed'`,
      )
        .bind(filename, row.id, ownerId)
        .run();
    }
  }
}

/**
 * Deletes from Trash for good: one file, one folder with its contents, or everything.
 * Only items already in Trash are touched. `done` is false when a large Trash needs
 * another call to finish.
 */
export async function purgeDriveTrash(
  env: Env,
  ownerId: string,
  target: { fileId?: string | null; folderId?: string | null },
): Promise<{ ok: true; done: boolean; purgedFiles: number }> {
  if (!env.SITE_ASSETS) throw new DriveInputError("File storage is not configured.", 503);

  if (target.fileId) {
    const row = await requireTrashedFileRow(env, ownerId, normalizeRequiredId(target.fileId, "File id"));
    await purgeFileRows(env, [row]);
    return { ok: true, done: true, purgedFiles: 1 };
  }

  let folderIds: string[] | null = null;
  if (target.folderId) {
    const root = await requireTrashedFolderRow(
      env,
      ownerId,
      normalizeRequiredId(target.folderId, "Folder id"),
    );
    folderIds = (
      await folderSubtree(env, ownerId, root.id, "child.status = 'trashed' AND child.purged_at IS NULL")
    ).map((row) => row.id);
  }

  let purgedFiles = 0;
  while (purgedFiles < PURGE_MAX_FILES_PER_CALL) {
    const rows = folderIds
      ? await trashedFilesInFolders(env, ownerId, folderIds)
      : await allTrashedFiles(env, ownerId);
    if (rows.length === 0) break;
    await purgeFileRows(env, rows);
    purgedFiles += rows.length;
  }
  const remaining = folderIds
    ? await trashedFilesInFolders(env, ownerId, folderIds)
    : await allTrashedFiles(env, ownerId);
  if (remaining.length > 0) return { ok: true, done: false, purgedFiles };

  const purgedAt = new Date().toISOString();
  if (folderIds) {
    for (const chunk of chunks(folderIds, ID_CHUNK)) {
      await env.DB.prepare(
        `UPDATE drive_folders SET purged_at = ?
         WHERE owner_id = ? AND status = 'trashed' AND id IN (${placeholders(chunk)})`,
      )
        .bind(purgedAt, ownerId, ...chunk)
        .run();
    }
  } else {
    await env.DB.prepare(
      `UPDATE drive_folders SET purged_at = ?
       WHERE owner_id = ? AND status = 'trashed' AND purged_at IS NULL`,
    )
      .bind(purgedAt, ownerId)
      .run();
  }
  return { ok: true, done: true, purgedFiles };
}

/** Scheduled: removes what has been in Trash longer than the retention period, for every owner. */
export async function purgeExpiredDriveTrash(env: Env): Promise<{ purgedFiles: number }> {
  if (!env.SITE_ASSETS) return { purgedFiles: 0 };
  const cutoff = `-${TRASH_RETENTION_DAYS} days`;
  const expired = await env.DB.prepare(
    `SELECT ${FILE_COLUMNS} FROM drive_files
     WHERE status = 'trashed' AND purged_at IS NULL
       AND (
         (trashed_at IS NOT NULL AND datetime(trashed_at) < datetime('now', ?))
         OR (trashed_at IS NULL AND folder_id IN (
           SELECT id FROM drive_folders
           WHERE status = 'trashed' AND purged_at IS NULL
             AND trashed_at IS NOT NULL AND datetime(trashed_at) < datetime('now', ?)))
       )
     LIMIT ${PURGE_BATCH_FILES}`,
  )
    .bind(cutoff, cutoff)
    .all<DriveFileRow>();
  const rows = expired.results || [];
  await purgeFileRows(env, rows);

  // A folder goes once nothing restorable is left in it.
  await env.DB.prepare(
    `UPDATE drive_folders SET purged_at = ?
     WHERE status = 'trashed' AND purged_at IS NULL
       AND trashed_at IS NOT NULL AND datetime(trashed_at) < datetime('now', ?)
       AND NOT EXISTS (
         SELECT 1 FROM drive_files file
         WHERE file.folder_id = drive_folders.id AND file.status = 'trashed'
           AND file.purged_at IS NULL)`,
  )
    .bind(new Date().toISOString(), cutoff)
    .run();
  return { purgedFiles: rows.length };
}

async function allTrashedFiles(env: Env, ownerId: string): Promise<DriveFileRow[]> {
  const result = await env.DB.prepare(
    `SELECT ${FILE_COLUMNS} FROM drive_files
     WHERE owner_id = ? AND status = 'trashed' AND purged_at IS NULL
       AND (trashed_at IS NOT NULL OR folder_id IN (
         SELECT id FROM drive_folders
         WHERE owner_id = ? AND status = 'trashed' AND purged_at IS NULL))
     LIMIT ${PURGE_BATCH_FILES}`,
  )
    .bind(ownerId, ownerId)
    .all<DriveFileRow>();
  return result.results || [];
}

async function trashedFilesInFolders(
  env: Env,
  ownerId: string,
  folderIds: string[],
): Promise<DriveFileRow[]> {
  const rows: DriveFileRow[] = [];
  for (const chunk of chunks(folderIds, ID_CHUNK)) {
    if (rows.length >= PURGE_BATCH_FILES) break;
    const result = await env.DB.prepare(
      `SELECT ${FILE_COLUMNS} FROM drive_files
       WHERE owner_id = ? AND status = 'trashed' AND purged_at IS NULL
         AND folder_id IN (${placeholders(chunk)})
       LIMIT ${PURGE_BATCH_FILES}`,
    )
      .bind(ownerId, ...chunk)
      .all<DriveFileRow>();
    rows.push(...(result.results || []));
  }
  return rows;
}

/** Removes the stored bytes and thumbnails of trashed files, keeping bytes the assistant still uses. */
async function purgeFileRows(env: Env, rows: DriveFileRow[]): Promise<void> {
  if (rows.length === 0 || !env.SITE_ASSETS) return;
  const stored: Array<{ owner_id: string; storage_key: string }> = [...rows];
  const versionIds: string[] = [];
  for (const chunk of chunks(rows, ID_CHUNK)) {
    const result = await env.DB.prepare(
      `SELECT id, owner_id, storage_key FROM drive_file_versions
       WHERE file_id IN (${placeholders(chunk)})`,
    )
      .bind(...chunk.map((row) => row.id))
      .all<{ id: string; owner_id: string; storage_key: string }>();
    for (const version of result.results || []) {
      stored.push(version);
      versionIds.push(version.id);
    }
  }

  const keys = await storageKeysSafeToDelete(env, stored);
  for (const row of rows) keys.push(driveThumbnailKey(row.owner_id, row.id));
  for (const chunk of chunks(keys, 500)) await env.SITE_ASSETS.delete(chunk);
  for (const chunk of chunks(versionIds, ID_CHUNK)) {
    await env.DB.prepare(`DELETE FROM drive_file_versions WHERE id IN (${placeholders(chunk)})`)
      .bind(...chunk)
      .run();
  }
  await markFilesPurged(env, rows.map((row) => row.id));
}

/** Leaves out contents an assistant attachment still points at. */
async function storageKeysSafeToDelete(
  env: Env,
  stored: Array<{ owner_id: string; storage_key: string }>,
): Promise<string[]> {
  const shared = new Set<string>();
  for (const chunk of chunks(stored, ID_CHUNK)) {
    const result = await env.DB.prepare(
      `SELECT owner_id, storage_key FROM assistant_attachments
       WHERE status = 'ready' AND storage_key IN (${placeholders(chunk)})`,
    )
      .bind(...chunk.map((row) => row.storage_key))
      .all<{ owner_id: string; storage_key: string }>();
    for (const row of result.results || []) shared.add(`${row.owner_id}\n${row.storage_key}`);
  }
  return stored
    .filter((row) => !shared.has(`${row.owner_id}\n${row.storage_key}`))
    .map((row) => row.storage_key);
}

async function markFilesPurged(env: Env, fileIds: string[]): Promise<void> {
  const purgedAt = new Date().toISOString();
  for (const chunk of chunks(fileIds, ID_CHUNK)) {
    await env.DB.prepare(
      `UPDATE drive_files SET purged_at = ?
       WHERE status = 'trashed' AND id IN (${placeholders(chunk)})`,
    )
      .bind(purgedAt, ...chunk)
      .run();
  }
}

/**
 * Replaces the contents of a text, Markdown or CSV file. `ifMatch` is the etag the editor
 * loaded; a different stored etag means someone else saved first.
 */
export async function saveDriveFileText(
  env: Env,
  ownerId: string,
  fileIdInput: string,
  text: string,
  /**
   * `editSession` marks an autosave: a run of them from one editing session keeps a single
   * version (what the file held when the run began), and starts another every ten minutes.
   */
  options: { ifMatch?: string | null; editSession?: string | null } = {},
): Promise<{ ok: true; file: DriveFile }> {
  if (!env.SITE_ASSETS) throw new DriveInputError("File storage is not configured.", 503);
  const fileId = normalizeRequiredId(fileIdInput, "File id");
  const row = await requireReadyFileRow(env, ownerId, fileId);
  if (!isTextPreviewKind(row.preview_kind)) {
    throw new DriveInputError("Only text, Markdown and CSV files can be edited here.", 415);
  }
  const bytes = new TextEncoder().encode(text);
  if (bytes.byteLength > MAX_EDITABLE_TEXT_BYTES) {
    throw new DriveInputError(
      `This file is larger than ${formatByteLimit(MAX_EDITABLE_TEXT_BYTES)}, the most Files can save from the editor.`,
      413,
    );
  }
  if (options.ifMatch && row.etag && options.ifMatch !== row.etag) {
    throw new DriveInputError(
      "This file was changed somewhere else since you opened it. Copy your changes, reopen the file and try again.",
      409,
    );
  }
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const sha256 = await sha256Hex(buffer);
  if (sha256 === row.sha256) return { ok: true, file: serializeFile(row) };

  // The new contents get their own object; what they replace stays where it is as a version.
  await requireStorageRoom(env, bytes.byteLength);
  const storageKey = nextContentStorageKey(ownerId, row.id);
  noteStorageWrite(bytes.byteLength);
  const object = await env.SITE_ASSETS.put(storageKey, buffer, {
    httpMetadata: { contentType: row.mime_type },
    customMetadata: {
      ownerId,
      folderId: row.folder_id || "",
      fileId: row.id,
      filename: row.filename,
    },
    sha256,
  });
  await replaceFileContents(env, row, {
    storageKey,
    size: bytes.byteLength,
    etag: object?.httpEtag || object?.etag || null,
    sha256,
    mimeType: row.mime_type,
    previewKind: row.preview_kind,
    extractedText:
      bytes.byteLength <= MAX_PREVIEW_BYTES ? text.slice(0, MAX_EXTRACTED_TEXT_CHARS) : null,
  }, [], normalizeEditSession(options.editSession));

  return { ok: true, file: serializeFile(await requireReadyFileRow(env, ownerId, row.id)) };
}

/** The largest workbook the sheet editor saves or the assistant reads and changes. */
export const MAX_SHEET_BYTES = 20 * 1024 * 1024;

const isXlsxFile = (row: DriveFileRow) => /\.xlsx$/i.test(row.filename);

async function storeSheetContents(env: Env, row: DriveFileRow, bytes: Uint8Array): Promise<void> {
  if (bytes.byteLength > MAX_SHEET_BYTES) {
    throw new DriveInputError(
      `This workbook is larger than ${formatByteLimit(MAX_SHEET_BYTES)}, the most Files can save from the sheet editor.`,
      413,
    );
  }
  // Reading it back proves it is a workbook, and gives search and the assistant its text.
  let text: string;
  try {
    text = xlsxText(bytes, MAX_EXTRACTED_TEXT_CHARS).text;
  } catch (error) {
    throw new DriveInputError(error instanceof XlsxError ? error.message : "This workbook could not be read.", 400);
  }
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const sha256 = await sha256Hex(buffer);
  if (sha256 === row.sha256) return;

  await requireStorageRoom(env, bytes.byteLength);
  const storageKey = nextContentStorageKey(row.owner_id, row.id);
  noteStorageWrite(bytes.byteLength);
  const object = await env.SITE_ASSETS!.put(storageKey, buffer, {
    httpMetadata: { contentType: row.mime_type },
    customMetadata: {
      ownerId: row.owner_id,
      folderId: row.folder_id || "",
      fileId: row.id,
      filename: row.filename,
    },
    sha256,
  });
  await replaceFileContents(env, row, {
    storageKey,
    size: bytes.byteLength,
    etag: object?.httpEtag || object?.etag || null,
    sha256,
    mimeType: row.mime_type,
    previewKind: row.preview_kind,
    extractedText: text,
  });
}

async function requireSheetRow(env: Env, ownerId: string, fileIdInput: string): Promise<DriveFileRow> {
  if (!env.SITE_ASSETS) throw new DriveInputError("File storage is not configured.", 503);
  const row = await requireReadyFileRow(env, ownerId, normalizeRequiredId(fileIdInput, "File id"));
  if (!isXlsxFile(row)) {
    throw new DriveInputError(`${row.filename} is not an Excel workbook (.xlsx).`, 415);
  }
  return row;
}

async function sheetBytes(env: Env, row: DriveFileRow): Promise<Uint8Array> {
  if (Number(row.size || 0) > MAX_SHEET_BYTES) {
    throw new DriveInputError(
      `${row.filename} is larger than ${formatByteLimit(MAX_SHEET_BYTES)}, the most ME3 reads as a sheet.`,
      413,
    );
  }
  const object = await env.SITE_ASSETS!.get(row.storage_key);
  if (!object) throw new DriveInputError("File not found.", 404);
  return new Uint8Array(await object.arrayBuffer());
}

/**
 * Replaces an .xlsx file with what the sheet editor saved. `ifMatch` is the etag the editor
 * loaded; a different stored etag means someone else saved first.
 */
export async function saveDriveFileSheet(
  env: Env,
  ownerId: string,
  fileIdInput: string,
  contents: ArrayBuffer,
  options: { ifMatch?: string | null } = {},
): Promise<{ ok: true; file: DriveFile }> {
  const row = await requireSheetRow(env, ownerId, fileIdInput);
  if (options.ifMatch && row.etag && options.ifMatch !== row.etag) {
    throw new DriveInputError(
      "This file was changed somewhere else since you opened it. Download your copy, reopen the file and try again.",
      409,
    );
  }
  await storeSheetContents(env, row, new Uint8Array(contents));
  return { ok: true, file: serializeFile(await requireReadyFileRow(env, ownerId, row.id)) };
}

/** For the assistant: changes single cells of an .xlsx file. What it replaces stays as a version. */
export async function editDriveSheetCells(
  env: Env,
  ownerId: string,
  fileIdInput: string,
  edits: XlsxCellEdit[],
): Promise<{ id: string; filename: string; changed: number }> {
  const row = await requireSheetRow(env, ownerId, fileIdInput);
  if (!Array.isArray(edits) || edits.length === 0) {
    throw new DriveInputError("Give at least one cell to change.", 400);
  }
  if (edits.length > 500) throw new DriveInputError("Change at most 500 cells at a time.", 400);
  let next: Uint8Array;
  try {
    next = editXlsxCells(await sheetBytes(env, row), edits);
  } catch (error) {
    if (error instanceof XlsxError) throw new DriveInputError(error.message, 400);
    throw error;
  }
  await storeSheetContents(env, row, next);
  return { id: row.id, filename: row.filename, changed: edits.length };
}

export type DriveFileVersion = {
  id: string;
  fileId: string;
  size: number;
  mimeType: string;
  /** When these contents were saved. */
  savedAt: string;
};

/** Earlier contents of a file, newest first. The current contents are not in the list. */
export async function listDriveFileVersions(
  env: Env,
  ownerId: string,
  fileIdInput: string,
): Promise<{ ok: true; versions: DriveFileVersion[] }> {
  const file = await requireReadyFileRow(env, ownerId, normalizeRequiredId(fileIdInput, "File id"));
  const result = await env.DB.prepare(
    `SELECT ${VERSION_COLUMNS} FROM drive_file_versions
     WHERE owner_id = ? AND file_id = ?
     ORDER BY saved_at DESC, rowid DESC`,
  )
    .bind(ownerId, file.id)
    .all<DriveFileVersionRow>();
  return {
    ok: true,
    versions: (result.results || []).map((row) => ({
      id: row.id,
      fileId: row.file_id,
      size: Number(row.size || 0),
      mimeType: row.mime_type,
      savedAt: row.saved_at,
    })),
  };
}

/** Makes an earlier version the file's contents. What it replaces becomes a version, so nothing is lost. */
export async function restoreDriveFileVersion(
  env: Env,
  ownerId: string,
  fileIdInput: string,
  versionIdInput: string,
): Promise<{ ok: true; file: DriveFile }> {
  if (!env.SITE_ASSETS) throw new DriveInputError("File storage is not configured.", 503);
  const row = await requireReadyFileRow(env, ownerId, normalizeRequiredId(fileIdInput, "File id"));
  const version = await requireFileVersionRow(env, ownerId, row.id, versionIdInput);
  const size = Number(version.size || 0);
  const previewKind = classifyPreviewKind(row.filename, version.mime_type);
  const gone = new DriveInputError("This version's contents are no longer in storage.", 404);
  let extractedText: string | null = null;
  if (shouldExtractText(previewKind, size)) {
    const object = await env.SITE_ASSETS.get(version.storage_key);
    if (!object) throw gone;
    extractedText = (await object.text()).slice(0, MAX_EXTRACTED_TEXT_CHARS);
  } else if (!(await env.SITE_ASSETS.head(version.storage_key))) {
    throw gone;
  }

  await replaceFileContents(
    env,
    row,
    {
      storageKey: version.storage_key,
      size,
      etag: version.etag,
      sha256: version.sha256,
      mimeType: version.mime_type,
      previewKind,
      extractedText,
    },
    [env.DB.prepare("DELETE FROM drive_file_versions WHERE id = ? AND owner_id = ?").bind(version.id, ownerId)],
  );
  return { ok: true, file: serializeFile(await requireReadyFileRow(env, ownerId, row.id)) };
}

/** Removes one earlier version and its contents for good. */
export async function deleteDriveFileVersion(
  env: Env,
  ownerId: string,
  fileIdInput: string,
  versionIdInput: string,
): Promise<{ ok: true; versionId: string }> {
  if (!env.SITE_ASSETS) throw new DriveInputError("File storage is not configured.", 503);
  const row = await requireReadyFileRow(env, ownerId, normalizeRequiredId(fileIdInput, "File id"));
  const version = await requireFileVersionRow(env, ownerId, row.id, versionIdInput);
  await removeFileVersions(env, [version]);
  return { ok: true, versionId: version.id };
}

export async function getDriveFileVersionContentResponse(
  env: Env,
  ownerId: string,
  fileIdInput: string,
  versionIdInput: string,
  options: { download?: boolean; rangeHeader?: string | null } = {},
): Promise<Response> {
  if (!env.SITE_ASSETS) throw new DriveInputError("File storage is not configured.", 503);
  const row = await requireReadyFileRow(env, ownerId, normalizeRequiredId(fileIdInput, "File id"));
  const version = await requireFileVersionRow(env, ownerId, row.id, versionIdInput);
  return storedContentResponse(
    env.SITE_ASSETS,
    {
      storage_key: version.storage_key,
      size: version.size,
      mime_type: version.mime_type,
      filename: row.filename,
    },
    options,
  );
}

/** How long a run of autosaves goes on before it leaves another version behind. */
const AUTOSAVE_VERSION_MINUTES = 10;

function normalizeEditSession(value: string | null | undefined): string | null {
  const session = (value || "").trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(session) ? session : null;
}

const VERSION_COLUMNS = "id, file_id, owner_id, storage_key, size, etag, sha256, mime_type, saved_at";

type DriveFileContents = {
  storageKey: string;
  size: number;
  etag: string | null;
  sha256: string | null;
  mimeType: string;
  previewKind: DrivePreviewKind;
  extractedText: string | null;
};

/**
 * Points a file at new contents and records what it had as a version, in one step. If that
 * fails, contents written for it (`next.storageKey`) are removed unless an `also` statement
 * shows they were already stored as a version.
 */
async function replaceFileContents(
  env: Env,
  row: DriveFileRow,
  next: DriveFileContents,
  also: D1PreparedStatement[] = [],
  editSession: string | null = null,
): Promise<void> {
  // An autosave that follows another from the same editing session replaces it outright.
  const sameRun = editSession
    ? await env.DB.prepare(
        `SELECT id FROM drive_file_versions
         WHERE owner_id = ? AND file_id = ?
           AND created_at > datetime('now', '-${AUTOSAVE_VERSION_MINUTES} minutes')
           AND id = (SELECT id FROM drive_file_versions
                     WHERE owner_id = ? AND file_id = ?
                     ORDER BY saved_at DESC, rowid DESC LIMIT 1)
           AND edit_session = ?`,
      )
        .bind(row.owner_id, row.id, row.owner_id, row.id, editSession)
        .first<{ id: string }>()
    : null;
  try {
    await env.DB.batch([
      ...(sameRun
        ? []
        : [
            env.DB.prepare(
              `INSERT INTO drive_file_versions
                 (id, file_id, owner_id, storage_key, size, etag, sha256, mime_type, saved_at, edit_session)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            ).bind(
              crypto.randomUUID(),
              row.id,
              row.owner_id,
              row.storage_key,
              Number(row.size || 0),
              row.etag,
              row.sha256,
              row.mime_type,
              row.updated_at,
              editSession,
            ),
          ]),
      ...also,
      env.DB.prepare(
        `UPDATE drive_files
         SET size = ?, storage_key = ?, etag = ?, sha256 = ?, mime_type = ?, preview_kind = ?,
             extracted_text = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND owner_id = ? AND status = 'ready'`,
      ).bind(
        next.size,
        next.storageKey,
        next.etag,
        next.sha256,
        next.mimeType,
        next.previewKind,
        next.extractedText,
        row.id,
        row.owner_id,
      ),
    ]);
  } catch (error) {
    if (also.length === 0) await env.SITE_ASSETS?.delete(next.storageKey).catch(() => undefined);
    throw error;
  }
  // A picture's thumbnail was made from the old contents.
  await env.SITE_ASSETS?.delete(driveThumbnailKey(row.owner_id, row.id)).catch(() => undefined);
  if (sameRun) {
    const [replaced] = await storageKeysSafeToDelete(env, [row]);
    if (replaced && !(await isVersionStorageKey(env, row.owner_id, replaced))) {
      await env.SITE_ASSETS?.delete(replaced).catch(() => undefined);
    }
    return;
  }

  const extra = await env.DB.prepare(
    `SELECT ${VERSION_COLUMNS} FROM drive_file_versions
     WHERE owner_id = ? AND file_id = ?
     ORDER BY saved_at DESC, rowid DESC
     LIMIT -1 OFFSET ?`,
  )
    .bind(row.owner_id, row.id, MAX_VERSIONS_PER_FILE)
    .all<DriveFileVersionRow>();
  await removeFileVersions(env, extra.results || []);
}

async function removeFileVersions(env: Env, versions: DriveFileVersionRow[]): Promise<void> {
  if (versions.length === 0) return;
  for (const chunk of chunks(versions, ID_CHUNK)) {
    await env.DB.prepare(`DELETE FROM drive_file_versions WHERE id IN (${placeholders(chunk)})`)
      .bind(...chunk.map((version) => version.id))
      .run();
  }
  // Belt and braces: contents a file currently points at are never deleted as a version.
  const current = new Set<string>();
  for (const chunk of chunks(versions, ID_CHUNK)) {
    const result = await env.DB.prepare(
      `SELECT storage_key FROM drive_files
       WHERE purged_at IS NULL AND storage_key IN (${placeholders(chunk)})`,
    )
      .bind(...chunk.map((version) => version.storage_key))
      .all<{ storage_key: string }>();
    for (const row of result.results || []) current.add(row.storage_key);
  }
  const keys = (await storageKeysSafeToDelete(env, versions)).filter((key) => !current.has(key));
  for (const chunk of chunks(keys, 500)) await env.SITE_ASSETS?.delete(chunk);
}

async function requireFileVersionRow(
  env: Env,
  ownerId: string,
  fileId: string,
  versionIdInput: string,
): Promise<DriveFileVersionRow> {
  const row = await env.DB.prepare(
    `SELECT ${VERSION_COLUMNS} FROM drive_file_versions
     WHERE id = ? AND owner_id = ? AND file_id = ?
     LIMIT 1`,
  )
    .bind(normalizeRequiredId(versionIdInput, "Version id"), ownerId, fileId)
    .first<DriveFileVersionRow>();
  if (!row) throw new DriveInputError("Version not found.", 404);
  return row;
}

async function isVersionStorageKey(env: Env, ownerId: string, storageKey: string): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT id FROM drive_file_versions WHERE owner_id = ? AND storage_key = ? LIMIT 1",
  )
    .bind(ownerId, storageKey)
    .first<{ id: string }>();
  return Boolean(row?.id);
}

async function findReadyFileByName(
  env: Env,
  ownerId: string,
  folderId: string | null,
  filename: string,
): Promise<DriveFileRow | null> {
  const row = await env.DB.prepare(
    `SELECT id FROM drive_files
     WHERE owner_id = ? AND status = 'ready' AND filename = ? COLLATE NOCASE` +
      (folderId ? " AND folder_id = ?" : " AND folder_id IS NULL") +
      " LIMIT 1",
  )
    .bind(...compactBindValues([ownerId, filename, folderId]))
    .first<{ id: string }>();
  return row ? requireReadyFileRow(env, ownerId, row.id) : null;
}

/** Where a file's next contents go: a key of their own, so the ones they replace are left untouched. */
function nextContentStorageKey(ownerId: string, fileId: string): string {
  return ["drive", safeStorageSegment(ownerId, "owner"), "_content", fileId, crypto.randomUUID()].join("/");
}

export type DriveFileMatch = {
  id: string;
  filename: string;
  /** Folder names from the top level down, joined with " / "; empty at the top level. */
  folder: string;
  type: DrivePreviewKind;
  mimeType: string;
  size: number;
  updatedAt: string;
};

/** For the assistant: find files by name or text, optionally inside a named folder. */
export async function searchDriveFiles(
  env: Env,
  ownerId: string,
  options: { q?: string | null; folder?: string | null; limit?: number | null },
): Promise<{ files: DriveFileMatch[] }> {
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 20), 1), 50);
  const names = await folderDisplayNames(env, ownerId);
  const q = normalizeSearchQuery(options.q);
  const like = q ? `%${escapeSqlLike(q)}%` : "";
  const rows = (
    await env.DB.prepare(
      `SELECT ${FILE_COLUMNS} FROM drive_files
       WHERE owner_id = ? AND status = 'ready'` +
        (like
          ? " AND (filename LIKE ? ESCAPE '\\' OR extracted_text LIKE ? ESCAPE '\\')"
          : "") +
        ` ORDER BY updated_at DESC LIMIT 500`,
    )
      .bind(...compactBindValues([ownerId, like, like]))
      .all<DriveFileRow>()
  ).results || [];

  const wanted = (options.folder || "").trim().toLowerCase();
  const inFolder = (row: DriveFileRow) => {
    if (!wanted) return true;
    const display = (names.get(row.folder_id || "") || "").toLowerCase();
    return display.split(" / ").includes(wanted) || display === wanted || display.startsWith(`${wanted} / `);
  };
  return {
    files: rows
      .filter(inFolder)
      .slice(0, limit)
      .map((row) => ({
        id: row.id,
        filename: row.filename,
        folder: names.get(row.folder_id || "") || "",
        type: row.preview_kind,
        mimeType: row.mime_type,
        size: Number(row.size || 0),
        updatedAt: row.updated_at,
      })),
  };
}

/** For the assistant: the text of a text, Markdown or CSV file, or the cells of an .xlsx workbook. */
export async function readDriveFileText(
  env: Env,
  ownerId: string,
  fileIdInput: string,
  options: { maxChars?: number | null } = {},
): Promise<{ id: string; filename: string; folder: string; text: string; truncated: boolean }> {
  const fileId = normalizeRequiredId(fileIdInput, "File id");
  const row = await requireReadyFileRow(env, ownerId, fileId);
  const maxChars = Math.min(
    Math.max(Math.trunc(options.maxChars ?? 20_000), 1),
    MAX_EXTRACTED_TEXT_CHARS,
  );
  if (isXlsxFile(row)) {
    const sheet = await requireSheetRow(env, ownerId, fileId);
    let read: { text: string; truncated: boolean };
    try {
      read = xlsxText(await sheetBytes(env, sheet), maxChars);
    } catch (error) {
      if (error instanceof XlsxError) throw new DriveInputError(error.message, 400);
      throw error;
    }
    const folders = await folderDisplayNames(env, ownerId);
    return {
      id: row.id,
      filename: row.filename,
      folder: folders.get(row.folder_id || "") || "",
      text: read.text,
      truncated: read.truncated,
    };
  }
  if (!isTextPreviewKind(row.preview_kind)) {
    throw new DriveInputError(
      `${row.filename} is not a text file or an Excel workbook, so it cannot be read as text.`,
      415,
    );
  }
  const preview = await getDriveFilePreview(env, ownerId, fileId);
  const full = "text" in preview ? preview.text : "";
  const names = await folderDisplayNames(env, ownerId);
  return {
    id: row.id,
    filename: row.filename,
    folder: names.get(row.folder_id || "") || "",
    text: full.slice(0, maxChars),
    truncated: preview.truncated || full.length > maxChars,
  };
}

async function folderDisplayNames(env: Env, ownerId: string): Promise<Map<string, string>> {
  const { folders } = await listDriveFolders(env, ownerId);
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const names = new Map<string, string>();
  for (const folder of folders) {
    const trail: string[] = [];
    for (let cursor: DriveFolder | undefined = folder, depth = 0; cursor && depth < 32; depth += 1) {
      trail.unshift(cursor.name);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    names.set(folder.id, trail.join(" / "));
  }
  return names;
}

export async function getDriveFilePreview(
  env: Env,
  ownerId: string,
  fileIdInput: string,
): Promise<DrivePreview> {
  const fileId = normalizeRequiredId(fileIdInput, "File id");
  const row = await requireReadyFileRow(env, ownerId, fileId);
  const file = serializeFile(row);
  const previewKind = file.previewKind;

  if (!isTextPreviewKind(previewKind)) {
    return {
      ok: true,
      file,
      previewKind,
      truncated: false,
    };
  }

  if (row.extracted_text !== null && file.size <= MAX_PREVIEW_BYTES) {
    return {
      ok: true,
      file,
      previewKind,
      text: row.extracted_text,
      truncated: row.extracted_text.length >= MAX_EXTRACTED_TEXT_CHARS,
    };
  }

  if (!env.SITE_ASSETS) {
    throw new DriveInputError("File storage is not configured.", 503);
  }

  const object = await env.SITE_ASSETS.get(row.storage_key, {
    range: { offset: 0, length: MAX_PREVIEW_BYTES },
  });
  if (!object) throw new DriveInputError("File not found.", 404);

  return {
    ok: true,
    file,
    previewKind,
    text: await object.text(),
    truncated: file.size > MAX_PREVIEW_BYTES,
  };
}

export async function getDriveFileContentResponse(
  env: Env,
  ownerId: string,
  fileIdInput: string,
  options: { download?: boolean; rangeHeader?: string | null } = {},
): Promise<Response> {
  if (!env.SITE_ASSETS) {
    throw new DriveInputError("File storage is not configured.", 503);
  }

  const fileId = normalizeRequiredId(fileIdInput, "File id");
  const row = await requireReadyFileRow(env, ownerId, fileId);
  return storedContentResponse(env.SITE_ASSETS, row, options);
}

async function storedContentResponse(
  bucket: R2Bucket,
  row: { storage_key: string; size: number | string; mime_type: string; filename: string },
  options: { download?: boolean; rangeHeader?: string | null },
): Promise<Response> {
  const range = parseSingleByteRange(options.rangeHeader, Number(row.size || 0));
  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes */${Number(row.size || 0)}`,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const object = await bucket.get(
    row.storage_key,
    range ? { range: { offset: range.start, length: range.length } } : undefined,
  );
  if (!object) throw new DriveInputError("File not found.", 404);

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Content-Type", headers.get("Content-Type") || row.mime_type);
  headers.set("Content-Length", String(range?.length ?? object.size));
  headers.set("ETag", object.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  if (range) {
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${Number(row.size || 0)}`);
  }
  headers.set("Cache-Control", "private, max-age=300");
  headers.set(
    "Content-Disposition",
    `${options.download ? "attachment" : "inline"}; filename="${sanitizeContentDispositionFilename(row.filename)}"`,
  );
  headers.set("X-Content-Type-Options", "nosniff");

  return new Response(object.body, { status: range ? 206 : 200, headers });
}

/**
 * A small WebP of an image file. The first request resizes the original and stores the
 * result; later requests read the stored copy. Without the Images service (or for a
 * format it cannot read) a modest original is served instead, and anything else is a 404
 * so the client can fall back to an icon.
 */
export async function getDriveFileThumbnailResponse(
  env: Env,
  ownerId: string,
  fileIdInput: string,
): Promise<Response> {
  if (!env.SITE_ASSETS) {
    throw new DriveInputError("File storage is not configured.", 503);
  }

  const fileId = normalizeRequiredId(fileIdInput, "File id");
  const row = await requireReadyFileRow(env, ownerId, fileId);
  if (row.preview_kind !== "image") {
    throw new DriveInputError("This file has no thumbnail.", 404);
  }

  const thumbnailKey = driveThumbnailKey(ownerId, fileId);
  const stored = await env.SITE_ASSETS.get(thumbnailKey);
  if (stored) return thumbnailResponse(stored.body, stored.size);

  const size = Number(row.size || 0);
  if (env.IMAGES && size <= THUMBNAIL_MAX_SOURCE_BYTES) {
    const original = await env.SITE_ASSETS.get(row.storage_key);
    if (!original) throw new DriveInputError("File not found.", 404);
    try {
      const result = await env.IMAGES.input(original.body)
        .transform({ width: THUMBNAIL_WIDTH, fit: "scale-down" })
        .output({ format: "image/webp", quality: THUMBNAIL_QUALITY, anim: false });
      const transformed = result.response();
      if (!transformed.ok) throw new Error(`Image transformation failed (${transformed.status})`);
      const bytes = await transformed.arrayBuffer();
      await env.SITE_ASSETS.put(thumbnailKey, bytes, {
        httpMetadata: { contentType: "image/webp" },
      });
      return thumbnailResponse(bytes, bytes.byteLength);
    } catch (error) {
      // SVG, HEIC and damaged files land here; fall through to the original.
      console.warn("Drive thumbnail failed", { fileId, error: String(error) });
    }
  }

  if (size > THUMBNAIL_FALLBACK_MAX_BYTES) {
    throw new DriveInputError("This file has no thumbnail.", 404);
  }
  return getDriveFileContentResponse(env, ownerId, fileId);
}

function thumbnailResponse(body: BodyInit, size: number): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(size),
      "Cache-Control": THUMBNAIL_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function driveThumbnailKey(ownerId: string, fileId: string): string {
  return `drive-thumbnails/${safeStorageSegment(ownerId, "owner")}/${fileId}.webp`;
}

export function parseSingleByteRange(
  value: string | null | undefined,
  size: number,
): { start: number; end: number; length: number } | "invalid" | null {
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || size <= 0) return "invalid";
  const startText = match[1] || "";
  const endText = match[2] || "";
  if (!startText && !endText) return "invalid";

  let start: number;
  let end: number;
  if (!startText) {
    const suffixLength = Number(endText);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return "invalid";
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(startText);
    if (!Number.isSafeInteger(start) || start < 0 || start >= size) return "invalid";
    end = endText ? Number(endText) : size - 1;
    if (!Number.isSafeInteger(end) || end < start) return "invalid";
    end = Math.min(end, size - 1);
  }
  return { start, end, length: end - start + 1 };
}

export function isMissingDriveTablesError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error || "");
  return (
    /drive_(folders|files)/i.test(message) &&
    /no such table|does not exist|not found|no such object/i.test(message)
  );
}

function assertRecord(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new DriveInputError(message);
  }
  return value as Record<string, unknown>;
}

function normalizeRequiredId(value: unknown, label: string): string {
  const id = normalizeOptionalId(value);
  if (!id) throw new DriveInputError(`${label} is required.`);
  return id;
}

function normalizeOptionalId(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return null;
  const id = value.trim();
  if (!id) return null;
  if (id.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new DriveInputError("Identifier is invalid.");
  }
  return id;
}

function normalizeSearchQuery(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, 120);
}

function normalizeDriveName(value: unknown, label: string): string {
  if (typeof value !== "string") throw new DriveInputError(`${label} is required.`);
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) throw new DriveInputError(`${label} is required.`);
  if (name.length > MAX_NAME_LENGTH) {
    throw new DriveInputError(`${label} must be ${MAX_NAME_LENGTH} characters or fewer.`);
  }
  // Slashes are refused, so ".." inside a name ("photo..jpg") cannot climb a path;
  // only a name that is nothing but dots is refused.
  if (/[\/\\]/.test(name) || name === "." || name === "..") {
    throw new DriveInputError(`${label} cannot contain path separators.`);
  }
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    throw new DriveInputError(`${label} cannot contain control characters.`);
  }
  return name;
}

function normalizeFilename(value: unknown): string {
  const filename = normalizeDriveName(value, "Filename");
  if (filename.startsWith(".")) {
    throw new DriveInputError("Filename cannot start with a dot.");
  }
  return filename;
}

function normalizeFileMimeType(rawType: string | undefined, filename: string): string {
  const explicit = (rawType || "").trim().toLowerCase();
  const extension = extensionForName(filename);

  if (explicit && explicit !== "application/octet-stream") return explicit;
  if (extension === ".md" || extension === ".markdown" || extension === ".mdown") return "text/markdown";
  if (extension === ".csv") return "text/csv";
  if (extension === ".tsv") return "text/tab-separated-values";
  if (extension === ".json") return "application/json";
  if (extension === ".xml") return "application/xml";
  if (extension === ".pdf") return "application/pdf";
  if (extension === ".txt" || extension === ".log") return "text/plain";
  if (extension === ".png") return "image/png";
  if (extension === ".jpg" || extension === ".jpeg") return "image/jpeg";
  if (extension === ".gif") return "image/gif";
  if (extension === ".webp") return "image/webp";
  if (extension === ".svg") return "image/svg+xml";
  if (extension === ".mp4" || extension === ".m4v") return "video/mp4";
  if (extension === ".mov") return "video/quicktime";
  if (extension === ".webm") return "video/webm";
  if (extension === ".xlsx") {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  if (extension === ".xls") return "application/vnd.ms-excel";
  if (extension === ".ods") return "application/vnd.oasis.opendocument.spreadsheet";
  return explicit || "application/octet-stream";
}

function classifyPreviewKind(filename: string, mimeType: string): DrivePreviewKind {
  const type = mimeType.toLowerCase();
  const extension = extensionForName(filename);

  if (type.startsWith("image/")) return "image";
  if (type === "application/pdf" || extension === ".pdf") return "pdf";
  if (type === "text/markdown" || MARKDOWN_EXTENSIONS.has(extension)) return "markdown";
  if (
    type === "text/csv" ||
    type === "text/tab-separated-values" ||
    CSV_EXTENSIONS.has(extension)
  ) {
    return "csv";
  }
  if (
    type.startsWith("text/") ||
    type === "application/json" ||
    type === "application/xml" ||
    TEXT_EXTENSIONS.has(extension)
  ) {
    return "text";
  }
  if (SPREADSHEET_MIME_TYPES.has(type) || SPREADSHEET_EXTENSIONS.has(extension)) {
    return "spreadsheet";
  }
  return "download";
}

function isTextPreviewKind(value: DrivePreviewKind): value is "text" | "markdown" | "csv" {
  return value === "text" || value === "markdown" || value === "csv";
}

function shouldExtractText(previewKind: DrivePreviewKind, size: number): boolean {
  return isTextPreviewKind(previewKind) && size <= MAX_PREVIEW_BYTES;
}

async function isAssistantAttachmentStorageKey(
  env: Pick<Env, "DB">,
  ownerId: string,
  storageKey: string,
): Promise<boolean> {
  const attachment = await env.DB.prepare(
    `SELECT id
     FROM assistant_attachments
     WHERE owner_id = ? AND storage_key = ? AND status = 'ready'
     LIMIT 1`,
  )
    .bind(ownerId, storageKey)
    .first<{ id: string }>();
  return Boolean(attachment?.id);
}

async function queryDriveFolders(
  env: Env,
  ownerId: string,
  folderId: string | null,
  like: string,
): Promise<DriveFolderRow[]> {
  const base =
    `SELECT id, owner_id, parent_id, name, path, status, created_at, updated_at
     FROM drive_folders
     WHERE owner_id = ? AND status = 'active'`;
  const folderClause = folderId ? " AND parent_id = ?" : " AND parent_id IS NULL";
  const searchClause = like ? " AND name LIKE ? ESCAPE '\\'" : "";
  const result = await env.DB.prepare(
    `${base}${folderClause}${searchClause}
     ORDER BY name COLLATE NOCASE ASC`,
  )
    .bind(...compactBindValues([ownerId, folderId, like]))
    .all<DriveFolderRow>();
  return result.results || [];
}

async function queryDriveFiles(
  env: Env,
  ownerId: string,
  folderId: string | null,
  like: string,
): Promise<DriveFileRow[]> {
  const base =
    `SELECT id, owner_id, folder_id, filename, mime_type, size, storage_key, etag,
            sha256, status, preview_kind, extracted_text, metadata_json,
            created_at, updated_at
     FROM drive_files
     WHERE owner_id = ? AND status = 'ready'`;
  const folderClause = folderId ? " AND folder_id = ?" : " AND folder_id IS NULL";
  const searchClause = like
    ? " AND (filename LIKE ? ESCAPE '\\' OR mime_type LIKE ? ESCAPE '\\' OR extracted_text LIKE ? ESCAPE '\\')"
    : "";
  const result = await env.DB.prepare(
    `${base}${folderClause}${searchClause}
     ORDER BY filename COLLATE NOCASE ASC`,
  )
    .bind(...compactBindValues([ownerId, folderId, like, like, like]))
    .all<DriveFileRow>();
  return result.results || [];
}

/** A folder and the folders under it that match `childWhere`, parents before children. */
async function folderSubtree(
  env: Env,
  ownerId: string,
  rootId: string,
  childWhere: string,
  childBinds: Array<string | null> = [],
): Promise<DriveFolderRow[]> {
  const result = await env.DB.prepare(
    `WITH RECURSIVE tree(id, depth) AS (
       SELECT id, 0 FROM drive_folders WHERE id = ? AND owner_id = ?
       UNION ALL
       SELECT child.id, tree.depth + 1 FROM drive_folders child
       JOIN tree ON child.parent_id = tree.id
       WHERE child.owner_id = ? AND tree.depth < 64 AND ${childWhere}
     )
     SELECT ${FOLDER_COLUMNS.split(", ").map((column) => `folder.${column.trim()}`).join(", ")}
     FROM tree JOIN drive_folders folder ON folder.id = tree.id
     ORDER BY tree.depth ASC`,
  )
    .bind(rootId, ownerId, ownerId, ...childBinds)
    .all<DriveFolderRow>();
  return result.results || [];
}

const ACTIVE_TREE_SQL = `WITH RECURSIVE tree(id, depth) AS (
       SELECT id, 0 FROM drive_folders WHERE id = ? AND owner_id = ? AND status = 'active'
       UNION ALL
       SELECT child.id, tree.depth + 1 FROM drive_folders child
       JOIN tree ON child.parent_id = tree.id
       WHERE child.owner_id = ? AND child.status = 'active' AND tree.depth < 64
     )`;

async function searchDriveFolderRows(
  env: Env,
  ownerId: string,
  folderId: string | null,
  like: string,
): Promise<DriveFolderRow[]> {
  const sql = folderId
    ? `${ACTIVE_TREE_SQL}
       SELECT ${FOLDER_COLUMNS} FROM drive_folders
       WHERE owner_id = ? AND status = 'active' AND parent_id IN (SELECT id FROM tree)
         AND name LIKE ? ESCAPE '\\'
       ORDER BY name COLLATE NOCASE ASC LIMIT ${SEARCH_RESULT_LIMIT}`
    : `SELECT ${FOLDER_COLUMNS} FROM drive_folders
       WHERE owner_id = ? AND status = 'active' AND name LIKE ? ESCAPE '\\'
       ORDER BY name COLLATE NOCASE ASC LIMIT ${SEARCH_RESULT_LIMIT}`;
  const binds = folderId ? [folderId, ownerId, ownerId, ownerId, like] : [ownerId, like];
  return (await env.DB.prepare(sql).bind(...binds).all<DriveFolderRow>()).results || [];
}

async function searchDriveFileRows(
  env: Env,
  ownerId: string,
  folderId: string | null,
  like: string,
): Promise<DriveFileRow[]> {
  const match =
    "(filename LIKE ? ESCAPE '\\' OR mime_type LIKE ? ESCAPE '\\' OR extracted_text LIKE ? ESCAPE '\\')";
  const sql = folderId
    ? `${ACTIVE_TREE_SQL}
       SELECT ${FILE_COLUMNS} FROM drive_files
       WHERE owner_id = ? AND status = 'ready' AND folder_id IN (SELECT id FROM tree) AND ${match}
       ORDER BY filename COLLATE NOCASE ASC LIMIT ${SEARCH_RESULT_LIMIT}`
    : `SELECT ${FILE_COLUMNS} FROM drive_files
       WHERE owner_id = ? AND status = 'ready' AND ${match}
       ORDER BY filename COLLATE NOCASE ASC LIMIT ${SEARCH_RESULT_LIMIT}`;
  const binds = folderId
    ? [folderId, ownerId, ownerId, ownerId, like, like, like]
    : [ownerId, like, like, like];
  return (await env.DB.prepare(sql).bind(...binds).all<DriveFileRow>()).results || [];
}

async function findActiveFolder(
  env: Env,
  ownerId: string,
  folderId: string,
): Promise<DriveFolderRow | null> {
  return env.DB.prepare(
    `SELECT ${FOLDER_COLUMNS} FROM drive_folders
     WHERE id = ? AND owner_id = ? AND status = 'active' LIMIT 1`,
  )
    .bind(folderId, ownerId)
    .first<DriveFolderRow>();
}

async function requireTrashedFileRow(
  env: Env,
  ownerId: string,
  fileId: string,
): Promise<DriveFileRow> {
  const row = await env.DB.prepare(
    `SELECT ${FILE_COLUMNS} FROM drive_files
     WHERE id = ? AND owner_id = ? AND status = 'trashed'
       AND trashed_at IS NOT NULL AND purged_at IS NULL
     LIMIT 1`,
  )
    .bind(fileId, ownerId)
    .first<DriveFileRow>();
  if (!row) throw new DriveInputError("This file is no longer in Trash.", 404);
  return row;
}

async function requireTrashedFolderRow(
  env: Env,
  ownerId: string,
  folderId: string,
): Promise<DriveFolderRow> {
  const row = await env.DB.prepare(
    `SELECT ${FOLDER_COLUMNS} FROM drive_folders
     WHERE id = ? AND owner_id = ? AND status = 'trashed'
       AND trashed_at IS NOT NULL AND purged_at IS NULL
     LIMIT 1`,
  )
    .bind(folderId, ownerId)
    .first<DriveFolderRow>();
  if (!row) throw new DriveInputError("This folder is no longer in Trash.", 404);
  return row;
}

/** "Drafts" → "Drafts (2)" → … until the name is free under that parent. */
async function availableFolderName(
  env: Env,
  ownerId: string,
  parentId: string | null,
  name: string,
): Promise<string> {
  for (let copy = 1; copy <= 50; copy += 1) {
    const candidate = copy === 1 ? name : `${name} (${copy})`;
    const taken = await assertFolderNameAvailable(env, ownerId, parentId, candidate).then(
      () => false,
      (error) =>
        error instanceof DriveInputError && error.status === 409 ? true : Promise.reject(error),
    );
    if (!taken) return candidate;
  }
  return `${name} (${crypto.randomUUID().slice(0, 8)})`;
}

function chunks<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    result.push(values.slice(index, index + size));
  }
  return result;
}

function placeholders(values: unknown[]): string {
  return values.map(() => "?").join(", ");
}

function compactBindValues(values: Array<string | null>): string[] {
  return values.filter((value): value is string => value !== null && value !== "");
}

async function requireActiveFolder(
  env: Env,
  ownerId: string,
  folderId: string,
): Promise<DriveFolderRow> {
  const row = await env.DB.prepare(
    `SELECT id, owner_id, parent_id, name, path, status, created_at, updated_at
     FROM drive_folders
     WHERE id = ? AND owner_id = ? AND status = 'active'
     LIMIT 1`,
  )
    .bind(folderId, ownerId)
    .first<DriveFolderRow>();
  if (!row) throw new DriveInputError("Folder not found.", 404);
  return row;
}

async function requireReadyFileRow(
  env: Env,
  ownerId: string,
  fileId: string,
): Promise<DriveFileRow> {
  const row = await env.DB.prepare(
    `SELECT id, owner_id, folder_id, filename, mime_type, size, storage_key, etag,
            sha256, status, preview_kind, extracted_text, metadata_json,
            created_at, updated_at
     FROM drive_files
     WHERE id = ? AND owner_id = ? AND status = 'ready'
     LIMIT 1`,
  )
    .bind(fileId, ownerId)
    .first<DriveFileRow>();
  if (!row) throw new DriveInputError("File not found.", 404);
  return row;
}

async function requireMultipartUploadRow(
  env: Env,
  ownerId: string,
  uploadId: string,
): Promise<DriveMultipartUploadRow> {
  const row = await env.DB.prepare(
    `SELECT upload.id, upload.file_id, upload.owner_id, file.filename, file.mime_type,
            upload.storage_key, upload.r2_upload_id, upload.part_size, upload.total_size,
            upload.status, upload.expires_at
     FROM drive_multipart_uploads upload
     JOIN drive_files file ON file.id = upload.file_id AND file.owner_id = upload.owner_id
     WHERE upload.id = ? AND upload.owner_id = ?
     LIMIT 1`,
  )
    .bind(uploadId, ownerId)
    .first<DriveMultipartUploadRow>();
  if (!row) throw new DriveInputError("Multipart upload not found.", 404);
  return row;
}

async function requireActiveMultipartUploadRow(
  env: Env,
  ownerId: string,
  uploadId: string,
): Promise<DriveMultipartUploadRow> {
  const row = await requireMultipartUploadRow(env, ownerId, uploadId);
  assertActiveMultipartUpload(row);
  return row;
}

function assertActiveMultipartUpload(row: DriveMultipartUploadRow): void {
  if (row.status !== "uploading") {
    throw new DriveInputError("Multipart upload is no longer active.", 409);
  }
  const expiresAt = Date.parse(row.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    throw new DriveInputError("Multipart upload has expired. Start it again.", 410);
  }
}

async function listMultipartPartRows(
  env: Env,
  uploadId: string,
): Promise<DriveMultipartPartRow[]> {
  const result = await env.DB.prepare(
    `SELECT part_number, etag, size
     FROM drive_multipart_parts
     WHERE upload_id = ?
     ORDER BY part_number ASC`,
  )
    .bind(uploadId)
    .all<DriveMultipartPartRow>();
  return result.results || [];
}

async function serializeMultipartUpload(
  env: Env,
  row: DriveMultipartUploadRow,
): Promise<DriveMultipartUpload> {
  const parts = await listMultipartPartRows(env, row.id);
  return {
    id: row.id,
    fileId: row.file_id,
    filename: row.filename,
    mimeType: row.mime_type,
    partSize: Number(row.part_size),
    totalSize: Number(row.total_size),
    status: row.status,
    expiresAt: row.expires_at,
    uploadedParts: parts.map((part) => ({
      partNumber: Number(part.part_number),
      etag: part.etag,
      size: Number(part.size),
    })),
  };
}

async function assertFolderNameAvailable(
  env: Env,
  ownerId: string,
  parentId: string | null,
  name: string,
  exceptId?: string,
): Promise<void> {
  const sql =
    `SELECT id FROM drive_folders
     WHERE owner_id = ? AND status = 'active' AND name = ? COLLATE NOCASE` +
    (parentId ? " AND parent_id = ?" : " AND parent_id IS NULL") +
    (exceptId ? " AND id != ?" : "") +
    " LIMIT 1";
  const row = await env.DB.prepare(sql)
    .bind(...compactBindValues([ownerId, name, parentId, exceptId || null]))
    .first<{ id: string }>();
  if (row) throw new DriveInputError("A folder with that name already exists here.", 409);
}

/** "photo.jpg" → "photo (2).jpg" → … until the name is free in that folder. */
async function availableFileName(
  env: Env,
  ownerId: string,
  folderId: string | null,
  filename: string,
): Promise<string> {
  const dot = filename.lastIndexOf(".");
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const extension = dot > 0 ? filename.slice(dot) : "";
  for (let copy = 1; copy <= 50; copy += 1) {
    const candidate = copy === 1 ? filename : `${stem} (${copy})${extension}`;
    const taken = await assertFileNameAvailable(env, ownerId, folderId, candidate).then(
      () => false,
      (error) => (error instanceof DriveInputError && error.status === 409 ? true : Promise.reject(error)),
    );
    if (!taken) return candidate;
  }
  return `${stem} (${crypto.randomUUID().slice(0, 8)})${extension}`;
}

async function assertFileNameAvailable(
  env: Env,
  ownerId: string,
  folderId: string | null,
  filename: string,
  exceptId?: string,
): Promise<void> {
  const sql =
    `SELECT id FROM drive_files
     WHERE owner_id = ? AND status = 'ready' AND filename = ? COLLATE NOCASE` +
    (folderId ? " AND folder_id = ?" : " AND folder_id IS NULL") +
    (exceptId ? " AND id != ?" : "") +
    " LIMIT 1";
  const row = await env.DB.prepare(sql)
    .bind(...compactBindValues([ownerId, filename, folderId, exceptId || null]))
    .first<{ id: string }>();
  if (row) throw new DriveInputError("A file with that name already exists here.", 409);
}

function serializeFolder(row: DriveFolderRow): DriveFolder {
  return {
    id: row.id,
    ownerId: row.owner_id,
    parentId: row.parent_id,
    name: row.status === "trashed" && row.trashed_name ? row.trashed_name : row.name,
    path: row.path,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.trashed_at ? { trashedAt: row.trashed_at } : {}),
  };
}

function serializeFile(row: DriveFileRow): DriveFile {
  return {
    id: row.id,
    ownerId: row.owner_id,
    folderId: row.folder_id,
    filename: row.filename,
    mimeType: row.mime_type,
    size: Number(row.size || 0),
    etag: row.etag,
    sha256: row.sha256,
    status: row.status,
    previewKind: row.preview_kind,
    metadata: parseMetadataJson(row.metadata_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.trashed_at ? { trashedAt: row.trashed_at } : {}),
  };
}

function parseMetadataJson(value: string | null): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function childFolderPath(parentPath: string, name: string): string {
  const segment = safeStorageSegment(name, "folder");
  return parentPath ? `${parentPath}/${segment}` : segment;
}

function buildDriveStorageKey(
  ownerId: string,
  folderPath: string,
  fileId: string,
  filename: string,
): string {
  const parts = ["drive", safeStorageSegment(ownerId, "owner")];
  if (folderPath) parts.push(...folderPath.split("/").filter(Boolean));
  parts.push(`${fileId}-${safeStorageSegment(filename, "file")}`);
  return parts.join("/");
}

function safeStorageSegment(value: string, fallback: string): string {
  const segment = value
    .trim()
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\/\\]+/g, "-")
    .replace(/[^a-zA-Z0-9._@() -]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
  return segment || fallback;
}

function sanitizeContentDispositionFilename(filename: string): string {
  return filename.replace(/[\r\n"]/g, "'").slice(0, MAX_NAME_LENGTH);
}

function extensionForName(filename: string): string {
  const lower = filename.toLowerCase();
  const dot = lower.lastIndexOf(".");
  return dot >= 0 ? lower.slice(dot) : "";
}

function escapeSqlLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function normalizePositiveInteger(value: unknown, label: string): number {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof number !== "number" || !Number.isSafeInteger(number) || number <= 0) {
    throw new DriveInputError(`${label} must be a positive integer.`);
  }
  return number;
}

function normalizePartNumber(value: unknown): number {
  const partNumber = normalizePositiveInteger(value, "Part number");
  if (partNumber > 10_000) throw new DriveInputError("Part number is too large.");
  return partNumber;
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function isUniqueConstraintError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error || "");
  return /unique constraint|constraint failed|SQLITE_CONSTRAINT/i.test(message);
}

function formatByteLimit(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.round(bytes / 1_000)} KB`;
  return `${Math.round(bytes / 100_000) / 10} MB`;
}
