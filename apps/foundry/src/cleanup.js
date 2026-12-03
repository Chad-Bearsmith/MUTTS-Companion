// Build 370 commits the Actor, embedded Items, effects and result card in one database batch.
import { conditionResets } from '@mutts/core/domain/play'
import { syncAutomaticPlay } from '@mutts/core/library/automatic-play'
import { completeCleanup, improvementPlan, sessionScopes } from './progression.js'
import { actorSource, catalog, effectSource, readEffects, readItem, reference } from './exchange.ts'
import { actorBackup } from './play.js'
import { improvementResult } from './dice.ts'
import { button, el, sheetDialog, showDialog } from './controls.js'
import { esc } from './effect-panel.js'

export function documentUpdate(doc,changes){
  if(doc.isToken){
    const token=doc.token
    return {action:'update',documentName:'ActorDelta',parent:token,updates:[{_id:token.delta.id,...changes}]}
  }
  return {action:'update',documentName:doc.documentName,parent:doc.parent,updates:[{_id:doc.id,...changes}]}
}

export function effectOperations(doc,effects) {
  const pending=new Map(effects.map((effect,order)=>[effect.id,effectSource(effect,order)]))
  const updates=[],ids=[]
  for(const native of doc.effects){
    const [old]=readEffects([], [native])
    if(!old)continue
    const next=pending.get(old.id)
    if(!next){ids.push(native.id);continue}
    pending.delete(old.id)
    if(next.flags.mutts.condition!==native.flags.mutts.condition || next.flags.mutts.order!==native.flags.mutts.order || native.disabled!==next.disabled || native.name!==next.name)
      updates.push({_id:native.id,name:next.name,disabled:next.disabled,'flags.mutts.condition':next.flags.mutts.condition,'flags.mutts.order':next.flags.mutts.order})
  }
  const options={documentName:'ActiveEffect',parent:doc}
  return [...(ids.length?[{...options,action:'delete',ids}]:[]),...(updates.length?[{...options,action:'update',updates}]:[]),
    ...(pending.size?[{...options,action:'create',data:[...pending.values()]}]:[])]
}

function resultCard(actor,results,plan){
  const node=el('article');node.className='mutts-chat'
  node.innerHTML=`<small class="mc-kind">End Session</small><h3 class="mc-title">Skill Improvement</h3><small>${esc(actor.name)}</small>`+
    results.map(r=>`<details class="mc-action mc-applied"><summary><strong>${esc(r.label)}</strong><small>✓ Applied · +${r.bp} BP</small></summary><div class="mc-action-body"><strong>${r.outcome}</strong><small>D100 ${r.die} · Target ${r.target} · BP ${r.before} → ${r.before+r.bp}</small></div></details>`).join('')+
    plan.filter(r=>r.skip).map(r=>`<small>${esc(r.label)} · ${r.skip}</small>`).join('')+
    `<small>${results.length?'Improvement marks cleared. Any Tag upgrades are your choice.':'Session cleanup complete. No Improvement rolls.'}</small>`
  return node.outerHTML
}
export function cleanupDialog(actor,session){
  if(session && actor.type==='enemy')return
  if(!actor.isOwner)throw new Error('An owner or GM must confirm cleanup.')
  const record=actorBackup(actor).characters[0],original=JSON.stringify(record)
  const revision=actor.getFlag('mutts','cleanupRevision')??'initial'
  const scopes=sessionScopes(record.sheet,record.play)
  const plan=session?improvementPlan(record.sheet,record.play,scopes):[]
  const synced=syncAutomaticPlay(record.play,record.sheet,reference,[],catalog)
  const effects=sessionScopes(record.sheet,synced).flatMap(s=>s.state.effects).filter(e=>conditionResets(e,session))
  const label=session?'End Session':'End Scene/Combat',dialog=sheetDialog(label)
  dialog.insertAdjacentHTML('beforeend',`<p>Reset Action Points and scene counters for <b>${esc(actor.name)}</b> and its Independent Skills. Independents with Reset also clear Damage Value and Defeated.</p><div class="pool">Temporary Sources Removed<b>${effects.filter(e=>!e.static).length}</b></div><div class="pool">Static Sources Restored<b>${effects.filter(e=>e.static&&e.baseline!=null).length}</b></div>`+
    (session?`<h3 class="session-heading">Skill Improvement</h3><p>Session counters reset. Each pending Skill rolls once against its unmodified total. Finish any Training before confirming.</p>${plan.map(r=>`<div class="pool"><span>${esc(r.label)}</span><b>${esc(r.skip??(r.problem?'Review BP and Tag Costs in Build':'Roll against '+r.target))}</b></div>`).join('')||'<small>No Skills marked for Improvement.</small>'}`:''))

  const confirm=button('Confirm '+label,async()=>{
    const verify=()=>{if(!actor.isOwner || (actor.getFlag('mutts','cleanupRevision')??'initial')!==revision || JSON.stringify(actorBackup(actor).characters[0])!==original)throw new Error('The sheet changed. Reopen cleanup to review the current values.')}
    verify()
    // Keep the reviewed snapshot intact if the database rejects the batch and the user retries.
    const next=globalThis.structuredClone(record)
    const nextScopes=sessionScopes(next.sheet,next.play)
    const pending=session?improvementPlan(next.sheet,next.play,nextScopes):[]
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
      operations.push({action:'create',documentName:'ChatMessage',keepId:true,data:[{_id:id,speaker:globalThis.ChatMessage.getSpeaker({actor}),content:resultCard(actor,results,plan),rolls}]})
    }
    verify()
    completeCleanup(next.play,nextScopes,session,results)
    next.play=syncAutomaticPlay(next.play,next.sheet,reference,[],catalog)
    const source=actorSource(next)
    const update={'system.portable':source.system.portable,'flags.mutts.cleanupRevision':nextRevision}
    operations.push(documentUpdate(actor,update),...effectOperations(actor,next.play.root.effects))
    const items=new Map(actor.items.map(i=>[readItem(i).entry.id,i]))
    for(const s of source.items){
      const item=items.get(JSON.parse(s.system.portable).entry.id)
      if(item.system.portable!==s.system.portable)operations.push({action:'update',documentName:'Item',parent:actor,updates:[{_id:item.id,'system.portable':s.system.portable}]})
      operations.push(...effectOperations(item,readEffects([],s.effects)))
    }
    await globalThis.foundry.documents.modifyBatch(operations)
    dialog.close('confirmed')
  })
  confirm.disabled=plan.some(r=>r.problem)
  confirm.className='primary'
  const actions=el('div');actions.className='actions';actions.append(button('Cancel',()=>dialog.close()),confirm);dialog.append(actions)
  return showDialog(dialog)
}
