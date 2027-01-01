import { autonomousAmount } from '@mutts/core/library/skill-trackers'
import { reference } from './exchange.ts'
import { activeTurn, awardKey } from './turns.js'
import { independentEntry, removed } from './zone-position.js'

// Autonomous N · write the turn receipt and the AP change in one Item update.
// A zero balance is not evidence that the Independent hasn't spent its grant.
export function autonomousGrant(item,state,{turn,deployed}={}){
  if(!item.actor)return
  const n=autonomousAmount(reference,independentEntry(item))
  if(!n)return
  const current=turn??(globalThis.game?.combat?.started && activeTurn(item.actor))
  if(!current || current.round<2)return
  const key=awardKey(current)
  if(item.getFlag('mutts','autonomousTurn')===key)return
  if(state.defeated){
    state.ap=0
    return
  }
  // Edition 55 · no grant or loss for an absent Summon. Its cap applies at turn end.
  if(!(deployed ?? !removed(item)))return
  state.ap=(state.ap??0)+n
  return {'flags.mutts.autonomousTurn':key}
}
