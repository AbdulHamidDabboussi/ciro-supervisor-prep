import type { Route } from './+types/stripe-webhook'
import { handleWebhook } from '../server/billing.ts'
import { getDb } from '../server/db.ts'
export const action = async ({ request }: Route.ActionArgs) =>
  new Response(null, { status: await handleWebhook(await getDb(), await request.text(), request.headers.get('stripe-signature')) })
