import { deleteField } from './field-deletion.js'
import { universalAdvancement, universalRow } from '@mutts/core/library/universal-improvement'
// Build 370 commits the Actor, embedded Items, effects and result card in one database batch.
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { syncAutomaticPlay } from '@mutts/core/library/automatic-play'
import { completeCleanup, improvementPlan, sessionAwards, trainingOptions, sessionScopes } from './progression.js'
import { actorSource, catalog, effectSource, readEffects, readItem, reference } from './exchange.ts'
import { actorBackup } from './play.js'
import { improvementResult } from './dice.ts'
import { button, el, sheetDialog, showDialog } from './controls.js'
import { trainingDialog } from './training-dialog.js'
import { hasPendingUses } from './skill-controls.js'
import { esc } from './effect-panel.js'

export function documentUpdate(doc,changes){
  if(doc.isToken){
    const token=doc.token
    return {action:'update',documentName:'ActorDelta',parent:token,updates:[{_id:token.delta.id,...changes}]}
  }
  return {action:'update',documentName:doc.documentName,parent:doc.parent,updates:[{_id:doc.id,...changes}]}
}

export function effectOperations(doc,effects,clearStatus) {
  const pending=new Map(effects.filter(e=>!e.environment).map((effect,order)=>[effect.id,effectSource(effect,order)]))
  const updates=[],ids=[]
  for(const native of doc.effects){
    const [old]=readEffects([], [native])
    const clearing=clearStatus && native.statuses.has(clearStatus)
    const statusChange=clearing?{statuses:[...native.statuses].filter(id=>id!==clearStatus),'flags.core.overlay':false}:null
    if(!old){
      if(clearing){
        if(statusChange.statuses.length || native.system?.changes?.length)updates.push({_id:native.id,...statusChange})
        else ids.push(native.id)
      }
      continue
    }
    const next=pending.get(old.id)
    if(!next){ids.push(native.id);continue}
    pending.delete(old.id)
    if(clearing || next.flags.mutts.condition!==native.flags.mutts.condition || next.flags.mutts.order!==native.flags.mutts.order || native.disabled!==next.disabled || native.name!==next.name)
      updates.push({_id:native.id,...statusChange,name:next.name,disabled:next.disabled,'flags.mutts.condition':next.flags.mutts.condition,'flags.mutts.order':next.flags.mutts.order})
  }
  const options={documentName:'ActiveEffect',parent:doc}
  return [...(ids.length?[{...options,action:'delete',ids}]:[]),...(updates.length?[{...options,action:'update',updates}]:[]),
    ...(pending.size?[{...options,action:'create',data:[...pending.values()]}]:[])]
}

export function improvementCard(actor,results,{plan=[],cost,wealth}) {
  const footer=results.length?'Improvement marks cleared. Any Tag upgrades are your choice.':'Session cleanup complete. No Improvement rolls.'
  const rows=results.map(r=>{
    const expense=r.price?`<small>Training · ${r.price}¤</small>`:''
    return `<details class="mc-action mc-applied"><summary><strong>${esc(r.label)}</strong><small>✓ Applied · +${r.bp} BP</small></summary><div class="mc-action-body"><strong>${esc(r.outcome)}</strong>${expense}<small>D100 ${r.die} · Target ${r.target} · BP ${r.before} → ${r.before+r.bp}</small></div></details>`
  })
  return `<article class="mutts-chat"><small class="mc-kind">End Session</small><h3 class="mc-title">Skill Improvement</h3><small>${esc(actor.name)}</small>`+
    (cost?`<small>Training · ${cost}¤ spent · Wealth ${wealth} → ${wealth-cost}</small>`:'')+
    rows.join('')+plan.filter(r=>r.skip).map(r=>`<small>${esc(r.label)} · ${esc(r.skip)}</small>`).join('')+
    `<small>${footer}</small></article>`
}
// Preview the same bookkeeping as confirmation, without rolling pending Improvement.
export function cleanupSources(record,session,enemy) {
  const play=globalThis.structuredClone(record.play)
  completeCleanup(play,sessionScopes(record.sheet,play),session,[],enemy)
  const next=syncAutomaticPlay(play,record.sheet,reference,[],catalog)
  const removed=[],restored=[]
  const scopes=play=>new Map(sessionScopes(record.sheet,play).map(({owner,state})=>[owner?.id,{owner,state}]))
  const before=scopes(record.play),after=scopes(next)
  for(const key of new Set([...before.keys(),...after.keys()])){
    const old=before.get(key),now=after.get(key)
    const initial=new Map(old?.state.effects.map(e=>[e.id,e]))
    const final=new Map(now?.state.effects.map(e=>[e.id,e]))
    for(const e of initial.values())if(!e.static && !final.has(e.id))
      removed.push({name:old.owner?.name,effect:e,before:e.current})
    for(const e of final.values())if(e.static && initial.get(e.id)?.current!==e.current)
      restored.push({name:now.owner?.name,effect:e,before:initial.get(e.id)?.current})
  }
  return {removed,restored}
}

