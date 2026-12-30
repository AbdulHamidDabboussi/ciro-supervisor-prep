import { Link } from 'react-router'
import type { Route } from './+types/app'
import { title } from '../lib/site.ts'
import { requireUser } from '../server/auth.ts'
import { getDb } from '../server/db.ts'

export const meta: Route.MetaFunction = () => [{ title: title('My exams') }]
export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireUser(request)
  const exams = (await (await getDb()).query<{ id: string; name: string; n: number; due: number }>(
    `select e.id, e.name, (select count(distinct a.item_id)::int from attempt a join item i on i.id=a.item_id where a.user_id=$1 and i.exam_id=e.id) n,
       (select count(*)::int from review r join item i on i.id=r.item_id where r.user_id=$1 and i.exam_id=e.id and r.due_at<=now()) due
     from exam e order by position`, [user.id])).rows
  return { exams }
}
export default function MyExams({ loaderData: { exams } }: Route.ComponentProps) {
  return (
    <>
      <h1 className="text-4xl">Which exam are you writing?</h1>
      <ul className="mt-8 grid max-w-2xl gap-3">
        {exams.map((e) => (
          <li key={e.id}>
            <Link to={`/app/${e.id}`} className="sheet block p-5 hover:border-ink">
              <span className="text-xl font-bold">{e.name}</span>
              <span className="mt-1 block text-muted">{e.n ? `${e.n} questions answered${e.due ? `, ${e.due} to review` : ''}` : 'Not started'}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
