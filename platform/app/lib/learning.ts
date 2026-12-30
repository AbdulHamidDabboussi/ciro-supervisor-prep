// Scheduling and the readiness estimate. Pure functions: the numbers people will act on
// should be testable without a database.

const DAY = 86_400_000
export const STEPS = [1, 3, 7, 16, 35]

/** Next review after an answer. Intervals shrink so everything returns before the exam. */
export function schedule(prevStage: number | null, correct: boolean, now: Date, examDate: string | null) {
  const stage = correct ? Math.min((prevStage ?? -1) + 1, STEPS.length - 1) : 0
  let days = correct ? STEPS[stage] : 0.5
  if (examDate) {
    const left = (Date.parse(`${examDate}T00:00:00Z`) - now.getTime()) / DAY
    if (left > 0) days = Math.min(days, Math.max(0.5, left / 3))
  }
  return { stage, due: new Date(now.getTime() + days * DAY) }
}

export const MIN_TOTAL = 60
export const MIN_PER_SECTION = 5
const SHRINK = 4

export interface SectionTally {
  n: number
  weight: number
  seen: number
  correct: number
}
export type Readiness =
  | { ready: false; answered: number; needed: number; thin: number[] }
  | { ready: true; low: number; high: number; answered: number; weakest: number }

/**
 * Expected score on a paper with this blueprint, as a range that should hold four times
 * in five if practice questions behave like the real ones. First attempts only. It is not
 * a pass prediction: the pass mark is not published.
 */
export function readiness(tallies: SectionTally[]): Readiness {
  const answered = tallies.reduce((s, t) => s + t.seen, 0)
  const thin = tallies.filter((t) => t.seen < MIN_PER_SECTION).map((t) => t.n)
  if (answered < MIN_TOTAL || thin.length) return { ready: false, answered, needed: Math.max(0, MIN_TOTAL - answered), thin }
  const overall = tallies.reduce((s, t) => s + t.correct, 0) / answered
  const paper = tallies.reduce((s, t) => s + t.weight, 0)
  let mean = 0
  let variance = 0
  let weakest = { n: 0, loss: -1 }
  for (const t of tallies) {
    const p = (t.correct + SHRINK * overall) / (t.seen + SHRINK)
    const w = t.weight / paper
    mean += w * p
    // Uncertainty in our estimate, plus the luck of one particular paper.
    variance += w * w * ((p * (1 - p)) / (t.seen + SHRINK)) + (t.weight * p * (1 - p)) / (paper * paper)
    if (w * (1 - p) > weakest.loss) weakest = { n: t.n, loss: w * (1 - p) }
  }
  const half = 1.28 * Math.sqrt(variance)
  const pct = (x: number) => Math.round(100 * Math.min(1, Math.max(0, x)))
  return { ready: true, low: pct(mean - half), high: pct(mean + half), answered, weakest: weakest.n }
}
