import { Link } from 'react-router'
import type { Route } from './+types/exam'
import { Blueprint, plain } from '../components/blueprint.tsx'
import { dollars, productFor } from '../lib/products.ts'
import { title } from '../lib/site.ts'
import { loadExam } from '../server/load.ts'
import { getSections } from '../server/practice.ts'

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: title(`${loaderData?.exam.name} practice questions`) },
  { name: 'description', content: `${loaderData?.exam.name}: format, syllabus weighting, fee and free practice questions.` },
]
export async function loader({ params }: Route.LoaderArgs) {
  const { db, exam } = await loadExam(params.exam)
  return { exam, sections: await getSections(db, exam.id) }
}
export default function Exam({ loaderData: { exam, sections } }: Route.ComponentProps) {
  const p = productFor(exam.id)
  return (
    <>
      <h1 className="text-4xl sm:text-5xl">{exam.name}</h1>
      {exam.state === 'repair' && (
        <div className="mt-6 max-w-[68ch] border-l-4 border-marker pl-4">
          <h2 className="text-lg">This question bank is being repaired</h2>
          <p className="mt-1">
            In too many of these questions the correct choice is also the longest one, so practice scores come out higher than they should.
            The rules and explanations are still useful. We are not selling it, and it gives no score estimate, until that is fixed.
          </p>
        </div>
      )}
      <dl className="mt-8 grid max-w-3xl grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
        {[
          ['Questions', exam.questions],
          ['Time', `${exam.minutes / 60} hours`],
          ['Fee', `$${exam.facts.fee} + tax`],
          ['Retake', `$${exam.facts.retake} + tax`],
        ].map(([k, v]) => (
          <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="text-xl font-bold">{v}</dd></div>
        ))}
      </dl>
      <p className="mt-4 max-w-[68ch] text-muted">
        CIRO does not publish a pass mark, so neither do we. <a className="link" href={exam.facts.official} rel="noopener">Check the current details with CIRO</a>.
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-4">
        {exam.state === 'live' && <Link to={`/exams/${exam.id}/sample`} className="btn">Try a question</Link>}
        <Link to={`/app/${exam.id}`} className={exam.state === 'live' ? 'btn-quiet' : 'btn'}>{exam.state === 'live' ? 'Start free' : 'Practise free'}</Link>
        {p && <span>45 free questions across the whole syllabus. Everything else is {dollars(p.cents)} for {p.days} days.</span>}
      </div>
      <h2 className="mt-14 text-2xl">What the paper covers</h2>
      <Blueprint className="mt-5" groups={plain(sections)} label={`${exam.questions} questions in ${sections.length} elements, listed below`} />
      <ol className="mt-6 max-w-4xl">
        {sections.map((s) => (
          <li key={s.n} className="grid grid-cols-[2.5rem_1fr] gap-x-2 border-t border-line py-4 sm:grid-cols-[2.5rem_1fr_8rem]">
            <span className="text-xl font-bold tabular-nums">{s.n}</span>
            <div>
              <h3 className="text-lg">{s.title}</h3>
              <p className="mt-1 max-w-[62ch] text-muted">{s.summary}</p>
            </div>
            <span className="col-start-2 tabular-nums sm:col-start-3 sm:text-end">{s.weight} questions</span>
          </li>
        ))}
      </ol>
    </>
  )
}
