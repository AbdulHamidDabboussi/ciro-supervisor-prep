import { NavLink, Outlet } from 'react-router'
import type { Route } from './+types/exam-layout'
import { learner } from '../server/load.ts'

export async function loader({ request, params }: Route.LoaderArgs) {
  const { exam, db } = await learner(request, params.exam)
  const guide = (await db.query(`select 1 from guide where exam_id=$1 limit 1`, [exam.id])).rows.length > 0
  return { exam, guide }
}
export default function ExamLayout({ loaderData: { exam, guide } }: Route.ComponentProps) {
  const tabs = [['', 'Overview'], ['practice', 'Practice'], ['mock', 'Mock paper'], ...(guide ? [['guide', 'Study guide']] : [])]
  return (
    <>
      <nav aria-label={exam.name} className="mb-9 border-b border-line">
        <p className="font-bold text-muted">{exam.name}</p>
        <div className="mt-1 flex flex-wrap gap-x-5">
          {tabs.map(([to, label]) => (
            <NavLink key={to} to={`/app/${exam.id}${to && '/'}${to}`} end={!to} className={({ isActive }) => `border-b-4 py-2 font-bold ${isActive ? 'border-marker' : 'border-transparent hover:border-line'}`}>{label}</NavLink>
          ))}
        </div>
      </nav>
      <Outlet />
    </>
  )
}
