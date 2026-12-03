import { tagDisplayName } from '../domain/bound-name.ts'
import type { SkillTracker } from '../domain/play.ts'
import type { IndependentSkill, Skill } from '../domain/sheet.ts'
import { findLinkedTag, hasTagBinding, tagVariableValue } from './reference.ts'
import type { ReferencePack } from './reference.ts'

// Independent Tags → Autonomous N. This identifies the separate pool; AP gained remains table-entered.
export function hasAutonomousTag(pack: ReferencePack, skill: IndependentSkill) {
  return skill.tags.some((tag) => findLinkedTag(pack, tag)?.id === 'independent.autonomous-n')
}

// N Free refreshes on the owner’s turn. R13 limits Charges and Uses to ten.
export function automaticCounters(skills: readonly Skill[], trackers: readonly SkillTracker[], pack: ReferencePack) {
  const prior = new Map(trackers.filter(({ automatic }) => automatic).map((tracker) => [tracker.id, tracker]))
  const counters = trackers.filter(({ automatic }) => !automatic)
  for (const skill of skills) {
    for (const tag of skill.tags) {
      const linked = findLinkedTag(pack, tag)
      const definition = linked?.id
      const free = definition === 'unique.n-free'
      if (!free && definition !== 'restriction.charges' && definition !== 'reward.uses') continue
      const binding = tagVariableValue(tag, 'N')
      const bounds = linked?.parameters.find(parameter => parameter.name === 'N')
      if (bounds && !hasTagBinding(binding, bounds)) continue
      const n = Number(binding)
      if (!/^\+?\d+$/.test(binding) || !Number.isSafeInteger(n) || n < 1 || (!free && n > 10)) continue
      const id = `auto:${skill.id}/${tag.id}`
      counters.push({
        id, name: tagDisplayName(tag), skillId: skill.id, skillName: skill.name, automatic: true, resetTo: n,
        count: Math.min(prior.get(id)?.count ?? n, n), scope: free ? 'Turn' : definition === 'restriction.charges' ? 'Combat or scene' : 'Persistent',
      })
    }
  }
  return counters
}
