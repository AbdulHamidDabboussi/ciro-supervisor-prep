import { assemble, shortfall } from '../lib/form.ts'
import type { Key } from '../lib/quality.ts'
import { type Db, one } from './db.ts'
import { access, type Asked, getSections, type Marked, record } from './practice.ts'

type Exam = { id: string; state: string; questions: number; minutes: number; set_questions: number }
const GRACE = `interval '5 seconds'` // an answer sent at 0:00 still counts

async function pool(db: Db, exam: string) {
  return (await db.query<{ id: string; version: string; section: number; set_key: string | null }>(
    `select i.id, v.id::text "version", v.section, v.set_key from item i join item_version v on v.id=i.current_version where i.exam_id=$1 and not v.held and not v.pulled`, [exam])).rows
}

export async function canMock(db: Db, user: string, exam: Exam) {
  if (!(await access(db, user, exam)).full) return { ok: false as const, why: 'paywall' as const, missing: [] }
  const today = await one<{ n: number }>(db, `select count(*)::int n from mock where user_id=$1 and started_at > now() - interval '1 day'`, [user])
  if (today!.n >= PAPERS_PER_DAY) return { ok: false as const, why: 'enough' as const, missing: [] }
  const missing = shortfall(await pool(db, exam.id), await getSections(db, exam.id))
  return missing.length ? { ok: false as const, why: 'thin' as const, missing } : { ok: true as const, missing }
}

export async function startMock(db: Db, user: string, exam: Exam): Promise<string | null> {
  const open = await one<{ id: string }>(db, `select id from mock where user_id=$1 and exam_id=$2 and submitted_at is null`, [user, exam.id])
  // An abandoned paper past its time is handed in here, then a new one starts.
  if (open && !(await getMock(db, user, open.id))!.submitted_at) return open.id
  if (!(await canMock(db, user, exam)).ok) return null
  const seen = new Set((await db.query<{ item_id: string }>(
    `select item_id from attempt where user_id=$1 union select v.item_id from mock m join mock_item mi on mi.mock_id=m.id join item_version v on v.id=mi.version_id where m.user_id=$1`, [user])).rows.map((r) => r.item_id))
  const form = assemble(await pool(db, exam.id), await getSections(db, exam.id), exam.set_questions, seen)
  return db.tx(async (t) => {
    const m = await one<{ id: string }>(t,
      `insert into mock (user_id,exam_id,ends_at,total) values ($1,$2, now() + make_interval(mins => $3), $4)
       on conflict (user_id,exam_id) where submitted_at is null do nothing returning id`, [user, exam.id, exam.minutes, form.length])
    if (!m) return (await one<{ id: string }>(t, `select id from mock where user_id=$1 and exam_id=$2 and submitted_at is null`, [user, exam.id]))!.id
    await t.query(`insert into mock_item (mock_id,pos,version_id) select $1, ord, v::bigint from unnest($2::text[]) with ordinality x(v, ord)`, [m.id, form.map((q) => q.version)])
    return m.id
  })
}

/** Each paper shows 120 answers, so this limit does the same job as the daily practice limit. */
export const PAPERS_PER_DAY = 3

const UUID = /^[0-9a-f-]{36}$/
export async function getMock(db: Db, user: string, id: string) {
  if (!UUID.test(id)) return undefined
  const m = await one<{ id: string; exam_id: string; started_at: Date; ends_at: Date; submitted_at: Date | null; correct: number | null; total: number; expired: boolean }>(
    db, `select *, now() > ends_at + ${GRACE} as expired from mock where id=$1 and user_id=$2`, [id, user])
  // Time is kept here, not in the browser: opening an expired paper hands it in.
  if (m && !m.submitted_at && m.expired) {
    await submitMock(db, user, id)
    return getMock(db, user, id)
  }
  return m
}

export async function mockSheet(db: Db, id: string) {
  return (await db.query<{ pos: number; section: number; chosen: Key | null; flagged: boolean }>(
    `select m.pos, v.section, m.chosen, m.flagged from mock_item m join item_version v on v.id=m.version_id where mock_id=$1 order by pos`, [id])).rows
}
export async function mockQuestion(db: Db, id: string, pos: number) {
  return one<Asked>(db,
    `select v.item_id, v.id::text version_id, v.section, v.outcome, v.level, v.difficulty, v.set_key, v.scenario, v.stem, v.options
     from mock_item m join item_version v on v.id=m.version_id where mock_id=$1 and pos=$2`, [id, pos])
}

export async function answerMock(db: Db, user: string, id: string, pos: number, chosen: Key | null, flagged: boolean) {
  const r = await db.query(
    `update mock_item mi set chosen=coalesce($4, chosen), flagged=$5 from mock m
     where m.id=mi.mock_id and m.id=$1 and m.user_id=$2 and mi.pos=$3 and m.submitted_at is null and now() <= m.ends_at + ${GRACE} returning mi.pos`,
    [id, user, pos, chosen, flagged])
  return r.rows.length === 1
}

export async function submitMock(db: Db, user: string, id: string) {
  await db.tx(async (t) => {
    // The first submit wins; a double click cannot record the paper twice.
    const m = await one<{ exam_id: string }>(t, `update mock set submitted_at=least(now(), ends_at) where id=$1 and user_id=$2 and submitted_at is null returning exam_id`, [id, user])
    if (!m) return
    const rows = (await t.query<{ version: string; item: string; chosen: Key | null; ok: boolean }>(
      `select v.id::text "version", v.item_id item, mi.chosen, coalesce(mi.chosen=v.answer,false) ok from mock_item mi join item_version v on v.id=mi.version_id where mock_id=$1 order by pos`, [id])).rows
    for (const r of rows) {
      if (r.chosen) await record(t, user, m.exam_id, r.item, r.version, r.chosen, r.ok, 'mock', id)
      // Left blank: not evidence of what they know, but worth coming back to.
      else await t.query(`insert into review values ($1,$2,0,now()) on conflict do nothing`, [user, r.item])
    }
    await t.query(`update mock set correct=$2 where id=$1`, [id, rows.filter((r) => r.ok).length])
  })
}

export async function mockResult(db: Db, id: string) {
  return (await db.query<Marked & { pos: number }>(
    `select m.pos, v.item_id, v.id::text version_id, v.section, v.outcome, v.level, v.difficulty, v.set_key, v.scenario, v.stem, v.options,
       v.answer, v.rationale, v.refs, v.source_quote, m.chosen, coalesce(m.chosen=v.answer,false) correct
     from mock_item m join item_version v on v.id=m.version_id where mock_id=$1 order by pos`, [id])).rows
}
