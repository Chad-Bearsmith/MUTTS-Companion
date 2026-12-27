import { entityPlay } from '@mutts/core/domain/play'
import { linked,paymentPools,skillCostPlan } from '@mutts/core/library/skill-payment'
import { skillAvailability } from '@mutts/core/library/skill-availability'
import { skillsFor } from './turn-review.ts'
import { eligibility,reactionEvents } from './targets.ts'
import type { Positioned } from './movement.ts'

export function reactionMode(actors:Positioned[]) {
  return actors.find(a=>a.review?.reactionMode)?.review?.reactionMode??'Assisted'
}

export function responses(actors:Positioned[],round:number,only?:string) {
  const mode=reactionMode(actors)
  if(mode==='Manual')return []
  return actors.flatMap(a=>{
    if(!a.play || !a.sheet)return []
    return skillsFor(a,true).flatMap(row=>{
      const {skill,owner}=row
      if(skill.function!=='Reaction')return []
      const self=a.id+(owner?'/'+owner.id:'')
      const events=reactionEvents(actors,round,skill,self)
      return events.flatMap(event=>{
        if(only&&only!==event.id)return []
        const rules=eligibility(skill,actors,self,false,event.trigger)
        const targets=Array.from(rules.reasons).filter(([,reason])=>!reason).map(([key])=>key)
        if(!targets.length)return []
        const automatic=linked(skill).some(t=>t.id==='restriction.automatic')
        const state=entityPlay(a.play!,owner?.id)
        const status=skillAvailability(skill,state,round,state.skillUses?.find(u=>u.id===skill.id)?.cooldownRound)
        const funded=paymentPools(owner).some(pool=>['ap','free'].some(method=>skillCostPlan(skill,a.play!,owner,method,pool).available))
        const blocked=status.expended?'Expended':automatic&&status.blockers.length?'Unavailable':!funded&&!status.depleted?'Cost unavailable':''
        const stage=event.trigger.outcomes?'After Resolution':'Before Resolution'
        const key=[round,event.id,stage].join(':')
        const passed=!!a.review?.reactionPasses?.includes(key)
        return [{actor:a,row,self,targets,automatic,event,stage,key,blocked,passed,ap:state.ap}]
      })
    })
  })
}

export function waitingOn(actors:Positioned[],round:number,id?:string) {
  if(!id)return
  const guided=reactionMode(actors)==='Guided'
  return responses(actors,round,id).find(r=>!r.blocked && (r.automatic||guided&&!r.passed))
}
export function requireResponses(actors:Positioned[],round:number,id?:string) {
  const pending=waitingOn(actors,round,id)
  if(pending)throw new Error('Awaiting Reaction · '+pending.actor.name)
}
