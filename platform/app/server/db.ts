import { mkdirSync, readFileSync } from 'node:fs'
import { PGlite, types } from '@electric-sql/pglite'
import pg from 'pg'
import { type Dialect, PGliteDialect, PostgresDialect } from 'kysely'

// PGlite is real Postgres compiled to WASM, so local development and tests run the same
// SQL as production without anyone installing a database. Production sets DATABASE_URL.

export type Row = Record<string, any>
export interface Queryable {
  query<T = Row>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
}
export interface Db extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>
  exec(sql: string): Promise<unknown>
  close(): Promise<void>
  dialect: Dialect
}

const DATE = 1082 // keep `date` columns as 'YYYY-MM-DD' strings in both drivers

export async function openDb(opts: { url?: string; dir?: string } = {}): Promise<Db> {
  if (opts.url) {
    const pool = new pg.Pool({
      connectionString: opts.url,
      max: 10,
      types: { getTypeParser: (oid: number, f?: any) => (oid === DATE ? (v: string) => v : pg.types.getTypeParser(oid, f)) } as any,
    })
    // Without a listener, a dropped idle connection takes the whole server down.
    pool.on('error', (e) => console.error('[db] idle connection lost:', e.message))
    return {
      query: (sql, params) => pool.query(sql, params as any[]) as any,
      exec: (sql) => pool.query(sql),
      close: () => pool.end(),
      dialect: new PostgresDialect({ pool }),
      async tx(fn) {
        const client = await pool.connect()
        try {
          await client.query('begin')
          const out = await fn(client as any)
          await client.query('commit')
          return out
        } catch (e) {
          await client.query('rollback')
          throw e
        } finally {
          client.release()
        }
      },
    }
  }
  if (opts.dir) mkdirSync(opts.dir, { recursive: true })
  const lite = await PGlite.create({ dataDir: opts.dir, parsers: { [DATE]: (v) => v, [types.INT8]: (v) => v } })
  return {
    query: (sql, params) => lite.query(sql, params as any[]) as any,
    exec: (sql) => lite.exec(sql),
    close: () => lite.close(),
    dialect: new PGliteDialect({ pglite: lite as any }),
    tx: (fn) => lite.transaction((t) => fn(t as any)) as any,
  }
}

export async function migrate(db: Db) {
  await db.exec(readFileSync(new URL('../../db/schema.sql', import.meta.url), 'utf8'))
}

// One connection per process, kept across dev-server module reloads.
const g = globalThis as { __db?: Promise<Db> }
export function getDb(): Promise<Db> {
  if (!g.__db) {
    const url = process.env.DATABASE_URL
    if (!url && process.env.NODE_ENV === 'production' && !process.env.ALLOW_EMBEDDED_DB)
      throw new Error('DATABASE_URL is required in production')
    g.__db = openDb(url ? { url } : { dir: process.env.PGLITE_DIR ?? '.data/pg' })
  }
  return g.__db
}

export async function one<T = Row>(q: Queryable, sql: string, params?: unknown[]): Promise<T | undefined> {
  return (await q.query<T>(sql, params)).rows[0]
}
