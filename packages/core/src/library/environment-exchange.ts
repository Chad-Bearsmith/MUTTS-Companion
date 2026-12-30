import type { Flaw } from '../domain/sheet.ts'
import { allowedInZone } from '../domain/environment.ts'
import { BackupError, createBackup, parseBackupData } from '../domain/backup.ts'
import type { BackupZone } from '../domain/backup.ts'
import { isEffect } from '../domain/play-validation.ts'
import { isCharacterArt, isId, isObject } from '../domain/sheet-validation.ts'
import type { Effect } from '../domain/play.ts'
import { effectDisplayName } from '../domain/bound-name.ts'
import { conditionPin, coreConditions, refreshWhenNames } from './official-rules.ts'

export function createEnvironmentalEffect(
  id: string,
  definition: string,
  magnitude: number,
  variable = '',
  target = '',
): Effect {
  const def = coreConditions.conditions.find((d) => d.id === definition)
  if (def && !allowedInZone(def.id)) throw new Error(def.label + ' cannot be applied by an Environmental Zone.')
  if (!def || !Number.isSafeInteger(magnitude) || magnitude < 1)
    throw new Error('Choose a condition and a positive whole Magnitude.')
  if (/\b[XZ]\b/.test(def.label) && !variable.trim()) throw new Error('Enter the condition binding.')
  return {
    id,
    name: def.label,
    kind: def.kind,
    source: '',
    static: false,
    active: true,
    current: magnitude,
    baseline: null,
    catalog: { ...conditionPin, definitionId: def.id },
    ...(variable && { variable: variable.trim() }),
    ...(target && { target }),
    ...(def.automation && { automation: def.automation }),
  }
}
// Older Companion releases exported individual zones as native Foundry Actors.
export function nativeZoneRecord(raw: unknown, id: string, newId: () => string): BackupZone {
  if (!isObject(raw) || raw.type !== 'environment' || typeof raw.name !== 'string' || !raw.name.trim() ||
      !isObject(raw.system) || typeof raw.system.interactible !== 'boolean' ||
      !isObject(raw.system.coverage) || !isObject(raw.system.conditions)) throw new Error('Invalid Environmental Zone Actor.')
  const { coverage, conditions, interactible } = raw.system
  const effects = Object.entries(conditions).map(([key, entry]) => {
    if (!isObject(entry) || !isObject(entry.catalog) || typeof entry.catalog.definitionId !== 'string' ||
        typeof entry.current !== 'number') throw new Error('Invalid environmental source.')
    const sourceId = isId(key) ? key : newId()
    if (isEffect(entry) && entry.current > 0 && Number.isSafeInteger(entry.current)) return {...entry, id:sourceId}
    return createEnvironmentalEffect(sourceId, entry.catalog.definitionId, entry.current,
      typeof entry.variable === 'string' ? entry.variable : '', typeof entry.target === 'string' ? entry.target : '')
  })
  if (new Set(effects.map(e => e.kind + '/' + effectDisplayName(e) + '/' + (e.target ?? ''))).size !== effects.length)
    throw new Error('Duplicate environmental source.')
  const art = raw.system.art ?? (isCharacterArt(raw.img) ? raw.img : undefined)
  if (art !== undefined && !isCharacterArt(art)) throw new Error('Invalid Environmental Zone portrait.')
  return {id,name:raw.name.trim(),...(art && {art}),interactible,coverage:[1,2,3,4,5].filter(n => coverage[n] === true),effects}
}

export function readSheetBackup(text: string, newId: () => string) {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new BackupError('This file does not contain valid JSON.') }
  if (isObject(raw) && raw.type === 'environment' && !raw.format) {
    try { return parseBackupData(createBackup([], undefined, undefined, [nativeZoneRecord(raw,newId(),newId)])) }
    catch (error) { throw new BackupError(error instanceof Error ? error.message : 'Invalid Environmental Zone Actor.') }
  }
  const backup = parseBackupData(raw)
  // Bind uniquely identifiable legacy Summons before a library copy assigns
  // fresh IDs and names. Ambiguous and missing Skills still need review.
  const entries = backup.savedEntries?.map(row => row.entry) ?? []
  refreshWhenNames(entries.filter(e => 'function' in e), entries.filter((e): e is Flaw => !('function' in e)))
  return backup
}
