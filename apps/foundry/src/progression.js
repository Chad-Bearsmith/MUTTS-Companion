// Skill Improvement, Improving & Upgrading a Passive Skill, and Companion PlayCleanup.
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { endScene, endSession } from '@mutts/core/domain/play'
import { skillBase, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { skillCost } from '@mutts/core/library/build-cost'
import { findLinkedTag } from '@mutts/core/library/reference'
import { reference } from './exchange.ts'
export function canImprove(skill) {
  return !(skill.tags??[]).some(tag=>findLinkedTag(reference,tag)?.id.endsWith('.no-improvement'))
}

export function sessionScopes(sheet,current) {
  return [{state:current.root,skills:sheet.skills},...current.independent.map(({id,state})=>{
    const owner=sheet.skills.find(s=>s.id===id)
    return {state,owner,skills:owner?.entity?.skills??[]}
  })]
}

export function improvementPlan(sheet,play,scopes) {
  if(isEnemy(sheet.sheetType))return []
  const planned=[]
  for(const {owner,state,skills} of scopes){
    const seen=new Set(state.improvement.filter(m=>m.status==='resolved').map(m=>m.skillId))
    for(const {status,skillId,name} of state.improvement){
      if(status!=='pending'||seen.has(skillId))continue
      seen.add(skillId)
      const universal=state===play.root && ['stamina','health'].includes(skillId)
      const skill=universal?sheet[skillId]:skills.find(s=>s.id===skillId)
      const label=[owner?.name,skill?.name??name].filter(Boolean).join(' · ')
      if(!skill || !canImprove(skill)){planned.push({label,skip:skill?'No Improvement':'Skill removed'});continue}
      const cost=universal?null:skillCost(reference,skill)
      const base=universal?{total:sheetUniversalTotal(sheet,skillId)}:skillBase(skill,cost,sheet)
      const passive=skill.function==='Passive'
      const target=passive && base.magnitude!=null && base.remainder!=null ? base.magnitude*5+base.remainder : base.total
      const inferred=universal?skill.total:cost.total!=null&&target!=null?cost.total+target:null
      const before=skill.buildPoints??inferred
      const problem=!Number.isSafeInteger(target)||!Number.isSafeInteger(before)||before<0||!Number.isSafeInteger(before+5)||cost?.approvalNeeded
      planned.push({skill,skillId,ownerId:owner?.id,label,target,before,passive,manual:!universal && cost.total==null,problem})
    }
  }
  return planned
}

export function completeCleanup(play,scopes,session,results,enemy=false){
  for(const r of results){
    r.skill.buildPoints=r.before+r.bp
    if(r.manual){
      if(r.passive){r.skill.magnitude=Math.floor((r.target+r.bp)/5);r.skill.remainder=(r.target+r.bp)%5}
      else r.skill.total=r.target+r.bp
    }
  }
  const clean=session?endSession:endScene
  play.root=clean(play.root,enemy)
  play.independent=play.independent.map(({id,state},i)=>({id,state:clean(state,Boolean(scopes[i+1].owner?.tags.some(t=>findLinkedTag(reference,t)?.id==='independent.reset')))}))
  if(play.enemyDamageLocked)play.enemyDamageLocked=false
  if(session)play.startedAt=null
}
