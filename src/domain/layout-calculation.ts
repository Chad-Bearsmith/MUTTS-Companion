import { listKindOf, listPlacement, readLayoutValue } from './sheet-layout.ts'
import type { LayoutEntry, LayoutField, LayoutSection, SheetLayout, StandardSection } from './sheet-layout.ts'
import type { EntityPlay } from './play.ts'
import type { CharacterSheet } from './sheet.ts'
import { sheetTypeKey } from './sheet-type.ts'

export const sheetNumbers = {
  health: 'Health BP', stamina: 'Stamina BP',
  skillBP: 'Total non-Universal Skill BP', flawPoints: 'Total Flaw Points',
} as const

export const entryNumbers = {
  skills: { buildPoints: 'Skill Build Points' },
  flaws: { flawPoints: 'Flaw Points' },
  banes: { baseline: 'Static Magnitude', current: 'Current Magnitude' },
  boons: { baseline: 'Static Magnitude', current: 'Current Magnitude' },
  counters: { count: 'Current Count', resetTo: 'Reset Value' },
} as const

export const calculatedNativeFields: Partial<Record<StandardSection, readonly string[]>> = {
  universal: ['health', 'stamina'], trackers: ['defeatThreshold', 'apThreshold'],
  skills: ['total', 'magnitude', 'remainder'], flaws: ['magnitude'],
}

export const operations = {
  value: 'Use value', add: '+ Add', subtract: '− Subtract', multiply: '× Multiply', divide: '÷ Divide',
  min: 'Minimum', max: 'Maximum',
} as const

export type NumericOperand = { kind: 'constant'; value: number } |
  { kind: 'field' | 'sheet' | 'entry'; id: string } | { kind: 'original' }
export type NumericFormula = {
  operation: keyof typeof operations
  left: NumericOperand
  right?: NumericOperand
  round?: 'up' | 'down'
}
export type CalculationOverride = { scope: 'display' | 'rules'; formula: NumericFormula }
type Numbers = Partial<Record<string, number | null>>
type Result = number | null | undefined

export function sheetLayout(sheet: CharacterSheet) {
  return typeof sheet.sheetType === 'object' ? sheet.sheetType.definition.layout : undefined
}

export function sheetNumberValues(sheet: CharacterSheet): Numbers {
  return {
    health: sheet.health.buildPoints ?? sheet.health.total, stamina: sheet.stamina.buildPoints ?? sheet.stamina.total,
    skillBP: sheet.skills.reduce((sum, skill) => sum + (skill.buildPoints ?? 0), 0),
    flawPoints: sheet.flaws.reduce((sum, flaw) => sum + (flaw.flawPoints ?? 0), 0),
  }
}

export function entryNumberValues(section: LayoutSection, id: string | undefined, sheet: CharacterSheet, play?: EntityPlay): Numbers {
  if (!id) return {}
  switch (listKindOf(section)) {
    case 'skills': return { buildPoints: sheet.skills.find((entry) => entry.id === id)?.buildPoints }
    case 'flaws': return { flawPoints: sheet.flaws.find((entry) => entry.id === id)?.flawPoints }
    case 'banes':
    case 'boons': {
      const effect = play?.effects.find((entry) => entry.id === id)
      return { baseline: effect?.baseline, current: effect?.current }
    }
    case 'counters': {
      const counter = play?.trackers.find((entry) => entry.id === id)
      return { count: counter?.count, resetTo: counter?.resetTo }
    }
    default: return {}
  }
}

export function numericFields(sections: readonly LayoutSection[], section: LayoutSection, withinEntry: boolean) {
  const eligible = [...sections.flatMap((item) => item.fields ?? []),
    ...(withinEntry && section.kind !== 'custom' ? section.entryFields ?? [] : [])]
  return eligible.filter(({ kind }) => kind === 'number' || kind === 'calculated')
}

export function formulaOperands(formula: NumericFormula) {
  return formula.right ? [formula.left, formula.right] : [formula.left]
}

export function evaluateFormula(formula: NumericFormula, read: (operand: NumericOperand) => Result): number | undefined {
  const left = read(formula.left)
  if (left == null || !Number.isFinite(left)) return
  const right = formula.right && read(formula.right)
  if (formula.operation !== 'value' && (right == null || !Number.isFinite(right))) return
  const operand = right ?? 0
  let result: number
  switch (formula.operation) {
    case 'value': result = left; break
    case 'add': result = left + operand; break
    case 'subtract': result = left - operand; break
    case 'multiply': result = left * operand; break
    case 'divide': result = left / operand; break
    case 'min': result = Math.min(left, operand); break
    case 'max': result = Math.max(left, operand); break
  }
  if (!Number.isFinite(result)) return
  return formula.round === 'up' ? Math.ceil(result) : formula.round === 'down' ? Math.floor(result) : result
}

export function layoutCalculator(sheet: CharacterSheet, layout: SheetLayout, section: LayoutSection,
  entryId?: string, entry: Numbers = entryNumberValues(section, entryId, sheet)) {
  const scope = sheetTypeKey(sheet.sheetType)
  const sheetValues = sheetNumberValues(sheet)
  const entryIds = new Set(section.kind === 'custom' ? [] : section.entryFields?.map(({ id }) => id))
  const fields = new Map(numericFields(layout.sections, section, entryId !== undefined).map((field) => [field.id, field]))
  const results = new Map<string, Result>()
  const pending = new Set<string>()

  function calculate(field: LayoutField): Result {
    if (results.has(field.id)) return results.get(field.id)
    if (pending.has(field.id)) return
    pending.add(field.id)
    const result = field.kind === 'calculated' && field.formula
      ? evaluateFormula(field.formula, read)
      : readLayoutValue(sheet.layoutValues, scope, field, entryIds.has(field.id) ? entryId : undefined)
    const value = typeof result === 'number' ? result : undefined
    pending.delete(field.id)
    results.set(field.id, value)
    return value
  }

  function read(operand: NumericOperand, original?: Result): Result {
    switch (operand.kind) {
      case 'constant': return operand.value
      case 'sheet': return sheetValues[operand.id]
      case 'entry': return entry[operand.id]
      case 'original': return original
      case 'field': {
        const field = fields.get(operand.id)
        return field && calculate(field)
      }
    }
  }

  return { calculate, override: (formula: NumericFormula, original: Result) => evaluateFormula(formula, (operand) => read(operand, original)) }
}

export function calculationSection(sheet: CharacterSheet, kind: StandardSection, entry?: LayoutEntry) {
  const layout = sheetLayout(sheet)
  if (!layout) return
  const scope = sheetTypeKey(sheet.sheetType)
  const placed = entry && layout.sections.find((section) => section.kind === 'list' &&
    listKindOf(section) === kind && entry.layoutList === listPlacement(scope, section))
  return placed || layout.sections.find((section) => section.kind === 'standard' && section.id === kind)
}

export function overrideNumber(sheet: CharacterSheet, section: LayoutSection | undefined, id: string,
  original: number | null, view: 'display' | 'rules', entryId?: string, entry?: Numbers) {
  if (!section || section.kind === 'custom') return original
  const calculation = section.nativeFields?.find((field) => field.id === id)?.calculation
  const layout = sheetLayout(sheet)
  if (!calculation || (view === 'rules' && calculation.scope !== 'rules') || !layout) return original
  const number = layoutCalculator(sheet, layout, section, entryId, entry).override(calculation.formula, original)
  return number !== undefined && Number.isSafeInteger(number) && number >= 0 ? number : original
}
