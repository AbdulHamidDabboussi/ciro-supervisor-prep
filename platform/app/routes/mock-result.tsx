import { Link, redirect } from 'react-router'
import type { Route } from './+types/mock-result'
import { Blueprint } from '../components/blueprint.tsx'
import { MarkedAnswer, Prompt } from '../components/question.tsx'
import { title } from '../lib/site.ts'
import { learner } from '../server/load.ts'
import { getMock, mockResult } from '../server/mock.ts'
import { getSections } from '../server/practice.ts'

export const meta: Route.MetaFunction = () => [{ title: title('Mock paper result') }]
export async function loader({ request, params }: Route.LoaderArgs) {
  const { db, exam, user } = await learner(request, params.exam)
  const m = await getMock(db, user.id, params.id)
  if (!m || m.exam_id !== exam.id) throw new Response('Not found', { status: 404 })
  if (!m.submitted_at) throw redirect(`/app/${exam.id}/mock/${m.id}`)
  const minutes = Math.round((new Date(m.submitted_at).getTime() - new Date(m.started_at).getTime()) / 60000)
  return { m, minutes, rows: await mockResult(db, m.id), sections: await getSections(db, exam.id) }
}
export default function MockResult({ loaderData: { m, minutes, rows, sections } }: Route.ComponentProps) {
  const groups = sections.map((s) => ({ n: s.n, title: s.title, cells: rows.filter((r) => r.section === s.n).map((r) => ({ tone: r.correct ? ('right' as const) : r.chosen ? ('wrong' as const) : ('empty' as const) })) }))
  const missed = rows.filter((r) => !r.correct)
  return (
    <>
      <h1 className="text-4xl sm:text-5xl">{m.correct} of {m.total}, or {Math.round((100 * m.correct!) / m.total)}%</h1>
      <p className="mt-3 max-w-[60ch] text-muted">Handed in after {minutes} minutes. CIRO does not publish a pass mark, so there is no pass or fail here.</p>
      <Blueprint className="mt-8" groups={groups} label="Each question on the paper, right, wrong or blank, by element" />
      <table className="mt-6 w-full max-w-2xl text-left">
        <tbody>
          {groups.map((g) => (
            <tr key={g.n} className="border-t border-line"><td className="py-2">{g.n}. {g.title}</td><td className="text-end tabular-nums">{g.cells.filter((c) => c.tone === 'right').length} / {g.cells.length}</td></tr>
          ))}
        </tbody>
      </table>
      <h2 className="mt-12 text-2xl">{missed.length ? `The ${missed.length} to learn from` : 'Nothing missed'}</h2>
      <div className="mt-5 grid gap-2">
        {missed.map((q) => (
          <details key={q.pos} className="sheet p-4">
            <summary className="font-bold">{q.pos}. {q.stem}{!q.chosen && <span className="font-normal text-muted"> (left blank)</span>}</summary>
            <div className="mt-4">{q.scenario && <Prompt q={q} />}<MarkedAnswer q={q} canReport={!!q.chosen} /></div>
          </details>
        ))}
      </div>
      <Link className="btn mt-8" to={`/app/${m.exam_id}/practice?focus=missed`}>Practise what you missed</Link>
    </>
  )
}
