import { getDb } from './db.ts'
import { requireUser } from './auth.ts'
import { access, getExam } from './practice.ts'

export async function loadExam(id: string) {
  const db = await getDb()
  const exam = await getExam(db, id)
  if (!exam) throw new Response('Not found', { status: 404 })
  return { db, exam }
}
/** What every signed-in exam page needs. */
export async function learner(request: Request, id: string) {
  const user = await requireUser(request)
  const { db, exam } = await loadExam(id)
  return { db, exam, user, access: await access(db, user.id, exam) }
}
