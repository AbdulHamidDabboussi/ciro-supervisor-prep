import { Form, isRouteErrorResponse, Link, Links, Meta, NavLink, Outlet, Scripts, ScrollRestoration, useRouteLoaderData } from 'react-router'
import type { Route } from './+types/root'
import './app.css'
import { DISCLAIMER, SITE } from './lib/site.ts'
import { getUser, isAdmin } from './server/auth.ts'

export const headers = () => ({
  'content-security-policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000',
})

export async function loader({ request }: Route.LoaderArgs) {
  const user = await getUser(request)
  return { user, admin: isAdmin(user) }
}

export function Layout({ children }: { children: React.ReactNode }) {
  const data = useRouteLoaderData<typeof loader>('root')
  return (
    <html lang="en-CA">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body className="flex min-h-screen flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-marker focus:p-3 focus:text-on-marker">Skip to content</a>
        <header className="border-b border-line bg-sheet">
          <nav aria-label="Main" className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 px-4 py-2 sm:px-6">
            <Link to="/" className="py-2 text-xl font-extrabold tracking-tight">
              <span className="bg-marker px-1 text-on-marker">{SITE}</span>
            </Link>
            <div className="flex flex-wrap items-center gap-x-4 font-bold sm:ml-auto sm:gap-x-5">
              <NavLink to="/pricing" className="py-2 hover:underline">Pricing</NavLink>
              {data?.user ? (
                <>
                  <NavLink to="/app" className="py-2 hover:underline">My exams</NavLink>
                  <NavLink to="/account" className="py-2 hover:underline">Account</NavLink>
                  {data.admin && <NavLink to="/admin" className="py-2 hover:underline">Admin</NavLink>}
                  <Form method="post" action="/sign-out"><button className="py-2 font-bold hover:underline">Sign out</button></Form>
                </>
              ) : (
                <NavLink to="/sign-in" className="py-2 hover:underline">Sign in</NavLink>
              )}
            </div>
          </nav>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">{children}</main>
        <footer className="border-t border-line">
          <p className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted sm:px-6">{DISCLAIMER} <Link className="underline" to="/policies">Privacy, terms and refunds</Link></p>
        </footer>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}
export default function App() {
  return <Outlet />
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const missing = isRouteErrorResponse(error) && error.status === 404
  return (
    <div className="max-w-xl">
      <h1 className="text-3xl">{missing ? 'That page does not exist' : 'Something broke on our side'}</h1>
      <p className="mt-4">{missing ? 'The link may be old, or the address mistyped.' : 'Your saved answers are safe. Reload the page to try again.'}</p>
      <p className="mt-6"><Link className="link" to="/">Go to the exam list</Link></p>
      {import.meta.env.DEV && error instanceof Error && <pre className="mt-6 overflow-x-auto text-sm">{error.stack}</pre>}
    </div>
  )
}
