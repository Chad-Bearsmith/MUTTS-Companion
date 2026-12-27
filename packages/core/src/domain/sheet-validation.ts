import { calculatedNativeFields, comparisons, conditionalOperands, entryNumbers, formulaOperands, numericFields, operations, sheetNumbers } from './layout-calculation.ts'
import type { ComparisonOperand, ConditionalOutput, NumericFormula, NumericOperand } from './layout-calculation.ts'
import { nativeSheetFields } from './native-sheet-fields.ts'
import type { NativeFieldSetting } from './native-sheet-fields.ts'
import type { StandardSection } from './sheet-layout.ts'
import { fieldKinds, isListKind, isListPlacement, layoutId, layoutScopePattern, playControls, standardSections, summaryPositions, visibilityChoices } from './sheet-layout.ts'
import type { LayoutField, LayoutSection, LayoutValue, SavedLayoutValue, SheetLayout } from './sheet-layout.ts'
import { creationPackages, enemyThreats, enemyTiers } from './sheet-type.ts'
import type { SheetType, SheetTypeDefinition } from './sheet-type.ts'
import { skillFunctions, tagCategories } from './sheet.ts'
import type { CharacterSheet, Flaw, IndependentBuild, ManualTag, PackLock, Skill, SubordinateSkill, TagReference, UniversalSkill } from './sheet.ts'

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function containsOnly(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every((key) => keys.includes(key))
}

export function hasShape(value: unknown, keys: string[]): value is Record<string, unknown> {
  return isObject(value) && Object.keys(value).length === keys.length && containsOnly(value, keys)
}

export function isId(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value)
}

export function isNumberEntry(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
}

