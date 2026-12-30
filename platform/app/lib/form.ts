// Builds one mock paper from a blueprint. Works for any exam: it only knows
// sections, weights and shared-scenario sets.

export interface Pickable {
  id: string
  section: number
  set_key: string | null
}

export function shuffle<T>(xs: T[], rnd = Math.random): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Sections that cannot fill their share of a paper, with how many questions they lack. */
export function shortfall(pool: Pickable[], sections: { n: number; weight: number }[]) {
  return sections
    .map((s) => ({ n: s.n, missing: s.weight - pool.filter((p) => p.section === s.n).length }))
    .filter((s) => s.missing > 0)
}

/**
 * Picks `weight` questions per section. Sets stay whole and in order, up to `setBudget`
 * questions overall. `seen` items are used only when a section runs out of unseen ones.
 */
export function assemble<T extends Pickable>(
  pool: T[],
  sections: { n: number; weight: number }[],
  setBudget: number,
  seen: Set<string> = new Set(),
  rnd = Math.random,
): T[] {
  const room = new Map(sections.map((s) => [s.n, s.weight]))
  const picked = new Map<number, T[][]>(sections.map((s) => [s.n, []]))
  const sets = new Map<string, T[]>()
  for (const p of pool) if (p.set_key) sets.set(p.set_key, [...(sets.get(p.set_key) ?? []), p])

  const freshFirst = <B,>(blocks: B[], isSeen: (b: B) => boolean) => {
    const s = shuffle(blocks, rnd)
    return [...s.filter((b) => !isSeen(b)), ...s.filter(isSeen)]
  }

  let budget = setBudget
  for (const block of freshFirst([...sets.values()], (b) => b.some((q) => seen.has(q.id)))) {
    const n = block[0].section
    if (block.length > budget || block.length > (room.get(n) ?? 0)) continue
    picked.get(n)!.push([...block].sort((a, b) => a.id.localeCompare(b.id)))
    room.set(n, room.get(n)! - block.length)
    budget -= block.length
  }
  for (const s of sections) {
    const singles = freshFirst(pool.filter((p) => p.section === s.n && !p.set_key), (q) => seen.has(q.id))
    const take = singles.slice(0, room.get(s.n)!)
    if (take.length < room.get(s.n)!) throw new Error(`Section ${s.n} has too few questions for a paper`)
    picked.get(s.n)!.push(...take.map((q) => [q]))
  }
  return sections.flatMap((s) => shuffle(picked.get(s.n)!, rnd).flat())
}
