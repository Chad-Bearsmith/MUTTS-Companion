import { BackupError, createBackup } from '@mutts/core/domain/backup'
import { parseItems, type BuildEntry } from '@mutts/core/library/item-exchange'
import { readSheetBackup } from '@mutts/core/library/environment-exchange'
import type { EnvironmentalZone } from '../library/environment.ts'
import type { BackupEntry, CharacterBackup } from '@mutts/core/domain/backup'
import type { Character } from '@mutts/core/domain/character'
import type { LibraryFolder } from '@mutts/core/domain/library-folders'
import { foundryTokenSettings } from '../library/foundry-token.ts'

const maxBytes = 32 * 1024 * 1024

async function readText(file: Blob) {
  if (file.size > maxBytes) throw new BackupError('Choose a backup file of 32 MiB or less.')
  const bytes = await file.arrayBuffer()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new BackupError('This backup file must use UTF-8 text.')
  }
  return text
}

export async function readBackup(file: Blob): Promise<CharacterBackup> {
  return sheetBackup(await readText(file))
}

// Keep full libraries on the restore path. The standalone parser can also
// read a library, but doing so would drop its sheets and folders.
export async function readLibraryFile(file: Blob): Promise<CharacterBackup | BuildEntry[]> {
  const text = await readText(file)
  let data: unknown
  try { data = JSON.parse(text) } catch { throw new BackupError('This file does not contain valid JSON.') }
  if (data && typeof data === 'object' && 'format' in data && data.format === 'mutts-items') {
    try { return parseItems(text) }
    catch (error) { throw new BackupError((error as Error).message) }
  }
  return sheetBackup(text)
}

function sheetBackup(text: string) {
  const backup = readSheetBackup(text, () => crypto.randomUUID())
  if (backup.characters.some(c => typeof c.sheet.sheetType === 'object') ||
    backup.folders?.some(folder => folder.type)) throw new BackupError('This backup includes custom sheet types, which Companion does not support.')
  // Restore the sheet snapshots. Older exports may also carry standalone definitions.
  delete backup.contentPacks
  for (const character of backup.characters) delete character.selectedPacks
  return backup
}

export function backupFile(characters: readonly Character[], folders?: LibraryFolder[], zones?: EnvironmentalZone[], entries?: BackupEntry[]): Blob {
  const backup = createBackup(characters, undefined, folders, zones, entries)
  for (const character of backup.characters) {
    delete character.selectedPacks
    character.sheet = { ...character.sheet, foundryToken: foundryTokenSettings(character.sheet) }
  }
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' })
  if (blob.size > maxBytes) {
    throw new BackupError(folders || characters.length > 1
      ? 'This backup exceeds 32 MiB. Export smaller backups from individual character pages.'
      : 'This character exceeds the 32 MiB backup limit.')
  }
  return blob
}
