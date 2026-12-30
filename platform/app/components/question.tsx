import { useState } from 'react'
import { useFetcher } from 'react-router'
import { type Key, KEYS } from '../lib/quality.ts'
import type { Asked, Marked } from '../server/practice.ts'

export function Prompt({ q }: { q: Asked }) {
  return (
    <>
      {q.scenario && (
        <div className="mb-5 border-l-4 border-marker pl-4">
          <p className="text-sm font-bold text-muted">Scenario, shared by several questions</p>
          <p className="mt-1 max-w-[68ch]">{q.scenario}</p>
        </div>
      )}
      <h1 className="max-w-[60ch] text-xl leading-snug font-bold tracking-normal sm:text-2xl sm:leading-snug">{q.stem}</h1>
    </>
  )
}

/** Unanswered: real radio buttons, so arrow keys and screen readers work. */
export function Choices({ q, chosen, onChange, name = 'chosen' }: { q: Asked; chosen?: Key | null; onChange?: (k: Key) => void; name?: string }) {
  return (
    <fieldset className="mt-6 grid gap-2">
      <legend className="sr-only">Choose one answer</legend>
      {KEYS.map((k) => (
        <label key={`${q.version_id}${k}`} className="flex cursor-pointer items-start gap-3 rounded-md border border-line bg-sheet p-3 hover:border-ink has-checked:border-ink has-checked:bg-marker has-checked:text-on-marker has-focus-visible:outline-3 has-focus-visible:outline-ink sm:p-4">
          <input type="radio" name={name} value={k} required defaultChecked={chosen === k} onChange={() => onChange?.(k)} className="peer sr-only" />
          <span aria-hidden className="grid size-7 flex-none place-items-center rounded-full border-2 border-current text-sm font-bold">{k}</span>
          <span className="max-w-[68ch] pt-px">{q.options[k]}</span>
        </label>
      ))}
    </fieldset>
  )
}

export function MarkedAnswer({ q, canReport = true }: { q: Marked; canReport?: boolean }) {
  return (
    <>
      <ul className="mt-6 grid gap-2">
        {KEYS.map((k) => {
          const right = k === q.answer
          const mine = k === q.chosen
          return (
            <li key={k} className={`flex items-start gap-3 rounded-md border p-3 sm:p-4 ${right ? 'border-good bg-good-bg' : mine ? 'border-wrong bg-wrong-bg' : 'border-line bg-sheet text-muted'}`}>
              <span aria-hidden className={`grid size-7 flex-none place-items-center rounded-full border-2 text-sm font-bold ${right ? 'border-good text-good' : mine ? 'border-wrong text-wrong' : 'border-line'}`}>{k}</span>
              <span className="max-w-[62ch] pt-px">{q.options[k]}</span>
              {(right || mine) && <span className={`ml-auto flex-none pt-0.5 text-sm font-bold ${right ? 'text-good' : 'text-wrong'}`}>{right ? (mine ? 'Your answer, correct' : 'Correct answer') : 'Your answer'}</span>}
            </li>
          )
        })}
      </ul>
      <section className="mt-6 max-w-[68ch]">
        <h2 className="text-lg">Why</h2>
        <p className="mt-2">{q.rationale}</p>
        {q.source_quote && <blockquote className="mt-4 border-l-4 border-marker pl-4">“{q.source_quote}”</blockquote>}
        {q.refs.length > 0 && <p className="mt-3 font-mono text-sm text-muted">{q.refs.join(', ')}</p>}
        {canReport && <ReportForm version={q.version_id} />}
      </section>
    </>
  )
}

function ReportForm({ version }: { version: string }) {
  const f = useFetcher<{ ok: boolean }>()
  const [open, setOpen] = useState(false)
  if (f.data?.ok) return <p role="status" className="mt-5 text-sm font-bold">Report sent. If it holds up, the question is pulled until it is fixed.</p>
  return (
    <details className="mt-5" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="link inline text-sm">Report a problem with this question</summary>
      <f.Form method="post" action="/report" className="mt-3 grid gap-3">
        <input type="hidden" name="version" value={version} />
        <label className="grid gap-1 text-sm font-bold">
          What is wrong?
          <select name="reason" className="field font-normal">
            <option value="wrong-key">The marked answer is wrong</option>
            <option value="two-answers">More than one answer is right</option>
            <option value="outdated">The rule has changed</option>
            <option value="unclear">The wording is unclear</option>
            <option value="other">Something else</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm font-bold">
          Details, with the rule if you have it
          <textarea name="note" rows={3} maxLength={2000} className="field font-normal" />
        </label>
        <p className="text-sm text-muted">Please do not repeat anything you saw on a real exam.</p>
        <button className="btn-quiet justify-self-start" disabled={f.state !== 'idle'}>Send report</button>
        {f.data && !f.data.ok && <p role="alert" className="text-sm text-wrong">That did not send. You may have reached today’s limit for reports.</p>}
      </f.Form>
    </details>
  )
}
