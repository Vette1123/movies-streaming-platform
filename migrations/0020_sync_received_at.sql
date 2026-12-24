-- When each synced row ARRIVED here, which is what a pull has to follow.
--
-- `updated_at` is the time of the edit on the device that made it, and it still
-- decides which of two versions wins. It cannot also be the pull cursor: an edit
-- made offline, or one sitting in a debounce, lands with a stamp older than the
-- cursor every other device has already stored, so they never asked for it.
--
-- Rows from before this column get their rowid: unique, in a stable order, and
-- below any real clock, so a device that pulls from the start reads each of them
-- once and a page boundary can never fall between two rows with one value.
ALTER TABLE sync_items ADD COLUMN received_at INTEGER NOT NULL DEFAULT 0;
UPDATE sync_items SET received_at = rowid;
CREATE INDEX IF NOT EXISTS idx_sync_received ON sync_items(user_id, received_at);
