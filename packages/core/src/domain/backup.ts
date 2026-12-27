import { allowedInZone } from './environment.ts'
import { sheetTypeKey } from './sheet-type.ts'
import type { LibraryFolder, LibraryPlacement } from './library-folders.ts'
import type { Character } from './character.ts'
import { emptyPlay } from './play.ts'
import type { Effect, PlayState } from './play.ts'
import { isEffect, isPlayState } from './play-validation.ts'
import { emptySheet, packLockKey, sheetPackLocks } from './sheet.ts'
import type { CharacterSheet, PackLock, Skill, Flaw } from './sheet.ts'
import { containsOnly, hasShape, isCharacterArt, isCharacterSheet, isId, isObject, isPackLock, isSelectedPackList, isSheetType, uuid } from './sheet-validation.ts'
import { ContentPackError, validateContentPack, versionKey } from '../library/content-pack.ts'
import type { ContentPack } from '../library/content-pack.ts'

const format = 'mutts-companion-backup'
function backupVersion(rows: readonly { play?: PlayState }[]): 19 | 20 {
  return rows.some(({ play }) => play && [play.root, ...play.independent.map(e => e.state)].some(s => s.skillUses !== undefined || s.flawEvents !== undefined)) ? 20 : 19
}

export interface BackupCharacter extends Omit<Character, 'revision'> {
  rulesRevision: string | null
  packLocks: PackLock[]
  sheet: CharacterSheet
  play: PlayState
}

export interface BackupZone {
  id: string
  name: string
  art?: string
  coverage: number[]
  // Keep the original storage key for existing Zone backups, shared encounters and Foundry Actors.
  interactible: boolean
  effects: Effect[]
  placement?: LibraryPlacement
}

function zoneVersion(zones: readonly BackupZone[]): 21 | 22 {
  return zones.some(zone => zone.art !== undefined) ? 22 : 21
}

function isBackupZone(value: unknown, version: number): value is BackupZone {
  if (!isObject(value) || !containsOnly(value, ['id','name','art','coverage','interactible','effects','placement'])) return false
  if (value.art !== undefined && (version < 22 || !isCharacterArt(value.art))) return false
  return isId(value.id) && typeof value.name === 'string' && Boolean(value.name.trim()) &&
    typeof value.interactible === 'boolean' && Array.isArray(value.coverage) &&
    value.coverage.every(n => Number.isInteger(n) && n >= 1 && n <= 5) && new Set(value.coverage).size === value.coverage.length &&
    Array.isArray(value.effects) && value.effects.every(e => isEffect(e) && isId(e.id) && e.catalog && allowedInZone(e.catalog.definitionId) && Number.isSafeInteger(e.current) && e.current > 0) &&
    new Set(value.effects.map(e=>e.id)).size === value.effects.length &&
    (value.placement === undefined || (hasShape(value.placement, ['folderId', 'order']) && validPlacement(value.placement)))
}

export interface BackupEntry {
  entry: Skill | Flaw
  placement?: LibraryPlacement
}

function isBackupEntry(value: unknown): value is BackupEntry {
  if (!isObject(value) || !containsOnly(value, ['entry', 'placement']) || !isObject(value.entry)) return false
  const key = 'function' in value.entry ? 'skills' : 'flaws'
  return isCharacterSheet({ ...emptySheet(), [key]: [value.entry] }) &&
    (value.placement === undefined || (hasShape(value.placement, ['folderId', 'order']) && validPlacement(value.placement)))
}

export interface CharacterBackup {
  format: typeof format
  schemaVersion: 19 | 20 | 21 | 22 | 23
  savedEntries?: BackupEntry[]
  environmentalZones?: BackupZone[]
  exportedAt: string
  characters: BackupCharacter[]
  contentPacks?: ContentPack[]
  folders?: LibraryFolder[]
}

export class BackupError extends Error {}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString() === value
}

