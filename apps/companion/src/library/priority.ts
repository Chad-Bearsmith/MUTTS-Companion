import type { Effect } from '@mutts/core/domain/play'
import { conditionId } from '@mutts/core/library/skill-totals'
import { conditionCatalogKey } from './core.ts'
import { conditionGroups } from './condition-groups.ts'
import { reduceSources } from './removal.ts'

// Banes → Compel X and Controlled by X. Only the affected participant breaks ties.
export function priorityChoices(effects: Effect[]) {
  const groups = conditionGroups(effects)
  return ['condition.bane.compel-x', 'condition.bane.controlled-by-x'].flatMap(id => {
    const active = groups.filter(g => g.magnitude > 0 && conditionId(g.entries[0], conditionCatalogKey) === id)
    const highest = Math.max(...active.map(g => g.magnitude))
    return active.length ? [{ id, active, choices: active.filter(g => g.magnitude === highest) }] : []
  })
}

export function fulfillPriority(effects: Effect[], key: string, protectedIds: Set<string>) {
  const group = priorityChoices(effects).find(row => row.choices.some(g => g.key === key))
  return group ? group.active.reduce((all, g) => reduceSources(all, g.key, 1, protectedIds), effects) : effects
}
