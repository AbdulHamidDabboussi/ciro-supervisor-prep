import type { Route } from './+types/export'
import { requireUser } from '../server/auth.ts'
import { getDb } from '../server/db.ts'
export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireUser(request)
  const db = await getDb()
  const get = async (sql: string) => (await db.query(sql, [user.id])).rows
  const body = {
    account: await get(`select email, "createdAt" from "user" where id=$1`),
    sessions: await get(`select "createdAt","expiresAt","ipAddress","userAgent" from "session" where "userId"=$1`),
    exam_dates: await get(`select exam_id,exam_date from target where user_id=$1`),
    answers: await get(`select item_id,chosen,correct,mode,at from attempt where user_id=$1 order by id`),
    reviews: await get(`select item_id,stage,due_at from review where user_id=$1`),
    mock_papers: await get(`select id,exam_id,started_at,submitted_at,correct,total from mock where user_id=$1`),
    reports: await get(`select item_id,reason,note,state,created_at from report where user_id=$1`),
    orders: await get(`select product_id,amount_cents,currency,state,created_at,paid_at from orders where user_id=$1`),
  }
  return new Response(JSON.stringify(body, null, 2), { headers: { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="my-data.json"', 'cache-control': 'no-store' } })
}
