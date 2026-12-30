import { type Key } from '../lib/quality.ts'
import { schedule, type SectionTally, readiness } from '../lib/learning.ts'
import { type Db, one, type Queryable } from './db.ts'

export interface Asked {
  item_id: string
  version_id: string
  section: number
  outcome: string
  level: string
  difficulty: string
  set_key: string | null
  scenario: string | null
  stem: string
  options: Record<Key, string>
}
/** What a learner may see only after answering. */
export interface Marked extends Asked {
  answer: Key
  rationale: string
  refs: string[]
  source_quote: string | null
  chosen: Key | null
  correct: boolean
}

const ASKED = `v.item_id, v.id::text version_id, v.section, v.outcome, v.level, v.difficulty, v.set_key, v.scenario, v.stem, v.options`
const MARKED = `${ASKED}, v.answer, v.rationale, v.refs, v.source_quote`

// Slows down copying of the bank through one account. Far above real study volume.
export const NEW_PER_DAY = 400
/** Practise only questions whose latest answer was wrong or blank. */
export const MISSED = -1

export async function getExam(q: Queryable, id: string) {
  return one<{ id: string; name: string; short: string; body: string; state: 'live' | 'repair'; questions: number; minutes: number; set_questions: number; facts: any }>(
    q, `select id,name,short,body,state,questions,minutes,set_questions,facts from exam where id=$1`, [id])
}
export async function getSections(q: Queryable, exam: string) {
  return (await q.query<{ n: number; title: string; weight: number; summary: string }>(
    `select n,title,weight,summary from section where exam_id=$1 order by n`, [exam])).rows
}

export async function hasPass(q: Queryable, user: string, exam: string) {
  return one<{ ends_at: Date }>(q,
    `select max(e.ends_at) ends_at from entitlement e join orders o on o.id=e.order_id
     where e.user_id=$1 and e.exam_id=$2 and o.state='paid' and e.ends_at > now() having max(e.ends_at) is not null`, [user, exam])
}
/** Full access: a pass, or an exam under repair (free while we fix it). */
export async function access(q: Queryable, user: string, exam: { id: string; state: string }) {
  const pass = await hasPass(q, user, exam.id)
  return { full: exam.state === 'repair' || !!pass, until: pass?.ends_at ?? null }
}

/** The question to show now: the one already open, else a due review, else something new. */
export async function nextQuestion(db: Db, user: string, exam: { id: string; state: string }, focus: number | null) {
  const section = focus === MISSED ? null : focus
  const { full } = await access(db, user, exam)
  // Under repair every question is shown; otherwise flagged ones stay out entirely.
  const usable = `i.exam_id=$2 and ($3 or i.free) and not v.pulled and (not v.held or $4)`
  const base = [user, exam.id, full, exam.state === 'repair']

  const open = await one<Asked>(db,
    `select ${ASKED} from served s join item i on i.id=s.item_id join item_version v on v.id=i.current_version
     where s.user_id=$1 and s.exam_id=$2 and ${usable} and s.focus is not distinct from $5::int`, [...base, focus])
  if (open) return { question: open, why: 'open' as const }

  const serve = async (question: Asked) =>
    db.query(
      `insert into served (user_id,exam_id,item_id,focus) values ($1,$2,$3,$4)
       on conflict (user_id,exam_id) do update set item_id=excluded.item_id, focus=excluded.focus, at=now()`, [user, exam.id, question.item_id, focus])

  if (focus === MISSED) {
    // Longest-ago miss first, so a question missed again goes to the back of the line.
    const q = await one<Asked>(db,
      `select ${ASKED} from review r join item i on i.id=r.item_id join item_version v on v.id=i.current_version
       left join lateral (select id, correct from attempt a where a.user_id=$1 and a.item_id=i.id order by id desc limit 1) l on true
       where r.user_id=$1 and ${usable} and coalesce(l.correct, false) = false order by l.id nulls first, i.id limit 1`, base)
    if (!q) return { question: null, why: 'nothing-missed' as const }
    await serve(q)
    return { question: q, why: 'missed' as const }
  }

  const due = await one<Asked>(db,
    `select ${ASKED} from review r join item i on i.id=r.item_id join item_version v on v.id=i.current_version
     where r.user_id=$1 and ${usable} and r.due_at <= now() and ($5::int is null or v.section=$5)
     order by r.due_at limit 1`, [...base, section])

  // Two new questions after each review keeps a backlog from taking over.
  const recent = await db.query<{ first_seen: boolean }>(
    `select a.first_seen from attempt a join item i on i.id=a.item_id where a.user_id=$1 and i.exam_id=$2 and a.mode='practice' order by a.id desc limit 2`, [user, exam.id])
  const today = await one<{ n: number }>(db, `select count(*)::int n from attempt where user_id=$1 and first_seen and mode='practice' and at > now() - interval '1 day'`, [user])
  const capped = today!.n >= NEW_PER_DAY
  const preferNew = recent.rows.length > 0 && recent.rows.some((r) => !r.first_seen)

  // New questions: favour sections that carry marks and that the learner gets wrong.
  // Members of a shared-scenario set follow each other in order.
  const fresh = capped ? undefined : await one<Asked>(db,
    `with last as (select v.set_key from attempt a join item_version v on v.id=a.version_id where a.user_id=$1 order by a.id desc limit 1),
     skill as (select v.section, (sum(a.correct::int)+2)::float/(count(*)+4) p, count(*) n
       from attempt a join item_version v on v.id=a.version_id join item i on i.id=a.item_id where a.user_id=$1 and i.exam_id=$2 and a.first_seen group by 1)
     select ${ASKED} from item i join item_version v on v.id=i.current_version join section s on s.exam_id=i.exam_id and s.n=v.section
       left join skill k on k.section=v.section
     where ${usable} and ($5::int is null or v.section=$5) and not exists (select 1 from attempt a where a.user_id=$1 and a.item_id=i.id)
     order by (v.set_key is not null and v.set_key = (select set_key from last)) desc,
       case when v.set_key is not null and v.set_key = (select set_key from last) then v.item_id end,
       -ln(random()) / (s.weight * (1.05 - coalesce(k.p, 0.5)) / (1 + coalesce(k.n,0)::float / (s.weight*4))
         / count(*) over (partition by v.section)) limit 1`, [...base, section])

  const pick = preferNew ? (fresh ?? due) : (due ?? fresh)
  if (!pick) return { question: null, why: capped ? ('capped' as const) : full ? ('done' as const) : ('paywall' as const) }
  // A set is entered at its first question.
  let question = pick
  if (pick === fresh && pick.set_key) {
    question = (await one<Asked>(db,
      `select ${ASKED} from item i join item_version v on v.id=i.current_version where ${usable} and v.set_key=$5
       and not exists (select 1 from attempt a where a.user_id=$1 and a.item_id=i.id) order by v.item_id limit 1`, [...base, pick.set_key])) ?? pick
  }
  await serve(question)
  return { question, why: pick === due ? ('review' as const) : ('new' as const) }
}

