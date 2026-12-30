import { Form, Link, redirect } from 'react-router'
import type { Route } from './+types/sample'
import { Choices, MarkedAnswer, Prompt } from '../components/question.tsx'
import { type Key, KEYS } from '../lib/quality.ts'
import { title } from '../lib/site.ts'
import { one } from '../server/db.ts'
import { loadExam } from '../server/load.ts'
import type { Marked } from '../server/practice.ts'

// Five questions with no account. Always the same five, so this never leaks the bank.
export const SAMPLE = 5
export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: title(`Sample ${loaderData?.exam.short} questions`) }]

export async function loader({ params, request }: Route.LoaderArgs) {
  const { db, exam } = await loadExam(params.exam)
  if (exam.state !== 'live') throw redirect(`/exams/${exam.id}`)
  const url = new URL(request.url)
  const n = Math.min(SAMPLE, Math.max(1, Math.trunc(Number(url.searchParams.get('n'))) || 1))
  const a = url.searchParams.get('a')
  const chosen = KEYS.includes(a as Key) ? (a as Key) : null
  const v = (await one<Marked>(db,
    `select v.item_id, v.id::text version_id, v.section, v.outcome, v.level, v.difficulty, v.set_key, v.scenario, v.stem, v.options, v.answer, v.rationale, v.refs, v.source_quote
     from (select distinct on (v.section) v.* from item i join item_version v on v.id=i.current_version
       where i.exam_id=$1 and i.free and v.source_quote is not null order by v.section, i.id) v order by v.section offset $2 limit 1`, [exam.id, n - 1]))!
  const { answer, rationale, refs, source_quote, ...asked } = v
  return { exam, n, asked, marked: chosen ? { ...v, chosen, correct: chosen === answer } : null }
}
export default function Sample({ loaderData: { exam, n, asked, marked } }: Route.ComponentProps) {
  return (
    <>
      <p className="mb-5 font-bold text-muted">{exam.name}, sample question {n} of {SAMPLE}</p>
      <Prompt q={asked} />
      {marked ? (
        <>
          <MarkedAnswer q={marked} canReport={false} />
          <div className="mt-8 flex flex-wrap items-center gap-4">
            {n < SAMPLE && <Link className="btn" to={`?n=${n + 1}`}>Next question</Link>}
            <Link className={n < SAMPLE ? 'btn-quiet' : 'btn'} to={`/sign-in?new=1&next=/app/${exam.id}`}>Create a free account</Link>
          </div>
        </>
      ) : (
        <Form method="get">
          <input type="hidden" name="n" value={n} />
          <Choices q={asked} name="a" />
          <button className="btn mt-6">Check answer</button>
        </Form>
      )}
    </>
  )
}
