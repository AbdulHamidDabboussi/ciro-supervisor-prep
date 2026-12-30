import { Form, redirect } from 'react-router'
import type { Route } from './+types/test-checkout'
import { dollars, productById } from '../lib/products.ts'
import { requireUser } from '../server/auth.ts'
import { fulfil, testCheckout } from '../server/billing.ts'
import { getDb, one } from '../server/db.ts'

async function load(request: Request, order: string) {
  if (!testCheckout()) throw new Response('Not found', { status: 404 })
  const user = await requireUser(request)
  const o = await one<{ id: string; product_id: string; amount_cents: number }>(await getDb(), `select id,product_id,amount_cents from orders where id::text=$1 and user_id=$2 and state='pending'`, [order, user.id])
  if (!o) throw new Response('Not found', { status: 404 })
  return o
}
export async function loader({ request, params }: Route.LoaderArgs) {
  const o = await load(request, params.order)
  return { name: productById(o.product_id)!.name, price: dollars(o.amount_cents) }
}
export async function action({ request, params }: Route.ActionArgs) {
  const o = await load(request, params.order)
  await fulfil(await getDb(), o.id, 'test')
  return redirect(`/app/${productById(o.product_id)!.exams[0]}`)
}
export default function TestCheckout({ loaderData }: Route.ComponentProps) {
  return (
    <div className="max-w-md">
      <h1 className="text-3xl">Test checkout</h1>
      <p className="mt-4">{loaderData.name}, {loaderData.price}. No card is charged. With Stripe keys set, Stripe’s own checkout page opens here instead.</p>
      <Form method="post" className="mt-6"><button className="btn">Pretend to pay</button></Form>
    </div>
  )
}
