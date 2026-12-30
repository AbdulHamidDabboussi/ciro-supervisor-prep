import { Form, Link } from 'react-router'
import type { Route } from './+types/reset-password'
import { title } from '../lib/site.ts'
import { authPost } from '../server/auth.ts'

export const meta: Route.MetaFunction = () => [{ title: title('Set a new password') }]
export const loader = ({ request }: Route.LoaderArgs) => {
  const q = new URL(request.url).searchParams
  return { token: q.get('token'), expired: q.has('error') }
}
export async function action({ request }: Route.ActionArgs) {
  const f = await request.formData()
  const token = f.get('token')
  const { error } = token
    ? await authPost(request, 'reset-password', { token: String(token), newPassword: String(f.get('password')) })
    : await authPost(request, 'request-password-reset', { email: String(f.get('email')).trim(), redirectTo: '/reset-password' })
  return { error, done: !error }
}
export default function Reset({ loaderData: { token, expired }, actionData: a }: Route.ComponentProps) {
  return (
    <div className="max-w-md">
      <h1 className="text-4xl">Set a new password</h1>
      {a?.done ? (
        <p role="status" className="mt-6">{token ? <>Password changed. <Link className="link" to="/sign-in">Sign in</Link></> : 'If that address has an account, a link is on its way. It works for one hour.'}</p>
      ) : (
        <Form method="post" className="mt-8 grid gap-5">
          {expired && <p role="alert" className="text-wrong">That link has expired. Ask for a new one.</p>}
          {token ? (
            <><input type="hidden" name="token" value={token} /><label className="grid gap-1 font-bold">New password<input className="field font-normal" type="password" name="password" minLength={10} required autoComplete="new-password" /><span className="text-sm font-normal text-muted">At least 10 characters</span></label></>
          ) : (
            <label className="grid gap-1 font-bold">Email<input className="field font-normal" type="email" name="email" required autoComplete="email" /></label>
          )}
          {a?.error && <p role="alert" className="text-wrong">{a.error}</p>}
          <button className="btn justify-self-start">{token ? 'Change password' : 'Email me a link'}</button>
        </Form>
      )}
    </div>
  )
}
