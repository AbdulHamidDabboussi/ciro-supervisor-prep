import { Link } from 'react-router'
import type { Route } from './+types/home'
import { Blueprint, plain } from '../components/blueprint.tsx'
import { title } from '../lib/site.ts'
import { getDb } from '../server/db.ts'
import { getSections } from '../server/practice.ts'

export const meta: Route.MetaFunction = () => [
  { title: title() },
  { name: 'description', content: 'Practice questions for the CIRO Retail Securities and Supervisor exams. Every answer is explained, with the rule it comes from.' },
]
export async function loader() {
  const db = await getDb()
  const exams = (await db.query<{ id: string; name: string; state: string; questions: number; minutes: number; n: number }>(
    `select e.id,e.name,e.state,e.questions,e.minutes,(select count(*)::int from item i join item_version v on v.id=i.current_version where i.exam_id=e.id and (e.state='repair' or not v.held)) n
     from exam e order by position`)).rows
  return { exams: await Promise.all(exams.map(async (e) => ({ ...e, sections: await getSections(db, e.id) }))) }
}

export default function Home({ loaderData: { exams } }: Route.ComponentProps) {
  return (
    <>
      <h1 className="max-w-[17ch] text-4xl sm:text-6xl">Practise the exam. See the rule behind each answer.</h1>
      <p className="mt-5 max-w-[56ch] text-lg text-muted">
        Questions written to the published CIRO syllabus, marked straight away and explained in plain English. Rule-based answers quote the rule.
      </p>
      <div className="mt-12 grid gap-6">
        {exams.map((e) => (
          <article key={e.id} className="sheet p-5 sm:p-8">
            <h2 className="text-2xl sm:text-3xl"><Link to={`/exams/${e.id}`} className="hover:underline">{e.name}</Link></h2>
            <p className="mt-2 text-muted">
              The real paper: {e.questions} questions in {e.minutes / 60} hours. Each bar below is one question, grouped by syllabus element.
            </p>
            <Blueprint className="mt-6" groups={plain(e.sections)} label={e.sections.map((s) => `Element ${s.n}, ${s.title}: ${s.weight} questions`).join('. ')} />
            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
              {e.state === 'live' ? (
                <Link to={`/exams/${e.id}/sample`} className="btn">Try a question</Link>
              ) : (
                <Link to={`/exams/${e.id}`} className="btn-quiet">See what is being fixed</Link>
              )}
              <span>{e.state === 'live' ? `${e.n.toLocaleString('en-CA')} practice questions` : 'Free while we rewrite the answer choices'}</span>
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
