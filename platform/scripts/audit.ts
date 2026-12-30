// npm run audit : how much of each bank can be answered from the shape of the options?
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flagsFor, lengthRatio, longestScore, MAX_LONGEST_SCORE } from '../app/lib/quality.ts'

const repo = join(import.meta.dirname, '../..')
const registry = JSON.parse(readFileSync(join(repo, 'exams.json'), 'utf8'))
let bad = false
for (const e of registry.exams) {
  const qs = JSON.parse(readFileSync(join(repo, e.root, e.files.bank), 'utf8')).questions
  const score = longestScore(qs)
  const flagged = (f: string) => qs.filter((q: any) => flagsFor(q).includes(f)).length
  const median = qs.map(lengthRatio).sort((a: number, b: number) => a - b)[qs.length >> 1]
  console.log(`\n${e.name}: ${qs.length} questions`)
  console.log(`  always picking the longest option scores ${(score * 100).toFixed(1)}% (guessing: 25%, limit: ${MAX_LONGEST_SCORE * 100}%)`)
  console.log(`  correct option vs longest wrong option, median length ratio: ${median.toFixed(2)}`)
  const usable = qs.filter((q: any) => !flagsFor(q).includes('length-cue'))
  console.log(`  after setting flagged questions aside: ${usable.length} left, longest-option score ${(longestScore(usable) * 100).toFixed(1)}%`)
  console.log(`  flagged length-cue: ${flagged('length-cue')}, explanations naming option letters: ${flagged('letter-refs')}`)
  if (score > MAX_LONGEST_SCORE) bad = true
}
process.exitCode = bad ? 1 : 0
