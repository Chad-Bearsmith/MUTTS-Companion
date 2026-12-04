import { applyDefeatThreshold, entityPlay, editEntity } from '@mutts/core/domain/play'
import { findLinkedTag } from '@mutts/core/library/reference'
import { skillCost } from '@mutts/core/library/build-cost'
import { skillBase } from '@mutts/core/library/skill-totals'
import { readItem, reference } from './exchange.ts'
import { actorBackup, adjusted, currentScope, gameplayBackup, storedState, thresholds } from './play.js'
import { universalRoll } from './sheet-model.js'
import { rollProfile } from './chat-card.js'
import { cardData, evaluateSkillRoll } from './roll.js'
import { casterCombats } from './turns.js'
import { entities, locked, enemyLock } from './effect-actions.js'
import { documentUpdate, effectOperations } from './cleanup.js'
import { appliedReceipt, commitReceipt, stableId } from './card-receipt.js'
import { cardRow, receiptLine } from './card-row.js'
import { button, choose, difficultyField, el, promptActions, sheetDialog, showDialog } from './controls.js'
import { groupsOf } from './effect-panel.js'
import { effectIdentity, fortuneGroups, fortuneMode } from './effect-rules.js'
import { effectiveFatigue, fatigue, missedInterval, restedEffects, restingDamage } from './rest-rules.js'

const resets=entry=>entry?.tags.some(t=>findLinkedTag(reference,t)?.id==='independent.reset')

function line(parent,label,value){
  const row=el('div')
  row.className='pool'
  row.append(el('span',label),el('b',value))
  parent.append(row)
}
function restHealth(record,state,entry){
  if(!entry)return universalRoll(record.sheet,state,'health','ordinary')
  const base=skillBase(entry,skillCost(reference,entry),record.sheet).total
  return {base,profile:rollProfile(entry,record.play.root,record.sheet.sheetType),
    ...adjusted(base,{id:'health',universal:true,tags:entry.tags},state.effects)}
}
function requireAccess(actor){
  if(!actor?.isOwner)throw new Error('Only an owner or GM can record downtime.')
}
function snapshot(actor,record=actorBackup(actor).characters[0]){
  return JSON.stringify([actor.getFlag('mutts','downtimeRevision'),record])
}
function statusCard(title,name,detail){
  const card=el('article')
  card.className='mutts-chat'
  const heading=el('h3',title)
  heading.className='mc-title'
  card.append(el('small',name+' · Downtime'),heading,el('p',detail))
  return card.outerHTML
}

