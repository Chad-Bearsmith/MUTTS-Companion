import { editEntity, entityPlay, type PlayState } from '@mutts/core/domain/play'
import type { Review } from './turn-review.ts'

// Autonomous N · the encounter holds outstanding grants, never the library sheet.
// Consume each grant in the same write that deploys or revives the Independent.
export function grantAutonomous(actor: {play?:PlayState; review?:Review}, round:number) {
  const {review}=actor
  if (!actor.play || review?.arriving || round<2 || review?.round!==round || !review.autonomousDue?.length) return
  const remaining=[]
  for(const grant of review.autonomousDue){
    if(review.children?.[grant.id]===null || entityPlay(actor.play,grant.id).defeated){
      remaining.push(grant)
      continue
    }
    actor.play=editEntity(actor.play,grant.id,state=>({...state,ap:(state.ap??0)+grant.ap}))
    ;(review.automatic??=[]).push(grant.name+' · Autonomous '+grant.ap+' · +'+grant.ap+' AP')
  }
  review.autonomousDue=remaining
}
