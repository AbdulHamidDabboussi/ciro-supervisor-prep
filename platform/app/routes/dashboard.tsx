import { Form, Link, useNavigation } from 'react-router'
import type { Route } from './+types/dashboard'
import { Blueprint, type Cell } from '../components/blueprint.tsx'
import { MIN_PER_SECTION, MIN_TOTAL } from '../lib/learning.ts'
import { title } from '../lib/site.ts'
import { learner } from '../server/load.ts'
import { dashboard, getSections, setExamDate, validDate } from '../server/practice.ts'

export const meta: Route.MetaFunction = () => [{ title: title('Overview') }]
export async function loader({ request, params }: Route.LoaderArgs) {
  const { db, exam, user, access } = await learner(request, params.exam)
  return { exam, access, sections: await getSections(db, exam.id), today: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', dateStyle: 'short' }).format(new Date()), ...(await dashboard(db, user.id, exam)) }
}
export async function action({ request, params }: Route.ActionArgs) {
  const { db, exam, user } = await learner(request, params.exam)
  const d = String((await request.formData()).get('date') ?? '')
  await setExamDate(db, user.id, exam.id, validDate(d) ? d : null)
  return null
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

export default function Dashboard({ loaderData: d }: Route.ComponentProps) {
  const { exam, sections, tallies } = d
  const days = d.examDate ? Math.round((Date.parse(d.examDate) - Date.parse(d.today)) / 864e5) : null
  const answered = tallies.reduce((s, t) => s + t.seen, 0)
  // Each section's cells fill in proportion to the share answered correctly.
  const groups = sections.map((s, i) => {
    const t = tallies[i]
    const right = t.seen ? Math.round((s.weight * t.correct) / t.seen) : 0
    const cells: Cell[] = Array.from({ length: s.weight }, (_, j) => ({ tone: !t.seen ? 'empty' : j < right ? 'right' : 'wrong' }))
    return { n: s.n, title: s.title, cells }
  })
  const r = d.readiness
  const weak = r?.ready ? sections.find((s) => s.n === r.weakest) : null
  const busy = useNavigation().state !== 'idle'
  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_18rem]">
      <div>
        {exam.state === 'repair' ? (
          <>
            <h1 className="max-w-[24ch] text-3xl sm:text-4xl">Good for learning the rules, not for measuring yourself</h1>
            <p className="mt-3 max-w-[60ch]">The correct choice is too easy to spot in this bank, so there is no score estimate and no mock paper yet. Read the explanations, and do not trust a high score.</p>
          </>
        ) : r?.ready ? (
          <>
            <h1 className="text-3xl sm:text-4xl">On a paper like this, expect {r.low}% to {r.high}%</h1>
            <p className="mt-3 max-w-[60ch]">
              From your first tries at {plural(r.answered, 'question')}, weighted like the real paper. It compares you with our questions, not with the pass mark, which CIRO does not publish.
            </p>
            {weak && <p className="mt-3">Most marks to gain: <Link className="link" to={`practice?section=${weak.n}`}>{weak.title}</Link></p>}
          </>
        ) : (
          <>
            <h1 className="text-3xl sm:text-4xl">{answered ? 'Keep going to see your score range' : 'Start with a few questions'}</h1>
            <p className="mt-3 max-w-[60ch]">
              You get a range after {MIN_TOTAL} questions, with at least {MIN_PER_SECTION} from every element. So far: {answered}.
              {!d.access.full && ' The free questions cover all nine elements but stop short of that.'}
            </p>
          </>
        )}
        <div className="mt-7 flex flex-wrap items-center gap-4">
          <Link to="practice" className="btn">{d.due ? 'Review and practise' : 'Practise'}</Link>
          {d.due > 0 && <span>{plural(d.due, 'question')} due for review</span>}
        </div>

        <h2 className="mt-12 text-xl">Your paper so far</h2>
        <Blueprint className="mt-4" groups={groups} label="Share of answers correct in each element, detailed in the table below" />
        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-sm text-muted"><tr><th className="py-2 font-normal">Element</th><th className="px-3 text-end font-normal">On the paper</th><th className="px-3 text-end font-normal">Answered</th><th className="text-end font-normal">Correct</th></tr></thead>
            <tbody>
              {sections.map((s, i) => (
                <tr key={s.n} className="border-t border-line">
                  <td className="py-2.5"><Link className="hover:underline" to={`practice?section=${s.n}`}>{s.n}. {s.title}</Link></td>
                  <td className="px-3 text-end tabular-nums">{s.weight}</td>
                  <td className="px-3 text-end tabular-nums">{tallies[i].seen}</td>
                  <td className="text-end tabular-nums">{tallies[i].seen ? `${Math.round((100 * tallies[i].correct) / tallies[i].seen)}%` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <aside className="grid content-start gap-6">
        <section className="sheet p-5">
          <h2 className="text-lg">{days !== null && days >= 0 ? (days === 0 ? 'Your exam is today' : `${plural(days, 'day')} to go`) : 'When is your exam?'}</h2>
          <Form method="post" className="mt-3 grid gap-3">
            <label className="grid gap-1 text-sm font-bold">Exam date<input className="field font-normal" type="date" name="date" defaultValue={d.examDate ?? ''} /></label>
            <button className="btn-quiet" disabled={busy}>Save date</button>
          </Form>
          <p className="mt-3 text-sm text-muted">Reviews are spaced so everything comes back before this day.</p>
        </section>
        {!d.access.full && (
          <section className="sheet p-5">
            <h2 className="text-lg">You are on the free questions</h2>
            <p className="mt-2 text-sm">A pass opens the full bank, the study guide and mock papers.</p>
            <Link to="/pricing" className="btn-quiet mt-4 w-full">See the pass</Link>
          </section>
        )}
        {d.access.until && <p className="text-sm text-muted">Your pass runs until {new Date(d.access.until).toLocaleDateString('en-CA', { dateStyle: 'long', timeZone: 'America/Toronto' })}.</p>}
        {d.mocks.length > 0 && (
          <section className="sheet p-5">
            <h2 className="text-lg">Mock papers</h2>
            <ul className="mt-2">
              {d.mocks.map((m) => (
                <li key={m.id} className="flex justify-between border-t border-line py-2 first:border-0">
                  <Link className="link" to={m.submitted_at ? `mock/${m.id}/result` : `mock/${m.id}`}>{new Date(m.started_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Toronto' })}</Link>
                  <span className="tabular-nums">{m.submitted_at ? `${m.correct} / ${m.total}` : 'In progress'}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  )
}
