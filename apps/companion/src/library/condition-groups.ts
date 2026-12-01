import { effectDisplayName } from '@mutts/core/domain/bound-name'
import type { Effect } from '@mutts/core/domain/play'
import { packLockKey } from '@mutts/core/domain/sheet'
import { groupMagnitude, isEffectActive } from '@mutts/core/library/skill-totals'

// Passive Skills and Flaw Rules. Static and temporary sources keep their own state.
export function conditionKey(effect: Effect) {
  const definition = effect.catalog ? [packLockKey(effect.catalog), effect.catalog.definitionId] : [effect.name]
  return JSON.stringify([effect.kind, definition, effect.target ?? null, effect.target ? null : effect.variable ?? null])
}

export function conditionGroups(sources: readonly Effect[]) {
  const groups = new Map<string, Effect[]>()
  for (const effect of sources) {
    const key = conditionKey(effect)
    const group = groups.get(key)
    if (group) group.push(effect)
    else groups.set(key, [effect])
  }
  return [...groups].map(([key, entries]) => {
    const eligible = entries.filter(isEffectActive)
    const magnitude = entries[0].automation?.stacking === 'sum'
      ? eligible.reduce((total, effect) => total + effect.current, 0) : groupMagnitude(eligible)
    return { key, entries, magnitude, name: effectDisplayName(entries[0]) }
  })
}

// Reducing a Bane or Boon reduces each active, eligible source. Permanent sources are exempt.
export function reduceCondition(sources: Effect[], key: string, amount: number, protectedIds: ReadonlySet<string>) {
  if (!Number.isSafeInteger(amount) || amount < 1) return sources
  return sources.flatMap(source => {
    if (conditionKey(source) !== key || !isEffectActive(source) || protectedIds.has(source.id)) return [source]
    const current = Math.max(0, source.current - amount)
    return current || source.static ? [{ ...source, current }] : []
  })
}