function sourceReview(label,rows) {
  const box=el(rows.length?'details':'div'),summary=el(rows.length?'summary':'span',label)
  summary.className='pool';summary.append(el('b',String(rows.length)));box.append(summary)
  for(const {name,effect,before} of rows){
    const row=el('div');row.className='pool'
    row.append(el('span',[name,effectDisplayName(effect),effect.source].filter(Boolean).join(' · ')),
      el('b',effect.static?(before??'Missing')+' → '+effect.current:String(before)))
    box.append(row)
  }
  return box
}

async function correctBuild(actor,row,dialog) {
  if(!row.ownerId && ['health','stamina'].includes(row.skillId)){
    dialog.close()
    actor.sheet.page='Build'
    await actor.sheet.render({force:true})
    actor.sheet.element.querySelector('[data-build-path="sheet.'+row.skillId+'.buildPoints"]')?.focus()
    return
  }
  const id=row.ownerId??row.skillId
  const item=actor.items.find(i=>i.type==='skill' && readItem(i).entry.id===id)
  if(!item)throw new Error('The Skill changed. Reopen End Session.')
  dialog.close()
  await item.sheet.openBuilder(row.ownerId?row.skillId:null)
}

export function prepareCleanup(actor,session=false){
  const enemy=actor.type==='enemy'
  const record=actorBackup(actor).characters[0],original=JSON.stringify(record)
  const revision=actor.getFlag('mutts','cleanupRevision')??'initial'
  async function apply(training=new Set(),choice=''){
    const verify=()=>{if(!actor.isOwner || (actor.getFlag('mutts','cleanupRevision')??'initial')!==revision || JSON.stringify(actorBackup(actor).characters[0])!==original)throw new Error('The sheet changed. Reopen cleanup to review the current values.')}
    verify()
    // Keep the reviewed snapshot intact if the database rejects the batch and the user retries.
    const next=globalThis.structuredClone(record)
    const nextScopes=sessionScopes(next.sheet,next.play)
    const {pending,cost}=session?sessionAwards(next.sheet,next.play,training,choice):{pending:[],cost:0}
    if(pending.some(row=>row.problem))throw new Error('Review the marked Skills before ending the session.')
    if(cost)next.play.wealth-=cost
    const results=[],rolls=[]
    for(const row of pending.filter(r=>!r.skip)){
      const roll=await new globalThis.Roll('1d100').evaluate()
      rolls.push(roll.toJSON())
      results.push({...row,die:roll.total,...improvementResult(roll.total,row.target)})
    }
    const nextRevision=globalThis.foundry.utils.randomID()
    const operations=[]
    if(session){
      // Two clients confirming the same session share a message identity.
      const hash=await crypto.subtle.digest('SHA-256',new globalThis.TextEncoder().encode(actor.uuid+'/'+revision))
      const id=Array.from(new Uint8Array(hash).slice(0,8),n=>n.toString(16).padStart(2,'0')).join('')
      operations.push({action:'create',documentName:'ChatMessage',keepId:true,data:[{_id:id,speaker:globalThis.ChatMessage.getSpeaker({actor}),content:improvementCard(actor,results,{plan:pending,cost,wealth:record.play.wealth}),rolls}]})
    }
    verify()
    completeCleanup(next.play,nextScopes,session,results,enemy)
    next.play=syncAutomaticPlay(next.play,next.sheet,reference,[],catalog)
    const source=actorSource(next)
    const update={'system.portable':source.system.portable,'flags.mutts.cleanupRevision':nextRevision}
    const combat=globalThis.game.combat
    if(combat && actor.getFlag('mutts','placements')?.[combat.id])update['flags.mutts.placements.'+combat.id]=deleteField()
    if(actor.getFlag('mutts','flawExclusions'))update['flags.mutts.flawExclusions']=deleteField()
    if(actor.getFlag('mutts','delayedEffects'))update['flags.mutts.delayedEffects']=deleteField()
    const clearStatus=enemy?globalThis.CONFIG.specialStatusEffects.DEFEATED:undefined
    operations.push(documentUpdate(actor,update),...effectOperations(actor,next.play.root.effects,clearStatus))
    appendSkillUpdates(operations,actor,source)
    await globalThis.foundry.documents.modifyBatch(operations)
  }
  return {record,apply}
}

