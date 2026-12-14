-- Files gets a real Trash: a deleted file keeps its contents until it is restored,
-- deleted for good, or 30 days pass.
ALTER TABLE drive_files ADD COLUMN trashed_at TEXT;
ALTER TABLE drive_files ADD COLUMN purged_at TEXT;
ALTER TABLE drive_files ADD COLUMN trash_batch TEXT;
ALTER TABLE drive_folders ADD COLUMN trashed_at TEXT;
ALTER TABLE drive_folders ADD COLUMN purged_at TEXT;
ALTER TABLE drive_folders ADD COLUMN trashed_name TEXT;
-- Everything sent to Trash by one delete shares a batch, so a folder restores with exactly that.
ALTER TABLE drive_folders ADD COLUMN trash_batch TEXT;

-- A folder in Trash gives up its name (the table keeps names unique per parent whatever
-- the status) and remembers it for the Trash list and for restore.
-- Folders deleted before Trash existed still have their contents in storage, so they
-- land in Trash with the full 30 days. Files deleted one by one back then are already gone.
UPDATE drive_folders
SET trashed_name = name, name = id, trashed_at = CURRENT_TIMESTAMP
WHERE status = 'trashed' AND trashed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_drive_files_owner_trash
  ON drive_files(owner_id, status, trashed_at);
