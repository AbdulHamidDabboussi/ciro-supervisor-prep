import type { Route } from './+types/sitemap'
import { getDb } from '../server/db.ts'
export async function loader({ request }: Route.LoaderArgs) {
  const origin = new URL(process.env.APP_URL ?? request.url).origin
  const exams = (await (await getDb()).query<{ id: string; state: string }>('select id, state from exam')).rows
  const paths = ['/', '/pricing', ...exams.flatMap((e) => (e.state === 'live' ? [`/exams/${e.id}`, `/exams/${e.id}/sample`] : [`/exams/${e.id}`]))]
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>`,
    { headers: { 'content-type': 'application/xml' } })
}
