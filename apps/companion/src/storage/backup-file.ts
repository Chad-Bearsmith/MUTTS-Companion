import { BackupError, createBackup, parseBackup } from '@mutts/core/domain/backup'
import type { EnvironmentalZone } from '../library/environment.ts'
import type { CharacterBackup } from '@mutts/core/domain/backup'
import type { Character } from '@mutts/core/domain/character'
import type { LibraryFolder } from '@mutts/core/domain/library-folders'
import { foundryTokenSettings } from '../library/foundry-token.ts'

const maxBytes = 32 * 1024 * 1024

export async function readBackup(file: Blob): Promise<CharacterBackup> {
  if (file.size > maxBytes) throw new BackupError('Choose a backup file of 32 MiB or less.')
  const bytes = await file.arrayBuffer()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new BackupError('This backup file must use UTF-8 text.')
  }
  const backup = parseBackup(text)
  if (backup.characters.some(c => typeof c.sheet.sheetType === 'object') ||
    backup.folders?.some(folder => folder.type)) throw new BackupError('This backup includes custom sheet types, which Companion does not support.')
  // Restore the sheet snapshots. Older exports may also carry standalone definitions.
  delete backup.contentPacks
  for (const character of backup.characters) delete character.selectedPacks
  return backup
}

export function backupFile(characters: readonly Character[], folders?: LibraryFolder[], zones?: EnvironmentalZone[]): Blob {
  const backup = createBackup(characters, undefined, folders)
  if (zones?.length || folders?.some(f => f.tab === 'environment')) {
    backup.schemaVersion = 21
    backup.environmentalZones = (zones ?? []).map(({id,name,coverage,interactible,effects,placement}) =>
      ({id,name,coverage,interactible,effects,...(placement && {placement})}))
  }
  for (const character of backup.characters) {
    delete character.selectedPacks
    character.sheet = { ...character.sheet, foundryToken: foundryTokenSettings(character.sheet) }
  }
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' })
  if (blob.size > maxBytes) {
    throw new BackupError(characters.length > 1
      ? 'This backup exceeds 32 MiB. Export smaller backups from individual character pages.'
      : 'This character exceeds the 32 MiB backup limit.')
  }
  return blob
}
