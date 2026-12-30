import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getDb, migrate } from '../app/server/db.ts'
import { importExam } from '../app/server/content.ts'

const repo = join(import.meta.dirname, '../..')
const db = await getDb()
await migrate(db)
const registry = JSON.parse(readFileSync(join(repo, 'exams.json'), 'utf8'))
// The stronger bank first.
const order = ['retail-securities', 'supervisor']
for (const [i, id] of order.entries()) {
  const r = await importExam(db, repo, registry.exams.find((e: any) => e.id === id), i)
  console.log(`${r.exam}: ${r.items} questions (${r.added} new versions), pick-the-longest scores ${Math.round(r.longestScore * 100)}%. ${r.usable} usable, ${Math.round(r.usableScore * 100)}% -> ${r.state}`)
}
await db.close()