export function downtimeDialog(actor,action){
  requireAccess(actor)
  const resting=action==='rest', title=resting?'Rest':'Go Without Rest'
  const dialog=sheetDialog(title,actor.name+' · Downtime')
  dialog.classList.add('mutts-downtime')
  const original=actorBackup(actor).characters[0], live=gameplayBackup(actor).characters[0]
  const baseline=snapshot(actor,original), revision=actor.getFlag('mutts','downtimeRevision')??'initial'
  const pools=entities(actor).map(doc=>{
    const entry=doc===actor?undefined:readItem(doc).entry
    return {doc,entry,state:entityPlay(original.play,entry?.id),live:entityPlay(live.play,entry?.id),skip:resets(entry)}
  })
  const root=pools[0], markedId=actor.getFlag('mutts','missedRestSource')
  let interval
  const planned=new Map()
  if(resting){
    for(const pool of pools){
      if(pool.skip)continue
      const effects=restedEffects(pool.state.effects,pool.live.effects)
      planned.set(pool.entry?.id,effects)
    }
  }else{
    interval=missedInterval(root.state.effects,root.live.effects,markedId)
    const {prior,next}=interval
    planned.set(undefined,[...root.state.effects.filter(e=>e!==prior),next])
  }
  // Evaluate conditional Skills and all roll modifiers against the reviewed, post-downtime state.
  const projected=gameplayBackup(actor,record=>{
    for(const pool of pools){
      const effects=planned.get(pool.entry?.id)
      if(effects)record.play=editEntity(record.play,pool.entry?.id,state=>({...state,effects}))
    }
  }).characters[0]
  const rolls=[], sources=el('details')
  sources.append(el('summary','Fatigue Sources to Clear'))
  let diff
  if(resting){
    for(const pool of pools){
      const {doc,entry,state,skip}=pool
      if(skip){line(dialog,doc.name,'[Reset] · Skips Rest');continue}
      const cleared=pool.live.effects.filter(e=>fatigue(e) && (!e.automatic || e.current))
      for(const e of cleared)line(sources,doc.name+' · '+e.source,(e.static?'Static ':'Temporary ')+e.current+' → 0')
      const after=entityPlay(projected.play,entry?.id)
      const value=restHealth(projected,after,entry)
      const member=el('div');member.className='rest-participant';dialog.append(member)
      line(member,doc.name,state.damage?'Health '+(value.total??'—'):'No Roll')
      member.append(el('small',(entry?'Independent Skill':actor.type==='enemy'?'Enemy':'Character')+' · Damage '+state.damage+' · Fatigue '+effectiveFatigue(pool.live.effects)+' → 0'))
      if(state.damage)rolls.push({doc,damage:state.damage,value,groups:fortuneGroups(groupsOf(after.effects),value.profile)})
    }
    if(sources.childElementCount===1)sources.append(el('small','No Fatigue sources.'))
    dialog.append(sources)
    if(rolls.length){
      diff=difficultyField(dialog)
      const totals=el('div');totals.className='prompt-summary'
      dialog.append(totals)
      const options=el('details');options.append(el('summary','Roll Modes'));dialog.append(options)
      for(const row of rolls){
        row.mode=choose(options,row.doc.name+' · Roll Mode',[['ordinary','Ordinary'],['advantage','Advantage'],['disadvantage','Disadvantage']])
        row.mode.value=fortuneMode(row.groups)
        if(row.groups.length)options.append(el('small',row.groups.map(g=>g.name+' '+g.value).join(' · ')))
      }
      function preview(){
        totals.replaceChildren(el('small','Adjusted Health after Fatigue Clears'))
        for(const row of rolls)line(totals,row.doc.name,row.value.total==null?'—':row.value.total+Number(diff.value))
      }
      diff.oninput=preview;preview()
    }else dialog.append(el('p','No Health rolls are due.'))
  }else{
    const {prior,next,increment}=interval
    const summary=el('div');summary.className='prompt-summary'
    line(dialog,'Missed Interval','+1')
    line(summary,'Going Without Rest',(prior?.baseline??prior?.current??0)+' → '+next.baseline)
    summary.append(el('small','Fatigue · Cumulative Static Magnitude'));dialog.append(summary)
    if(increment!==10)dialog.append(el('small','Incoming Fatigue after modifiers · '+increment))
  }
  function verify(){
    requireAccess(actor)
    if(snapshot(actor)!==baseline)throw new Error('The sheet changed. Reopen downtime to review the current values.')
  }
  async function confirm(){
    verify()
    const difficulty=diff?.valueAsNumber??0
    if(!Number.isSafeInteger(difficulty))throw new Error('Enter a whole-number Difficulty Modifier.')
    const key=await stableId(actor.uuid+'/downtime/'+revision)
    const speaker=globalThis.ChatMessage.getSpeaker({actor})
    const messageMode=actor.token?.hidden?'gm':undefined
    const detail=resting?'All Fatigue cleared. '+(rolls.length?rolls.length+' Health '+(rolls.length===1?'roll.':'rolls.'):'No Health rolls were due.'):
      'Going Without Rest · Static Fatigue '+(interval.prior?.baseline??interval.prior?.current??0)+' → '+interval.next.baseline
    const messages=[globalThis.ChatMessage.applyMode({_id:key,speaker,content:statusCard(resting?'Rest Completed':'Missed Interval Recorded',actor.name,detail)},messageMode)]
    const stored=JSON.parse(actor.system.portable), rootState=storedState(actor,stored)
    for(const {doc,value,groups,mode,damage} of rolls){
      const total=value.total+difficulty
      if(value.total==null || !Number.isSafeInteger(total))throw new Error('Set a Health Skill Total for '+doc.name+' before Resting.')
      const fortune=groups.filter(g=>mode.value===(g.first.kind==='Boon'?'advantage':'disadvantage')).map(g=>({
        doc:doc.uuid,kind:'fortune',label:'Reduce '+g.name,group:effectIdentity(g.first),sources:g.sources.map(e=>e.id)}))
      const {snapshot:rollCard,roll}=await evaluateSkillRoll({...value.profile,base:value.base,modifiers:value.modifiers,total,
        name:'Resting Health Roll',context:'Resting',roller:doc.uuid,rest:{damage},stunt:0,difficulty,mode:mode.value,fortune})
      if(rollCard.critical && rollCard.improvement==='Unmarked'){
        rootState.improvement=rootState.improvement.filter(m=>m.skillId!==rollCard.skillId)
        rootState.improvement.push({skillId:rollCard.skillId,name:rollCard.skillName??'Health',status:'pending'})
        rollCard.improvement='Marked'
      }
      const data=await roll.toMessage(cardData(rollCard,speaker,doc),{create:false,messageMode})
      messages.push({...data,_id:globalThis.foundry.utils.randomID()})
    }
    verify()
    const operations=[{action:'create',documentName:'ChatMessage',keepId:true,data:messages}]
    for(const {doc,entry,state} of pools){
      const effects=planned.get(entry?.id)
      if(!effects || (resting && JSON.stringify(state.effects)===JSON.stringify(effects)))continue
      const model=doc===actor?stored:JSON.parse(doc.system.portable)
      const target=storedState(doc,model)
      target.effects=[]
      if(!resting){
        const after=projected.play.root,result=applyDefeatThreshold(after,thresholds(actor,projected,after).defeat)
        Object.assign(target,{ap:result.ap,damage:result.damage,defeated:result.defeated})
      }
      operations.push(...effectOperations(doc,effects))
      if(doc!==actor)operations.push(documentUpdate(doc,{'system.portable':JSON.stringify(model)}))
    }
    const changes={'system.portable':JSON.stringify(stored),'flags.mutts.downtimeRevision':key}
    if(!resting)changes['flags.mutts.missedRestSource']=interval.next.id
    operations.push(documentUpdate(actor,changes))
    await globalThis.foundry.documents.modifyBatch(operations)
    dialog.close()
  }
  const label=resting?(rolls.length?'Rest and Roll Health':'Confirm Rest'):'Record Missed Interval'
  dialog.append(promptActions(dialog,button(label,confirm)))
  return showDialog(dialog)
}

