import { Form } from 'react-router'
import type { Route } from './+types/admin'
import { type Shape, longestScore, MAX_LONGEST_SCORE } from '../lib/quality.ts'
import { getUser, isAdmin } from '../server/auth.ts'
import { getDb } from '../server/db.ts'

async function guard(request: Request) {
  if (!isAdmin(await getUser(request))) throw new Response('Not found', { status: 404 })
  return getDb()
}
const MIN_N = 30
export async function loader({ request }: Route.LoaderArgs) {
  const db = await guard(request)
  const exams = (await db.query<{ id: string; name: string; state: string }>(`select id,name,state from exam order by position`)).rows
  const banks = await Promise.all(exams.map(async (e) => {
    const vs = (await db.query<Shape & { held: boolean }>(`select v.options,v.answer,v.rationale,(v.held or v.pulled) held from item i join item_version v on v.id=i.current_version where i.exam_id=$1`, [e.id])).rows
    const live = vs.filter((v) => !v.held)
    return { ...e, total: vs.length, live: live.length, all: longestScore(vs), usable: longestScore(live) }
  }))
  const reports = (await db.query<{ id: string; item_id: string; reason: string; note: string; stem: string; answer: string; options: Record<string, string>; refs: string[] }>(
    `select r.id::text id,r.item_id,r.reason,r.note,v.stem,v.answer,v.options,v.refs from report r join item_version v on v.id=r.version_id where r.state='open' order by r.id limit 50`)).rows
  // Behaving oddly: almost nobody gets it, or people who know the exam do worse on it.
  const odd = (await db.query<{ item_id: string; n: number; p: number; d: number | null; stem: string }>(
    `with u as (select user_id, avg(correct::int) skill from attempt where first_seen and mode<>'import' group by 1 having count(*)>=20)
     select a.item_id, count(*)::int n, avg(a.correct::int)::float p, corr(a.correct::int, u.skill)::float d, max(v.stem) stem
     from attempt a join u using(user_id) join item i on i.id=a.item_id join item_version v on v.id=i.current_version
     where a.first_seen and a.mode<>'import' and a.version_id=i.current_version group by 1 having count(*)>=$1 and (avg(a.correct::int)<0.25 or corr(a.correct::int,u.skill)<0.05) order by d nulls first limit 25`, [MIN_N])).rows
  return { banks, reports, odd }
}
export async function action({ request }: Route.ActionArgs) {
  const db = await guard(request)
  const f = await request.formData()
  const upheld = f.get('verdict') === 'upheld'
  await db.tx(async (t) => {
    const r = await t.query<{ version_id: string }>(`update report set state=$2, resolved_at=now() where id=$1 and state='open' returning version_id`, [String(f.get('id')), upheld ? 'upheld' : 'dismissed'])
    // Pulled straight away. The fix goes through the content pipeline and comes back as a new version.
    if (upheld && r.rows[0]) await t.query(`update item_version set pulled=true, flags=array_append(flags,'reported') where id=$1`, [r.rows[0].version_id])
  })
  return null
}
const pct = (x: number) => `${Math.round(x * 100)}%`
export default function Admin({ loaderData: { banks, reports, odd } }: Route.ComponentProps) {
  return (
    <div className="grid gap-12">
      <section>
        <h1 className="text-4xl">Question quality</h1>
        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-sm text-muted"><tr>{['Bank', 'State', 'Questions', 'Usable', 'Pick-the-longest score', 'Same, usable only'].map((h) => <th key={h} className="py-2 pr-4 font-normal">{h}</th>)}</tr></thead>
            <tbody>{banks.map((b) => (
              <tr key={b.id} className="border-t border-line"><td className="py-3 pr-4 font-bold">{b.name}</td><td className="pr-4">{b.state}</td><td className="tabular-nums">{b.total}</td><td className="tabular-nums">{b.live}</td>
                <td className={`tabular-nums ${b.all > MAX_LONGEST_SCORE ? 'font-bold text-wrong' : ''}`}>{pct(b.all)}</td><td className={`tabular-nums ${b.usable > MAX_LONGEST_SCORE ? 'font-bold text-wrong' : ''}`}>{pct(b.usable)}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted">Guessing scores 25%. The limit is {pct(MAX_LONGEST_SCORE)}.</p>
      </section>
      <section>
        <h2 className="text-2xl">Open reports ({reports.length})</h2>
        <div className="mt-4 grid gap-4">
          {reports.map((r) => (
            <article key={r.id} className="sheet p-5">
              <p className="font-mono text-sm">{r.item_id}, {r.reason}</p>
              {r.note && <blockquote className="mt-2 border-l-4 border-marker pl-4">{r.note}</blockquote>}
              <p className="mt-3 font-bold">{r.stem}</p>
              <ul className="mt-2">{Object.entries(r.options).map(([k, v]) => <li key={k} className={k === r.answer ? 'font-bold text-good' : 'text-muted'}>{k}. {v}</li>)}</ul>
              <p className="mt-2 font-mono text-sm text-muted">{r.refs.join(', ')}</p>
              <Form method="post" className="mt-4 flex gap-3"><input type="hidden" name="id" value={r.id} />
                <button name="verdict" value="upheld" className="btn">Uphold and pull it</button><button name="verdict" value="dismissed" className="btn-quiet">Dismiss</button></Form>
            </article>
          ))}
          {!reports.length && <p>Nothing waiting.</p>}
        </div>
      </section>
      <section>
        <h2 className="text-2xl">Questions behaving oddly</h2>
        <p className="mt-2 max-w-[62ch] text-muted">Answered by at least {MIN_N} people, and either almost nobody gets it or stronger candidates do no better on it than weaker ones. Usually a wrong key or two right answers.</p>
        {odd.length ? <ul className="mt-3">{odd.map((o) => <li key={o.item_id} className="border-t border-line py-2"><span className="font-mono text-sm">{o.item_id}</span> {o.stem} <span className="text-muted">({pct(o.p)} correct, n={o.n})</span></li>)}</ul> : <p className="mt-3">Not enough answers yet to tell.</p>}
      </section>
    </div>
  )
}
