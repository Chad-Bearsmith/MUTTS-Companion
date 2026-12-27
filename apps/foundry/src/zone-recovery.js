// SRD 42 · Selections and Multiremoval. A partially applied Zone cannot
// be replaced. Keep every receipt and close only its unrecoverable picks.
import {stableId} from './card-history.js'
import {checkRoll} from './roll-status.js'

export function interruptedZones(message, visible) {
  const {rollCard: roll, history, selectedRecipients, removals} = message.flags.mutts
  if (!visible || !roll?.environmentTargets?.length) return []
  const records = Object.values(history ?? {})
  return roll.environmentTargets.flatMap((id, index) => {
    if (!selectedRecipients?.[id] || visible.has(id)) return []
    const keys = roll.effects.flatMap((effect, i) => {
      if (effect.action !== 'remove') return []
      const picks = roll.removals?.[id]?.[i] ?? removals?.[id]?.[i] ?? []
      return picks.map(pick => message.id+'_'+i+'_'+pick)
    })
    const pending = keys.filter(key => !records.some(r => r.key === key && r.selectionIds?.includes(id)))
    return pending.length && pending.length < keys.length ? [{id, number:index+1, pending}] : []
  })
}

export async function finishInterruptedZone(message, zone, visible, requireResponses) {
  const changes = {}
  for (const key of zone.pending) {
    changes['flags.mutts.history.'+await stableId(key+'missing')] = {
      key, selectionIds:[zone.id], label:'Failed', effectOutcome:'failure',
      details:'Failed · Environmental Zone unavailable',
    }
  }
  await requireResponses(message)
  checkRoll(message, zone.pending[0])
  const current = interruptedZones(message, visible()).find(r => r.id === zone.id)
  if (!globalThis.game.user.isGM || !current || JSON.stringify(current.pending) !== JSON.stringify(zone.pending))
    throw new Error('The Zone or its selections changed. Review the card again.')
  await message.update(changes)
}
