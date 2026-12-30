// The whole paper, one cell per question, grouped by section. The same strip shows the
// syllabus weighting, a learner's progress, a mock in play, and a marked paper.

export interface Cell {
  tone: 'empty' | 'soft' | 'done' | 'right' | 'wrong' | 'current'
  label?: string
  mark?: boolean
}
const TONE: Record<Cell['tone'], string> = {
  empty: 'border border-line bg-sheet',
  soft: 'border border-line bg-paper',
  done: 'bg-petrol',
  right: 'bg-good',
  wrong: 'bg-wrong',
  current: 'bg-marker ring-2 ring-ink',
}

export function Blueprint({ groups, className = '', label }: { groups: { n: number; title: string; cells: Cell[] }[]; className?: string; label: string }) {
  return (
    <div role="img" aria-label={label} className={`flex flex-wrap gap-x-3 gap-y-2 ${className}`}>
      {groups.map((g) => (
        <div key={g.n} title={g.title}>
          <div className="mb-1 text-xs font-bold tabular-nums text-muted">{g.n}</div>
          <div className="flex flex-wrap gap-[2px]">
            {g.cells.map((c, i) => <span key={i} className={`h-5 w-[5px] rounded-[2px] ${TONE[c.tone]}`} />)}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Cells for a syllabus with no learner attached. */
export const plain = (sections: { n: number; title: string; weight: number }[]) =>
  sections.map((s) => ({ n: s.n, title: s.title, cells: Array.from({ length: s.weight }, () => ({ tone: 'done' as const })) }))
