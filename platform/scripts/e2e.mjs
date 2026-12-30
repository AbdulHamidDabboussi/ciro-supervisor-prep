// Walks the whole product in a real browser against a running server: BASE=http://localhost:3000 npm run e2e
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const BASE = process.env.BASE ?? 'http://localhost:3000'
const SHOTS = process.env.SHOTS
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const EMAIL = process.env.EMAIL ?? `e2e-${Date.now()}@example.test`
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: SHOTS ? 2 : 1 })
const page = await ctx.newPage()
const problems = []
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
page.on('pageerror', (e) => problems.push(String(e)))
const shot = async (name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` })
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) process.exitCode = 1 }
const h1 = () => page.locator('h1').first().innerText()

await page.goto(BASE); await shot('01-home')
check((await page.locator('article').count()) === 2, 'home lists both exams')
await page.getByRole('link', { name: 'CIRO Supervisor Exam' }).click(); await page.waitForURL('**/exams/supervisor'); await shot('02-repair')
check(await page.getByText('This question bank is being repaired').isVisible(), 'Supervisor says it is being repaired')
await page.goto(`${BASE}/exams/retail-securities`); await shot('03-exam')
await page.getByRole('link', { name: 'Try a question' }).click()
await page.locator('label:has(input[type=radio])').first().click(); await page.getByRole('button', { name: 'Check answer' }).click()
await page.getByRole('heading', { name: 'Why' }).waitFor(); await shot('04-sample')
check(true, 'sample question is marked without an account')

await page.getByRole('link', { name: 'Pricing' }).click(); await page.getByRole('button', { name: 'Get the pass' }).click(); await page.waitForURL('**/sign-in**')
check(page.url().endsWith('next=%2Fpricing'), 'a signed-out buyer comes back to pricing')
await page.goto(`${BASE}/app/retail-securities`)
check(page.url().includes('/sign-in'), 'learner pages need an account')
await page.getByRole('link', { name: 'Create a free account' }).click()
await page.getByRole('heading', { name: 'Create a free account' }).waitFor()
await page.getByLabel('Email').fill(EMAIL); await page.getByLabel(/Password/).fill('correct horse battery')
await page.getByRole('button', { name: 'Create account' }).click(); await page.waitForURL('**/app/retail-securities'); await shot('05-start')
check((await h1()) === 'Start with a few questions', 'new account lands on its exam')

const answer = async (pick) => {
  await page.locator('label:has(input[type=radio])').nth(pick).click()
  await page.getByRole('button', { name: 'Check answer' }).click()
  await page.getByRole('heading', { name: 'Why' }).waitFor()
}
await page.goto(`${BASE}/app/retail-securities/practice`)
const stem = await h1(); await page.reload()
check((await h1()) === stem, 'refresh keeps the same question')
const html = await page.content()
await shot('06-question'); await answer(1); await shot('07-marked')
const why = await page.locator('section:has(h2:text-is("Why")) p').first().innerText()
check(why.length > 40 && !html.includes(why.slice(0, 40)), 'the explanation was not in the page before answering')
await page.getByText('Report a problem').click(); await page.getByLabel(/Details/).fill('Checking the report form'); await page.getByRole('button', { name: 'Send report' }).click()
await page.getByText('Report sent').waitFor(); check(true, 'report sent')
await page.getByRole('link', { name: 'Next question' }).click(); await page.getByRole('button', { name: 'Check answer' }).waitFor()
check((await h1()) !== stem, 'next question differs')

await page.goto(`${BASE}/app/retail-securities/mock`)
check(await page.getByText('Mock papers come with the pass').isVisible(), 'mock is locked without a pass')
await page.goto(`${BASE}/app/retail-securities/guide/2`); check((await h1()).includes('comes with the pass'), 'guide chapter 2 is locked')
await page.goto(`${BASE}/pricing`); await shot('08-pricing')
await page.getByRole('button', { name: 'Get the pass' }).click(); await page.getByRole('button', { name: 'Pretend to pay' }).click()
await page.waitForURL('**/app/retail-securities'); await page.getByText('Your pass runs until').waitFor(); check(true, 'test purchase opens the pass')
await page.goto(`${BASE}/app/retail-securities/guide/2`); await shot('09-guide'); check((await h1()).includes('Fixed income'), 'guide chapter 2 opens')

await page.goto(`${BASE}/app/retail-securities/mock`); await page.getByRole('button', { name: 'Start the clock' }).click(); await page.waitForURL(/mock\/[0-9a-f-]{36}/)
const N = Number(process.env.MOCK_ANSWERS ?? 120)
for (let i = 1; i <= N; i++) {
  await page.getByText(`Question ${i} of 120`).waitFor()
  await page.locator('label:has(input[type=radio])').nth((i * 7) % 4).click()
  if (i === 3) await page.getByLabel('Come back to this one').check()
  if (i === 24) await shot('10-mock')
  if (i < 120) await page.getByRole('button', { name: 'Next', exact: true }).click()
}
if (N === 120) await page.getByRole('button', { name: 'Question 3, answered, marked to come back to' }).waitFor()
check(true, 'answers and flags are kept')
await page.getByRole('button', { name: 'Hand in paper' }).click(); await page.getByRole('button', { name: 'Hand in', exact: true }).click()
await page.waitForURL('**/result'); await shot('11-result'); check(/of 120/.test(await h1()), `paper marked: ${await h1()}`)
await page.goto(`${BASE}/app/retail-securities`); await shot('12-dashboard'); check(/expect \d+% to \d+%/.test(await h1()), `score range: ${await h1()}`)
await page.goto(`${BASE}/app/retail-securities/practice?focus=missed`); check(await page.getByText('Only questions you missed').isVisible(), 'missed questions can be practised straight away')
if (process.env.MAIL_FILE) {
  const { readFileSync } = await import('node:fs')
  const mails = () => readFileSync(process.env.MAIL_FILE, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.to === EMAIL)
  const link = (subject) => mails().findLast((m) => m.subject === subject).text.match(/https?:\S+/)[0]
  await page.goto(link('Confirm your email')); check(!page.url().includes('error'), 'confirmation link works')
  await page.getByRole('button', { name: 'Sign out' }).click(); await page.goto(`${BASE}/reset-password`)
  await page.getByLabel('Email').fill(EMAIL); await page.getByRole('button', { name: 'Email me a link' }).click(); await page.getByText('a link is on its way').waitFor()
  await page.goto(link('Set a new password')); await page.getByLabel(/New password/).fill('a different password'); await page.getByRole('button', { name: 'Change password' }).click()
  await page.getByText('Password changed').waitFor(); await page.goto(`${BASE}/sign-in`)
  await page.getByLabel('Email').fill(EMAIL); await page.getByLabel(/Password/).fill('a different password'); await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForURL('**/app')
  check(true, 'password reset works end to end')
}
if (process.env.ADMIN) { await page.goto(`${BASE}/admin`); await shot('13-admin'); check(await page.getByText('Checking the report form').first().isVisible(), 'report reaches the admin queue') }
else check((await page.goto(`${BASE}/admin`)).status() === 404, 'admin is hidden from learners')

const guest = await browser.newContext()
const g = await guest.newPage()
let blocked = false
for (let i = 0; i < 12 && !blocked; i++) {
  await g.goto(`${BASE}/sign-in`); await g.getByLabel('Email').fill('someone@example.test'); await g.getByLabel(/Password/).fill('wrong password')
  await g.getByRole('button', { name: 'Sign in' }).click(); blocked = /Too many/.test(await g.getByRole('alert').innerText())
}
check(blocked, 'repeated wrong passwords are blocked')
check((await guest.request.post(`${BASE}/api/auth/sign-in/email`, { data: { email: 'someone@example.test', password: 'x' }, headers: { origin: BASE } })).status() >= 400, 'the raw sign-in endpoint is closed')

const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, storageState: await ctx.storageState(), colorScheme: 'dark' })
const p2 = await phone.newPage()
for (const [n, u] of [['20-phone-home', '/'], ['21-phone-dashboard', '/app/retail-securities'], ['22-phone-practice', '/app/retail-securities/practice'], ['23-phone-guide', '/app/retail-securities/guide/2'], ['24-phone-pricing', '/pricing']]) {
  await p2.goto(BASE + u)
  const over = await p2.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(over <= 0, `phone width fits: ${u}`)
  if (SHOTS) await p2.screenshot({ path: `${SHOTS}/${n}.png` })
}
const real = problems.filter((p) => !/404/.test(p))
check(!real.length, `no browser errors ${real.slice(0, 3).join(' | ')}`)
await browser.close()
