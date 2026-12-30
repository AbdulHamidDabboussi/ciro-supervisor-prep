import { appendFileSync } from 'node:fs'

export async function sendMail(to: string, subject: string, text: string) {
  const { RESEND_API_KEY: key, MAIL_FROM: from, MAIL_FILE: file } = process.env
  if (key && from) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to, subject, text }),
    })
    if (!r.ok) throw new Error(`Mail failed: ${r.status}`)
    return
  }
  // Local and test only: read the link from the terminal, or from MAIL_FILE.
  if (file) return appendFileSync(file, JSON.stringify({ to, subject, text }) + '\n')
  if (process.env.NODE_ENV === 'production') throw new Error('RESEND_API_KEY and MAIL_FROM are required in production')
  console.log(`[mail] to ${to}: ${subject}\n${text}\n`)
}
