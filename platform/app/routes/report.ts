import type { Route } from './+types/report'
import { requireUser } from '../server/auth.ts'
import { getDb } from '../server/db.ts'
import { reportItem } from '../server/practice.ts'
const REASONS = ['wrong-key', 'two-answers', 'outdated', 'unclear', 'other']
export async function action({ request }: Route.ActionArgs) {
  const user = await requireUser(request)
  const f = await request.formData()
  const reason = String(f.get('reason'))
  const version = String(f.get('version'))
  if (!REASONS.includes(reason) || !/^\d{1,18}$/.test(version)) return { ok: false }
  return { ok: await reportItem(await getDb(), user.id, version, reason, String(f.get('note') ?? '')) }
}
