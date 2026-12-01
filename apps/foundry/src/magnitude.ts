import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { packLockKey } from '@mutts/core/domain/sheet'
import type { Effect } from '@mutts/core/domain/play'
import { isEffectActive, conditionId, applyIncomingModifiers } from '@mutts/core/library/skill-totals'

// Passive Skills and Flaw Rules: a reduction affects every matching source.
export function sameCondition(a: Effect, b: Effect) {
  if (a.kind !== b.kind) return false
  const named = (e: Effect) => !e.catalog || (e.catalog.packId === 'mutts.conditions' && e.catalog.definitionId === 'condition.' + e.kind.toLowerCase() + '.z')
  if (a.catalog && b.catalog && packLockKey(a.catalog) !== packLockKey(b.catalog)) return false
  if (named(a) && named(b) && (a.catalog || b.catalog || (a.automatic && b.automatic)) && !a.target && !b.target)
    return effectDisplayName(a).trim().toLowerCase() === effectDisplayName(b).trim().toLowerCase()
  if (a.target !== b.target || (!a.target && a.variable !== b.variable)) return false
  if (!a.catalog || !b.catalog) return !a.catalog && !b.catalog && a.name === b.name
  return packLockKey(a.catalog) === packLockKey(b.catalog) && a.catalog.definitionId === b.catalog.definitionId
}

export function receipt(effect: Effect, sources: Effect[], catalogKey: string) {
  const applied = applyIncomingModifiers(effect, sources)
  if (conditionId(applied, catalogKey) !== 'condition.bane.fatigue') return applied
  // R25: apply Amplify/Reduce Fatigue once, on receipt.
  function amount(id: string) {
    const values = sources.filter(e => isEffectActive(e) && conditionId(e, catalogKey) === id)
    return values.length ? Math.max(...values.map(e => e.current)) + values.length - 1 : 0
  }
  const current = Math.max(0, applied.current + amount('condition.bane.amplify-fatigue') - amount('condition.boon.reduce-fatigue'))
  if (!Number.isSafeInteger(current)) throw new Error('Magnitude out of range.')
  return { ...applied, current, baseline: applied.static ? current : null }
}
