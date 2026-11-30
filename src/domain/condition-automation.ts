import { hasShape, isObject } from './sheet-validation.ts'

export const conditionScopes = { all: 'All Skills', chosen: 'Choose Skill, Function or Tag', skill: 'Choose a Skill',
  function: 'Choose a Function', tag: 'Choose a Tag' } as const
export const conditionContexts = { any: 'All Contexts', ordinary: 'Standard Skill Totals', initiative: 'Initiative', 'other-target': 'Targeting Others' } as const
export const conditionAmounts = { current: 'Current Magnitude', static: 'Static Magnitude', starting: 'Starting Magnitude', fixed: 'Fixed Amount' } as const
export const conditionStacking = { normal: 'Standard MUTTS', additive: 'Additive across Conditions', sum: 'Additive per Instance' } as const
export const conditionCleanup = { standard: 'Standard Scene Cleanup', session: 'End Session', manual: 'Manual' } as const

export interface ConditionAutomation {
  target: keyof typeof conditionScopes
  context: keyof typeof conditionContexts
  basis: keyof typeof conditionAmounts
  factor: number
  offset: number
  stacking: keyof typeof conditionStacking
  cleanup: keyof typeof conditionCleanup
  incoming?: { kind: 'any' | 'Bane' | 'Boon'; direction: 'increase' | 'decrease'; entry: 'any' | 'static' | 'temporary'; definitionId: string; packId: string }
}

export const defaultConditionAutomation: ConditionAutomation = {
  target: 'all', context: 'any', basis: 'current', factor: 1, offset: 0, stacking: 'normal', cleanup: 'standard',
}

export function isConditionAutomation(value: unknown): value is ConditionAutomation {
  const fields = ['target', 'context', 'basis', 'factor', 'offset', 'stacking', 'cleanup']
  if (isObject(value) && Object.hasOwn(value, 'incoming')) {
    const incoming = value.incoming
    if (!hasShape(incoming, ['kind', 'direction', 'entry', 'definitionId', 'packId']) ||
        (incoming.kind !== 'any' && incoming.kind !== 'Bane' && incoming.kind !== 'Boon') ||
        (incoming.direction !== 'increase' && incoming.direction !== 'decrease') ||
        (incoming.entry !== 'any' && incoming.entry !== 'static' && incoming.entry !== 'temporary') ||
        typeof incoming.packId !== 'string' || (incoming.packId !== '' && !/^[a-z][a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(incoming.packId)) ||
        typeof incoming.definitionId !== 'string' ||
        (incoming.definitionId !== '' && !/^condition\.(bane|boon)\.[a-z][a-z0-9-]*$/.test(incoming.definitionId))) return false
    fields.push('incoming')
  }
  return hasShape(value, fields) &&
    typeof value.target === 'string' && Object.hasOwn(conditionScopes, value.target) &&
    typeof value.context === 'string' && Object.hasOwn(conditionContexts, value.context) &&
    typeof value.basis === 'string' && Object.hasOwn(conditionAmounts, value.basis) &&
    typeof value.factor === 'number' && Number.isFinite(value.factor) &&
    typeof value.offset === 'number' && Number.isSafeInteger(value.offset) &&
    typeof value.stacking === 'string' && Object.hasOwn(conditionStacking, value.stacking) &&
    typeof value.cleanup === 'string' && Object.hasOwn(conditionCleanup, value.cleanup)
}
