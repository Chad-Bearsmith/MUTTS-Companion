import type { Character } from './character.ts'
import { emptyPlay } from './play.ts'
import type { PlayState } from './play.ts'
import { isPlayState } from './play-validation.ts'
import { emptySheet, packLockKey, sheetPackLocks } from './sheet.ts'
import type { CharacterSheet, PackLock } from './sheet.ts'
import { containsOnly, isCharacterSheet, isObject, isPackLock, isSelectedPackList, uuid } from './sheet-validation.ts'

const format = 'mutts-companion-backup'
const schemaVersion = 6
const maxBytes = 5 * 1024 * 1024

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
}

export class BackupError extends Error {}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString() === value
}

function decodeCharacter(value: unknown, index: number, version: 1 | 2 | 3 | 4 | 5 | 6): BackupCharacter {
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

export function createBackup(characters: readonly Character[]): CharacterBackup {
  return {
    format,
    schemaVersion,
    exportedAt: new Date().toISOString(),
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
  if (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5 && version !== schemaVersion) {
    throw new BackupError('This backup uses an unsupported format version.')
  }
  if (!containsOnly(value, ['format', 'schemaVersion', 'exportedAt', 'characters']) ||
      !isTimestamp(value.exportedAt) || !Array.isArray(value.characters)) {
    throw new BackupError('The backup contains unsupported fields or has an invalid format.')
  }

  const characters = value.characters.map((character, index) => decodeCharacter(character, index, version))
  if (new Set(characters.map(({ id }) => id)).size !== characters.length) {
    throw new BackupError('This backup contains duplicate character IDs.')
  }

  return { format, schemaVersion, exportedAt: value.exportedAt, characters }
}

export async function readBackup(file: Blob): Promise<CharacterBackup> {
  if (file.size > maxBytes) throw new BackupError('Choose a backup file of 5 MiB or less.')
  const bytes = await file.arrayBuffer()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new BackupError('This backup file must use UTF-8 text.')
  }
  return parseBackup(text)
}

export function backupFile(characters: readonly Character[]): Blob {
  const blob = new Blob([JSON.stringify(createBackup(characters))], { type: 'application/json' })
  if (blob.size > maxBytes) {
    throw new BackupError('This backup exceeds 5 MiB. Export smaller backups from individual character pages.')
  }
  return blob
}
