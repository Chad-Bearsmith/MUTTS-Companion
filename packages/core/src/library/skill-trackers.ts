import { tagDisplayName } from '../domain/bound-name.ts'
import type { SkillTracker } from '../domain/play.ts'
import type { IndependentSkill, Skill } from '../domain/sheet.ts'
import { findLinkedTag, tagVariableValue } from './reference.ts'
import type { ReferencePack } from './reference.ts'

// Independent Tags → Autonomous N. This identifies the separate pool; AP gained remains table-entered.
export function hasAutonomousTag(pack: ReferencePack, skill: IndependentSkill) {
  return skill.tags.some((tag) => findLinkedTag(pack, tag)?.id === 'independent.autonomous-n')
}

// Restriction Tags → N Charges; Wealth & Rewards → N Uses; designer decision R13.
export function automaticCounters(skills: readonly Skill[], trackers: readonly SkillTracker[], pack: ReferencePack) {
  const prior = new Map(trackers.filter(({ automatic }) => automatic).map((tracker) => [tracker.id, tracker]))
  const counters = trackers.filter(({ automatic }) => !automatic)
  for (const skill of skills) {
    for (const tag of skill.tags) {
      const definition = findLinkedTag(pack, tag)?.id
      if (definition !== 'restriction.charges' && definition !== 'reward.uses') continue
      const binding = tagVariableValue(tag, 'N')
      const n = Number(binding)
      if (!/^\+?\d+$/.test(binding) || n < 1 || n > 10) continue
      const id = `auto:${skill.id}/${tag.id}`
      counters.push({
        id, name: tagDisplayName(tag), skillId: skill.id, skillName: skill.name, automatic: true, resetTo: n,
        count: Math.min(prior.get(id)?.count ?? n, n), scope: definition === 'restriction.charges' ? 'Combat or scene' : 'Persistent',
      })
    }
  }
  return counters
}
