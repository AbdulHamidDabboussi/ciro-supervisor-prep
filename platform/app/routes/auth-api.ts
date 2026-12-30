import type { Route } from './+types/auth-api'
import { getAuth } from '../server/auth.ts'
export const loader = async ({ request }: Route.LoaderArgs) => (await getAuth()).handler(request)
export const action = async ({ request }: Route.ActionArgs) => (await getAuth()).handler(request)
