import { effectIndex } from './flaw-triggers.js'

// A selected recipient needs a receipt for each effect, including every declared Remove pick.
export function pendingEffects(messageId, roll, selected, history, removals) {
  if ((roll.delay && !roll.delay.released) || (roll.criticalChoiceRequired && !roll.criticalChoice)) return true
  const targets = Object.keys(selected ?? {}).filter((id) => selected[id])
  return roll.effects?.some((effect, i) => {
    const records = history.filter((r) => effectIndex(messageId, r.key, roll) === i)
    if (!targets.length) return !records.length
    return targets.some((id) => {
      const picks = effect.action === 'remove' && (roll.removals?.[id]?.[i] ?? removals?.[id]?.[i])
      if (Array.isArray(picks)) return picks.some((p) => !records.some((r) => r.key === messageId + '_' + i + '_' + p))
      return !records.some((r) => r.selectionIds?.includes(id))
    })
  })
}
