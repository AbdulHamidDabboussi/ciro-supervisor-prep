import type { Route } from './+types/policies'
import { title } from '../lib/site.ts'

export const meta: Route.MetaFunction = () => [{ title: title('Privacy, terms and refunds') }, { name: 'robots', content: 'noindex' }]
export default function Policies() {
  return (
    <div className="guide">
      <h1>Privacy, terms and refunds</h1>
      <blockquote>Placeholder. The privacy section describes what this prototype does. The terms and the refund policy still need to be decided and reviewed by a lawyer before anyone pays.</blockquote>
      <h2>Privacy</h2>
      <p>We store your email address, a scrambled form of your password, your answers and papers, your exam date, any problem reports you send, and the network address and browser of each sign-in. Stripe handles your card; we never see the number.</p>
      <p>There is no advertising and no tracking by other companies. One cookie keeps you signed in. You can download or delete everything from your account page. After deletion we keep purchase amounts and dates for tax records, without your name.</p>
      <h2>Terms</h2>
      <p>To be written.</p>
      <h2>Refunds</h2>
      <p>To be decided.</p>
    </div>
  )
}
