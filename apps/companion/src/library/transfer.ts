// Wealth & Rewards → Transferable / Attached To X. Work on isolated records so a
// stale transfer or a rejected Worker request can never change one side alone.
import type {Character} from '@mutts/core/domain/character'
import {emptyPlay} from '@mutts/core/domain/play'
import {isPlayState} from '@mutts/core/domain/play-validation'
import {sheetPackLocks} from '@mutts/core/domain/sheet'
import {isCharacterSheet} from '@mutts/core/domain/sheet-validation'
import {attachments, lostRewards} from '@mutts/core/library/rewards'
import {findLinkedTag} from '@mutts/core/library/reference'
import {coreReference, resolveCorePlay} from './core.ts'

export type Holder = Character & {position?:number}
export type Transfer = { roster: Holder[]; submit:(skill:string,to:Holder,recipientPays:boolean)=>Promise<void> }

export function transferReward(from:Holder,to:Holder,id:string,combat:boolean,recipientPays:boolean) {
  if(!from.sheet || !to.sheet || from.id===to.id)throw new Error('Review the selected sheets.')
  if(combat && (from.position===undefined || from.position!==to.position))throw new Error('Both participants must be in the same Combat Zone.')
  const [left,right]=[from,to].map(record=>{
    const sheet=structuredClone(record.sheet!)
    return {...record,sheet,play:resolveCorePlay(structuredClone(record.play??emptyPlay()),sheet)}
  })
  const skill=left.sheet.skills.find(s=>s.id===id)
  if(!skill?.tags.some(tag=>findLinkedTag(coreReference,tag)?.id==='reward-unique.transferable') ||
      lostRewards(coreReference,left.sheet.skills,left.play.root).has(id))throw new Error('This Skill is unavailable.')
  const moving=[skill,...attachments(coreReference,left.sheet.skills,skill)]
  const ids=new Set(moving.map(s=>s.id))
  if(right.sheet.skills.some(s=>ids.has(s.id)))throw new Error('The recipient already has this Skill.')
  if(left.play.root.skillUses?.some(u=>ids.has(u.id)&&!u.result))throw new Error('Finish the pending Skill use before transferring it.')
  if(combat){
    const payer=(recipientPays?right:left).play.root
    if(!payer.ap || payer.defeated)throw new Error('The selected payer needs 1 AP.')
    payer.ap--
  }
  left.sheet.skills=left.sheet.skills.filter(s=>!ids.has(s.id))
  right.sheet.skills.push(...moving)
  function move<T>(source:T[],dest:T[],belongs:(entry:T)=>boolean){
    dest.push(...source.filter(belongs))
    return source.filter(e=>!belongs(e))
  }
  const a=left.play.root,b=right.play.root
  a.trackers=move(a.trackers,b.trackers,t=>!!t.skillId && ids.has(t.skillId))
  a.improvement=move(a.improvement,b.improvement,m=>ids.has(m.skillId))
  a.effects=move(a.effects,b.effects,e=>!!e.automatic && moving.some(s=>s.tags.some(t=>e.id==='auto:'+s.id+'/'+t.id)))
  if(a.skillUses)a.skillUses=move(a.skillUses,b.skillUses??=[],u=>ids.has(u.id))
  left.play.independent=move(left.play.independent,right.play.independent,i=>ids.has(i.id))
  for(const row of [left,right]){
    row.play=resolveCorePlay(row.play,row.sheet)
    if(!isCharacterSheet(row.sheet)||!isPlayState(row.play,row.sheet))throw new Error('Transfer would invalidate a sheet. Check its bindings and counters.')
    row.packLocks=sheetPackLocks(row.sheet)
    row.revision++
    row.updatedAt=new Date().toISOString()
  }
  return [left,right]
}
