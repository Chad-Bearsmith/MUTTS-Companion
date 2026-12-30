import { activeFlaw, flawOptions, outcomeTrigger, queue, summonReceipt } from '@mutts/core/library/play-flaws'
export { flawOptions } from '@mutts/core/library/play-flaws'
import { effectDisplayName, tagDisplayName } from '@mutts/core/domain/bound-name'
import type { CharacterSheet, Skill } from '@mutts/core/domain/sheet'
import type { Character } from '@mutts/core/domain/character'
import type { Effect, EntityPlay, PaidSkillUse } from '@mutts/core/domain/play'
import { canMatchWhen, matchesIncoming, matchesUse, whenCategories } from '@mutts/core/library/flaw-events'
import { referencedTags } from '@mutts/core/library/skill-totals'

export function useFlaws(sheet:CharacterSheet, state:EntityPlay, owner:string|undefined,
  skill:Skill|'Health'|'Stamina', outcome:'success'|'failure'|'summon', waitFor?:string) {
  const skillName=typeof skill==='string'?skill:skill.name
  const flawTags=typeof skill==='string'?[]:referencedTags(skill.tags)
    .filter(t=>whenCategories.includes(t.category??'')).map(t=>({kind:t.category!,name:tagDisplayName(t)}))
  const roll={skillName,skillId:typeof skill==='string'?skill.toLowerCase():skill.id,flawTags,summoned:outcome==='summon'}
  for(const row of flawOptions(sheet,state,owner,!waitFor)){
    if(waitFor && (!canMatchWhen(row.tag,sheet.skills) || (!outcomeTrigger(row.rule) && !activeFlaw(row.bane))))continue
    const matches=(result?:string)=>matchesUse(row.rule,row.x,roll,result,row.tag.whenTarget)
    if(matches())state=queue(state,row,skillName,crypto.randomUUID())
    else if(waitFor ? matches('success') || matches('failure')
      : matches(outcome))state=queue(state,row,skillName,crypto.randomUUID(),waitFor)
  }
  return state
}

// Final outcomes can change under opposition. A mixed result needs a table ruling.
export function finishFlaws(state:EntityPlay, use:PaidSkillUse, ruling?:'Success'|'Failure'|'Mixed'):EntityPlay {
  if(!use.result || !use.useId || !state.flawEvents?.some(e=>e.waitFor===use.useId))return state
  const outcomes=new Set([
    ...(use.removalOutcomes??[]).map(r=>r.failed),
    ...(use.combat?.resolved??[]).flatMap(r=>r.effects?.length ? r.effects.map(e=>e.failed) : r.failure ? [true] : []),
  ])
  const known=outcomes.size===1 && !use.combat?.resolved?.some(r=>r.mode!=='apply')
  return settleRollFlaws(state,use.useId,ruling ? ruling.toLowerCase() : known ? (outcomes.has(true)?'failure':'success') : 'mixed')
}

export function settleRollFlaws(state:EntityPlay,id:string,outcome:string):EntityPlay {
  if(!state.flawEvents?.some(e=>e.waitFor===id))return state
  const flawEvents=state.flawEvents.flatMap(e=>{
    if(e.waitFor!==id)return [e]
    if(outcome!==e.outcome)return []
    const event={...e}
    delete event.waitFor
    delete event.outcome
    return [event]
  })
  return {...state,flawEvents}
}

export function incomingFlaws(sheet:CharacterSheet,state:EntityPlay,owner:string|undefined,
  effect:Effect|{kind:'Damage';name:string}) {
  const name=effect.kind==='Damage'?effect.name:effectDisplayName(effect)
  const input=effect.kind==='Damage'?{action:'damage',tagName:name}:
    {action:'condition.'+effect.kind.toLowerCase()+'.incoming',conditionName:name}
  for(const row of flawOptions(sheet,state,owner)){
    if(matchesIncoming(row.rule,row.x,input,true,row.tag.nestedTag?.category))state=queue(state,row,name,crypto.randomUUID())
  }
  return state
}

export type FlawDecision = {manual:string}

export function decideFlaw(sheet:CharacterSheet,state:EntityPlay,owner:string|undefined,
  decision:FlawDecision):EntityPlay {
  const row=flawOptions(sheet,state,owner).find(r=>r.tag.id===decision?.manual)
  if(!row)throw new Error('Review the current Flaw and Bane.')
  return queue(state,row,'Declared Event',crypto.randomUUID())
}

// Keep the updated automatic Bane when a manually entered effect is appended.
export function receiveCondition(sheet:CharacterSheet,state:EntityPlay,owner:string|undefined,effect:Effect){
  const next=incomingFlaws(sheet,state,owner,effect)
  return effect.current ? {...next,effects:[...next.effects,effect]} : next
}

export function summonIncrease(sheet: CharacterSheet | undefined, tagId: string, amount: number) {
  for (const flaw of sheet?.flaws ?? []) {
    const tag = flaw.tags.find(t => t.id === tagId)
    if (tag) return summonReceipt(tag.reference?.definitionId, amount)
  }
}

// Compare committed receipts per combatant. Joining, reloading and opening a
// different sheet must not replay history. Pending events have no receipt yet.
export function freshFlawNotices(previous: readonly Character[], actors: readonly Character[], showOwner = true) {
  const prior = new Map(previous.map(a => [a.id, a]))
  const lines: string[] = []
  for (const actor of actors) {
    const old = prior.get(actor.id)
    if (!old || !actor.play || actor.play === old.play) continue
    function collect(state: EntityPlay, before?: EntityPlay, owner?: string) {
      if (!state.flawEvents?.length || state.flawEvents === before?.flawEvents) return
      const seen = new Set(before?.flawEvents?.filter(e => e.receipt).map(e => e.id))
      for (const {id, tag, receipt} of state.flawEvents) {
        if (!receipt || seen.has(id)) continue
        const increase = summonIncrease(actor.sheet, tag, receipt.after - receipt.before)
        lines.push([showOwner && actor.name, owner, receipt.name, increase ?? receipt.before+' → '+receipt.after].filter(Boolean).join(' · '))
      }
    }
    collect(actor.play.root, old.play?.root)
    for (const child of actor.play.independent)
      collect(child.state, old.play?.independent.find(i => i.id === child.id)?.state,
        actor.sheet?.skills.find(s => s.id === child.id)?.name)
  }
  return lines
}
