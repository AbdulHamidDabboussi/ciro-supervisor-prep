import Stripe from 'stripe'
import { productById, type Product } from '../lib/products.ts'
import { type Db, one } from './db.ts'

export const testCheckout = () => !process.env.STRIPE_SECRET_KEY && (process.env.NODE_ENV !== 'production' || process.env.ALLOW_TEST_CHECKOUT === '1')
export const chargesTax = () => process.env.CHARGE_TAX === '1'
const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY ?? 'sk_test_unused')

export async function createOrder(db: Db, user: string, p: Product) {
  return (await one<{ id: string }>(db, `insert into orders (user_id,product_id,amount_cents) values ($1,$2,$3) returning id`, [user, p.id, p.cents]))!.id
}

export async function checkoutUrl(db: Db, user: { id: string; email: string }, p: Product, origin: string) {
  const order = await createOrder(db, user.id, p)
  if (testCheckout()) return `/checkout/test/${order}`
  const s = await stripe().checkout.sessions.create({
    mode: 'payment',
    client_reference_id: order,
    customer_email: user.email,
    line_items: [{ quantity: 1, price_data: { currency: 'cad', unit_amount: p.cents, tax_behavior: 'exclusive', product_data: { name: p.name } } }],
    // Off until registered for GST/HST: a small supplier must not charge it.
    automatic_tax: { enabled: chargesTax() },
    payment_intent_data: { metadata: { order } },
    success_url: `${origin}/app/${p.exams[0]}?paid=1`,
    cancel_url: `${origin}/pricing`,
  })
  return s.url!
}

/** Marks an order paid and opens access. Safe to call twice: only the first call changes anything. */
export async function fulfil(db: Db, order: string, ref: string) {
  return db.tx(async (t) => {
    const o = await one<{ user_id: string; product_id: string }>(t,
      `update orders set state='paid', paid_at=now(), provider_ref=$2 where id=$1 and state='pending' and user_id is not null returning user_id, product_id`, [order, ref])
    if (!o) return false
    // Two purchases paid at once must queue, or both would start from the same end date.
    await t.query(`select 1 from "user" where id=$1 for update`, [o.user_id])
    const p = productById(o.product_id)!
    for (const exam of p.exams) {
      // Buying again before a pass runs out adds time to the end of it.
      await t.query(
        `insert into entitlement (order_id,user_id,exam_id,starts_at,ends_at)
         select $1,$2,$3, s, s + make_interval(days => $4) from (select greatest(now(), coalesce(max(e.ends_at), now())) s
           from entitlement e join orders o on o.id=e.order_id and o.state='paid' where e.user_id=$2 and e.exam_id=$3) x`,
        [order, o.user_id, exam, p.days])
    }
    return true
  })
}
export async function refund(db: Db, order: string) {
  // hasPass() ignores refunded orders, so access ends here.
  await db.query(`update orders set state='refunded' where id=$1 and state='paid'`, [order])
}

export async function handleWebhook(db: Db, body: string, signature: string | null): Promise<number> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secret || !signature) return 400
  let event: Stripe.Event
  try {
    event = await stripe().webhooks.constructEventAsync(body, signature, secret)
  } catch {
    return 400
  }
  const data = event.data.object as any
  if ((event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') && data.payment_status === 'paid' && data.client_reference_id)
    await fulfil(db, data.client_reference_id, String(data.payment_intent ?? data.id))
  // Partial refunds (goodwill) keep access; a full one ends it.
  if (event.type === 'charge.refunded' && data.refunded && data.metadata?.order) await refund(db, data.metadata.order)
  // If fulfilment throws, Stripe retries; fulfil() and refund() are both safe to repeat.
  return 200
}