/** Grades the open question. Returns null if that question is not the open one (double submit, stale tab). */
export async function answerPractice(db: Db, user: string, exam: string, item: string, version: string, chosen: Key) {
  return db.tx(async (t) => {
    const open = await one(t, `delete from served where user_id=$1 and exam_id=$2 and item_id=$3 returning item_id`, [user, exam, item])
    if (!open) return null
    const v = await one<{ answer: Key }>(t, `select answer from item_version where id=$1 and item_id=$2`, [version, item])
    if (!v) return null
    return record(t, user, exam, item, version, chosen, v.answer === chosen, 'practice')
  })
}

// A marked paper shows the answers, so its questions are no longer first tries, even left blank.
const ON_EARLIER_PAPER = `select 1 from mock_item mi join mock m on m.id=mi.mock_id join item_version mv on mv.id=mi.version_id
  where m.user_id=$1 and mv.item_id=$3 and m.submitted_at is not null and m.id is distinct from $7::uuid`

export async function record(t: Queryable, user: string, exam: string, item: string, version: string, chosen: Key | null, correct: boolean, mode: 'practice' | 'mock', paper: string | null = null) {
  const a = await one<{ id: string }>(t,
    `insert into attempt (user_id,version_id,item_id,chosen,correct,mode,first_seen)
     values ($1,$2,$3,$4,$5,$6, not exists (select 1 from attempt where user_id=$1 and item_id=$3)
       and not exists (${ON_EARLIER_PAPER})) returning id::text`,
    [user, version, item, chosen, correct, mode, paper])
  const prev = await one<{ stage: number }>(t, `select stage from review where user_id=$1 and item_id=$2`, [user, item])
  const target = await one<{ exam_date: string | null }>(t, `select exam_date from target where user_id=$1 and exam_id=$2`, [user, exam])
  const s = schedule(prev?.stage ?? null, correct, new Date(), target?.exam_date ?? null)
  await t.query(
    `insert into review values ($1,$2,$3,$4) on conflict (user_id,item_id) do update set stage=excluded.stage, due_at=excluded.due_at`,
    [user, item, s.stage, s.due])
  return a!.id
}

export async function getAttempt(q: Queryable, user: string, id: string) {
  if (!/^\d{1,18}$/.test(id)) return undefined
  return one<Marked>(q, `select ${MARKED}, a.chosen, a.correct from attempt a join item_version v on v.id=a.version_id where a.id=$1 and a.user_id=$2 and a.mode<>'import'`, [id, user])
}

export async function tallies(q: Queryable, user: string, exam: string): Promise<SectionTally[]> {
  // First attempts on sound questions. The latest 40 per section, so early mistakes fade.
  return (await q.query<SectionTally>(
    `select s.n, s.weight, count(x.correct)::int seen, coalesce(sum(x.correct::int),0)::int correct from section s
     left join lateral (select a.correct from attempt a join item_version v on v.id=a.version_id join item i on i.id=a.item_id
       where a.user_id=$1 and i.exam_id=$2 and v.section=s.n and a.first_seen and not v.held order by a.id desc limit 40) x on true
     where s.exam_id=$2 group by s.n, s.weight order by s.n`, [user, exam])).rows
}

