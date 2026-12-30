import { betterAuth } from 'better-auth'
import { redirect } from 'react-router'
import { type Db, getDb } from './db.ts'
import { sendMail } from './mail.ts'

const make = (db: Db) => {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret && process.env.NODE_ENV === 'production') throw new Error('BETTER_AUTH_SECRET is required in production')
  return betterAuth({
    secret: secret ?? 'development-only-secret-not-for-production',
    baseURL: process.env.APP_URL ?? 'http://localhost:5173',
    database: { dialect: db.dialect, type: 'postgres' },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) =>
        sendMail(user.email, 'Set a new password', `Open this link within an hour to set a new password:\n\n${url}\n\nIf you did not ask for this, ignore it.`),
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => sendMail(user.email, 'Confirm your email', `Open this link to confirm your address:\n\n${url}`),
    },
    rateLimit: { enabled: process.env.NODE_ENV === 'production', storage: 'database' },
    // The header your host sets itself. Trusting x-forwarded-for blindly lets anyone dodge the limit.
    advanced: { ipAddress: { ipAddressHeaders: (process.env.CLIENT_IP_HEADER ?? 'x-forwarded-for').split(',') } },
    telemetry: { enabled: false },
  })
}
const g = globalThis as { __auth?: ReturnType<typeof make> }
export const getAuth = async () => (g.__auth ??= make(await getDb()))

/** Calls better-auth over its HTTP handler, so its rate limits apply to our own forms too. */
export async function authPost(request: Request, path: string, body: object) {
  const base = process.env.APP_URL ?? new URL(request.url).origin
  const headers = new Headers({ 'content-type': 'application/json', origin: new URL(base).origin })
  for (const h of ['cookie', 'user-agent', ...(process.env.CLIENT_IP_HEADER ?? 'x-forwarded-for').split(',')]) {
    const v = request.headers.get(h)
    if (v) headers.set(h, v)
  }
  const res = await (await getAuth()).handler(new Request(new URL(`/api/auth/${path}`, base), { method: 'POST', headers, body: JSON.stringify(body) }))
  const cookies = new Headers()
  for (const c of res.headers.getSetCookie()) cookies.append('set-cookie', c)
  const data: any = res.ok ? null : await res.json().catch(() => ({}))
  const error = res.ok ? null : res.status === 429 ? 'Too many tries. Wait a minute, then try again.' : String(data.message ?? 'That did not work. Try again.')
  return { error, headers: cookies }
}

/** The page a request is for. Client-side navigation asks for `/pricing.data`, which is not a page. */
export function pageOf(request: Request) {
  const u = new URL(request.url)
  u.searchParams.delete('_routes')
  const path = u.pathname.replace(/\/?_?\.data$/, '').replace(/^\/_root$/, '') || '/'
  return path + u.search
}

export async function getUser(request: Request) {
  const s = await (await getAuth()).api.getSession({ headers: request.headers })
  return s ? { id: s.user.id, email: s.user.email, verified: s.user.emailVerified } : null
}
export async function requireUser(request: Request) {
  const user = await getUser(request)
  if (!user) throw redirect(`/sign-in?next=${encodeURIComponent(pageOf(request))}`)
  return user
}
// Outside development the address must be verified, or anyone could sign up with an admin's.
export const isAdmin = (u: { email: string; verified: boolean } | null) =>
  !!u && (u.verified || process.env.NODE_ENV !== 'production') && (process.env.ADMIN_EMAILS ?? '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean).includes(u.email.toLowerCase())
/** Only same-site paths, so ?next= cannot send someone to another website. */
export const safeNext = (s: string | null) => (s && /^\/(?![/\\])/.test(s) ? s : '/app')
