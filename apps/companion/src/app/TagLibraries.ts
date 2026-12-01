import { createContext } from 'react'
import { emptyBindingOptions } from './binding-suggestions'
import type { BindingOptions } from './binding-suggestions'

export const TagLibrariesContext = createContext<{
  bindings: BindingOptions
}>({ bindings: emptyBindingOptions })
