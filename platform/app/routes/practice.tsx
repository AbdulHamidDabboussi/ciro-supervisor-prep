import { useEffect, useRef } from 'react'
import { Form, Link, redirect, useNavigation } from 'react-router'
import type { Route } from './+types/practice'
import { Choices, MarkedAnswer, Prompt } from '../components/question.tsx'
import { type Key, KEYS } from '../lib/quality.ts'
import { title } from '../lib/site.ts'
import { learner } from '../server/load.ts'
import { answerPractice, getAttempt, getSections, MISSED, nextQuestion } from '../server/practice.ts'

export const meta: Route.MetaFunction = () => [{ title: title('Practice') }]
const focusOf = (url: URL) => {
  if (url.searchParams.get('focus') === 'missed') return MISSED
  const n = Number(url.searchParams.get('section'))
  return Number.isInteger(n) && n > 0 && n < 100 ? n : null
}
export async function loader({ request, params }: Route.LoaderArgs) {
  const { db, exam, user } = await learner(request, params.exam)
  const url = new URL(request.url)
  const section = focusOf(url)
  const sections = (await getSections(db, exam.id)).map(({ n, title }) => ({ n, title }))
  const here = section === MISSED ? '?focus=missed' : section ? `?section=${section}` : ''
  const done = url.searchParams.get('a')
  const marked = done ? await getAttempt(db, user.id, done) : undefined
  if (marked) return { exam, section, sections, marked, next: null, here, stale: false }
  return { exam, section, sections, marked: null, next: await nextQuestion(db, user.id, exam, section), here, stale: url.searchParams.has('stale') }
}
export async function action({ request, params }: Route.ActionArgs) {
  const { db, exam, user } = await learner(request, params.exam)
  const f = await request.formData()
  const section = focusOf(new URL(request.url))
  const q = section === MISSED ? 'focus=missed' : section ? `section=${section}` : ''
  const chosen = String(f.get('chosen')) as Key
  const version = String(f.get('version'))
  if (!KEYS.includes(chosen) || !/^\d{1,18}$/.test(version)) return redirect(`/app/${exam.id}/practice?${q}`)
  const id = await answerPractice(db, user.id, exam.id, String(f.get('item')), version, chosen)
  return redirect(`/app/${exam.id}/practice?${[q, id ? `a=${id}` : 'stale=1'].filter(Boolean).join('&')}`)
}

export default function Practice({ loaderData: { exam, section: focus, sections, marked, next, here, stale } }: Route.ComponentProps) {
  const busy = useNavigation().state !== 'idle'
  const verdict = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (marked) verdict.current?.focus() }, [marked])
  const missedOnly = focus !== null && focus < 0
  const section = missedOnly ? null : focus
  const q = marked ?? next?.question
  const name = (n: number) => sections.find((s) => s.n === n)?.title
  return (
    <>
      <Form method="get" className="mb-7 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm font-bold">
          Practise from
          <select key={section} name="section" defaultValue={section ?? ''} className="field max-w-[80vw] font-normal" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
            <option value="">The whole exam, weighted to what you need</option>
            {sections.map((s) => <option key={s.n} value={s.n}>{s.n}. {s.title}</option>)}
          </select>
        </label>
        <noscript><button className="btn-quiet">Go</button></noscript>
      </Form>
      {missedOnly && <p className="mb-5">Only questions you missed. <Link className="link" to={`/app/${exam.id}/practice`}>Back to everything</Link></p>}
      {stale && <p role="status" className="mb-5 border-l-4 border-marker pl-4">That answer was not recorded, because the question had already been answered or changed in another tab. Here is the current one.</p>}
      {q ? (
        <article>
          <p ref={verdict} tabIndex={-1} className="mb-4 outline-none">
            {marked ? (
              <span className={`text-xl font-extrabold ${marked.correct ? 'text-good' : 'text-wrong'}`}>{marked.correct ? 'Correct' : 'Not this time'}</span>
            ) : (
              <span className="text-muted">{next!.why === 'review' && <b className="text-ink">Review. </b>}Element {q.section}, {name(q.section)}. Outcome {q.outcome}</span>
            )}
          </p>
          <Prompt q={q} />
          {marked ? (
            <>
              <MarkedAnswer q={marked} />
              <Link to={`/app/${exam.id}/practice${here}`} className="btn mt-8">Next question</Link>
            </>
          ) : (
            <Form method="post" action={here || undefined}>
              <input type="hidden" name="item" value={q.item_id} />
              <input type="hidden" name="version" value={q.version_id} />
              <Choices q={q} />
              <button className="btn mt-6" disabled={busy}>Check answer</button>
            </Form>
          )}
        </article>
      ) : (
        <div className="max-w-[56ch]">
          {next!.why === 'paywall' && (
            <>
              <h1 className="text-3xl">That is all the free questions{section ? ' in this element' : ''}</h1>
              <p className="mt-3">Ones you missed will come back here for review. A pass opens the rest of the bank.</p>
              <Link to="/pricing" className="btn mt-6">See the pass</Link>
            </>
          )}
          {next!.why === 'done' && (
            <>
              <h1 className="text-3xl">Nothing left to do here today</h1>
              <p className="mt-3">You have answered every question{section ? ' in this element' : ''}. Reviews will appear as they come due.</p>
              <Link to={`/app/${exam.id}`} className="btn mt-6">Back to overview</Link>
            </>
          )}
          {next!.why === 'nothing-missed' && (
            <>
              <h1 className="text-3xl">No misses left</h1>
              <p className="mt-3">You have since answered every one of them correctly.</p>
              <Link to={`/app/${exam.id}/practice`} className="btn mt-6">Practise new questions</Link>
            </>
          )}
          {next!.why === 'capped' && (
            <>
              <h1 className="text-3xl">That is enough new questions for one day</h1>
              <p className="mt-3">You have done 400 since yesterday. New ones open again tomorrow, and you will remember more after a night’s sleep.</p>
            </>
          )}
        </div>
      )}
    </>
  )
}
