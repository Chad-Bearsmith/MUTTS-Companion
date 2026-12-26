import { createContext } from 'react'
import type { BuildEntry } from '@mutts/core/library/item-exchange'
import type { SavedEntry } from '../domain/saved-entries'

export const EntryContext = createContext<{
  folders?: import('../domain/library-folders').LibraryFolder[]
  saved: SavedEntry[]
  add: (entries: BuildEntry[]) => Promise<void>
} | null>(null)
