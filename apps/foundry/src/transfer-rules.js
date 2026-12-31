import { effectIndex } from './flaw-triggers.js'

// Released table declarations include older cards with an empty, explicit target list.
// Missing or hidden scene tokens still have IDs and must use ordinary resolution.
export function tableRoll(id,flags) {
  const roll=flags?.rollCard
  return !!(roll?.effects?.length && roll.eventScope==='table' && Array.isArray(roll.declaredTargets) &&
    !roll.declaredTargets.length && !roll.triggerMessage && !roll.selfTarget && !roll.deploymentCombat &&
    !Object.values(flags.selectedRecipients??{}).some(Boolean) && !Object.keys(flags.requestedTokens??{}).length &&
    !Object.values(flags.history??{}).some(r=>effectIndex(id,r.key,roll)!==undefined))
}

export function tableOutcomes(roll) {
  return roll.effects.length>1 || roll.multiremoval || roll.automatic ||
    roll.tags?.some(name=>/^(Explosive|Multitarget|All Targets)\b/i.test(name) ||
      (/^\d+ Targets$/i.test(name) && Number.parseInt(name,10)>1))
    ? ['Failure','Mixed','Success'] : ['Failure','Success']
}

// A selected recipient needs a receipt for each effect, including every declared Remove pick.
export function pendingEffects(messageId, roll, selected, history, removals) {
  if ((roll.delay && !roll.delay.released) || (roll.criticalChoiceRequired && !roll.criticalChoice)) return true
  if (roll.delay?.noEligibleTargets) return false
  if (roll.taskRoll) return typeof roll.outcome!=='boolean'
  if (roll.tableOutcome && tableRoll(messageId,{rollCard:roll,selectedRecipients:selected,history}) &&
      tableOutcomes(roll).includes(roll.tableOutcome)) return false
  const targets = Object.keys(selected ?? {}).filter((id) => selected[id])
  return roll.effects?.some((effect, i) => {
    const records = history.filter((r) => effectIndex(messageId, r.key, roll) === i)
    if (!targets.length) return !records.length
    return targets.some((id) => {
      // Environmental Zones accept only the Remove part of a mixed Skill.
      if (effect.action !== 'remove' && roll.environmentTargets?.includes(id)) return false
      const picks = effect.action === 'remove' && (roll.removals?.[id]?.[i] ?? removals?.[id]?.[i])
      if (Array.isArray(picks)) return picks.some((p) => !records.some((r) => r.key === messageId + '_' + i + '_' + p))
      return !records.some((r) => r.selectionIds?.includes(id))
    })
  })
}
