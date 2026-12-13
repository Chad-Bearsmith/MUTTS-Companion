// Skill Advancement → Training a Skill, Extended Downtime and Skill Improvement.
export function trainingCost(bp: number | null) {
  if (bp === null || !Number.isSafeInteger(bp) || bp < 0) return null
  const cost = 2 * 5 ** Math.max(0, Math.floor(bp / 50) - 1)
  return Number.isSafeInteger(cost) ? cost : null
}

export function trainingActivities(bp: number | null) {
  const price = trainingCost(bp)
  return price === null ? null : Math.ceil(price / 5)
}

export function improvementResult(die: number, target: number) {
  if (!Number.isSafeInteger(die) || die < 1 || die > 100 || !Number.isSafeInteger(target))
    throw new Error('Enter a D100 result from 1 to 100 and check the Skill Total.')
  const critical = die === 100 || die % 11 === 0
  const success = die <= target
  return { bp: (success ? 2 : 4) + Number(critical),
    outcome: (critical ? 'Critical ' : '') + (success ? 'Success' : 'Failure') }
}
