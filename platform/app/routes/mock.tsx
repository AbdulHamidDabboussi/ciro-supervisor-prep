import { useEffect, useRef, useState } from 'react'
import { Form, redirect, useNavigation, useSubmit } from 'react-router'
import type { Route } from './+types/mock'
import { Choices, Prompt } from '../components/question.tsx'
import { type Key, KEYS } from '../lib/quality.ts'
import { title } from '../lib/site.ts'
import { learner } from '../server/load.ts'
import { answerMock, getMock, mockQuestion, mockSheet, submitMock } from '../server/mock.ts'

export const meta: Route.MetaFunction = () => [{ title: title('Mock paper in progress') }]
const posOf = (v: unknown, total: number) => Math.min(total, Math.max(1, Math.trunc(Number(v)) || 1))

export async function loader({ request, params }: Route.LoaderArgs) {
  const { db, exam, user } = await learner(request, params.exam)
  const m = await getMock(db, user.id, params.id)
  if (!m || m.exam_id !== exam.id) throw new Response('Not found', { status: 404 })
  if (m.submitted_at) throw redirect(`/app/${exam.id}/mock/${m.id}/result`)
  const pos = posOf(new URL(request.url).searchParams.get('q'), m.total)
  return {
    exam: { id: exam.id, name: exam.name }, id: m.id, total: m.total, pos,
    // Seconds left by our clock, so a wrong computer clock does not matter.
    left: Math.max(0, Math.round((new Date(m.ends_at).getTime() - Date.now()) / 1000)),
    sheet: await mockSheet(db, m.id), question: (await mockQuestion(db, m.id, pos))!,
  }
}
export async function action({ request, params }: Route.ActionArgs) {
  const { db, exam, user } = await learner(request, params.exam)
  const m = await getMock(db, user.id, params.id)
  if (!m || m.exam_id !== exam.id) throw new Response('Not found', { status: 404 })
  const f = await request.formData()
  const result = `/app/${exam.id}/mock/${m.id}/result`
  if (m.submitted_at) return redirect(result)
  const c = String(f.get('chosen')) as Key
  await answerMock(db, user.id, m.id, posOf(f.get('pos'), m.total), KEYS.includes(c) ? c : null, f.get('flag') === 'on')
  const go = String(f.get('go'))
  if (go === 'submit') {
    await submitMock(db, user.id, m.id)
    return redirect(result)
  }
  return redirect(`/app/${exam.id}/mock/${m.id}?q=${posOf(go, m.total)}`)
}

function Clock({ left, onZero }: { left: number; onZero: () => void }) {
  const end = useRef(0)
  const [s, setS] = useState(left)
  useEffect(() => {
    end.current = performance.now() + left * 1000
    const t = setInterval(() => {
      const now = Math.max(0, Math.round((end.current - performance.now()) / 1000))
      setS(now)
      if (now === 0) { clearInterval(t); onZero() }
    }, 500)
    return () => clearInterval(t)
  }, [left])
  const p = (n: number) => String(n).padStart(2, '0')
  return <span role="timer" className={`text-2xl font-bold tabular-nums ${s < 300 ? 'text-wrong' : ''}`}>{Math.floor(s / 3600)}:{p(Math.floor(s / 60) % 60)}:{p(s % 60)}</span>
}

export default function Mock({ loaderData: d }: Route.ComponentProps) {
  const busy = useNavigation().state !== 'idle'
  const form = useRef<HTMLFormElement>(null)
  const submit = useSubmit()
  const [asking, setAsking] = useState(false)
  useEffect(() => setAsking(false), [d.pos])
  const cur = d.sheet[d.pos - 1]
  const blank = d.sheet.filter((c) => !c.chosen).length
  // Every way off this question saves it first.
  const leave = (go: string) => {
    const f = new FormData(form.current!)
    f.set('go', go)
    submit(f, { method: 'post' })
  }
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_17rem]">
      <Form method="post" ref={form}>
        <input type="hidden" name="pos" value={d.pos} />
        <div className="mb-6 flex items-center justify-between gap-4 border-b border-line pb-3">
          <span className="font-bold">Question {d.pos} of {d.total}</span>
          <Clock left={d.left} onZero={() => leave('submit')} />
        </div>
        <Prompt q={d.question} />
        <Choices key={d.pos} q={d.question} chosen={cur.chosen} />
        <label key={`f${d.pos}`} className="mt-4 flex w-fit items-center gap-2 py-2"><input type="checkbox" name="flag" defaultChecked={cur.flagged} className="size-5" />Come back to this one</label>
        <div className="mt-4 flex flex-wrap gap-3">
          {d.pos < d.total && <button name="go" value={d.pos + 1} formNoValidate className="btn" disabled={busy}>Next</button>}
          {d.pos > 1 && <button name="go" value={d.pos - 1} formNoValidate className="btn-quiet" disabled={busy}>Back</button>}
        </div>
      </Form>
      <nav aria-label="All questions">
        <div className="grid grid-cols-10 gap-1 lg:grid-cols-8">
          {d.sheet.map((c) => (
            <button key={c.pos} type="button" onClick={() => leave(String(c.pos))} aria-current={c.pos === d.pos}
              aria-label={`Question ${c.pos}${c.chosen ? ', answered' : ', not answered'}${c.flagged ? ', marked to come back to' : ''}`}
              className={`relative h-8 rounded-sm text-xs tabular-nums ${c.pos === d.pos ? 'bg-marker font-bold text-on-marker ring-2 ring-ink' : c.chosen ? 'bg-petrol text-on-petrol' : 'border border-line bg-sheet'}`}>
              {c.pos}{c.flagged && <span aria-hidden className="absolute -top-1 -right-1 size-3 rounded-full border-2 border-sheet bg-wrong" />}
            </button>
          ))}
        </div>
        {asking ? (
          <div role="alertdialog" aria-label="Hand in this paper?" className="sheet mt-6 p-4">
            <p className="font-bold">{blank ? `${blank} still blank. Hand in anyway?` : 'Hand in this paper?'}</p>
            <div className="mt-3 flex gap-2">
              <button type="button" className="btn" onClick={() => leave('submit')} disabled={busy}>Hand in</button>
              <button type="button" className="btn-quiet" onClick={() => setAsking(false)}>Keep working</button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn-quiet mt-6 w-full" onClick={() => setAsking(true)}>Hand in paper</button>
        )}
      </nav>
    </div>
  )
}
