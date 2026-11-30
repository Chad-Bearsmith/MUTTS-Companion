// Basics & Dice Rules: doubles (including 100), roll under or equal, and digit reversal.
export function resolveRoll(die: number, total: number, mode: string) {
  const reverse = die === 100 ? die : (die % 10) * 10 + Math.floor(die / 10)
  const used = mode === 'advantage' ? Math.min(die, reverse) : mode === 'disadvantage' ? Math.max(die, reverse) : die
  return { used, critical: die === 100 || die % 11 === 0, degrees: total - used }
}
