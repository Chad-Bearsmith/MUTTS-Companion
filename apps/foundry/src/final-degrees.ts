// Skill Rules → Final Degrees of Success, Criticals and Magnitude.
// The table supplies opposition, the Critical choice and each effect's adjustment.
export function finalDegrees(initial: number, opposing: number, adjustment: number,
  critical: 'success' | 'failure' | null, condition: boolean) {
  const adjusted = initial - Math.max(0, opposing) + adjustment
  if (![initial, opposing, adjustment, adjusted].every(Number.isSafeInteger)) return null
  const degrees = critical === 'success' ? Math.max(0, adjusted) :
    critical === 'failure' ? Math.min(0, adjusted) : adjusted
  const positive = Math.max(0, degrees)
  return { degrees, amount: condition ? Math.ceil(positive / 5) : positive }
}
