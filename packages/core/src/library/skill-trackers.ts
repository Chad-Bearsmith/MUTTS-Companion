import { boundRestriction } from './build-cost.ts'
import { tagDisplayName } from '../domain/bound-name.ts'
import type { SkillTracker } from '../domain/play.ts'
import type { IndependentSkill, Skill } from '../domain/sheet.ts'
import { findLinkedTag, hasTagBinding, tagVariableValue } from './reference.ts'
import type { ReferencePack } from './reference.ts'

// Independent Tags → Autonomous N. A malformed or unbound N grants nothing.
export function autonomousAmount(pack: ReferencePack, skill: Skill) {
  if (skill.function !== 'Independent') return 0
  const tag = skill.tags.find(t => findLinkedTag(pack,t)?.id === 'independent.autonomous-n')
  const n = tag && Number(tagVariableValue(tag,'N'))
  return n && Number.isSafeInteger(n) && n > 0 ? n : 0
}

export function hasAutonomousTag(pack: ReferencePack, skill: IndependentSkill) {
  return skill.tags.some((tag) => findLinkedTag(pack, tag)?.id === 'independent.autonomous-n')
}

export function independentPools(pack: ReferencePack, owner: IndependentSkill) {
  const selfDirected = owner.tags.some(tag => findLinkedTag(pack, tag)?.id === 'independent.self-directed')
  // Legacy AP overrides round-trip in backups. Only [Autonomous N] grants a pool.
  const own = hasAutonomousTag(pack, owner)
  return { own, parent: !selfDirected }
}

// N Free refreshes on the owner’s turn. R13 limits Charges and Uses to ten.
export function automaticCounters(skills: readonly Skill[], trackers: readonly SkillTracker[], pack: ReferencePack) {
  const prior = new Map(trackers.filter(({ automatic }) => automatic).map((tracker) => [tracker.id, tracker]))
  const counters = trackers.filter(({ automatic }) => !automatic)
  for (const skill of skills) {
    const nested = skill.tags.flatMap(tag => boundRestriction(pack, tag) ?? [])
    for (const tag of [...skill.tags, ...nested]) {
      const linked = findLinkedTag(pack, tag)
      const definition = linked?.id
      const free = definition === 'unique.n-free'
      const id = `auto:${skill.id}/${tag.id}`
      const previous = prior.get(id)
      if (!free && definition !== 'restriction.charges' && definition !== 'reward.uses') {
        if (!linked && tag.reference && previous) counters.push(previous)
        continue
      }
      const binding = tagVariableValue(tag, 'N')
      const bounds = linked?.parameters.find(parameter => parameter.name === 'N')
      if (bounds && !hasTagBinding(binding, bounds)) {
        if (previous) counters.push(previous)
        continue
      }
      const n = Number(binding)
      if (!/^\+?\d+$/.test(binding) || !Number.isSafeInteger(n) || n < 1) continue
      counters.push({
        id, name: tagDisplayName(tag), skillId: skill.id, skillName: skill.name, automatic: true, resetTo: n,
        count: Math.min(prior.get(id)?.count ?? n, n), scope: free ? 'Turn' : definition === 'restriction.charges' ? 'Combat or scene' : 'Persistent',
      })
    }
  }
  return counters
}

// Action Points & Independent Skills. Both entities contribute at least one AP to a split.
export function splitAPRange(cost: number, own: number, parent: number) {
  const min = Math.max(1, cost - parent)
  const max = Math.min(own, cost - 1)
  return Number.isSafeInteger(cost) && min <= max ? { min, max } : null
}
