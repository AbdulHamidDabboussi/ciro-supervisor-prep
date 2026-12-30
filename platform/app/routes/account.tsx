import { Form, redirect } from 'react-router'
import type { Route } from './+types/account'
import { dollars, productById } from '../lib/products.ts'
import { title } from '../lib/site.ts'
import { requireUser } from '../server/auth.ts'
import { getDb } from '../server/db.ts'
import { importProgress } from '../server/practice.ts'

export const meta: Route.MetaFunction = () => [{ title: title('Account') }]
export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireUser(request)
  const orders = (await (await getDb()).query<{ id: string; product_id: string; amount_cents: number; state: string; paid_at: Date }>(
    `select id,product_id,amount_cents,state,paid_at from orders where user_id=$1 and state<>'pending' order by paid_at desc`, [user.id])).rows
  return { email: user.email, orders: orders.map((o) => ({ ...o, name: productById(o.product_id)?.name ?? o.product_id })) }
}
export async function action({ request }: Route.ActionArgs) {
  const user = await requireUser(request)
  const f = await request.formData()
  const db = await getDb()
  if (f.get('intent') === 'delete') {
    if (String(f.get('confirm')).trim().toLowerCase() !== user.email.toLowerCase()) return { deleteError: 'That does not match your email address.' }
    // Everything personal cascades from this row. Orders stay, without the person, for tax records.
    await db.query(`delete from "user" where id=$1`, [user.id])
    return redirect('/')
  }
  const r = await importProgress(db, user.id, String(f.get('json') ?? '').slice(0, 5_000_000))
  return r.ok ? { imported: r.imported } : { importError: r.error }
}
export default function Account({ loaderData: { email, orders }, actionData: a }: Route.ComponentProps) {
  return (
    <div className="grid max-w-2xl gap-12">
      <header><h1 className="text-4xl">Account</h1><p className="mt-2 text-muted">{email}</p></header>
      <section>
        <h2 className="text-xl">Purchases</h2>
        {orders.length ? <ul className="mt-2">{orders.map((o) => <li key={o.id} className="flex justify-between border-t border-line py-2"><span>{o.name}</span><span>{dollars(o.amount_cents)}{o.state === 'refunded' && ', refunded'}</span></li>)}</ul> : <p className="mt-2">None yet.</p>}
      </section>
      <section>
        <h2 className="text-xl">Bring your history from the old site</h2>
        <p className="mt-2">On the old site, open the browser console and run <code className="font-mono text-sm break-all">copy(localStorage['rse-progress'])</code>, or <code className="font-mono text-sm break-all">copy(localStorage['ciro-progress'])</code> for Supervisor. Paste the result here.</p>
        <Form method="post" className="mt-4 grid gap-3">
          <label className="grid gap-1 font-bold">Saved progress<textarea className="field font-mono text-sm font-normal" name="json" rows={4} required /></label>
          <button className="btn-quiet justify-self-start">Import</button>
          {a && 'imported' in a && <p role="status" className="font-bold">{a.imported ? `${a.imported} answers added.` : 'Nothing new to add.'}</p>}
          {a && 'importError' in a && <p role="alert" className="text-wrong">{a.importError}</p>}
        </Form>
      </section>
      <section>
        <h2 className="text-xl">Your data</h2>
        <p className="mt-2"><a className="link" href="/account/export">Download everything we hold about you</a></p>
        <details className="mt-5">
          <summary className="link inline">Delete my account</summary>
          <Form method="post" className="mt-4 grid gap-3">
            <p>This removes your answers, papers and access for good. A paid pass is not refunded automatically.</p>
            <label className="grid gap-1 font-bold">Type your email to confirm<input className="field font-normal" name="confirm" type="email" required /></label>
            <button name="intent" value="delete" className="btn justify-self-start bg-wrong">Delete account</button>
            {a && 'deleteError' in a && <p role="alert" className="text-wrong">{a.deleteError}</p>}
          </Form>
        </details>
      </section>
    </div>
  )
}
