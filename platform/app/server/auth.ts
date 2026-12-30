import { betterAuth } from 'better-auth'
import { redirect } from 'react-router'
import { type Db, getDb, one } from './db.ts'
import { sendMail } from './mail.ts'

// The header your host sets itself (Fly: fly-client-ip). There is no safe default in
// production: anyone can send x-forwarded-for and get a fresh limit with every request.
function ipHeaders() {
  const h = process.env.CLIENT_IP_HEADER
  if (!h && process.env.NODE_ENV === 'production') throw new Error('CLIENT_IP_HEADER is required in production')
  return (h ?? 'x-forwarded-for').split(',')
}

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
      onPasswordReset: async ({ user }) => void (await db.query(`delete from failed_sign_in where email=$1`, [user.email.toLowerCase()])),
      sendResetPassword: async ({ user, url }) =>
        sendMail(user.email, 'Set a new password', `Open this link within an hour to set a new password:\n\n${url}\n\nIf you did not ask for this, ignore it.`),
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => sendMail(user.email, 'Confirm your email', `Open this link to confirm your address:\n\n${url}`),
    },
    rateLimit: {
      enabled: process.env.NODE_ENV === 'production',
      storage: 'database',
      // Loose per address, because a whole office can share one. signIn() is strict per account.
      customRules: { '/sign-in/email': { window: 60, max: 30 }, '/sign-up/email': { window: 60, max: 10 } },
    },
    advanced: { ipAddress: { ipAddressHeaders: ipHeaders() } },
    telemetry: { enabled: false },
  })
}
const g = globalThis as { __auth?: ReturnType<typeof make> }
export const getAuth = async () => (g.__auth ??= make(await getDb()))

/** Calls better-auth over its HTTP handler, so its rate limits apply to our own forms too. */
export async function authPost(request: Request, path: string, body: object) {
  const base = process.env.APP_URL ?? new URL(request.url).origin
  const headers = new Headers({ 'content-type': 'application/json', origin: new URL(base).origin })
  for (const h of ['cookie', 'user-agent', ...ipHeaders()]) {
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

export const MAX_WRONG = 10
/** Ten wrong passwords lock that account's sign-in for 15 minutes, wherever they came from. */
export async function lockedOut(db: Db, email: string) {
  const r = await one<{ n: number }>(db, `select count(*)::int n from failed_sign_in where email=$1 and at > now() - interval '15 minutes'`, [email])
  return r!.n >= MAX_WRONG
}
export async function signIn(request: Request, email: string, password: string) {
  const db = await getDb()
  const key = email.toLowerCase().replaceAll('\0', '').slice(0, 320)
  if (await lockedOut(db, key)) return { error: 'Too many wrong passwords for this account. Wait 15 minutes, or reset your password.', headers: new Headers() }
  const r = await authPost(request, 'sign-in/email', { email, password })
  if (r.error) await db.query(`insert into failed_sign_in (email) values ($1)`, [key])
  else await db.query(`delete from failed_sign_in where email=$1 or at < now() - interval '1 day'`, [key])
  return r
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
export const safeNext = (s: string | null) => (s && /^\/(?![/\\])[\x21-\x7e]*$/.test(s) ? s : '/app')