export function cleanupDialog(actor,session,recipient=actor.name,ending){
  if(session && actor.type==='enemy')return
  if(!actor.isOwner)throw new Error('An owner or GM must confirm cleanup.')
  const {record,apply}=prepareCleanup(actor,session)
  const scopes=sessionScopes(record.sheet,record.play)
  const plan=session?improvementPlan(record.sheet,record.play,scopes):[]
  const label=session?'End Session':'End Scene/Combat',dialog=sheetDialog(label,recipient)
  const enemy=actor.type==='enemy'
  const other=enemy?el('details'):dialog
  if(enemy){
    const summary=el('div');summary.className='prompt-summary'
    for(const [name,value] of [['Damage Value',record.play.root.damage+' → 0'],['Defeated',record.play.root.defeated?'Cleared':'No'],['Token Marker',actor.effects.some(e=>e.statuses.has(globalThis.CONFIG.specialStatusEffects.DEFEATED))?'Removed':'None']]){
      const row=el('div',name);row.className='pool';row.append(el('b',value));summary.append(row)
    }
    other.append(el('summary','Other Scene Changes'));dialog.append(summary,other)
  }
  if (!session) {
    if(hasPendingUses(actor,ending))dialog.append(el('p','Unresolved Skills and effects will be lost.'))
    const sources=cleanupSources(record,false,enemy)
    other.append(el('p','Reset Action Points and scene counters for '+actor.name+' and its Independent Skills. Independents with Reset also clear Damage Value and Defeated.'),
      sourceReview('Temporary Sources Removed',sources.removed),sourceReview('Static Sources Restored',sources.restored))
  }
  let training=new Set()
  let choice=''
  const confirm=button(session ? label : 'Confirm',async()=>{
    await apply(new Set(training),choice)
    dialog.close('confirmed')
  })
  confirm.disabled=plan.some(r=>r.problem)
  if(session){
    const options=trainingOptions(record.sheet,record.play)
    const balance=record.play.wealth??0
    const panel=el('div'), total=el('small'), list=el('div')
    panel.className='session-training'
    const train=button('Train Skills',()=>trainingDialog(actor,record.sheet,options,training,balance,keys=>{
      training=keys
      refresh()
    }))
    train.disabled=!options.length
    total.setAttribute('aria-live','polite')
    panel.append(train,total)
    const marked=plan.some(row=>row.key===universalRow.key)
    const shared=universalAdvancement(record.sheet)
    const group=el('fieldset'),buttons=el('div')
    group.className='universal-choice'
    group.append(el('legend','Universal Skills'),el('small',shared.problem?'Review Health and Stamina BP in Build.':'Choose one before rolling against its unmodified total.'),buttons)
    for(const row of shared.choices){
      const line=el('label'),radio=el('input')
      radio.type='radio';radio.name='universal';radio.value=row.skillId;radio.disabled=row.problem
      radio.setAttribute('aria-label','Improve '+row.label)
      radio.onchange=()=>{choice=row.skillId;refresh()}
      line.append(radio,row.label,el('b',row.problem?'—':row.target))
      buttons.append(line)
    }
    if(shared.problem)group.append(button('Review Build',()=>correctBuild(actor,shared.choices[0],dialog)))
    function refresh(){
      group.hidden=!marked && !training.has(universalRow.key)
      if(group.hidden){
        choice=''
        for(const radio of group.querySelectorAll('input'))radio.checked=false
      }
      const selected=options.filter(row=>training.has(row.key))
      const cost=selected.reduce((sum,row)=>sum+row.price,0)
      train.textContent=training.size?'Train Skills ('+training.size+')':'Train Skills'
      total.textContent=training.size?'Training '+cost+'¤ · Wealth '+balance+' → '+(balance-cost)+(balance<cost?' · Insufficient Wealth':''):''
      confirm.disabled=(!group.hidden && !choice) || cost>balance || !Number.isSafeInteger(cost) || plan.some(r=>r.problem)
      list.replaceChildren()
      for(const row of [...plan,...selected]){
        if(row.key===universalRow.key)continue
        const line=el('div');line.className='pool';line.append(el('span',row.label))
        if(row.problem)line.append(button('Review Build',()=>correctBuild(actor,row,dialog)))
        else line.append(el('b',row.skip??'Target '+row.target))
        list.append(line)
      }
      if(!plan.length && !selected.length)list.append(el('small','No Skills marked for Improvement.'))
    }
    refresh()
    const heading=el('h3','Skill Improvement');heading.className='session-heading'
    other.append(panel,heading,group,list)
    if(hasPendingUses(actor))other.append(el('p','Ending the session will clear unresolved Skill uses or delayed effects.'))
    if(plan.some(row=>row.problem))other.append(el('p','Review the indicated BP and Tag costs, then reopen End Session.'))
  }

  confirm.className='primary'
  const actions=el('div');actions.className='actions';actions.append(button('Cancel',()=>dialog.close()),confirm);dialog.append(actions)
  return showDialog(dialog)
}

function appendSkillUpdates(operations,actor,source){
  const items=new Map(actor.items.map(i=>[readItem(i).entry.id,i]))
  for(const s of source.items){
    const item=items.get(JSON.parse(s.system.portable).entry.id)
    const delayed=item.getFlag?.('mutts','delayedEffects')
    const grant=item.getFlag?.('mutts','autonomousTurn')
    if(item.system.portable!==s.system.portable || delayed || grant)operations.push({action:'update',documentName:'Item',parent:actor,updates:[{_id:item.id,'system.portable':s.system.portable,
      ...(grant && {'flags.mutts.autonomousTurn':deleteField()}),...(delayed && {'flags.mutts.delayedEffects':deleteField()})}]})
    operations.push(...effectOperations(item,readEffects([],s.effects)))
  }
}