function decodeCharacter(value: unknown, index: number, version: number): BackupCharacter {
  const fields = ['id', 'name', 'createdAt', 'updatedAt', 'rulesRevision', 'packLocks']
  if (version > 1) fields.push('sheet')
  if (version >= 4) fields.push('play')
  if (version >= 6) fields.push('selectedPacks')
  if (version >= 14) fields.push('placement')
  if (!isObject(value) || !containsOnly(value, fields)) {
    throw new BackupError(`Character ${index + 1} contains unsupported fields or has an invalid format.`)
  }

  const { id, name, createdAt, updatedAt, rulesRevision, packLocks, selectedPacks } = value
  if (typeof id !== 'string' || !uuid.test(id) ||
      typeof name !== 'string' || !name || name.trim() !== name ||
      !isTimestamp(createdAt) || !isTimestamp(updatedAt) ||
      (rulesRevision !== null && (typeof rulesRevision !== 'string' || !rulesRevision.trim())) ||
      !Array.isArray(packLocks)) {
    throw new BackupError(`Character ${index + 1} contains invalid character data.`)
  }

  const sheet = version === 1 ? emptySheet() : value.sheet
  if (!isCharacterSheet(sheet, version >= 3, version >= 17, version >= 18) || (version < 19 && sheet.foundryToken)) {
    throw new BackupError(`Character ${index + 1} contains invalid sheet data.`)
  }
  const expectedLocks = sheetPackLocks(sheet)
  if (!packLocks.every(isPackLock)) {
    throw new BackupError(`Character ${index + 1} has invalid Tag pack references.`)
  }
  const keys = new Set(packLocks.map(packLockKey))
  if ((version < 5 && expectedLocks.length > 0) || keys.size !== packLocks.length ||
      expectedLocks.length !== keys.size || !expectedLocks.every((lock) => keys.has(packLockKey(lock)))) {
    throw new BackupError(`Character ${index + 1} has invalid or mismatched Tag pack references.`)
  }
  const play = version >= 4 ? value.play : emptyPlay()
  if (!isPlayState(play, sheet)) throw new BackupError(`Character ${index + 1} contains invalid play data.`)
  if (version < 20 && backupVersion([{ play }]) === 20) throw new BackupError('Skill uses require a version 20 backup.')
  if (selectedPacks !== undefined && (!isSelectedPackList(selectedPacks) || selectedPacks.some((selected) =>
    packLocks.some((linked) => linked.packId === selected.packId && packLockKey(linked) !== packLockKey(selected)),
  ))) {
    throw new BackupError(`Character ${index + 1} contains invalid content pack selections.`)
  }
  if (value.placement !== undefined && (!hasShape(value.placement, ['folderId', 'order']) || !validPlacement(value.placement))) {
    throw new BackupError(`Character ${index + 1} has an invalid folder placement.`)
  }
  return { id, name, createdAt, updatedAt, rulesRevision, packLocks, sheet, play,
    ...(value.placement && { placement: value.placement }),
    ...(selectedPacks?.length ? { selectedPacks } : {}),
  }
}

function validPlacement(value: Record<string, unknown>): value is Record<string, unknown> & LibraryPlacement {
  return (value.folderId === null || isId(value.folderId)) && typeof value.order === 'number' &&
    Number.isSafeInteger(value.order) && value.order >= 0
}

function readFolders(value: unknown, characters: BackupCharacter[], calculated: boolean, advanced: boolean, zones?: BackupZone[], entries?: BackupEntry[]): LibraryFolder[] {
  if (!Array.isArray(value)) throw new BackupError('The folder list is invalid.')
  const ids = new Set([...characters, ...(zones ?? [])].map(({ id }) => id))
  for (const { entry } of entries ?? []) {
    if (ids.has(entry.id)) throw new BackupError('The library contains duplicate IDs.')
    ids.add(entry.id)
  }
  const folders: LibraryFolder[] = value.map((entry: unknown) => {
    const fields = ['id', 'name', 'tab', 'folderId', 'order']
    if (isObject(entry) && Object.hasOwn(entry, 'type')) fields.push('type')
    if (!hasShape(entry, fields) || !isId(entry.id) || ids.has(entry.id) || typeof entry.name !== 'string' ||
      !entry.name.trim() || entry.name.length > 100 || typeof entry.tab !== 'string' || !validPlacement(entry) ||
      (entry.tab === 'character' || entry.tab === 'enemy' || (zones && entry.tab === 'environment') || (entries && (entry.tab === 'skills' || entry.tab === 'flaws')) ? Object.hasOwn(entry, 'type') :
        !isSheetType(entry.type, calculated, advanced) || typeof entry.type !== 'object' || sheetTypeKey(entry.type) !== entry.tab)) {
      throw new BackupError('The backup contains an invalid or duplicate folder.')
    }
    ids.add(entry.id)
    return { id: entry.id, name: entry.name, tab: entry.tab, folderId: entry.folderId, order: entry.order,
      ...(typeof entry.type === 'object' && isSheetType(entry.type, calculated, advanced) && { type: entry.type }) }
  })
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const verified = new Set<string>()
  for (const folder of folders) {
    const chain = new Set<string>()
    let cursor = folder
    while (!verified.has(cursor.id)) {
      if (chain.has(cursor.id)) throw new BackupError('The backup contains a folder cycle.')
      chain.add(cursor.id)
      if (cursor.folderId === null) break
      const parent = byId.get(cursor.folderId)
      if (!parent || parent.tab !== cursor.tab) throw new BackupError('A folder has a missing or invalid parent.')
      cursor = parent
    }
    for (const id of chain) verified.add(id)
  }
  for (const character of characters) {
    const folder = character.placement?.folderId
    if (folder && byId.get(folder)?.tab !== sheetTypeKey(character.sheet.sheetType)) {
      throw new BackupError('A sheet references a missing folder or a folder in another tab.')
    }
  }
  for (const zone of zones ?? []) {
    const folder = zone.placement?.folderId
    if (folder && byId.get(folder)?.tab !== 'environment') throw new BackupError('An Environmental Zone references an invalid folder.')
  }
  for (const {entry, placement} of entries ?? []) {
    const folder = placement?.folderId
    if (folder && byId.get(folder)?.tab !== ('function' in entry ? 'skills' : 'flaws'))
      throw new BackupError('A saved Skill or Flaw references an invalid folder.')
  }
  return folders
}

