import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import Stripe from 'stripe'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOrder, fulfil, handleWebhook } from '../app/server/billing.ts'
import { cleanQuote, importExam } from '../app/server/content.ts'
import { type Db, migrate, one, openDb } from '../app/server/db.ts'
import { lockedOut, MAX_WRONG, pageOf, safeNext } from '../app/server/auth.ts'
import { answerMock, getMock, mockQuestion, mockResult, PAPERS_PER_DAY, startMock, submitMock } from '../app/server/mock.ts'
import { access, answerPractice, dashboard, getAttempt, getExam, importProgress, MISSED, nextQuestion, reportItem, setExamDate, validDate } from '../app/server/practice.ts'
import { PRODUCTS } from '../app/lib/products.ts'

// Runs on embedded Postgres; set TEST_DATABASE_URL to run the same tests on a real server.
const repo = join(import.meta.dirname, '../..')
let db: Db
let n = 0
const RSE = 'retail-securities'
const person = async () => {
  const id = `u${Date.now()}-${n++}`
  await db.query(`insert into "user" (id,name,email) values ($1,'t',$1||'@example.test')`, [id])
  return id
}
const paid = async () => {
  const u = await person()
  await fulfil(db, await createOrder(db, u, PRODUCTS[0]), 'test')
  return u
}
const keyOf = async (version: string) => (await one<{ answer: any }>(db, `select answer from item_version where id=$1`, [version]))!.answer

beforeAll(async () => {
  db = await openDb({ url: process.env.TEST_DATABASE_URL })
  await migrate(db)
  const reg = JSON.parse(readFileSync(join(repo, 'exams.json'), 'utf8'))
  for (const [i, e] of reg.exams.entries()) await importExam(db, repo, e, i)
})
afterAll(() => db.close())

describe('content', () => {
  it('importing twice changes nothing', async () => {
    const e = JSON.parse(readFileSync(join(repo, 'exams.json'), 'utf8')).exams[1]
    expect((await importExam(db, repo, e, 0)).added).toBe(0)
  })
  it('does not sell the bank that gives itself away', async () => {
    expect((await getExam(db, 'supervisor'))!.state).toBe('repair')
    expect((await getExam(db, RSE))!.state).toBe('live')
  })
  it('has 45 free Retail questions, none flagged', async () => {
    const r = await db.query(`select v.held from item i join item_version v on v.id=i.current_version where i.free and i.exam_id=$1`, [RSE])
    expect(r.rows).toHaveLength(45)
    expect(r.rows.every((x) => !x.held)).toBe(true)
  })
  it('strips file paths from quotes', () => expect(cleanQuote('"in each jurisdiction" — research/x.txt, ~L36')).toBe('in each jurisdiction'))
  it('no quote shown to learners names a repo file', async () => {
    const r = await one<{ n: number }>(db, `select count(*)::int n from item_version where source_quote ~* 'research/|\\.txt'`)
    expect(r!.n).toBe(0)
  })
})

