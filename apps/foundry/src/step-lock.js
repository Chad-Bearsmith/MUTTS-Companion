import {eventScope} from './reaction-events.js'

export const declaring=new Set()
// SRD 42 · Movement and Reaction Skills. The first transaction pays for
// one step. The second consumes its receipt, even if another client resumes.
export function pendingStep(t,scope=eventScope()) {
  return Array.from(globalThis.game?.messages ?? []).find(message=>{
    const m=message.flags?.mutts?.movement
    return m?.pending && !m.effect && m.token===t.uuid && m.eventScope===scope
  })
}
