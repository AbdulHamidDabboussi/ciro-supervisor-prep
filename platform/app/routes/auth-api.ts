import type { Route } from './+types/auth-api'
import { getAuth } from '../server/auth.ts'
// Only the links we email arrive here. Everything else goes through our own forms, which
// apply the per-account limits, so there is deliberately no POST.
export const loader = async ({ request }: Route.LoaderArgs) => (await getAuth()).handler(request)
