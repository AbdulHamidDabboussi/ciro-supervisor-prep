import { redirect } from 'react-router'
import type { Route } from './+types/sign-out'
import { getAuth } from '../server/auth.ts'
export async function action({ request }: Route.ActionArgs) {
  const res = await (await getAuth()).api.signOut({ headers: request.headers, asResponse: true })
  const headers = new Headers()
  for (const c of res.headers.getSetCookie()) headers.append('set-cookie', c)
  return redirect('/', { headers })
}
export const loader = () => redirect('/')