export function isNamed(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function isList<T extends { id: string }>(value: unknown, valid: (entry: unknown) => entry is T): value is T[] {
  return Array.isArray(value) && value.every(valid) &&
    new Set(value.map((entry) => entry.id)).size === value.length
}

const lockFields = ['packId', 'contentVersion', 'rulesRevision']

export function hasPackIdentity(value: Record<string, unknown>): value is Record<string, unknown> & Pick<PackLock, 'packId' | 'contentVersion'> {
  return typeof value.packId === 'string' && /^[a-z][a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(value.packId) &&
    typeof value.contentVersion === 'string' && /^\d+\.\d+\.\d+$/.test(value.contentVersion)
}

function hasPackFields(value: Record<string, unknown>) {
  return hasPackIdentity(value) &&
    typeof value.rulesRevision === 'string' && /^sha256:[a-f0-9]{64}$/.test(value.rulesRevision)
}

export function isPackLock(value: unknown): value is PackLock {
  return hasShape(value, lockFields) && hasPackFields(value)
}

export function isSelectedPackList(value: unknown): value is PackLock[] {
  return Array.isArray(value) && value.every(isPackLock) &&
    value.every(({ packId }) => !packId.startsWith('mutts.')) &&
    new Set(value.map(({ packId }) => packId)).size === value.length
}

function isTagReference(value: unknown): value is TagReference {
  return hasShape(value, [...lockFields, 'definitionId', 'snapshot']) && hasPackFields(value) &&
    typeof value.definitionId === 'string' && /^[a-z][a-z0-9-]+\.[a-z][a-z0-9-]+$/.test(value.definitionId) &&
    hasShape(value.snapshot, ['label', 'description', 'section', 'printedCost', 'attribution']) &&
    Object.values(value.snapshot).every(isNamed)
}

export function isTag(value: unknown, depth = 0): value is ManualTag {
  const fields = ['id', 'label', 'category', 'variables']
  if (isObject(value) && Object.hasOwn(value, 'reference')) {
    if (!isTagReference(value.reference) || value.category === null) return false
    fields.push('reference')
  }
  if (isObject(value) && Object.hasOwn(value, 'cost')) {
    if (Object.hasOwn(value, 'reference') || (value.cost !== null && !Number.isSafeInteger(value.cost))) return false
    fields.push('cost')
  }
  if (isObject(value) && Object.hasOwn(value, 'creditConfirmed')) {
    if (!Object.hasOwn(value, 'reference') || typeof value.creditConfirmed !== 'boolean') return false
    fields.push('creditConfirmed')
  }
  if (isObject(value) && Object.hasOwn(value, 'whenTarget')) {
    const target=value.whenTarget
    if (!isObject(target) || !hasShape(target,target.id===undefined?['kind']:['kind','id']) ||
        !['Skill','Damage','Bane','Boon','Unique','Restriction'].some(kind=>target.kind===kind) ||
        (target.id!==undefined && (target.kind!=='Skill' || !isId(target.id)))) return false
    fields.push('whenTarget')
  }
  if (isObject(value) && Object.hasOwn(value, 'nestedTag')) {
    if (depth >= 8 || !value.reference || !isTag(value.nestedTag, depth + 1)) return false
    fields.push('nestedTag')
  }
  return hasShape(value, fields) &&
    isId(value.id) && isNamed(value.label) &&
    (value.category === null || tagCategories.some((category) => category === value.category)) &&
    Array.isArray(value.variables) && value.variables.every((variable: unknown) =>
      hasShape(variable, ['name', 'value']) && isNamed(variable.name) && typeof variable.value === 'string',
    )
}

const skillFields = ['id', 'name', 'description', 'function', 'buildPoints', 'tags']

function hasSkillFields(value: Record<string, unknown>) {
  return isId(value.id) && isNamed(value.name) && typeof value.description === 'string' &&
    isNumberEntry(value.buildPoints) && isList(value.tags, (tag): tag is ManualTag => isTag(tag))
}

function skillFieldsFor(value: Record<string, unknown>) {
  const fields = [...skillFields]
  if (typeof value.gmApprovedNegativeCost === 'boolean') fields.push('gmApprovedNegativeCost')
  if (isListPlacement(value.layoutList)) fields.push('layoutList')
  return fields
}

function isSubordinateSkill(value: unknown): value is SubordinateSkill {
  if (!isObject(value) || value.function === 'Independent' ||
      !skillFunctions.some((kind) => kind === value.function) || !hasSkillFields(value)) return false
  return value.function === 'Passive'
    ? hasShape(value, [...skillFieldsFor(value), 'magnitude', 'remainder']) && isNumberEntry(value.magnitude) && isNumberEntry(value.remainder)
    : hasShape(value, [...skillFieldsFor(value), 'total']) && isNumberEntry(value.total)
}

function isIndependentBuild(value: unknown): value is IndependentBuild {
  const fields = ['skills', 'flaws', 'flawAllowance']
  if (isObject(value) && typeof value.autonomousOverride === 'boolean') fields.push('autonomousOverride')
  if (isObject(value) && isCharacterArt(value.art)) fields.push('art')
  if (isObject(value) && typeof value.showStaticAddButtons === 'boolean') fields.push('showStaticAddButtons')
  return hasShape(value, fields) &&
    isNumberEntry(value.flawAllowance) && isList(value.skills, isSubordinateSkill) && isList(value.flaws, isFlaw)
}

function isSkill(value: unknown, allowEntities: boolean): value is Skill {
  if (!isObject(value) || value.function !== 'Independent') return isSubordinateSkill(value)

  const fields = [...skillFieldsFor(value), 'total']
  if (allowEntities && Object.hasOwn(value, 'entity')) {
    if (!isIndependentBuild(value.entity)) return false
    fields.push('entity')
  }
  return hasShape(value, fields) && isNumberEntry(value.total) && hasSkillFields(value)
}

function isFlaw(value: unknown): value is Flaw {
  const fields = ['id', 'name', 'description', 'flawPoints', 'magnitude', 'tags', 'bane']
  if (isObject(value) && isListPlacement(value.layoutList)) fields.push('layoutList')
  if (!hasShape(value, fields)) return false
  const { bane, tags } = value
  return isId(value.id) && isNamed(value.name) && typeof value.description === 'string' &&
    isNumberEntry(value.flawPoints) && isNumberEntry(value.magnitude) &&
    isList(tags, (tag): tag is ManualTag => isTag(tag)) && tags.every((tag) => tag.category === 'Flaw' || tag.category === null) &&
    (bane === null || (isTag(bane) && bane.category === 'Bane' && tags.every((tag) => tag.id !== bane.id)))
}

function isUniversal(value: unknown): value is UniversalSkill {
  return hasShape(value, ['total', 'buildPoints']) && isNumberEntry(value.total) && isNumberEntry(value.buildPoints)
}

function isOperand(value: unknown): value is NumericOperand {
  if (!isObject(value)) return false
  switch (value.kind) {
    case 'constant': return hasShape(value, ['kind', 'value']) && typeof value.value === 'number' && Number.isFinite(value.value)
    case 'original': return hasShape(value, ['kind'])
    case 'entry':
    case 'sheet':
    case 'field': return hasShape(value, ['kind', 'id']) && typeof value.id === 'string'
    default: return false
  }
}

function isFormula(value: unknown): value is NumericFormula {
  if (!isObject(value) || typeof value.operation !== 'string' || !Object.hasOwn(operations, value.operation) ||
    !isOperand(value.left)) return false
  const keys = ['operation', 'left']
  if (value.operation !== 'value') {
    if (!isOperand(value.right)) return false
    keys.push('right')
  }
  if (value.round === 'up' || value.round === 'down') keys.push('round')
  return hasShape(value, keys)
}

function isComparisonOperand(value: unknown): value is ComparisonOperand {
  return isOperand(value) || hasShape(value, ['kind']) && value.kind === 'result'
}

function isConditional(value: unknown): value is ConditionalOutput {
  const output = (entry: unknown) => typeof entry === 'string' && entry.length <= 500 ||
    typeof entry === 'number' && Number.isFinite(entry) ||
    hasShape(entry, ['kind', 'value']) && entry.kind === 'numeric' && isComparisonOperand(entry.value)
  return hasShape(value, ['cases', 'otherwise', 'unavailable']) && Array.isArray(value.cases) && value.cases.length <= 50 &&
    isList(value.cases, (entry): entry is { id: string } => hasShape(entry, ['id', 'match', 'tests', 'output']) &&
      typeof entry.id === 'string' && layoutId.test(entry.id) && (entry.match === 'all' || entry.match === 'any') &&
      Array.isArray(entry.tests) && entry.tests.length > 0 && entry.tests.length <= 20 &&
      entry.tests.every((test) => hasShape(test, ['left', 'operator', 'right']) && isComparisonOperand(test.left) &&
        isComparisonOperand(test.right) && typeof test.operator === 'string' && Object.hasOwn(comparisons, test.operator)) &&
      output(entry.output)) && output(value.otherwise) && output(value.unavailable)
}

function isFieldList(value: unknown, calculated: boolean, advanced: boolean, entryScope = false): value is LayoutField[] {
  return isList(value, (entry): entry is LayoutField => {
    const keys = ['id', 'label', 'kind', 'visibility', 'help', 'options']
    if (!isObject(entry)) return false
    const { summary } = entry
    if (advanced && entryScope && entry.kind !== 'divider' && hasShape(summary, ['position', 'visibility', 'label']) &&
        summaryPositions.some((position) => position === summary.position) &&
        visibilityChoices.some((choice) => choice === summary.visibility) &&
        typeof summary.label === 'boolean') keys.push('summary')
    if (entry.kind === 'conditional') {
      if (!advanced || !isConditional(entry.conditional)) return false
      keys.push('conditional')
    }
    if (entry.kind === 'calculated' || entry.kind === 'conditional') {
      if (!calculated || !isFormula(entry.formula)) return false
      keys.push('formula')
    }
    return hasShape(entry, keys) &&
      typeof entry.id === 'string' && layoutId.test(entry.id) &&
      isNamed(entry.label) && entry.label.length <= 100 && typeof entry.help === 'string' && entry.help.length <= 500 &&
      fieldKinds.some((kind) => kind === entry.kind) && (calculated || entry.kind !== 'divider') &&
      visibilityChoices.some((choice) => choice === entry.visibility) &&
      Array.isArray(entry.options) && entry.options.length <= 50 &&
      entry.options.every((option) => isNamed(option) && option.length <= 100) &&
      new Set(entry.options).size === entry.options.length &&
      (entry.kind === 'select' ? entry.options.length > 0 : entry.options.length === 0)
  }) && value.length <= 50
}

function isNativeFieldList(value: unknown, section: unknown, calculated: boolean) {
  if (typeof section !== 'string' || !Object.hasOwn(nativeSheetFields, section)) return false
  const standard = section as StandardSection
  return isList(value, (field): field is NativeFieldSetting => {
    if (!isObject(field) || !containsOnly(field, ['id', 'label', 'visibility', 'removed', ...(calculated ? ['calculation'] : [])])) return false
    return nativeSheetFields[standard].some(({ id }) => id === field.id) &&
      (!Object.hasOwn(field, 'label') || (isNamed(field.label) && field.label.length <= 100 && field.label.trim() === field.label)) &&
      (!Object.hasOwn(field, 'visibility') || visibilityChoices.some((choice) => choice === field.visibility)) &&
      (!Object.hasOwn(field, 'removed') || field.removed === true) &&
      (!Object.hasOwn(field, 'calculation') || (
        calculatedNativeFields[standard]?.includes(String(field.id)) === true &&
        hasShape(field.calculation, ['scope', 'formula']) &&
        (field.calculation.scope === 'display' || field.calculation.scope === 'rules') && isFormula(field.calculation.formula)
      ))
  })
}

function isFieldOrder(value: unknown, standard: StandardSection, fields?: LayoutField[]) {
  if (!Array.isArray(value)) return false
  const ids = new Set([...nativeSheetFields[standard].map(({ id }) => 'native:' + id), ...(fields ?? []).map(({ id }) => 'field:' + id)])
  return value.every((id) => typeof id === 'string' && ids.has(id)) && new Set(value).size === value.length
}

function isLayoutSection(value: unknown, extended: boolean, native: boolean, calculated: boolean, advanced: boolean): value is LayoutSection {
  if (!isObject(value) || typeof value.id !== 'string') return false
  if (value.kind === 'standard') {
    if (!Object.hasOwn(standardSections, value.id)) return false
    const standard = value.id as StandardSection
    const fields = ['kind', 'id', 'showInPlay']
    const sectionFields = isFieldList(value.fields, calculated, advanced) ? value.fields : undefined
    const entryFields = isListKind(standard) && isFieldList(value.entryFields, calculated, advanced, true) ? value.entryFields : undefined
    if (extended && sectionFields) fields.push('fields')
    if (native && isNativeFieldList(value.nativeFields, standard, calculated)) fields.push('nativeFields')
    if (extended && entryFields) fields.push('entryFields')
    if (calculated && nativeSheetFields[standard].length && isFieldOrder(value.fieldOrder, standard,
      isListKind(standard) ? entryFields : sectionFields)) fields.push('fieldOrder')
    if (advanced && visibilityChoices.some((choice) => choice === value.visibility)) fields.push('visibility')
    return hasShape(value, fields) && typeof value.showInPlay === 'boolean'
  }
  if (!layoutId.test(value.id) || Object.hasOwn(standardSections, value.id) || !isNamed(value.title) ||
    value.title.length > 100 || !isFieldList(value.fields, calculated, advanced)) return false

  if (value.kind === 'list') {
    const fields = ['kind', 'id', 'source', 'title', 'showInPlay', 'fields', 'entryFields']
    if (!extended || !isListKind(value.source) || !isFieldList(value.entryFields, calculated, advanced, true)) return false
    if (native && isNativeFieldList(value.nativeFields, value.source, calculated)) fields.push('nativeFields')
    if (calculated && isFieldOrder(value.fieldOrder, value.source, value.entryFields)) fields.push('fieldOrder')
    if (advanced && visibilityChoices.some((choice) => choice === value.visibility)) fields.push('visibility')
    return hasShape(value, fields) && typeof value.showInPlay === 'boolean'
  }

  const custom = ['kind', 'id', 'title', 'visibility', 'fields']
  if (advanced && value.divider === true && value.fields.length === 0) custom.push('divider')
  return hasShape(value, custom) &&
    value.kind === 'custom' && visibilityChoices.some((choice) => choice === value.visibility)
}

function fieldOperands(field: LayoutField) {
  return [...(field.formula ? formulaOperands(field.formula) : []), ...(field.conditional ? conditionalOperands(field.conditional) : [])]
}

export function layoutFormulaIssue(sections: readonly LayoutSection[]): string | undefined {
  for (const section of sections) {
    const kind = section.kind === 'list' ? section.source : section.id
    const entries = isListKind(kind) && section.kind !== 'custom' ? section.entryFields : undefined
    const validate = (operands: ComparisonOperand[], withinEntry: boolean, original: boolean) => {
      const numeric = new Set(numericFields(sections, section, withinEntry).map(({ id }) => id))
      return operands.every((operand) => {
        switch (operand.kind) {
          case 'result':
          case 'constant': return true
          case 'original': return original
          case 'field': return numeric.has(operand.id)
          case 'sheet': return Object.hasOwn(sheetNumbers, operand.id)
          case 'entry': return withinEntry && isListKind(kind) && Object.hasOwn(entryNumbers[kind], operand.id)
        }
      })
    }
    for (const field of section.fields ?? []) {
      if (field.formula && !validate(fieldOperands(field), false, false)) return `Check the numeric references in ${field.label}.`
    }
    for (const field of entries ?? []) {
      if (field.formula && !validate(fieldOperands(field), true, false)) return `Check the numeric references in ${field.label}.`
    }
    if (section.kind !== 'custom') {
      for (const field of section.nativeFields ?? []) {
        if (field.calculation && !validate(formulaOperands(field.calculation.formula), isListKind(kind), true)) {
          return `Check the numeric references in the built-in field ${field.label ?? field.id}.`
        }
      }
    }
  }

  const formulas = new Map(sections.flatMap((section) => [
    ...(section.fields ?? []), ...(section.kind === 'custom' ? [] : section.entryFields ?? []),
  ]).flatMap((field) => field.formula ? [[field.id, fieldOperands(field)] as const] : []))
  // Remove formulas whose dependencies have already been resolved. Any remainder is cyclic.
  const dependencies = new Map([...formulas].map(([id, operands]) => [id, operands.flatMap((operand) =>
    operand.kind === 'field' && formulas.has(operand.id) ? [operand.id] : [])]))
  let depth = 0
  while (dependencies.size) {
    const ready = [...dependencies].filter(([, ids]) => ids.every((id) => !dependencies.has(id)))
    if (!ready.length) return `Remove the circular reference in calculated fields ${[...dependencies.keys()].join(', ')}.`
    depth += 1
    if (depth > 64) return 'Limit chains of calculated fields to 64 fields.'
    for (const [id] of ready) dependencies.delete(id)
  }
}

function isSheetLayout(value: unknown, extended: boolean, native: boolean, calculated: boolean, advanced: boolean): value is SheetLayout {
  const keys = ['sections', 'hiddenPlayControls']
  if (advanced && isObject(value) && value.sectionDividers === true) keys.push('sectionDividers')
  if (!hasShape(value, keys) || !Array.isArray(value.sections) || value.sections.length > 60 ||
    !isList(value.sections, (section): section is LayoutSection => isLayoutSection(section, extended, native, calculated, advanced)) ||
    !Array.isArray(value.hiddenPlayControls) ||
    !value.hiddenPlayControls.every((id) => typeof id === 'string' && Object.hasOwn(playControls, id)) ||
    new Set(value.hiddenPlayControls).size !== value.hiddenPlayControls.length) return false
  const fieldIds = value.sections.flatMap((section) => [
    ...(section.fields ?? []), ...(section.kind === 'custom' ? [] : section.entryFields ?? []),
  ]).map(({ id }) => id)
  return new Set(fieldIds).size === fieldIds.length && (!calculated || !layoutFormulaIssue(value.sections))
}

export function isLayoutValue(value: unknown): value is LayoutValue {
  return typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) ||
    (typeof value === 'string' && value.length <= 20000)
}

export function isLayoutEntryId(value: unknown): value is string {
  if (isId(value)) return true
  if (typeof value !== 'string' || !value.startsWith('auto:')) return false
  const parts = value.slice(5).split('/')
  return parts.length === 2 && parts.every(isId)
}

function isLayoutValues(value: unknown): value is SavedLayoutValue[] {
  return Array.isArray(value) && value.every((entry) => {
    const fields = ['scope', 'field', 'value']
    if (isObject(entry) && isLayoutEntryId(entry.entryId)) fields.push('entryId')
    return hasShape(entry, fields) && typeof entry.scope === 'string' && layoutScopePattern.test(entry.scope) &&
      typeof entry.field === 'string' && layoutId.test(entry.field) && isLayoutValue(entry.value)
  }) && new Set(value.map(({ scope, field, entryId }) => `${scope}/${field}/${entryId ?? ''}`)).size === value.length
}

export function isSheetTypeDefinition(value: unknown, allowLayout = true, extended = true, native = true, calculated = true, advanced = true): value is SheetTypeDefinition {
  const fields = ['id', 'name', 'plural', 'base']
  if (isObject(value) && allowLayout && isSheetLayout(value.layout, extended, native, calculated, advanced)) fields.push('layout')
  return hasShape(value, fields) &&
    typeof value.id === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value.id) &&
    isNamed(value.name) && value.name.trim() === value.name && value.name.length <= 60 &&
    isNamed(value.plural) && value.plural.trim() === value.plural && value.plural.length <= 60 &&
    (value.base === 'character' || value.base === 'enemy')
}