describe('practice', () => {
  it('never sends the answer with the question', async () => {
    const u = await person()
    const { question } = await nextQuestion(db, u, (await getExam(db, RSE))!, null)
    for (const k of ['answer', 'rationale', 'refs', 'source_quote', 'flags']) expect(question).not.toHaveProperty(k)
  })
  it('shows the same question after a refresh and grades it once', async () => {
    const u = await person()
    const exam = (await getExam(db, RSE))!
    const a = (await nextQuestion(db, u, exam, null)).question!
    expect((await nextQuestion(db, u, exam, null)).question!.item_id).toBe(a.item_id)
    const key = await keyOf(a.version_id)
    const both = await Promise.all([1, 2].map(() => answerPractice(db, u, RSE, a.item_id, a.version_id, key)))
    expect(both.filter(Boolean)).toHaveLength(1)
    const m = await getAttempt(db, u, both.find(Boolean)!)
    expect(m).toMatchObject({ correct: true, answer: key })
    expect(await getAttempt(db, await person(), both.find(Boolean)!)).toBeUndefined()
  })
  it('free learners get exactly the 45 free questions, then the pass', async () => {
    const u = await person()
    const exam = (await getExam(db, RSE))!
    const got = new Set<string>()
    for (;;) {
      const r = await nextQuestion(db, u, exam, null)
      if (!r.question) { expect(r.why).toBe('paywall'); break }
      got.add(r.question.item_id)
      await answerPractice(db, u, RSE, r.question.item_id, r.question.version_id, await keyOf(r.question.version_id))
    }
    expect(got.size).toBe(45)
  })
  it('brings a missed question back when it is due', async () => {
    const u = await paid()
    const exam = (await getExam(db, RSE))!
    const q = (await nextQuestion(db, u, exam, null)).question!
    const wrong = (['A', 'B'] as const).find((k) => k !== 'A') && (await keyOf(q.version_id)) === 'A' ? 'B' : 'A'
    await answerPractice(db, u, RSE, q.item_id, q.version_id, wrong)
    await db.query(`update review set due_at=now()-interval '1 minute' where user_id=$1`, [u])
    const r = await nextQuestion(db, u, exam, null)
    expect(r).toMatchObject({ why: 'review', question: { item_id: q.item_id } })
  })
  it('keeps shared-scenario sets together', async () => {
    const u = await person()
    const exam = (await getExam(db, 'supervisor'))!
    const order: (string | null)[] = []
    for (let i = 0; i < 60; i++) {
      const { question: q } = await nextQuestion(db, u, exam, null)
      order.push(q!.set_key)
      await answerPractice(db, u, 'supervisor', q!.item_id, q!.version_id, await keyOf(q!.version_id))
    }
    const runs = order.filter((k, i) => k && k !== order[i - 1])
    expect(runs.length).toBe(new Set(runs).size)
  })
  it('only accepts reports on questions the person has answered', async () => {
    const u = await person()
    const q = (await nextQuestion(db, u, (await getExam(db, RSE))!, null)).question!
    expect(await reportItem(db, u, q.version_id, 'other', '')).toBe(false)
    await answerPractice(db, u, RSE, q.item_id, q.version_id, 'A')
    expect(await reportItem(db, u, q.version_id, 'other', '')).toBe(true)
  })
  it('imports history from the current site, once', async () => {
    const u = await person()
    const ids = (await db.query<{ id: string }>(`select id from item where exam_id=$1 and free order by id limit 3`, [RSE])).rows.map((r) => r.id)
    const json = JSON.stringify({ state: { drill: { [ids[0]]: { seen: 1, correct: 1, lastCorrect: true, lastChosen: 'A' }, [ids[1]]: { seen: 4, correct: 1, lastCorrect: false }, nope: {} } } })
    expect(await importProgress(db, u, json)).toEqual({ ok: true, imported: 2 })
    expect(await importProgress(db, u, json)).toEqual({ ok: true, imported: 0 })
    expect((await importProgress(db, u, '{oops')).ok).toBe(false)
    expect((await dashboard(db, u, (await getExam(db, RSE))!)).tallies.reduce((s, t) => s + t.seen, 0)).toBeLessThanOrEqual(1)
  })
})

