// Skill Rules → Final Degrees of Success, Criticals and Magnitude.
// The table supplies opposition, the Critical choice and each effect's adjustment.
export function finalDegrees(initial: number, opposing: number, adjustment: number,
  critical: 'success' | 'failure' | null, condition: boolean, rules: {weak?: boolean; minimal?: boolean} = {}) {
  const base = rules.weak && initial > 0 ? Math.ceil(initial / 2) : initial
  const adjusted = base - Math.max(0, opposing) + adjustment
  if (![initial, opposing, adjustment, adjusted].every(Number.isSafeInteger)) return null
  const bounded = critical === 'success' ? Math.max(0, adjusted) :
    critical === 'failure' ? Math.min(0, adjusted) : adjusted
  const degrees = rules.minimal ? Math.min(1, bounded) : bounded
  const positive = Math.max(0, degrees)
  return { degrees, amount: condition ? Math.ceil(positive / 5) : positive }
}
