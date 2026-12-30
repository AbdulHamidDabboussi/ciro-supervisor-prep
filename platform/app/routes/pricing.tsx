import { Form, redirect } from 'react-router'
import type { Route } from './+types/pricing'
import { dollars, productById, PRODUCTS } from '../lib/products.ts'
import { title } from '../lib/site.ts'
import { requireUser } from '../server/auth.ts'
import { chargesTax, checkoutUrl } from '../server/billing.ts'
import { getDb } from '../server/db.ts'

export const meta: Route.MetaFunction = () => [{ title: title('Pricing') }]
export async function action({ request }: Route.ActionArgs) {
  const user = await requireUser(request)
  const p = productById(String((await request.formData()).get('product')))
  if (!p) throw new Response('Unknown product', { status: 400 })
  return redirect(await checkoutUrl(await getDb(), user, p, new URL(process.env.APP_URL ?? request.url).origin))
}
export const loader = () => ({ tax: chargesTax() })
export default function Pricing({ loaderData: { tax } }: Route.ComponentProps) {
  return (
    <>
      <h1 className="text-4xl sm:text-5xl">Pay once, study until your exam</h1>
      <p className="mt-4 max-w-[56ch] text-lg text-muted">No subscription and nothing to cancel. Try the free questions first.</p>
      <div className="mt-10 grid max-w-4xl gap-6 sm:grid-cols-2">
        <section className="sheet p-6">
          <h2 className="text-2xl">Free</h2>
          <p className="mt-2 text-3xl font-extrabold">$0</p>
          <ul className="mt-5 grid list-disc gap-2 pl-5">
            <li>45 questions, five from every element</li>
            <li>Explanations and rule references</li>
            <li>The first chapter of the study guide</li>
          </ul>
        </section>
        {PRODUCTS.map((p) => (
          <section key={p.id} className="sheet border-2 border-petrol p-6">
            <h2 className="text-2xl">{p.name}</h2>
            <p className="mt-2 text-3xl font-extrabold">{dollars(p.cents)} <span className="text-base font-normal text-muted">{tax && '+ tax, '}{p.days} days</span></p>
            <ul className="mt-5 grid list-disc gap-2 pl-5">
              <li>The full question bank and study guide</li>
              <li>Full-length timed mock papers</li>
              <li>A score range based on your own answers</li>
            </ul>
            <Form method="post" className="mt-6">
              <button name="product" value={p.id} className="btn">Get the pass</button>
            </Form>
          </section>
        ))}
      </div>
      <p className="mt-8 text-muted"><a className="link" href="/policies">Refunds, privacy and terms</a></p>
    </>
  )
}
