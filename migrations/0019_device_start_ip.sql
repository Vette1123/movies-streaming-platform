-- A per-IP budget for the unauthenticated /api/device/start endpoint.
--
-- The free plan allows one rate-limit rule (120 requests/10s per IP), which is
-- still 720 D1 writes a minute from one address. The tighter budget (see
-- DEVICE_START_LIMIT in lib/auth/device.ts) counts live device_links rows per
-- address, so the hash lands on the row it already writes.
--
-- `ip_hash` is a keyed SHA-256 of CF-Connecting-IP, never the address itself,
-- for the same reason `player_trials.subject` is. NULL for rows created before
-- this migration or when no hashing secret is configured (local dev).
ALTER TABLE device_links ADD COLUMN ip_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_device_links_ip_hash
  ON device_links(ip_hash, expires_at);