export function createBackup(characters: readonly Character[], contentPacks?: ContentPack[], folders?: LibraryFolder[], zones: readonly BackupZone[] = [], entries: readonly BackupEntry[] = []): CharacterBackup {
  const withEntries = entries.length > 0 || folders?.some(folder => folder.tab === 'skills' || folder.tab === 'flaws')
  const withZones = withEntries || zones.length > 0 || folders?.some(folder => folder.tab === 'environment')
  return {
    format,
    ...(withEntries && {savedEntries: entries.map(({entry, placement}) => ({entry, ...(folders && placement && {placement})}))}),
    schemaVersion: withEntries ? 23 : withZones ? zoneVersion(zones) : backupVersion(characters),
    ...(withZones && { folders: folders ?? [], environmentalZones: zones.map(({id,name,art,coverage,interactible,effects,placement}) =>
      ({id,name,...(art !== undefined && {art}),coverage,interactible,effects,...(folders && placement && {placement})})) }),
    exportedAt: new Date().toISOString(),
    ...(contentPacks?.length ? { contentPacks } : {}),
    ...(folders && { folders }),
    characters: characters.map(({ id, name, createdAt, updatedAt, rulesRevision, selectedPacks, sheet = emptySheet(), play, placement }) => ({
      ...(folders && placement && { placement }),
      id,
      name,
      createdAt,
      updatedAt,
      rulesRevision: rulesRevision ?? null,
      packLocks: sheetPackLocks(sheet),
      ...(selectedPacks?.length ? { selectedPacks } : {}),
      sheet,
      play: play ?? emptyPlay(),
    })),
  }
}

export function parseBackup(text: string): CharacterBackup {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new BackupError('This file does not contain valid JSON.')
  }

  return parseBackupData(value)
}

export function parseBackupData(value: unknown): CharacterBackup {
  if (!isObject(value) || value.format !== format) {
    throw new BackupError('Choose a MUTTS Companion backup file.')
  }
  const version = value.schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > 23) {
    throw new BackupError('This backup uses an unsupported format version.')
  }
  const fields = ['format', 'schemaVersion', 'exportedAt', 'characters']
  if (version >= 23) fields.push('savedEntries')
  if (version >= 21) fields.push('environmentalZones')
  if (version >= 7) fields.push('contentPacks')
  if (version >= 14) fields.push('folders')
  if (!containsOnly(value, fields) ||
      !isTimestamp(value.exportedAt) || !Array.isArray(value.characters)) {
    throw new BackupError('The backup contains unsupported fields or has an invalid format.')
  }

  const characters = value.characters.map((character, index) => decodeCharacter(character, index, version))
  if (new Set(characters.map(({ id }) => id)).size !== characters.length) {
    throw new BackupError('This backup contains duplicate character IDs.')
  }

  let contentPacks: ContentPack[] | undefined
  if (value.contentPacks !== undefined) {
    if (!Array.isArray(value.contentPacks)) throw new BackupError('The backup content pack list is invalid.')
    const versions = new Set<string>()
    contentPacks = value.contentPacks.map((entry, index) => {
      let pack: ContentPack
      try {
        pack = validateContentPack(entry)
      } catch (error) {
        if (!(error instanceof ContentPackError)) throw error
        throw new BackupError(`Embedded pack ${index + 1}: ${error.message}`)
      }
      const key = versionKey(pack.manifest)
      if (pack.manifest.packId.startsWith('mutts.')) throw new BackupError('Backups use the bundled library for official packs.')
      if (versions.has(key)) throw new BackupError(`The backup contains duplicate content pack version ${key}.`)
      versions.add(key)
      return pack
    })
  }
  if (value.folders === undefined && characters.some(({ placement }) => placement)) throw new BackupError('Missing library folders.')
  const zones = value.environmentalZones
  if (version >= 21 && (!Array.isArray(zones) || !zones.every(z => isBackupZone(z, version)) || !Array.isArray(value.folders) ||
    new Set([...zones, ...characters].map(row => row.id)).size !== zones.length + characters.length))
    throw new BackupError('The Environmental Zone library is invalid or contains duplicate IDs.')
  const environmentalZones: BackupZone[] | undefined = Array.isArray(zones) ? zones : undefined
  const entries = value.savedEntries
  if (version >= 23 && (!Array.isArray(entries) || !entries.every(isBackupEntry)))
    throw new BackupError('The backup contains invalid saved Skills or Flaws.')
  const savedEntries: BackupEntry[] | undefined = Array.isArray(entries) ? entries : undefined
  const folders = value.folders === undefined ? undefined : readFolders(value.folders, characters, version >= 17, version >= 18, environmentalZones, savedEntries)
  return { format, ...(savedEntries && {savedEntries}), schemaVersion: savedEntries ? 23 : environmentalZones ? zoneVersion(environmentalZones) : backupVersion(characters), ...(environmentalZones && {environmentalZones}), exportedAt: value.exportedAt, characters,
    ...(folders && { folders }),
    ...(contentPacks?.length ? { contentPacks } : {}),
  }
}
