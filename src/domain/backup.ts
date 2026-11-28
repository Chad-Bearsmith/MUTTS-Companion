import type { Character } from './character.ts'

const format = 'mutts-companion-backup'
const schemaVersion = 1
const maxBytes = 5 * 1024 * 1024
const characterId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export interface BackupCharacter extends Omit<Character, 'revision'> {
  rulesRevision: string | null
  packLocks: []
}

export interface CharacterBackup {
  format: typeof format
  schemaVersion: typeof schemaVersion
  exportedAt: string
  characters: BackupCharacter[]
}

export class BackupError extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function containsOnly(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every((key) => keys.includes(key))
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString() === value
}

function decodeCharacter(value: unknown, index: number): BackupCharacter {
  if (!isObject(value) || !containsOnly(value, ['id', 'name', 'createdAt', 'updatedAt', 'rulesRevision', 'packLocks'])) {
    throw new BackupError(`Character ${index + 1} contains unsupported fields or has an invalid format.`)
  }

  const { id, name, createdAt, updatedAt, rulesRevision, packLocks } = value
  if (typeof id !== 'string' || !characterId.test(id) ||
      typeof name !== 'string' || !name || name.trim() !== name ||
      !isTimestamp(createdAt) || !isTimestamp(updatedAt) ||
      (rulesRevision !== null && (typeof rulesRevision !== 'string' || !rulesRevision.trim())) ||
      !Array.isArray(packLocks)) {
    throw new BackupError(`Character ${index + 1} contains invalid character data.`)
  }

  if (packLocks.length > 0) {
    throw new BackupError('This backup references game content packs that this version cannot restore.')
  }

  return { id, name, createdAt, updatedAt, rulesRevision, packLocks: [] }
}

export function createBackup(characters: readonly Character[]): CharacterBackup {
  return {
    format,
    schemaVersion,
    exportedAt: new Date().toISOString(),
    characters: characters.map(({ id, name, createdAt, updatedAt, rulesRevision, packLocks }) => ({
      id,
      name,
      createdAt,
      updatedAt,
      rulesRevision: rulesRevision ?? null,
      packLocks: packLocks ?? [],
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
  if (value.schemaVersion !== schemaVersion) {
    throw new BackupError('This backup uses an unsupported format version.')
  }
  if (!containsOnly(value, ['format', 'schemaVersion', 'exportedAt', 'characters']) ||
      !isTimestamp(value.exportedAt) || !Array.isArray(value.characters)) {
    throw new BackupError('The backup contains unsupported fields or has an invalid format.')
  }

  const characters = value.characters.map(decodeCharacter)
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
