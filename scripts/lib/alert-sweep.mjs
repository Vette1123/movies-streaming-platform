// Is the hourly alert sweep (lib/push/sweep.ts) keeping up with what people saved?
//
// The sweep checks a fixed number of titles an hour, and the list of saved titles
// only grows. Nothing in the Worker notices the day the list outgrows it: alerts
// just arrive later and later. `pnpm cf:health` asks the database instead, which
// also catches a cron that stopped, a jammed queue and a title never picked up.
//
// The two limits mirror CHECK_PER_TICK and MAX_SENDS in the sweep;
// tests/alert-sweep.test.ts fails when they drift apart.

/** CHECK_PER_TICK, 24 ticks a day. */
export const CHECKS_PER_DAY = 600
/** MAX_SENDS. */
export const SENDS_PER_TICK = 20
/** A saved title is checked at least once in this long, or it is late. */
export const LATE_AFTER_MS = 24 * 3600e3

/** Bind (now - LATE_AFTER_MS) twice. Counts only: no name, address or title. */
export const SWEEP_SQL = `
  SELECT count(*) AS titles,
         COALESCE(SUM(saved.first_saved < ?
           AND COALESCE(watched_media.checked_at, 0) < ?), 0) AS late,
         (SELECT count(*) FROM push_subs) AS devices
  FROM (SELECT item_key, MIN(received_at) AS first_saved FROM sync_items
        WHERE store = 'watchlist' AND payload IS NOT NULL
        GROUP BY item_key) AS saved
  LEFT JOIN watched_media ON watched_media.media_key = saved.item_key`

/** true (pass), 'warn' or false (fail) — the shape `grade()` takes. */
export const sweepGrade = ({ titles, late, devices }) => {
  if (late > 0) return false
  const nearLimit = titles >= CHECKS_PER_DAY * 0.6 || devices > SENDS_PER_TICK
  return nearLimit ? 'warn' : true
}
