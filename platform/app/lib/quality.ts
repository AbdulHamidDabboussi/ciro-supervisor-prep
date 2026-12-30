// Checks on the *shape* of a multiple-choice question: can it be answered without
// knowing the material? The original pipeline checked facts, never this.

export type Key = 'A' | 'B' | 'C' | 'D'
export const KEYS: Key[] = ['A', 'B', 'C', 'D']
export interface Shape {
  options: Record<Key, string>
  answer: Key
  rationale: string
}

/**
 * How much longer than every wrong option a key may be. Chosen so that the questions left
 * after flagging stay under MAX_LONGEST_SCORE: at 1.15 the Retail bank still scored 43%.
 */
export const LENGTH_CUE = 1.08
/** Guessing scores 25%. Above this, "pick the longest" is a usable exam strategy. */
export const MAX_LONGEST_SCORE = 0.35

export function lengthRatio(q: Shape) {
  const others = KEYS.filter((k) => k !== q.answer).map((k) => q.options[k].length)
  return q.options[q.answer].length / Math.max(...others)
}

export function flagsFor(q: Shape): string[] {
  const flags: string[] = []
  if (lengthRatio(q) > LENGTH_CUE) flags.push('length-cue')
  // "Option B is the trap": correct today, wrong the moment options are shuffled.
  if (/\bOptions?\s+[A-D]\b|\([A-D]\)|(^|[.;:]\s+)[A-D]\s+[a-z]+s\b/.test(q.rationale)) flags.push('letter-refs')
  return flags
}

/** Expected score of someone who always picks the longest option (ties split). */
export function longestScore(items: Shape[]) {
  if (!items.length) return 0
  let score = 0
  for (const q of items) {
    const max = Math.max(...KEYS.map((k) => q.options[k].length))
    const longest = KEYS.filter((k) => q.options[k].length === max)
    if (longest.includes(q.answer)) score += 1 / longest.length
  }
  return score / items.length
}
