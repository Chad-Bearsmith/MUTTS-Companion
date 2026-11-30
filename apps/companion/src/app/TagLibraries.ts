import { createContext } from 'react'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { emptyBindingOptions } from './binding-suggestions'
import type { BindingOptions } from './binding-suggestions'

export const TagLibrariesContext = createContext<{
  selected: readonly ContentPack[]
  installed: readonly ContentPack[]
  bindings: BindingOptions
}>({ selected: [], installed: [], bindings: emptyBindingOptions })
