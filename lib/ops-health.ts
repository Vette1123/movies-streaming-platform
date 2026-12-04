/**
 * One row per watcher in D1's `ops_health` table: the state it last saw, since
 * when, and when it last mailed. Shared by the relay watchdog
 * (lib/relay-watch.ts) and the usage watch (lib/usage-watch.ts).
 */
export interface OpsRow {
  state: string
  since: number
  notifiedAt: number
}

export async function readOpsRow(
  db: D1Database,
  name: string
): Promise<OpsRow | null> {
  const row = await db
    .prepare('SELECT state, since, notified_at FROM ops_health WHERE name = ?')
    .bind(name)
    .first<{ state: string; since: number; notified_at: number }>()
  if (!row) return null
  return { state: row.state, since: row.since, notifiedAt: row.notified_at }
}

export async function writeOpsRow(
  db: D1Database,
  name: string,
  next: OpsRow
): Promise<void> {
  await db
    .prepare(
      'INSERT INTO ops_health (name, state, since, notified_at) VALUES (?, ?, ?, ?) ' +
        'ON CONFLICT(name) DO UPDATE SET state = excluded.state, ' +
        'since = excluded.since, notified_at = excluded.notified_at'
    )
    .bind(name, next.state, next.since, next.notifiedAt)
    .run()
}
