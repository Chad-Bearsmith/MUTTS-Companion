import { createContext } from 'react'
import type { View, Command } from './model'
export const SharedCombat = createContext<{view: View; send: (command: Command) => Promise<void>} | null>(null)
