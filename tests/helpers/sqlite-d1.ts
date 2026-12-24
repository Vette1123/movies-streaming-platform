import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

interface Bound {
  sql: string
  args: SQLInputValue[]
}

/**
 * The real migrations and the real SQL on an in-memory SQLite, through a thin
 * D1-shaped wrapper. Upserts, `DELETE ... RETURNING`, batches and single-use
 * claims are the parts worth proving, and a mock of them would only prove the
 * mock.
 */
export function sqliteD1(...migrations: string[]): {
  db: D1Database
  sqlite: DatabaseSync
} {
  const sqlite = new DatabaseSync(':memory:')
  // D1 enforces foreign keys (and their ON DELETE CASCADE), so the helper must
  // too or a test would pass while production leaves orphans or strands rows.
  sqlite.exec('PRAGMA foreign_keys = ON')
  for (const name of migrations) {
    sqlite.exec(fs.readFileSync(path.join('migrations', name), 'utf8'))
  }

  const bound = new WeakMap<object, Bound>()

  const execute = (sql: string, args: SQLInputValue[]) => {
    const statement = sqlite.prepare(sql)
    return {
      first: async () => statement.get(...args) ?? null,
      all: async () => ({ results: statement.all(...args) }),
      run: async () => ({
        meta: { changes: Number(statement.run(...args).changes) },
      }),
    }
  }

  const prepare = (sql: string) => {
    const statement = {
      bind: (...args: SQLInputValue[]) => {
        const child = execute(sql, args)
        bound.set(child, { sql, args })
        return child
      },
      // D1 runs a statement with nothing to bind as it is.
      first: () => execute(sql, []).first(),
      all: () => execute(sql, []).all(),
      run: () => execute(sql, []).run(),
    }
    bound.set(statement, { sql, args: [] })
    return statement
  }

  const db = {
    prepare,
    batch: async (statements: object[]) => {
      const results: {
        success: boolean
        results: unknown[]
        meta: { changes: number }
      }[] = []
      sqlite.exec('BEGIN')
      try {
        for (const statement of statements) {
          const entry = bound.get(statement)
          if (!entry) {
            throw new Error('sqlite-d1: batch needs statements from this db')
          }
          const prepared = sqlite.prepare(entry.sql)
          if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(entry.sql)) {
            results.push({
              success: true,
              results: prepared.all(...entry.args),
              meta: { changes: 0 },
            })
          } else {
            const info = prepared.run(...entry.args)
            results.push({
              success: true,
              results: [],
              meta: { changes: Number(info.changes) },
            })
          }
        }
        sqlite.exec('COMMIT')
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
      return results
    },
  } as unknown as D1Database
  return { db, sqlite }
}

export const addUser = (
  sqlite: DatabaseSync,
  id: string,
  grants: string | null
) =>
  sqlite
    .prepare(
      'INSERT INTO users (id, google_sub, email, created_at, grants) VALUES (?, ?, ?, ?, ?)'
    )
    .run(id, id, `${id}@example.com`, Date.now(), grants)
