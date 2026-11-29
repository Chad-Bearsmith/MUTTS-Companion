import { nativeSheetFields } from './native-sheet-fields.ts'
import type { NativeFieldSetting } from './native-sheet-fields.ts'
import type { StandardSection } from './sheet-layout.ts'
import { fieldKinds, isListKind, isListPlacement, layoutId, layoutScopePattern, playControls, standardSections, visibilityChoices } from './sheet-layout.ts'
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

function isTag(value: unknown, depth = 0): value is ManualTag {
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

function isLayoutField(value: unknown): value is LayoutField {
  return hasShape(value, ['id', 'label', 'kind', 'visibility', 'help', 'options']) &&
    typeof value.id === 'string' && layoutId.test(value.id) &&
    isNamed(value.label) && value.label.length <= 100 && typeof value.help === 'string' && value.help.length <= 500 &&
    fieldKinds.some((kind) => kind === value.kind) && visibilityChoices.some((choice) => choice === value.visibility) &&
    Array.isArray(value.options) && value.options.length <= 50 &&
    value.options.every((option) => isNamed(option) && option.length <= 100) &&
    new Set(value.options).size === value.options.length &&
    (value.kind === 'select' ? value.options.length > 0 : value.options.length === 0)
}

function isFieldList(value: unknown): value is LayoutField[] {
  return isList(value, isLayoutField) && value.length <= 50
}

function isNativeFieldSetting(value: unknown): value is NativeFieldSetting {
  if (!isObject(value) || !containsOnly(value, ['id', 'label', 'visibility', 'removed'])) return false
  return typeof value.id === 'string' &&
    (!Object.hasOwn(value, 'label') || (isNamed(value.label) && value.label.length <= 100 && value.label.trim() === value.label)) &&
    (!Object.hasOwn(value, 'visibility') || visibilityChoices.some((choice) => choice === value.visibility)) &&
    (!Object.hasOwn(value, 'removed') || value.removed === true)
}

function isNativeFieldList(value: unknown, section: unknown) {
  if (typeof section !== 'string' || !Object.hasOwn(nativeSheetFields, section) || !isList(value, isNativeFieldSetting)) return false
  const allowed = nativeSheetFields[section as StandardSection]
  return value.every(({ id }) => allowed.some((field) => field.id === id))
}

function isLayoutSection(value: unknown, extended: boolean, native: boolean): value is LayoutSection {
  if (isObject(value) && value.kind === 'standard') {
    const fields = ['kind', 'id', 'showInPlay']
    if (extended && isFieldList(value.fields)) fields.push('fields')
    if (native && isNativeFieldList(value.nativeFields, value.id)) fields.push('nativeFields')
    if (extended && isListKind(value.id) && isFieldList(value.entryFields)) fields.push('entryFields')
    return hasShape(value, fields) &&
      typeof value.id === 'string' && Object.hasOwn(standardSections, value.id) && typeof value.showInPlay === 'boolean'
  }
  if (!isObject(value) || typeof value.id !== 'string' || !layoutId.test(value.id) ||
    Object.hasOwn(standardSections, value.id) || !isNamed(value.title) || value.title.length > 100 || !isFieldList(value.fields)) return false

  if (value.kind === 'list') {
    const fields = ['kind', 'id', 'source', 'title', 'showInPlay', 'fields', 'entryFields']
    if (native && isNativeFieldList(value.nativeFields, value.source)) fields.push('nativeFields')
    return extended && hasShape(value, fields) &&
      isListKind(value.source) && typeof value.showInPlay === 'boolean' && isFieldList(value.entryFields)
  }

  return hasShape(value, ['kind', 'id', 'title', 'visibility', 'fields']) &&
    value.kind === 'custom' && visibilityChoices.some((choice) => choice === value.visibility)
}

function isSheetLayout(value: unknown, extended: boolean, native: boolean): value is SheetLayout {
  if (!hasShape(value, ['sections', 'hiddenPlayControls']) || !isList(value.sections, (section): section is LayoutSection => isLayoutSection(section, extended, native)) ||
    value.sections.length > 60 || !Array.isArray(value.hiddenPlayControls) ||
    !value.hiddenPlayControls.every((id) => typeof id === 'string' && Object.hasOwn(playControls, id)) ||
    new Set(value.hiddenPlayControls).size !== value.hiddenPlayControls.length) return false
  const fieldIds = value.sections.flatMap((section) => [
    ...(section.fields ?? []), ...(section.kind === 'custom' ? [] : section.entryFields ?? []),
  ]).map(({ id }) => id)
  return new Set(fieldIds).size === fieldIds.length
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

export function isSheetTypeDefinition(value: unknown, allowLayout = true, extended = true, native = true): value is SheetTypeDefinition {
  const fields = ['id', 'name', 'plural', 'base']
  if (isObject(value) && allowLayout && isSheetLayout(value.layout, extended, native)) fields.push('layout')
  return hasShape(value, fields) &&
    typeof value.id === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value.id) &&
    isNamed(value.name) && value.name.trim() === value.name && value.name.length <= 60 &&
    isNamed(value.plural) && value.plural.trim() === value.plural && value.plural.length <= 60 &&
    (value.base === 'character' || value.base === 'enemy')
}

export function isSheetType(value: unknown): value is SheetType {
  return value === 'enemy' || (hasShape(value, [...lockFields, 'definition']) && hasPackFields(value) &&
    typeof value.packId === 'string' && !value.packId.startsWith('mutts.') && isSheetTypeDefinition(value.definition))
}

export function isCharacterSheet(value: unknown, allowEntities = true): value is CharacterSheet {
  const fields = ['description', 'health', 'stamina', 'skills', 'flaws']
  if (isObject(value) && isSheetType(value.sheetType)) fields.push('sheetType')
  if (isObject(value) && isLayoutValues(value.layoutValues)) fields.push('layoutValues')
  if (isObject(value) && creationPackages.some((name) => name === value.creationPackage)) fields.push('creationPackage')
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
