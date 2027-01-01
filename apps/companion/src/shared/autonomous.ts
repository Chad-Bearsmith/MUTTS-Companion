import { editEntity, entityPlay, type PlayState } from '@mutts/core/domain/play'
import type { CharacterSheet, IndependentSkill } from '@mutts/core/domain/sheet'
import { autonomousAmount } from '@mutts/core/library/skill-trackers'
import { coreReference } from '../library/core.ts'
import type { Review } from './turn-review.ts'

// Independent Tags · Autonomous N. The balance lives on the Independent.
// The once-per-turn receipt belongs to the owner, even after a transfer.
export function grantAutonomous(actor: {sheet?:CharacterSheet; play?:PlayState; review?:Review}, round:number, deployed?:string) {
  const {review}=actor
  if (!actor.play || !actor.sheet || review?.arriving || round<2 || review?.round!==round || !review.autonomousDue?.length) return
  const remaining=[]
  for(const grant of review.autonomousDue){
    const skill=actor.sheet.skills.find(s=>s.id===grant.id)
    if(!skill || !autonomousAmount(coreReference,skill) || review.autonomousGranted?.includes(grant.id))continue
    if(review.children?.[grant.id]===null || entityPlay(actor.play,grant.id).defeated){
      // Once absent or Defeated, the next deployment or recovery qualifies.
      remaining.push(grant.onReturn ? {...grant,onReturn:false} : grant)
      continue
    }
    if(grant.onReturn && grant.id!==deployed){
      remaining.push(grant)
      continue
    }
    actor.play=editEntity(actor.play,grant.id,state=>({...state,ap:(state.ap??0)+grant.ap}))
    ;(review.autonomousGranted??=[]).push(grant.id)
    ;(review.automatic??=[]).push(grant.name+' · Autonomous '+grant.ap+' · +'+grant.ap+' AP')
  }
  review.autonomousDue=remaining
}

export function transferAutonomous(from:Review|undefined,to:Review|undefined,skill:IndependentSkill,waiting:boolean){
  const {id,name}=skill
  const ap=autonomousAmount(coreReference,skill)
  if(!ap)return
  if(from?.autonomousDue){
    // Older turns only recorded the outstanding grants.
    if(!from.autonomousGranted && !from.autonomousDue.some(grant=>grant.id===id))from.autonomousGranted=[id]
    from.autonomousDue=from.autonomousDue.filter(grant=>grant.id!==id)
  }
  // A transfer alone is not a deployment. Even a deployed arrival may qualify later this turn.
  if(to?.round && !to.autonomousGranted?.includes(id) && !to.autonomousDue?.some(g=>g.id===id)){
    ;(to.autonomousDue??=[]).push({id,name,ap,...(!waiting && {onReturn:true})})
  }
}

// A sheet edit must not spend, discard or increase an absent Independent's AP.
// Defeat is still allowed to clear the pool.
export function checkRemovedAP(review:Review|undefined,before:PlayState,after:PlayState){
  for(const [id,zone] of Object.entries(review?.children??{})){
    if(zone!==null)continue
    const current=entityPlay(after,id)
    if((current.ap??0)!==(entityPlay(before,id).ap??0) && !(current.defeated && !current.ap))
      throw new Error('Cannot edit Action Points while the Independent is removed.')
  }
}