// Each of these was found by an outside reviewer attacking the first version.
describe('regressions', () => {
  it('importing invented history does not open paid questions', async () => {
    const u = await person()
    const all = (await db.query<{ id: string }>(`select id from item where exam_id=$1`, [RSE])).rows
    const json = JSON.stringify({ drill: Object.fromEntries(all.map((r) => [r.id, { seen: 1, lastCorrect: true }])) })
    expect(await importProgress(db, u, json)).toEqual({ ok: true, imported: 45 })
    const a = await one<{ id: string }>(db, `select id::text id from attempt where user_id=$1 limit 1`, [u])
    expect(await getAttempt(db, u, a!.id)).toBeUndefined()
  })
  it('an upheld report pulls the question even from a bank under repair', async () => {
    const u = await person()
    const exam = (await getExam(db, 'supervisor'))!
    const q = (await nextQuestion(db, u, exam, null)).question!
    await db.query(`update item_version set pulled=true where id=$1`, [q.version_id])
    expect((await nextQuestion(db, u, exam, null)).question!.item_id).not.toBe(q.item_id)
    await db.query(`update item_version set pulled=false where id=$1`, [q.version_id])
  })
  it('two purchases paid at the same moment add up', async () => {
    const u = await person()
    const orders = [await createOrder(db, u, PRODUCTS[0]), await createOrder(db, u, PRODUCTS[0])]
    await Promise.all(orders.map((o) => fulfil(db, o, 'x')))
    const until = (await access(db, u, (await getExam(db, RSE))!)).until!
    expect((new Date(until).getTime() - Date.now()) / 864e5).toBeCloseTo(240, 0)
  })
  it('blank papers are limited, do not count as evidence, and are not served as new', async () => {
    const u = await paid()
    const exam = (await getExam(db, RSE))!
    const ids: string[] = []
    for (let i = 0; i < PAPERS_PER_DAY; i++) { ids.push((await startMock(db, u, exam))!); await submitMock(db, u, ids[i]) }
    expect(await startMock(db, u, exam)).toBeNull()
    const seen = (await Promise.all(ids.map((i) => mockResult(db, i)))).flat().map((r) => r.item_id)
    expect(new Set(seen).size).toBe(360)
    expect((await dashboard(db, u, exam)).tallies.every((t) => t.seen === 0)).toBe(true)
    const r = await nextQuestion(db, u, exam, MISSED)
    expect(r.why).toBe('missed')
    const id = await answerPractice(db, u, RSE, r.question!.item_id, r.question!.version_id, 'A')
    expect((await one(db, `select first_seen from attempt where id=$1`, [id]))!.first_seen).toBe(false)
  })
  it('an abandoned paper does not block a new one', async () => {
    const u = await paid()
    const exam = (await getExam(db, RSE))!
    const a = await startMock(db, u, exam)
    await db.query(`update mock set ends_at=now()-interval '1 hour' where id=$1`, [a])
    expect(await startMock(db, u, exam)).not.toBe(a)
  })
  it('setting an exam date pulls existing reviews forward', async () => {
    const u = await person()
    const q = (await nextQuestion(db, u, (await getExam(db, RSE))!, null)).question!
    await answerPractice(db, u, RSE, q.item_id, q.version_id, await keyOf(q.version_id))
    await db.query(`update review set due_at=now()+interval '30 days' where user_id=$1`, [u])
    const day = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10)
    await setExamDate(db, u, RSE, day)
    const r = await one<{ due_at: Date }>(db, `select due_at from review where user_id=$1`, [u])
    expect((new Date(r!.due_at).getTime() - Date.now()) / 864e5).toBeLessThan(3.1)
    expect(['2027-02-31', '0000-01-01', '2027-03-01'].map(validDate)).toEqual([false, false, true])
  })
  it('ten wrong passwords lock one account, not its neighbours', async () => {
    for (let i = 0; i < MAX_WRONG; i++) await db.query(`insert into failed_sign_in (email) values ('a@example.test')`)
    expect(await lockedOut(db, 'a@example.test')).toBe(true)
    expect(await lockedOut(db, 'b@example.test')).toBe(false)
  })
  it('the same report twice is one report, and parallel imports add nothing extra', async () => {
    const u = await person()
    const ids = (await db.query<{ id: string }>(`select id from item where exam_id=$1 and free`, [RSE])).rows
    const json = JSON.stringify({ drill: Object.fromEntries(ids.map((r) => [r.id, { seen: 1, lastCorrect: true }])) })
    await Promise.all([1, 2, 3].map(() => importProgress(db, u, json)))
    expect((await one<{ n: number }>(db, `select count(*)::int n from attempt where user_id=$1`, [u]))!.n).toBe(45)
    const v = (await one<{ v: string }>(db, `select version_id::text v from attempt where user_id=$1 limit 1`, [u]))!.v
    await reportItem(db, u, v, 'other', '')
    await reportItem(db, u, v, 'other', '')
    expect((await one<{ n: number }>(db, `select count(*)::int n from report where user_id=$1`, [u]))!.n).toBe(1)
  })
  it('a withdrawn question stops being served', async () => {
    const q = await one<{ id: string; exam_id: string }>(db, `select id, exam_id from item where exam_id=$1 and free limit 1`, [RSE])
    const e = JSON.parse(readFileSync(join(repo, 'exams.json'), 'utf8')).exams[1]
    await db.query(`insert into item (id,exam_id,current_version) select 'RSE-GONE', $2, current_version from item where id=$1`, [q!.id, RSE])
    await importExam(db, repo, e, 0)
    expect((await one(db, `select current_version from item where id='RSE-GONE'`))!.current_version).toBeNull()
  })
  it('sign-in returns people to the page, not to its data address', () => {
    expect(pageOf(new Request('http://x.test/pricing.data?_routes=a'))).toBe('/pricing')
    expect(pageOf(new Request('http://x.test/app/r/practice.data?section=2'))).toBe('/app/r/practice?section=2')
    expect(pageOf(new Request('http://x.test/_root.data'))).toBe('/')
    expect(['//evil.test', '/\\evil.test', 'https://evil.test', '/\t/evil'].map(safeNext)).toEqual(['/app', '/app', '/app', '/app'])
  })
})