export function restResult(message,roll){
  const key=message.id+'_rest'
  const row=cardRow(key,'Resting Result'), wrapper=el('div')
  wrapper.dataset.sceneRecipients='';wrapper.append(row.node)
  function refresh(){
    row.body.replaceChildren()
    const doc=globalThis.fromUuidSync(roll.roller)
    if(!doc?.isOwner){
      const applied=Object.values(message.getFlag('mutts','history')??{}).some(entry=>entry.key===key)
      row.update(applied,applied?'Applied':'Owner Resolves');return
    }
    if(appliedReceipt(doc,key)){row.update(true,'Applied');row.body.append(receiptLine(doc,key));return}
    const {state,limits}=currentScope(doc)
    const before=roll.rest.damage,after=restingDamage(before,limits.defeat,roll)
    if(before===after){row.update(true,'No Change');row.body.append(el('small','Damage Value · '+before));return}
    if(state.damage!==before){row.update(false,'Damage Changed');row.body.append(el('small','Damage Value was '+before+' at the roll and is now '+state.damage+'.'));return}
    row.update(false,'Damage '+before+' → '+after)
    row.body.append(button('Apply',async()=>{
      await commitReceipt(doc,key,'Resting Result',()=>{
        const latest=currentScope(doc)
        if(latest.state.damage!==before || latest.limits.defeat!==limits.defeat || latest.state.defeated!==state.defeated)
          throw new Error('Damage or Defeat Threshold changed. Review the updated result.')
        if(after<before && locked(doc))throw new Error('Damage Recovery is locked.')
        const projected=currentScope(doc,{damage:after})
        const result=applyDefeatThreshold(projected.state,projected.limits.defeat)
        const belowLimit=projected.limits.defeat===null || result.damage<projected.limits.defeat
        if(result.damage<before && belowLimit && (!result.damage || !casterCombats(doc.uuid).length))result.defeated=false
        const model=JSON.parse(doc.system.portable)
        Object.assign(storedState(doc,model),{ap:result.ap,damage:result.damage,defeated:result.defeated})
        const details='Damage Value '+before+' → '+result.damage+(result.defeated!==state.defeated?(result.defeated?' · Defeated':' · Recovered from Defeated'):'')
        return {changes:{'system.portable':JSON.stringify(model),...enemyLock(doc,state,result)},details}
      })
      refresh()
    }))
  }
  wrapper.addEventListener('mutts-recipients-changed',refresh)
  refresh()
  return wrapper
}
