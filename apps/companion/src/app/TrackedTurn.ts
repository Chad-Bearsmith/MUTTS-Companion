import { createContext } from 'react'
import type { OrderActor } from '../shared/model'
import type { TaskCommand } from '../shared/turn-review'

export const TrackedTurn = createContext<{
  edit?:import('./TurnReview').Edit
  actor: OrderActor
  turn: string | null
  round: number
  send: (cmd: TaskCommand) => Promise<void>
} | null>(null)