describe('mock papers', () => {
  it('matches the blueprint, marks once, and ignores late answers', async () => {
    const u = await paid()
    const exam = (await getExam(db, RSE))!
    const [id, again] = await Promise.all([startMock(db, u, exam), startMock(db, u, exam)])
    expect(again).toBe(id)
    const rows = await mockResult(db, id!)
    expect(rows).toHaveLength(120)
    expect(rows.filter((r) => r.section === 1)).toHaveLength(27)
    expect(await mockQuestion(db, id!, 1)).not.toHaveProperty('answer')
    expect(await answerMock(db, u, id!, 1, rows[0].answer, false)).toBe(true)
    expect(await answerMock(db, await person(), id!, 2, 'A', false)).toBe(false)
    await db.query(`update mock set ends_at=now()-interval '1 minute' where id=$1`, [id])
    expect(await answerMock(db, u, id!, 2, rows[1].answer, false)).toBe(false)
    const m = await getMock(db, u, id!) // opening it hands it in
    expect(m).toMatchObject({ correct: 1 })
    await submitMock(db, u, id!)
    expect((await one<{ n: number }>(db, `select count(*)::int n from attempt where user_id=$1`, [u]))!.n).toBe(1)
  })
  it('will not build a paper from flagged questions, or for someone without a pass', async () => {
    const u = await person()
    expect(await startMock(db, u, (await getExam(db, 'supervisor'))!)).toBeNull()
    expect(await startMock(db, u, (await getExam(db, RSE))!)).toBeNull()
  })
})

describe('payments', () => {
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test'
  const send = async (type: string, object: object, secret = 'whsec_test') => {
    const body = JSON.stringify({ id: `evt_${n++}`, object: 'event', type, data: { object } })
    return handleWebhook(db, body, Stripe.webhooks.generateTestHeaderString({ payload: body, secret }))
  }
  it('opens access once, extends on a second purchase, and ends it on a full refund', async () => {
    const u = await person()
    const exam = (await getExam(db, RSE))!
    const order = await createOrder(db, u, PRODUCTS[0])
    const event = { client_reference_id: order, payment_status: 'paid', payment_intent: 'pi_1' }
    expect(await send('checkout.session.completed', event, 'whsec_wrong')).toBe(400)
    expect((await access(db, u, exam)).full).toBe(false)
    expect(await send('checkout.session.completed', event)).toBe(200)
    expect(await send('checkout.session.completed', event)).toBe(200)
    const first = (await access(db, u, exam)).until!
    expect((new Date(first).getTime() - Date.now()) / 864e5).toBeCloseTo(120, 0)
    const second = await createOrder(db, u, PRODUCTS[0])
    await fulfil(db, second, 'x')
    expect((new Date((await access(db, u, exam)).until!).getTime() - Date.now()) / 864e5).toBeCloseTo(240, 0)
    await send('charge.refunded', { refunded: false, metadata: { order } })
    expect((await access(db, u, exam)).full).toBe(true)
    for (const o of [order, second]) await send('charge.refunded', { refunded: true, metadata: { order: o } })
    expect((await access(db, u, exam)).full).toBe(false)
  })
})
