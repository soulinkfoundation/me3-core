/**
 * Chat photos and made images for one free user, kept in their own Durable Object's SQLite instead of R2.
 * Core reaches them as SITE_ASSETS; this covers the part of R2Bucket that chat attachments, image input and
 * image generation use (put, get, head, delete). They go when the user's ME3 is purged, like everything else.
 *
 * SQLite in a Durable Object holds at most 2 MB in one value, so each object is kept in 1 MB parts.
 */
import type { SqlHost } from "./d1-adapter";

const PART_BYTES = 1024 * 1024;

export type ObjectStoreLimits = { maxObjectBytes: number; maxTotalBytes: number };

export class StorageFullError extends Error {
  readonly code = "storage_full";
}

type Row = { key: string; size: number; content_type: string | null; custom_json: string | null; uploaded_at: number };

function headFor(row: Row) {
  const httpMetadata = row.content_type ? { contentType: row.content_type } : {};
  const customMetadata = (() => {
    try { return JSON.parse(row.custom_json ?? "{}") as Record<string, string>; } catch { return {}; }
  })();
  return {
    key: row.key,
    size: row.size,
    uploaded: new Date(row.uploaded_at),
    httpMetadata,
    customMetadata,
    writeHttpMetadata(headers: Headers) {
      if (row.content_type) headers.set("content-type", row.content_type);
    },
  };
}

/** An object with its bytes: typed apart from a head so a get's body and arrayBuffer are always there. */
function objectFor(row: Row, bytes: Uint8Array<ArrayBuffer>) {
  return {
    ...headFor(row),
    get body() { return new Response(bytes).body!; },
    bodyUsed: false,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    text: async () => new TextDecoder().decode(bytes),
    json: async () => JSON.parse(new TextDecoder().decode(bytes)),
    blob: async () => new Blob([bytes], row.content_type ? { type: row.content_type } : {}),
  };
}

export function createObjectStore(host: SqlHost, limits: ObjectStoreLimits) {
  let ready = false;
  const sql = host.sql;
  const prepare = () => {
    if (ready) return;
    sql.exec("CREATE TABLE IF NOT EXISTS free_objects (key TEXT PRIMARY KEY, size INTEGER NOT NULL, content_type TEXT, custom_json TEXT, uploaded_at INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS free_object_parts (key TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (key, part))");
    ready = true;
  };
  const row = (key: string) => sql.exec("SELECT key, size, content_type, custom_json, uploaded_at FROM free_objects WHERE key = ?", key).toArray()[0] as Row | undefined;
  const usedBytes = (except?: string) => Number(sql.exec("SELECT coalesce(sum(size), 0) AS total FROM free_objects WHERE key <> ?", except ?? "").toArray()[0].total);
  const read = (key: string, size: number): Uint8Array<ArrayBuffer> => {
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of sql.exec("SELECT data FROM free_object_parts WHERE key = ? ORDER BY part", key).toArray()) {
      const chunk = new Uint8Array(part.data as ArrayBuffer);
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  };
  const remove = (key: string) => {
    sql.exec("DELETE FROM free_object_parts WHERE key = ?", key);
    sql.exec("DELETE FROM free_objects WHERE key = ?", key);
  };

  const store = {
    /** Bytes still free under the user's total. */
    room(): number {
      prepare();
      return Math.max(0, limits.maxTotalBytes - usedBytes());
    },
    async put(key: string, value: unknown, options?: { httpMetadata?: { contentType?: string } | Headers; customMetadata?: Record<string, string> }) {
      prepare();
      const bytes = value === null || value === undefined ? new Uint8Array() : new Uint8Array(await new Response(value as BodyInit).arrayBuffer());
      if (bytes.byteLength > limits.maxObjectBytes) {
        throw new StorageFullError(`That's larger than ${Math.round(limits.maxObjectBytes / (1024 * 1024))} MB, the most one photo can be on the free ME3 plan.`);
      }
      if (usedBytes(key) + bytes.byteLength > limits.maxTotalBytes) {
        throw new StorageFullError(`Your free ME3 has used its ${Math.round(limits.maxTotalBytes / (1024 * 1024))} MB of photo space. More space is part of a paid ME3 plan.`);
      }
      const meta = options?.httpMetadata;
      const contentType = meta instanceof Headers ? meta.get("content-type") : meta?.contentType ?? null;
      const uploadedAt = Date.now();
      host.transactionSync(() => {
        remove(key);
        sql.exec("INSERT INTO free_objects (key, size, content_type, custom_json, uploaded_at) VALUES (?, ?, ?, ?, ?)", key, bytes.byteLength, contentType, JSON.stringify(options?.customMetadata ?? {}), uploadedAt);
        for (let offset = 0, part = 0; offset < bytes.byteLength; offset += PART_BYTES, part++) {
          const chunk = bytes.slice(offset, offset + PART_BYTES);
          sql.exec("INSERT INTO free_object_parts (key, part, data) VALUES (?, ?, ?)", key, part, chunk.buffer);
        }
      });
      return headFor({ key, size: bytes.byteLength, content_type: contentType, custom_json: JSON.stringify(options?.customMetadata ?? {}), uploaded_at: uploadedAt });
    },
    async get(key: string) {
      prepare();
      const found = row(key);
      return found ? objectFor(found, read(key, Number(found.size))) : null;
    },
    async head(key: string) {
      prepare();
      const found = row(key);
      return found ? headFor(found) : null;
    },
    async delete(keys: string | string[]) {
      prepare();
      host.transactionSync(() => {
        for (const key of Array.isArray(keys) ? keys : [keys]) remove(key);
      });
    },
  };
  return store;
}

export type ObjectStore = ReturnType<typeof createObjectStore>;
