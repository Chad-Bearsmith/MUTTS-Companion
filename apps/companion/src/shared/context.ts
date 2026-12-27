import { createContext } from 'react'
import type { View, Command } from './model'
export const SharedCombat = createContext<{offline?:string[];view: View; send: (command: Command) => Promise<void>} | null>(null)
