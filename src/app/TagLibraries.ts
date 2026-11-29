import { createContext } from 'react'
import type { ContentPack } from '../library/content-pack'

export const TagLibrariesContext = createContext<{
  selected: readonly ContentPack[]
  installed: readonly ContentPack[]
}>({ selected: [], installed: [] })
