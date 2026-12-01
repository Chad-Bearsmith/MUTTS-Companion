import { createContext } from 'react'
import { emptyBindingOptions } from './binding-suggestions'
import type { BindingOptions } from './binding-suggestions'

export const TagLibrariesContext = createContext<{
  focusNewTag?: (id: string) => void
  bindings: BindingOptions
}>({ bindings: emptyBindingOptions })
