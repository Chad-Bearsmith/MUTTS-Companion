import type { Skill } from '../domain/sheet.ts'
import type { EntityPlay } from '../domain/play.ts'
import { bareName } from '../domain/bound-name.ts'
import { findLinkedTag, tagVariableValue, type ReferencePack } from './reference.ts'

// Wealth & Rewards → Attached To X. Never cascade from an ambiguous name.
export function attachments(pack: ReferencePack, skills: readonly Skill[], root: Skill) {
  const transferable = (s: Skill) => s.tags.some(t => findLinkedTag(pack, t)?.id === 'reward-unique.transferable')
  if (!transferable(root)) return []
  const unique = skills.filter(s => transferable(s) && s.name === root.name).length === 1
  return skills.filter(s => s.id !== root.id && s.tags.some(t => {
    if (findLinkedTag(pack, t)?.id !== 'reward-unique.attached-to-x') return false
    const x = bareName(tagVariableValue(t, 'X'))
    return x !== '' && (x === root.id || (unique && x === root.name))
  }))
}

// Keep build entries and counters for exchange and review, even after the last use.
export function lostRewards(pack: ReferencePack, skills: readonly Skill[], state: EntityPlay) {
  const lost = new Set<string>()
  for (const skill of skills) {
    const spent = skill.tags.some(t => findLinkedTag(pack, t)?.id === 'reward.uses' &&
      state.trackers.some(c => c.id === 'auto:' + skill.id + '/' + t.id && c.automatic && c.count === 0))
    const exhausted = skill.tags.some(t => findLinkedTag(pack, t)?.id === 'reward-restriction.no-reset') &&
      skill.tags.some(t => state.effects.some(e => e.id === 'auto:' + skill.id + '/' + t.id && e.noReset && !e.current)) &&
      !skill.tags.some(t => state.effects.some(e => e.id === 'auto:' + skill.id + '/' + t.id && e.noReset && e.current))
    if (!spent && !exhausted) continue
    lost.add(skill.id)
    for (const item of attachments(pack, skills, skill)) lost.add(item.id)
  }
  return lost
}

export function rewardPoints(points: number, amount: number) {
  const result = points + Math.abs(amount)
  if (!Number.isSafeInteger(result)) throw new Error('Reward exceeds the Build Point limit.')
  return result
}