export function isSheetType(value: unknown, calculated = true, advanced = true): value is SheetType {
  return value === 'enemy' || (hasShape(value, [...lockFields, 'definition']) && hasPackFields(value) &&
    typeof value.packId === 'string' && !value.packId.startsWith('mutts.') && isSheetTypeDefinition(value.definition, true, true, true, calculated, advanced))
}

export function isCharacterSheet(value: unknown, allowEntities = true, calculated = true, advanced = true): value is CharacterSheet {
  const fields = ['description', 'health', 'stamina', 'skills', 'flaws']
  if (isObject(value) && isSheetType(value.sheetType, calculated, advanced)) fields.push('sheetType')
  if (isObject(value) && isLayoutValues(value.layoutValues)) fields.push('layoutValues')
  if (isObject(value) && creationPackages.some((name) => name === value.creationPackage)) fields.push('creationPackage')
  if (isObject(value) && value.creationComplete === true) fields.push('creationComplete')
  const token = isObject(value) ? value.foundryToken : undefined
  if (hasShape(token, ['actorLink', 'appendNumber']) &&
    typeof token.actorLink === 'boolean' && typeof token.appendNumber === 'boolean') fields.push('foundryToken')
  const profile = isObject(value) ? value.enemyProfile : undefined
  if (hasShape(profile, ['tier', 'threat']) &&
    enemyTiers.some((tier) => tier === profile.tier) && enemyThreats.some((threat) => threat === profile.threat)) fields.push('enemyProfile')
  if (isObject(value) && typeof value.showStaticAddButtons === 'boolean') fields.push('showStaticAddButtons')
  if (isObject(value) && Object.hasOwn(value, 'art')) {
    if (!isCharacterArt(value.art)) return false
    fields.push('art')
  }
  return hasShape(value, fields) &&
    typeof value.description === 'string' && isUniversal(value.health) && isUniversal(value.stamina) &&
    isList(value.skills, (skill): skill is Skill => isSkill(skill, allowEntities)) && isList(value.flaws, isFlaw)
}

export function isCharacterArt(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 1_400_000 &&
    /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
}
