import { deactivateRestricted, frozenBoons } from '@mutts/core/library/activation'
import { chooseUniversal, isUniversalId, universalAdvancement, universalRow, universalStatus } from '@mutts/core/library/universal-improvement'
// Skill Improvement, Improving & Upgrading a Passive Skill, and Companion PlayCleanup.
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { endScene, endSession } from '@mutts/core/domain/play'
import { skillBase } from '@mutts/core/library/skill-totals'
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

function improvementRow(sheet,skill,skillId,owner,label){
  const cost=skillCost(reference,skill)
  const base=skillBase(skill,cost,sheet)
  const passive=skill.function==='Passive'
  const target=passive && base.magnitude!=null && base.remainder!=null ? base.magnitude*5+base.remainder : base.total
  const inferred=cost.total!=null&&target!=null?cost.total+target:null
  const before=skill.buildPoints??inferred
  const problem=!Number.isSafeInteger(target)||!Number.isSafeInteger(before)||before<0||!Number.isSafeInteger(before+5)||cost?.approvalNeeded
  return {skill,skillId,ownerId:owner?.id,label,target,before,passive,manual:cost.total==null,problem}
}

import { trainingCost } from '@mutts/core/library/training'
export { trainingCost }

export function trainingOptions(sheet,play){
  if(isEnemy(sheet.sheetType))return []
  const options=[]
  function add(skill,id,name,owner,marks){
    if(!canImprove(skill) || marks?.some(mark=>mark.skillId===id))return
    const label=[owner?.name,name].filter(Boolean).join(' · ')
    const row=improvementRow(sheet,skill,id,owner,label)
    options.push({...row,key:JSON.stringify([owner?.id??null,id]),price:trainingCost(row.before)})
  }
  if(!universalStatus(play.root.improvement)){
    const {before,price,problem}=universalAdvancement(sheet)
    options.push({...universalRow,before,price,problem})
  }
  for(const skill of sheet.skills){
    add(skill,skill.id,skill.name,null,play.root.improvement)
    if(skill.function!=='Independent')continue
    const marks=play.independent.find(s=>s.id===skill.id)?.state.improvement
    for(const child of skill.entity?.skills??[])add(child,child.id,child.name,skill,marks)
  }
  return options.sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true,sensitivity:'base'}))
}

export function selectedTraining(record,keys){
  const selected=trainingOptions(record.sheet,record.play).filter(row=>keys.has(row.key))
  if(selected.length!==keys.size || selected.some(row=>row.problem || row.price===null))
    throw new Error('Review the selected Skills and their BP before Training.')
  const cost=selected.reduce((sum,row)=>sum+row.price,0)
  if(!Number.isSafeInteger(cost) || cost>(record.play.wealth??0))throw new Error('Insufficient Wealth for the selected Training.')
  return {selected,cost}
}

export function improvementPlan(sheet,play,scopes) {
  if(isEnemy(sheet.sheetType))return []
  const planned=universalStatus(play.root.improvement)==='pending'?[universalRow]:[]
  for(const {owner,state,skills} of scopes){
    const seen=new Set(state.improvement.filter(m=>m.status==='resolved').map(m=>m.skillId))
    for(const {status,skillId,name} of state.improvement){
      if(status!=='pending'||seen.has(skillId))continue
      seen.add(skillId)
      if(state===play.root && isUniversalId(skillId))continue
      const skill=skills.find(s=>s.id===skillId)
      const label=[owner?.name,skill?.name??name].filter(Boolean).join(' · ')
      if(!skill || !canImprove(skill)){planned.push({label,skip:skill?'No Improvement':'Skill removed'});continue}
      planned.push(improvementRow(sheet,skill,skillId,owner,label))
    }
  }
  return planned
}

// Resolve the one shared opportunity before any dice are rolled or Wealth is spent.
export function sessionAwards(sheet,play,training,choice){
  const {selected,cost}=selectedTraining({sheet,play},training)
  const plan=improvementPlan(sheet,play,sessionScopes(sheet,play))
  const pending=[...plan,...selected].map(row=>{
    if(row.key!==universalRow.key)return row
    const chosen=chooseUniversal(sheet,choice)
    return {...chosen,skill:sheet[chosen.skillId],price:row.price}
  })
  return {pending,cost}
}

export function applyAwards(results){
  for(const r of results){
    r.skill.buildPoints=r.before+r.bp
    if(r.manual){
      if(r.passive){r.skill.magnitude=Math.floor((r.target+r.bp)/5);r.skill.remainder=(r.target+r.bp)%5}
      else r.skill.total=r.target+r.bp
    }
  }
}

export function completeCleanup(play,scopes,session,results,enemy=false){
  applyAwards(results)
  function clean(state,reset,skills=[]){
    const frozen=frozenBoons([...(scopes[0]?.skills??[]),...skills],state)
    return deactivateRestricted([...(scopes[0]?.skills??[]),...skills],session?endSession(state,reset,frozen):endScene(state,reset,false,frozen))
  }
  play.root=clean(play.root,enemy)
  play.independent=play.independent.map(({id,state},i)=>({id,state:clean(state,Boolean(scopes[i+1].owner?.tags.some(t=>findLinkedTag(reference,t)?.id==='independent.reset')),scopes[i+1].skills)}))
  if(play.enemyDamageLocked)play.enemyDamageLocked=false
  if(session)play.startedAt=null
}
