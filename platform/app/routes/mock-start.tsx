import { Form, Link, redirect } from 'react-router'
import type { Route } from './+types/mock-start'
import { title } from '../lib/site.ts'
import { one } from '../server/db.ts'
import { learner } from '../server/load.ts'
import { canMock, startMock } from '../server/mock.ts'

export const meta: Route.MetaFunction = () => [{ title: title('Mock paper') }]
export async function loader({ request, params }: Route.LoaderArgs) {
  const { db, exam, user } = await learner(request, params.exam)
  const open = await one<{ id: string }>(db, `select id from mock where user_id=$1 and exam_id=$2 and submitted_at is null and ends_at > now()`, [user.id, exam.id])
  return { exam, open: open?.id ?? null, can: await canMock(db, user.id, exam) }
}
export async function action({ request, params }: Route.ActionArgs) {
  const { db, exam, user } = await learner(request, params.exam)
  const id = await startMock(db, user.id, exam)
  return redirect(id ? `/app/${exam.id}/mock/${id}` : `/app/${exam.id}/mock`)
}
export default function MockStart({ loaderData: { exam, open, can } }: Route.ComponentProps) {
  return (
    <div className="max-w-[60ch]">
      <h1 className="text-3xl sm:text-4xl">{exam.questions} questions, {exam.minutes / 60} hours, no pause</h1>
      <p className="mt-4">The mix of topics matches the published syllabus. The clock keeps running if you close the page, as it would on the day. Questions you have not seen come first.</p>
      {open ? (
        <Link className="btn mt-7" to={`/app/${exam.id}/mock/${open}`}>Go back to your paper</Link>
      ) : can.ok ? (
        <Form method="post" className="mt-7"><button className="btn">Start the clock</button></Form>
      ) : can.why === 'enough' ? (
        <p className="mt-6 border-l-4 border-marker pl-4">You have started three papers since yesterday. Go through what you missed first, then come back tomorrow.</p>
      ) : can.why === 'paywall' ? (
        <><p className="mt-4">Mock papers come with the pass.</p><Link className="btn mt-7" to="/pricing">See the pass</Link></>
      ) : (
        <p className="mt-6 border-l-4 border-marker pl-4">
          No mock paper yet. After setting aside questions that give themselves away, we are short in {can.missing.length === 1 ? 'element' : 'elements'} {can.missing.map((m) => m.n).join(', ')}. A paper built from weak questions would tell you nothing.
        </p>
      )}
    </div>
  )
}
