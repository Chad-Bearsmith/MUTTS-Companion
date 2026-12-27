// Basics & Dice Rules: doubles (including 100), roll under or equal, and digit reversal.
export function reverseDie(die: number) {
  return die === 100 ? die : (die % 10) * 10 + Math.floor(die / 10)
}

export function resolveRoll(die: number, total: number, mode: string) {
  const reverse = reverseDie(die)
  const used = mode === 'advantage' ? Math.min(die, reverse) : mode === 'disadvantage' ? Math.max(die, reverse) : die
  return { used, critical: die === 100 || die % 11 === 0, degrees: total - used }
}

// Explain automatic sources separately from the player's situational choice.
// Advantage & Disadvantage apply once each, regardless of the number of sources.
export function modeReason(sources: string[], automatic: string, selected: string) {
  if (!sources.length) return ''
  const from = sources.join(' · ')
  if (automatic === 'Ordinary') return from + ' · Advantage and Disadvantage cancel'
  if (selected === 'Ordinary') return 'From ' + from
  if (selected === automatic) return from + ' · ' + selected + ' doesn’t stack'
  return selected + ' cancels ' + automatic + ' from ' + from
}

// Combat Rules → Initiative uses signed degrees, doubled on either Critical.
export function initiativeScore({ degrees, critical }: ReturnType<typeof resolveRoll>) {
  const score = degrees * (critical ? 2 : 1)
  if (!Number.isSafeInteger(score)) throw new Error('Initiative is out of range.')
  return score
}

// Action Points, including the general round-up rule for division.
export function staminaActionPoints(success: boolean, critical: boolean, finalDegrees: number) {
  return success ? (critical ? 3 : 2) + Math.ceil(finalDegrees / 25) : 2
}
