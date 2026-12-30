import { marked } from 'marked'
import { Link, NavLink } from 'react-router'
import type { Route } from './+types/guide'
import { title } from '../lib/site.ts'
import { one } from '../server/db.ts'
import { learner } from '../server/load.ts'
import { getSections } from '../server/practice.ts'

export const meta: Route.MetaFunction = () => [{ title: title('Study guide') }]
export async function loader({ request, params }: Route.LoaderArgs) {
  const { db, exam, access } = await learner(request, params.exam)
  const n = Number(params.section ?? 1)
  const sections = await getSections(db, exam.id)
  if (!sections.some((s) => s.n === n)) throw new Response('Not found', { status: 404 })
  const open = access.full || n === 1
  const g = open ? await one<{ markdown: string }>(db, `select markdown from guide where exam_id=$1 and section=$2`, [exam.id, n]) : null
  if (open && !g) throw new Response('Not found', { status: 404 })
  // Our own Markdown from the repository, never user input, so it is not sanitised here.
  const html = g ? (await marked.parse(g.markdown)).replaceAll('<table>', '<div class="scroll"><table>').replaceAll('</table>', '</table></div>') : null
  return { exam, sections, n, html }
}
export default function Guide({ loaderData: { exam, sections, n, html } }: Route.ComponentProps) {
  return (
    <div className="grid gap-10 grid-cols-1 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <nav aria-label="Chapters">
        <ol className="grid gap-1">
          {sections.map((s) => (
            <li key={s.n}><NavLink to={`/app/${exam.id}/guide/${s.n}`} aria-current={s.n === n ? 'page' : undefined} className={`block rounded-md px-3 py-2 ${s.n === n ? 'bg-marker font-bold text-on-marker' : 'hover:bg-sheet'}`}>{s.n}. {s.title}</NavLink></li>
          ))}
        </ol>
      </nav>
      {html ? (
        <div>
          <div className="guide" dangerouslySetInnerHTML={{ __html: html }} />
          <Link className="btn mt-10" to={`/app/${exam.id}/practice?section=${n}`}>Practise this element</Link>
        </div>
      ) : (
        <div className="max-w-[52ch]">
          <h1 className="text-3xl">This chapter comes with the pass</h1>
          <p className="mt-3">Chapter 1 is free, so you can judge the writing first.</p>
          <Link to="/pricing" className="btn mt-6">See the pass</Link>
        </div>
      )}
    </div>
  )
}
