import { getDb } from '../server/db.ts'
export async function loader() {
  await (await getDb()).query('select 1')
  return new Response('ok')
}
