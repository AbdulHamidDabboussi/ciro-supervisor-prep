import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { shortfall } from '../lib/form.ts'
import { flagsFor, longestScore, MAX_LONGEST_SCORE, type Shape } from '../lib/quality.ts'
import type { Db } from './db.ts'

export const FREE_PER_SECTION = 5

export interface SourceItem extends Shape {
  id: string
  element: number
  outcome: string
  taxonomy: string
  difficulty?: string
  type: string
  item_set_id?: string | null
  scenario?: string | null
  stem: string
  rule_refs?: string[]
  source_quote?: string
  status: string
}

const hash = (q: SourceItem) =>
  createHash('sha256')
    .update(JSON.stringify([q.stem, q.scenario ?? null, q.options, q.answer, q.rationale, q.rule_refs ?? [], q.source_quote ?? null]))
    .digest('hex')

// "…quote…" — research/sources/ciro/file.txt IDPC 2551(1)(i), ~L3629
// The file path and line number are our provenance, not something a learner can open.
export const cleanQuote = (s?: string) => (s ? s.split(' — ')[0].replace(/^"|"$/g, '').trim() || null : null)

/** Loads one exam from the repo's data folders. Re-running only adds versions for changed items. */
export async function importExam(db: Db, repo: string, entry: any, position: number) {
  const read = (rel: string) => JSON.parse(readFileSync(join(repo, entry.root, rel), 'utf8'))
  const syllabus = read(entry.files.syllabus)
  const meta = read(entry.files.exam_meta)
  const items: SourceItem[] = read(entry.files.bank).questions.filter((q: SourceItem) => q.status === 'reviewed')
  // The gate: sold only if the questions left after flagging cannot be guessed from their
  // shape, and are enough to fill a paper.
  const usable = items.filter((q) => !flagsFor(q).includes('length-cue'))
  const thin = shortfall(usable.map((q) => ({ id: q.id, section: q.element, set_key: null })), syllabus.elements.map((e: any) => ({ n: e.id, weight: e.questions })))
  const state = longestScore(usable) > MAX_LONGEST_SCORE || thin.length ? 'repair' : 'live'
  const examId = entry.id

  let added = 0
  await db.tx(async (t) => {
    await t.query(
      `insert into exam (id, name, short, body, state, questions, minutes, set_questions, facts, position)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       on conflict (id) do update set name=excluded.name, short=excluded.short, body=excluded.body, state=excluded.state,
         questions=excluded.questions, minutes=excluded.minutes, set_questions=excluded.set_questions, facts=excluded.facts, position=excluded.position`,
      [examId, entry.name, entry.short, 'CIRO', state, meta.format.questions_total, meta.format.duration_minutes,
        meta.format.questions_item_set ?? 0,
        JSON.stringify({ fee: meta.fees_cad.first_attempt, retake: meta.fees_cad.retake, attempts: meta.attempts.max_per_enrolment_period, official: meta.official_resources.exam_page }),
        position],
    )
    for (const e of syllabus.elements) {
      await t.query(
        `insert into section values ($1,$2,$3,$4,$5) on conflict (exam_id,n) do update set title=excluded.title, weight=excluded.weight, summary=excluded.summary`,
        [examId, e.id, e.title, e.questions, e.summary],
      )
      for (const o of e.outcomes)
        await t.query(
          `insert into outcome values ($1,$2,$3,$4,$5) on conflict (exam_id,id) do update set statement=excluded.statement, level=excluded.level`,
          [examId, o.id, e.id, o.statement, o.taxonomy],
        )
      const guide = entry.files.study_guide && join(repo, entry.root, entry.files.study_guide, `E${e.id}.md`)
      if (guide && existsSync(guide))
        await t.query(`insert into guide values ($1,$2,$3) on conflict (exam_id,section) do update set markdown=excluded.markdown`, [
          examId, e.id, readFileSync(guide, 'utf8'),
        ])
    }

    const known = new Map(
      (await t.query(`select i.id, v.hash from item i join item_version v on v.id=i.current_version where i.exam_id=$1`, [examId])).rows.map((r) => [r.id, r.hash]),
    )
    for (const q of items) {
      const h = hash(q)
      if (known.get(q.id) === h) continue
      const flags = flagsFor(q)
      await t.query(`insert into item (id, exam_id) values ($1,$2) on conflict do nothing`, [q.id, examId])
      const v = await t.query(
        `insert into item_version (item_id,hash,section,outcome,level,difficulty,set_key,scenario,stem,options,answer,rationale,refs,source_quote,flags,held)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         on conflict (item_id,hash) do update set flags=excluded.flags, held=excluded.held returning id`,
        [q.id, h, q.element, q.outcome, q.taxonomy, q.difficulty ?? 'medium', q.item_set_id ?? null, q.scenario ?? null, q.stem,
          JSON.stringify(q.options), q.answer, q.rationale, JSON.stringify(q.rule_refs ?? []), cleanQuote(q.source_quote), flags,
          flags.includes('length-cue')],
      )
      await t.query(`update item set current_version=$2 where id=$1`, [q.id, v.rows[0].id])
      added++
    }
    // Withdrawn from the bank: stop serving it. Its versions stay, for old papers and answers.
    await t.query(`update item set current_version=null where exam_id=$1 and not (id = any($2))`, [examId, items.map((q) => q.id)])
    // The free sample: the same few questions in every section, so it spans the whole exam.
    await t.query(
      `update item set free = id in (
         select id from (select i.id, row_number() over (partition by v.section order by md5(i.id)) r
           from item i join item_version v on v.id=i.current_version where i.exam_id=$1 and not v.held and v.set_key is null) x where r <= $2)
       where exam_id=$1`,
      [examId, FREE_PER_SECTION],
    )
  })
  return { exam: examId, items: items.length, added, usable: usable.length, longestScore: longestScore(items), usableScore: longestScore(usable), state }
}
