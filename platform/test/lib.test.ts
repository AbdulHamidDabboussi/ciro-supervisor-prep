import { describe, expect, it } from 'vitest'
import { assemble, shortfall } from '../app/lib/form.ts'
import { MIN_TOTAL, readiness, schedule } from '../app/lib/learning.ts'
import { flagsFor, longestScore } from '../app/lib/quality.ts'

const q = (options: string[], answer: any, rationale = '') => ({ options: { A: options[0], B: options[1], C: options[2], D: options[3] }, answer, rationale }) as any

describe('quality', () => {
  it('flags a key that stands out by length, not one that is merely longest', () => {
    expect(flagsFor(q(['x'.repeat(50), 'x'.repeat(20), 'x'.repeat(20), 'x'.repeat(20)], 'A'))).toContain('length-cue')
    expect(flagsFor(q(['x'.repeat(21), 'x'.repeat(20), 'x'.repeat(20), 'x'.repeat(20)], 'A'))).toEqual([])
  })
  it('flags explanations that would break if options were shuffled', () => {
    expect(flagsFor(q(['a', 'b', 'c', 'd'], 'A', 'Option B is the trap.'))).toContain('letter-refs')
    expect(flagsFor(q(['a', 'b', 'c', 'd'], 'A', 'A dealer must act fairly.'))).not.toContain('letter-refs')
  })
  it('scores four equal options as a coin toss', () => expect(longestScore([q(['aa', 'bb', 'cc', 'dd'], 'C')])).toBe(0.25))
})

describe('paper assembly', () => {
  const sections = [{ n: 1, weight: 6 }, { n: 2, weight: 4 }]
  const pool = [
    ...Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, section: 1, set_key: null })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, section: 1, set_key: 'S' })),
    ...Array.from({ length: 5 }, (_, i) => ({ id: `b${i}`, section: 2, set_key: null })),
  ]
  it('fills every section exactly, keeps sets whole, repeats nothing', () => {
    for (let i = 0; i < 50; i++) {
      const f = assemble(pool, sections, 4)
      expect(f.filter((x) => x.section === 1)).toHaveLength(6)
      expect(f.filter((x) => x.section === 2)).toHaveLength(4)
      expect(new Set(f.map((x) => x.id)).size).toBe(10)
      const at = f.findIndex((x) => x.set_key)
      expect(f.slice(at, at + 4).map((x) => x.id)).toEqual(['s0', 's1', 's2', 's3'])
    }
  })
  it('uses unseen questions first', () => {
    const seen = new Set(['b0'])
    expect(assemble(pool, sections, 0, seen).some((x) => x.id === 'b0')).toBe(false)
  })
  it('says which section is short', () => expect(shortfall(pool, [{ n: 2, weight: 7 }])).toEqual([{ n: 2, missing: 2 }]))
})

describe('schedule', () => {
  const now = new Date('2027-01-01T00:00:00Z')
  const days = (d: Date) => (d.getTime() - now.getTime()) / 864e5
  it('spaces out right answers and resets on a miss', () => {
    expect(schedule(null, true, now, null)).toMatchObject({ stage: 0 })
    expect(days(schedule(1, true, now, null).due)).toBe(7)
    expect(schedule(3, false, now, null).stage).toBe(0)
  })
  it('never schedules past the exam', () => expect(days(schedule(3, true, now, '2027-01-10').due)).toBe(3))
  it('ignores an exam date in the past', () => expect(days(schedule(3, true, now, '2026-12-01').due)).toBe(35))
})

describe('readiness', () => {
  const nine = (seen: number, correct: number) => Array.from({ length: 9 }, (_, i) => ({ n: i + 1, weight: 10, seen, correct }))
  it('stays silent without enough answers in every section', () => {
    expect(readiness(nine(6, 5)).ready).toBe(false)
    const t = nine(20, 15)
    t[3] = { ...t[3], seen: 2, correct: 1 }
    expect(readiness(t)).toMatchObject({ ready: false, thin: [4] })
    expect(MIN_TOTAL).toBe(60)
  })
  it('weights by blueprint', () => {
    const r = readiness([{ n: 1, weight: 90, seen: 40, correct: 36 }, { n: 2, weight: 10, seen: 40, correct: 4 }])
    if (!r.ready) throw new Error()
    expect((r.low + r.high) / 2).toBeGreaterThan(75)
  })
  it('its range holds about four times in five', () => {
    // Simulate learners with known ability, estimate from 15 answers a section, then sit a 90-question paper.
    let seed = 7
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
    let hit = 0
    const N = 3000
    for (let i = 0; i < N; i++) {
      const base = 0.5 + rnd() * 0.4
      const p = Array.from({ length: 9 }, () => Math.min(0.97, Math.max(0.2, base + (rnd() - 0.5) * 0.25)))
      const draw = (n: number, x: number) => Array.from({ length: n }, () => +(rnd() < x)).reduce((a, b) => a + b, 0)
      const r = readiness(p.map((x, j) => ({ n: j + 1, weight: 10, seen: 15, correct: draw(15, x) })))
      if (!r.ready) throw new Error()
      const score = (100 * p.reduce((s, x) => s + draw(10, x), 0)) / 90
      if (score >= r.low - 0.5 && score <= r.high + 0.5) hit++
    }
    expect(hit / N).toBeGreaterThan(0.76)
    expect(hit / N).toBeLessThan(0.88)
  })
})
