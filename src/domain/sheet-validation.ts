import { skillFunctions, tagCategories } from './sheet.ts'
import type { CharacterSheet, Flaw, ManualTag, Skill, UniversalSkill } from './sheet.ts'

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function containsOnly(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every((key) => keys.includes(key))
}

function hasShape(value: unknown, keys: string[]): value is Record<string, unknown> {
  return isObject(value) && Object.keys(value).length === keys.length && containsOnly(value, keys)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value)
}

function isNumberEntry(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
}

function isNamed(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isList<T extends { id: string }>(value: unknown, valid: (entry: unknown) => entry is T): value is T[] {
  return Array.isArray(value) && value.every(valid) &&
    new Set(value.map((entry) => entry.id)).size === value.length
}

function isTag(value: unknown): value is ManualTag {
  return hasShape(value, ['id', 'label', 'category', 'variables']) &&
    isId(value.id) && isNamed(value.label) &&
    (value.category === null || tagCategories.some((category) => category === value.category)) &&
    Array.isArray(value.variables) && value.variables.every((variable: unknown) =>
      hasShape(variable, ['name', 'value']) && isNamed(variable.name) && typeof variable.value === 'string',
    )
}

function isSkill(value: unknown): value is Skill {
  if (!isObject(value) || !skillFunctions.some((kind) => kind === value.function)) return false
  const shared = ['id', 'name', 'description', 'function', 'buildPoints', 'tags']
  const validValues = value.function === 'Passive'
    ? hasShape(value, [...shared, 'magnitude', 'remainder']) && isNumberEntry(value.magnitude) && isNumberEntry(value.remainder)
    : hasShape(value, [...shared, 'total']) && isNumberEntry(value.total)
  return validValues && isId(value.id) && isNamed(value.name) && typeof value.description === 'string' &&
    isNumberEntry(value.buildPoints) && isList(value.tags, isTag)
}

function isFlaw(value: unknown): value is Flaw {
  if (!hasShape(value, ['id', 'name', 'description', 'flawPoints', 'magnitude', 'tags', 'bane'])) return false
  const { bane, tags } = value
  return isId(value.id) && isNamed(value.name) && typeof value.description === 'string' &&
    isNumberEntry(value.flawPoints) && isNumberEntry(value.magnitude) &&
    isList(tags, isTag) && tags.every((tag) => tag.category === 'Flaw' || tag.category === null) &&
    (bane === null || (isTag(bane) && bane.category === 'Bane' && tags.every((tag) => tag.id !== bane.id)))
}

function isUniversal(value: unknown): value is UniversalSkill {
  return hasShape(value, ['total', 'buildPoints']) && isNumberEntry(value.total) && isNumberEntry(value.buildPoints)
}

export function isCharacterSheet(value: unknown): value is CharacterSheet {
  return hasShape(value, ['description', 'health', 'stamina', 'skills', 'flaws']) &&
    typeof value.description === 'string' && isUniversal(value.health) && isUniversal(value.stamina) &&
    isList(value.skills, isSkill) && isList(value.flaws, isFlaw)
}
