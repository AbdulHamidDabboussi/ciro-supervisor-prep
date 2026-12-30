import { Form, Link, redirect, useNavigation } from 'react-router'
import type { Route } from './+types/sign-in'
import { title } from '../lib/site.ts'
import { authPost, getUser, safeNext } from '../server/auth.ts'

export const meta: Route.MetaFunction = () => [{ title: title('Sign in') }]
export async function loader({ request }: Route.LoaderArgs) {
  const q = new URL(request.url).searchParams
  if (await getUser(request)) throw redirect(safeNext(q.get('next')))
  return { create: q.has('new'), next: safeNext(q.get('next')) }
}
export async function action({ request }: Route.ActionArgs) {
  const f = await request.formData()
  const email = String(f.get('email')).trim()
  const password = String(f.get('password'))
  const { error, headers } = f.get('intent') === 'create'
    ? await authPost(request, 'sign-up/email', { email, password, name: email.split('@')[0] || 'learner', callbackURL: '/app' })
    : await authPost(request, 'sign-in/email', { email, password })
  if (error) return { error }
  return redirect(safeNext(String(f.get('next'))), { headers })
}
export default function SignIn({ loaderData: { create, next }, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== 'idle'
  const other = `?next=${encodeURIComponent(next)}`
  return (
    <div className="max-w-md">
      <h1 className="text-4xl">{create ? 'Create a free account' : 'Sign in'}</h1>
      <p className="mt-3 text-muted">{create ? 'It keeps your place and your results on every device.' : 'Pick up where you stopped.'}</p>
      <Form method="post" className="mt-8 grid gap-5" key={String(create)}>
        <input type="hidden" name="next" value={next} />
        <label className="grid gap-1 font-bold">Email<input className="field font-normal" type="email" name="email" required autoComplete="email" /></label>
        <label className="grid gap-1 font-bold">
          Password
          <input className="field font-normal" type="password" name="password" required minLength={create ? 10 : undefined} autoComplete={create ? 'new-password' : 'current-password'} />
          {create && <span className="text-sm font-normal text-muted">At least 10 characters</span>}
        </label>
        {actionData?.error && <p role="alert" className="text-wrong">{actionData.error}</p>}
        <button className="btn justify-self-start" name="intent" value={create ? 'create' : 'sign-in'} disabled={busy}>{create ? 'Create account' : 'Sign in'}</button>
      </Form>
      {!create && <p className="mt-6"><Link className="link" to="/reset-password">Forgot your password?</Link></p>}
      <p className="mt-4">
        {create ? <>Already have an account? <Link className="link" to={other}>Sign in</Link></> : <>New here? <Link className="link" to={`${other}&new=1`}>Create a free account</Link></>}
      </p>
    </div>
  )
}
