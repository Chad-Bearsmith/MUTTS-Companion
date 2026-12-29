import type { Effect } from '@mutts/core/domain/play'
import type { conditionTargetKind, skillTargets } from '@mutts/core/library/automatic-play'

type Targets = ReturnType<typeof skillTargets>

export function conditionTargets(targets: Targets, automation: Effect['automation'], coreKind: ReturnType<typeof conditionTargetKind>) {
  if (coreKind !== 'skill') targets = targets.filter(t => !t.passive)
  if (automation?.target === 'skill') return targets.filter(({ detail }) => detail === 'Skill')
  if (automation?.target === 'function') return targets.filter(({ detail }) => detail === 'Function')
  if (automation?.target === 'tag' || automation?.target === 'chosen') {
    const families = new Map<string, Targets[number]>()
    for (const option of targets.filter(({ detail }) => detail === 'Tag')) {
      const id = option.id.split('?')[0]
      if (id === option.id) continue
      const family = families.get(id)
      const label = (option.baseLabel ?? option.label) + ' (any variables)'
      families.set(id, { ...option, id, label: family?.label ?? label,
        affected: [...new Set([...(family?.affected ?? []), ...option.affected])] })
    }
    return [...(automation.target === 'tag' ? targets.filter(({ detail }) => detail === 'Tag') : targets), ...families.values()]
  }
  return coreKind === 'skill'
    ? targets.filter(({ detail, id }) => detail === 'Skill' && id !== 'skill:health' && id !== 'skill:stamina') : targets
}
