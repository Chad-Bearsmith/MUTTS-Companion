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
export const comparisons = { eq: 'equals', ne: 'does not equal', lt: 'less than', lte: 'at most', gt: 'greater than', gte: 'at least' } as const
export type ComparisonOperand = NumericOperand | { kind: 'result' }
export type Comparison = { left: ComparisonOperand; operator: keyof typeof comparisons; right: ComparisonOperand }
export type ConditionalResult = string | number | { kind: 'numeric'; value: ComparisonOperand }
export type ConditionalOutput = {
  cases: { id: string; match: 'all' | 'any'; tests: Comparison[]; output: ConditionalResult }[]
  otherwise: ConditionalResult
  unavailable: ConditionalResult
}

export function conditionalOperands(conditional: ConditionalOutput): ComparisonOperand[] {
  const outputs = [...conditional.cases.map(({ output }) => output), conditional.otherwise, conditional.unavailable]
  return [
    ...conditional.cases.flatMap(({ tests }) => tests.flatMap(({ left, right }) => [left, right])),
    ...outputs.flatMap((output) => typeof output === 'object' ? [output.value] : []),
  ]
}

function compare(left: number, operator: Comparison['operator'], right: number) {
  switch (operator) {
    case 'eq': return left === right
    case 'ne': return left !== right
    case 'lt': return left < right
    case 'lte': return left <= right
    case 'gt': return left > right
    case 'gte': return left >= right
  }
}

export function conditionalValue(result: number | undefined, conditional: ConditionalOutput,
  read: (operand: NumericOperand) => Result) {
  const operandValue = (operand: ComparisonOperand) => operand.kind === 'result' ? result : read(operand)
  const matches = ({ left, operator, right }: Comparison) => {
    const a = operandValue(left)
    const b = operandValue(right)
    return a == null || b == null ? undefined : compare(a, operator, b)
  }
  let output = conditional.unavailable
  if (result !== undefined) {
    output = conditional.otherwise
    for (const rule of conditional.cases) {
      const tests = rule.tests.map(matches)
      if (rule.match === 'all' ? tests.every(Boolean) : tests.some(Boolean)) {
        output = rule.output
        break
      }
      const resolvedFalse = rule.match === 'all' && tests.includes(false)
      if (!resolvedFalse && tests.includes(undefined)) {
        output = conditional.unavailable
        break
      }
    }
  }
  return typeof output === 'object' ? operandValue(output.value) ?? undefined : output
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
  return eligible.filter(({ kind }) => kind === 'number' || kind === 'calculated' || kind === 'conditional')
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
  const results = new Map<string, string | number | undefined>()
  const pending = new Set<string>()

  function calculate(field: LayoutField): string | number | undefined {
    if (results.has(field.id)) return results.get(field.id)
    if (pending.has(field.id)) return
    pending.add(field.id)
    const result = field.formula ? evaluateFormula(field.formula, read) : undefined
    const value = field.conditional ? conditionalValue(result, field.conditional, read) : field.formula ? result :
      readLayoutValue(sheet.layoutValues, scope, field, entryIds.has(field.id) ? entryId : undefined)
    const output = typeof value === 'number' || typeof value === 'string' && field.kind !== 'number' ? value : undefined
    pending.delete(field.id)
    results.set(field.id, output)
    return output
  }

  function read(operand: NumericOperand, original?: Result): Result {
    switch (operand.kind) {
      case 'constant': return operand.value
      case 'sheet': return sheetValues[operand.id]
      case 'entry': return entry[operand.id]
      case 'original': return original
      case 'field': {
        const field = fields.get(operand.id)
        const value = field && calculate(field)
        return typeof value === 'number' ? value : undefined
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
