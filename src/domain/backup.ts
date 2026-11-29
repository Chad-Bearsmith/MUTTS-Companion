import type { Character } from './character.ts'
import { emptyPlay } from './play.ts'
import type { PlayState } from './play.ts'
import { isPlayState } from './play-validation.ts'
import { emptySheet, packLockKey, sheetPackLocks } from './sheet.ts'
import type { CharacterSheet, PackLock } from './sheet.ts'
import { containsOnly, isCharacterSheet, isObject, isPackLock, isSelectedPackList, uuid } from './sheet-validation.ts'
import { ContentPackError, validateContentPack, versionKey } from '../library/content-pack.ts'
import type { ContentPack } from '../library/content-pack.ts'

const format = 'mutts-companion-backup'
const schemaVersion = 11
const maxBytes = 32 * 1024 * 1024

export interface BackupCharacter extends Omit<Character, 'revision'> {
  rulesRevision: string | null
  packLocks: PackLock[]
  sheet: CharacterSheet
  play: PlayState
}

export interface CharacterBackup {
  format: typeof format
  schemaVersion: typeof schemaVersion
  exportedAt: string
  characters: BackupCharacter[]
  contentPacks?: ContentPack[]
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
  if (!isCharacterSheet(sheet, version >= 3)) {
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
  if (selectedPacks !== undefined && (!isSelectedPackList(selectedPacks) || selectedPacks.some((selected) =>
    packLocks.some((linked) => linked.packId === selected.packId && packLockKey(linked) !== packLockKey(selected)),
  ))) {
    throw new BackupError(`Character ${index + 1} contains invalid content pack selections.`)
  }
  return { id, name, createdAt, updatedAt, rulesRevision, packLocks, sheet, play,
    ...(selectedPacks?.length ? { selectedPacks } : {}),
  }
}

export function createBackup(characters: readonly Character[], contentPacks?: ContentPack[]): CharacterBackup {
  return {
    format,
    schemaVersion,
    exportedAt: new Date().toISOString(),
    ...(contentPacks?.length ? { contentPacks } : {}),
    characters: characters.map(({ id, name, createdAt, updatedAt, rulesRevision, selectedPacks, sheet = emptySheet(), play }) => ({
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

  if (!isObject(value) || value.format !== format) {
    throw new BackupError('Choose a MUTTS Companion backup file.')
  }
  const version = value.schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > schemaVersion) {
    throw new BackupError('This backup uses an unsupported format version.')
  }
  const fields = ['format', 'schemaVersion', 'exportedAt', 'characters']
  if (version >= 7) fields.push('contentPacks')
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
  return { format, schemaVersion, exportedAt: value.exportedAt, characters,
    ...(contentPacks?.length ? { contentPacks } : {}),
  }
}

export async function readBackup(file: Blob): Promise<CharacterBackup> {
  if (file.size > maxBytes) throw new BackupError('Choose a backup file of 32 MiB or less.')
  const bytes = await file.arrayBuffer()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new BackupError('This backup file must use UTF-8 text.')
  }
  return parseBackup(text)
}

export function backupFile(characters: readonly Character[], contentPacks?: ContentPack[]): Blob {
  const blob = new Blob([JSON.stringify(createBackup(characters, contentPacks))], { type: 'application/json' })
  if (blob.size > maxBytes) {
    throw new BackupError(characters.length > 1
      ? 'This backup exceeds 32 MiB. Export smaller backups from individual character pages.'
      : 'This character and its packs exceed the 32 MiB backup limit.')
  }
  return blob
}