export async function dashboard(db: Db, user: string, exam: { id: string; state: string }) {
  const t = await tallies(db, user, exam.id)
  const due = await one<{ n: number }>(db,
    `select count(*)::int n from review r join item i on i.id=r.item_id where r.user_id=$1 and i.exam_id=$2 and r.due_at<=now()`, [user, exam.id])
  const target = await one<{ exam_date: string | null }>(db, `select exam_date from target where user_id=$1 and exam_id=$2`, [user, exam.id])
  const mocks = (await db.query<{ id: string; started_at: Date; submitted_at: Date | null; correct: number | null; total: number }>(
    `select id,started_at,submitted_at,correct,total from mock where user_id=$1 and exam_id=$2 order by started_at desc limit 10`, [user, exam.id])).rows
  return { tallies: t, readiness: exam.state === 'live' ? readiness(t) : null, due: due!.n, examDate: target?.exam_date ?? null, mocks }
}

export const REPORTS_PER_DAY = 20
export async function reportItem(db: Db, user: string, version: string, reason: string, note: string) {
  // Only something this person has actually been shown.
  const seen = await one<{ item_id: string }>(db, `select item_id from attempt where user_id=$1 and version_id=$2 limit 1`, [user, version])
  if (!seen) return false
  const sent = await one<{ n: number; same: boolean | null }>(db, `select count(*)::int n, bool_or(version_id=$2 and state='open') same from report where user_id=$1 and created_at > now() - interval '1 day'`, [user, version])
  if (sent!.same) return true // already in the queue
  if (sent!.n >= REPORTS_PER_DAY) return false
  await db.query(`insert into report (user_id,item_id,version_id,reason,note) values ($1,$2,$3,$4,$5)`, [user, seen.item_id, version, reason, note.replaceAll('\0', '').slice(0, 2000)])
  return true
}

/** Moves reviews forward when an exam date is set, so everything still comes back in time. */
export async function setExamDate(db: Db, user: string, exam: string, date: string | null) {
  await db.tx(async (t) => {
    await t.query(`insert into target values ($1,$2,$3) on conflict (user_id,exam_id) do update set exam_date=excluded.exam_date`, [user, exam, date])
    if (date)
      await t.query(
        `update review r set due_at=least(r.due_at, now() + ($3::date - now()) / 3) from item i where i.id=r.item_id and r.user_id=$1 and i.exam_id=$2 and $3::date > now()`, [user, exam, date])
  })
}
export const validDate = (d: string) => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d) && d > '2020' && d < '2100'

/** Brings over drill history exported from the current site's localStorage. */
export async function importProgress(db: Db, user: string, json: string) {
  let drill: Record<string, { seen?: number; lastCorrect?: boolean; lastChosen?: string }>
  try {
    const p = JSON.parse(json)
    drill = p?.state?.drill ?? p?.drill
  } catch {
    return { ok: false as const, error: 'That is not valid JSON. Copy the whole value, including the braces.' }
  }
  if (!drill || typeof drill !== 'object') return { ok: false as const, error: 'No practice history found in that text.' }
  const ids = Object.keys(drill).filter((k) => /^[\w-]{1,40}$/.test(k)).slice(0, 5000)
  const n = await db.tx(async (t) => {
    await t.query(`select 1 from "user" where id=$1 for update`, [user]) // one import at a time
    const rows = (await t.query<{ id: string; v: string }>(
      // Only questions this person may open anyway: the text is theirs to edit, so it proves nothing.
      `select i.id, i.current_version::text v from item i join item_version iv on iv.id=i.current_version join exam e on e.id=i.exam_id
       where i.id = any($1) and not iv.pulled and (not iv.held or e.state='repair')
         and (i.free or e.state='repair' or exists (select 1 from entitlement x join orders o on o.id=x.order_id where x.user_id=$2 and x.exam_id=e.id and o.state='paid' and x.ends_at > now()))
         and not exists (select 1 from attempt a where a.user_id=$2 and a.item_id=i.id)`, [ids, user])).rows
    for (const r of rows) {
      const d = drill[r.id]
      const ok = d.lastCorrect === true
      const chosen = /^[A-D]$/.test(String(d.lastChosen)) ? d.lastChosen : null
      // Only a single-attempt record tells us how the first attempt went.
      await t.query(`insert into attempt (user_id,version_id,item_id,chosen,correct,mode,first_seen) values ($1,$2,$3,$4,$5,'import',$6)`, [user, r.v, r.id, chosen, ok, d.seen === 1])
      const s = schedule(null, ok, new Date(), null)
      await t.query(`insert into review values ($1,$2,$3,$4) on conflict do nothing`, [user, r.id, s.stage, s.due])
    }
    return rows.length
  })
  return { ok: true as const, imported: n }
}
