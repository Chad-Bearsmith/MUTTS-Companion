import type { CharacterSheet } from './sheet.ts'

export interface Character {
  id: string
  name: string
  revision: number
  createdAt: string
  updatedAt: string
  rulesRevision?: string | null
  packLocks?: []
  sheet?: CharacterSheet
}

export function normalizeCharacterName(input: string): string {
  const name = input.trim()
  if (!name) throw new Error('Enter a character name.')
  return name
}
