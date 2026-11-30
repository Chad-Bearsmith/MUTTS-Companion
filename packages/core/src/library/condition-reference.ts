import { isConditionAutomation } from '../domain/condition-automation.ts'
import type { ConditionAutomation } from '../domain/condition-automation.ts'
import { hasShape, isNamed, isObject } from '../domain/sheet-validation.ts'
import { referenceSearchTerms } from './reference.ts'

export const conditionKinds = ['Bane', 'Boon'] as const
export type ConditionKind = typeof conditionKinds[number]

export interface ConditionDefinition {
  id: string
  kind: ConditionKind
  label: string
  ruleText: string
  automation?: ConditionAutomation
}

export function isConditionDefinition(value: unknown, automation = false): value is ConditionDefinition {
  const keys = ['id', 'kind', 'label', 'ruleText']
  if (automation && isObject(value) && isConditionAutomation(value.automation)) keys.push('automation')
  return hasShape(value, keys) &&
    (value.kind === 'Bane' || value.kind === 'Boon') &&
    typeof value.id === 'string' && /^condition\.(bane|boon)\.[a-z][a-z0-9-]*$/.test(value.id) &&
    value.id.startsWith(`condition.${value.kind.toLowerCase()}.`) &&
    isNamed(value.label) && isNamed(value.ruleText)
}

export function loadConditionReference(value: unknown) {
  if (!hasShape(value, ['id', 'schemaVersion', 'contentVersion', 'rulesRevision', 'rules', 'conditions'])) {
    throw new Error('The condition reference file is invalid.')
  }
  const { id, schemaVersion, contentVersion, rulesRevision, rules, conditions } = value
  if (id !== 'mutts.conditions' || schemaVersion !== 1 ||
      typeof contentVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(contentVersion) ||
      typeof rulesRevision !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(rulesRevision) ||
      !Array.isArray(rules) || !rules.length || !rules.every(isNamed) ||
      !Array.isArray(conditions) || !conditions.every((condition): condition is ConditionDefinition => isConditionDefinition(condition)) ||
      !conditionKinds.every((kind) => conditions.some((condition) => condition.kind === kind))) {
    throw new Error('The condition reference file is invalid.')
  }
  if (new Set(conditions.map(({ id: conditionId }) => conditionId)).size !== conditions.length) {
    throw new Error('The condition reference contains duplicate IDs.')
  }
  return { id, schemaVersion, contentVersion, rulesRevision, rules, conditions }
}

export function findConditions(conditions: readonly ConditionDefinition[], query: string, kind: ConditionKind | '') {
  const terms = referenceSearchTerms(query)
  return conditions.filter((condition) => {
    if (kind && condition.kind !== kind) return false
    const searchable = `${condition.label} ${condition.kind} ${condition.ruleText}`.toLowerCase()
    return terms.every((term) => searchable.includes(term))
  })
}
