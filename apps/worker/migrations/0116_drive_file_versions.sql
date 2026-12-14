-- Files version history: what a save, re-upload or restore replaced stays as a version.
-- Each version is its own stored object, so old versions count toward storage.
-- No foreign key to drive_files: that table has been rebuilt before and a cascade would drop history.
CREATE TABLE IF NOT EXISTS drive_file_versions (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL,
  owner_id TEXT NOT NULL DEFAULT 'owner',
  storage_key TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  etag TEXT,
  sha256 TEXT,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  -- When these contents were saved, not when they were replaced.
  saved_at TEXT NOT NULL,
  edit_session TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_drive_file_versions_file
  ON drive_file_versions(owner_id, file_id, saved_at DESC);
