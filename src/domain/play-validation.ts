import { resetScopes } from './play.ts'
import type { Effect, EntityPlay, Improvement, PlayState, SkillTracker } from './play.ts'
import type { CharacterSheet } from './sheet.ts'
import { containsOnly, hasShape, isId, isList, isNamed, isNumberEntry, isObject, isPackLock } from './sheet-validation.ts'

function isEffect(value: unknown): value is Effect {
  if (!isObject(value) || !containsOnly(value, ['id', 'name', 'kind', 'source', 'static', 'baseline', 'current', 'active',
    'catalog', 'target', 'manualModifier', 'keepAfterScene'])) return false
  if (value.catalog !== undefined) {
    const { catalog } = value
    if (!hasShape(catalog, ['packId', 'contentVersion', 'rulesRevision', 'definitionId'])) return false
    const { definitionId, ...pin } = catalog
    if (!isPackLock(pin) || typeof definitionId !== 'string' || !definitionId.startsWith(`condition.${String(value.kind).toLowerCase()}.`)) return false
  }
  return isId(value.id) && isNamed(value.name) && (value.kind === 'Bane' || value.kind === 'Boon') &&
    typeof value.source === 'string' && typeof value.static === 'boolean' &&
    isNumberEntry(value.baseline) && (value.static || value.baseline === null) &&
    isNumberEntry(value.current) && value.current !== null && typeof value.active === 'boolean' &&
    (value.target === undefined || isNamed(value.target)) &&
    (value.manualModifier === undefined || typeof value.manualModifier === 'boolean') &&
    (value.keepAfterScene === undefined || typeof value.keepAfterScene === 'boolean')
}

function isTracker(value: unknown): value is SkillTracker {
  if (!isObject(value)) return false
  const keys = ['id', 'name', 'skillId', 'skillName', 'count', 'scope']
  if (Object.hasOwn(value, 'resetTo')) {
    if (!isNumberEntry(value.resetTo) || value.resetTo === null) return false
    keys.push('resetTo')
  }
  return hasShape(value, keys) &&
    isId(value.id) && isNamed(value.name) && (value.skillId === null || isId(value.skillId) || value.skillId === 'health' || value.skillId === 'stamina') &&
    typeof value.skillName === 'string' && isNumberEntry(value.count) && value.count !== null &&
    resetScopes.some((scope) => scope === value.scope)
}

function isImprovement(value: unknown): value is Improvement {
  return hasShape(value, ['skillId', 'name', 'status']) &&
    (isId(value.skillId) || value.skillId === 'health' || value.skillId === 'stamina') &&
    isNamed(value.name) && (value.status === 'pending' || value.status === 'resolved')
}

function isEntityPlay(value: unknown): value is EntityPlay {
  return hasShape(value, ['damage', 'defeated', 'ap', 'defeatThreshold', 'apThreshold', 'effects', 'trackers', 'improvement']) &&
    isNumberEntry(value.damage) && value.damage !== null && typeof value.defeated === 'boolean' &&
    isNumberEntry(value.ap) && isNumberEntry(value.defeatThreshold) && isNumberEntry(value.apThreshold) &&
    isList(value.effects, isEffect) && isList(value.trackers, isTracker) &&
    Array.isArray(value.improvement) && value.improvement.every(isImprovement) &&
    new Set(value.improvement.map(({ skillId }) => skillId)).size === value.improvement.length
}

export function isPlayState(value: unknown, sheet: CharacterSheet): value is PlayState {
  const ids = new Set(sheet.skills.filter((skill) => skill.function === 'Independent').map(({ id }) => id))
  return hasShape(value, ['startedAt', 'root', 'independent', 'wealth', 'notes']) &&
    (value.startedAt === null || (typeof value.startedAt === 'string' && Number.isFinite(Date.parse(value.startedAt)))) &&
    isNumberEntry(value.wealth) && typeof value.notes === 'string' &&
    isEntityPlay(value.root) && value.root.ap !== null &&
    isList(value.independent, (entry): entry is { id: string; state: EntityPlay } =>
      hasShape(entry, ['id', 'state']) && isId(entry.id) && ids.has(entry.id) &&
      isEntityPlay(entry.state) && entry.state.apThreshold === null,
    )
}
