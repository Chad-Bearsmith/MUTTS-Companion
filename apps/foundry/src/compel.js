import { startCompel, syncCompel, recordCompel, recordedCounts, intervalLabel, compelReductions } from '@mutts/core/library/compel-turn'
import { isEffectActive } from '@mutts/core/library/skill-totals'
import { permanentSources } from '@mutts/core/library/automatic-play'
import { activeTurn, awardKey, assignee } from './turns.js'
import { currentScope } from './play.js'
import { readItem, reference } from './exchange.ts'
import { groupsOf } from './effect-panel.js'
import { effectIdentity, frozen, ruleOf } from './effect-rules.js'
import { prepareEffectTask } from './effect-actions.js'
import { commitReceipt } from './card-receipt.js'
import { button, el, field, sheetDialog, showDialog } from './controls.js'
import { recipientStepper } from './recipient-values.js'

const flag='flags.mutts.compelTurn'
const sources=effects=>effects.filter(e=>!e.environment&&isEffectActive(e)&&e.current>0&&ruleOf(e)==='compel-x')
  .map(e=>({id:e.id,name:e.variable||e.name}))
const groups=effects=>groupsOf(effects).filter(g=>g.value&&ruleOf(g.first)==='compel-x')
const name=g=>g.first.variable||g.name

function turnKey(doc){
  const turn=globalThis.game?.combat?.started&&activeTurn(doc.actor??doc)
  return turn?awardKey(turn):undefined
}
export function history(doc,effects){
  const key=turnKey(doc)
  const saved=key&&doc.getFlag('mutts','compelTurn')
  const active=sources(effects)
  const intervals=saved&&saved.key===key?syncCompel(saved.intervals,active,()=>''):startCompel(active)
  return {key,intervals}
}
export function application(doc,before,after){
  const {key,intervals}=history(doc,before)
  if(!key)return {}
  const next=syncCompel(intervals,sources(after),()=>crypto.randomUUID())
  return next===intervals?{}:{[flag]:{key,intervals:next}}
}
export function fulfillment(doc,effects,group){
  const {key,intervals}=history(doc,effects)
  return key&&intervals.length?{[flag]:{key,intervals:recordCompel(intervals,group.name,!groups(effects).some(g=>g.value>group.value))}}:{}
}

// Use the same per-source calculation for the preview and the actual document update.
export function reductions(doc,effects,counts){
  const {intervals}=history(doc,effects)
  const totals=counts??recordedCounts(intervals)
  if(!counts&&totals.length)totals[totals.length-1]++
  return compelReductions(intervals,totals)
}
export function reviewCompel(doc){
  const {state,record}=currentScope(doc)
  const effects=state.effects
  const {key,intervals}=history(doc,effects)
  const all=groups(effects)
  const protectedIds=permanentSources(record.sheet,reference,doc.documentName==='Item'?readItem(doc).entry:undefined)
  const signature=JSON.stringify([key,intervals,all,[...protectedIds]])
  const recorded=intervals.flatMap(t=>t.recorded)
  function preview(counts){
    const amounts=reductions(doc,effects,counts)
    const after=groups(effects.map(e=>{
      if(!amounts.has(e.id)||e.environment||frozen(e,effects)||protectedIds.has(e.id)||!isEffectActive(e))return e
      return {...e,current:Math.max(0,e.current-amounts.get(e.id))}
    }))
    return all.map(g=>[name(g),g.value,after.find(a=>effectIdentity(a.first)===effectIdentity(g.first))?.value??0])
  }
  return {all,intervals,signature,recorded,preview,priorityMet:intervals.some(t=>t.priorityMet)}
}
function box(parent,cls='pr-box'){
  const row=el('div')
  row.className=cls
  parent.append(row)
  return row
}
function magnitudes(parent,rows){
  parent.replaceChildren()
  for(const [label,before,after] of rows)box(parent,'pr-pair').append(el('span',label),el('b',before+' → '+after))
}
export function counters(parent,doc,model,drafts,owner){
  const {intervals,signature,preview}=model
  const floor=recordedCounts(intervals)
  const counts=drafts.get(doc.uuid)?.signature===signature?drafts.get(doc.uuid).counts:[...floor]
  drafts.set(doc.uuid,{signature,counts})
  const panel=box(parent,'pr-box eot')
  box(panel,'pr-pair').append(el('b',owner?owner+' · Compel':'Compel'),el('small','Magnitude'))
  const list=box(panel,'pr-stack')
  magnitudes(list,preview(counts))
  const fields=box(panel,'counters')
  if(intervals.length>1)fields.append(el('b','Fulfillments This Turn'))
  intervals.forEach((_,i)=>{
    const row=box(fields,'counter')
    const title=intervalLabel(intervals,i)
    const input=field(row,title,counts[i],'number')
    input.min=String(floor[i])
    input.disabled=!globalThis.game.user.isGM
    const {minus}=recipientStepper(input,title,doc.name)
    const update=()=>{
      const value=input.valueAsNumber
      counts[i]=Number.isSafeInteger(value)?Math.max(floor[i],value):floor[i]
      minus.disabled=input.disabled||counts[i]<=floor[i]
      magnitudes(list,preview(counts))
    }
    minus.disabled=input.disabled||counts[i]<=floor[i]
    input.oninput=update
    input.onchange=()=>{update();input.value=String(counts[i])}
    if(floor[i]){
      const note=el('small','✓ '+floor[i]+' already recorded')
      note.className='pr-good'
      row.append(note)
    }
  })
  panel.append(el('small','Each fulfillment requires a separate action costing at least 1 AP.'))
}
function primary(label,action){
  const control=button(label,action)
  control.className='primary'
  return control
}
export function fulfillmentControl(doc,task){
  const {all,recorded,signature,preview,priorityMet}=reviewCompel(doc)
  const group=all.find(g=>effectIdentity(g.first)===task.group)
  const voluntary=priorityMet||all.some(g=>g.value>group.value)
  const status=voluntary?'Voluntary':all.filter(g=>g.value===group.value).length>1?'Choose Priority':'Priority'
  const done=recorded.includes(group.name)
  const host=el('div')
  host.className='turn-review pr-found pr-stack'
  if(recorded.length)host.append(el('small','✓ '+recorded.length+' Fulfillment'+(recorded.length===1?'':'s')+' This Turn'))
  box(host,'pr-pair').append(el('small',done?'✓ Recorded':status),button(done?'Record Another':'Mark Fulfilled',()=>{
    const dialog=sheetDialog('Confirm Fulfillment',doc.name)
    const body=box(dialog,'turn-review pr-found pr-stack')
    const choice=box(body)
    box(choice,'pr-pair').append(el('b',name(group)),el('small',status))
    choice.append(el('span','Did you spend at least 1 AP on a separate action to fulfill this compulsion?'))
    const list=box(body)
    list.append(el('small','Magnitude'))
    magnitudes(box(list,'pr-stack'),preview())
    body.append(el('small','No additional AP cost.'))
    const key=crypto.randomUUID()
    box(body,'pr-controls').append(button('Cancel',()=>dialog.close()),primary('Mark Fulfilled',async()=>{
      await commitReceipt(doc,key,'Compel',()=>{
        if(signature!==reviewCompel(doc).signature)throw new Error('Compulsions changed. Review the current Banes.')
        return prepareEffectTask(doc,task)
      })
      dialog.close()
      doc.sheet.render()
    }))
    showDialog(dialog)
  }))
  return host
}

const reminders=new Map()
export function registerCompel(){
  const {Hooks,game}=globalThis
  function notify(doc){
    if(!game.combat?.started||!doc?.isOwner||!doc.system?.portable)return
    const saved=doc.getFlag('mutts','compelTurn')
    const notice=saved?.intervals.at(-1)?.notice
    if(!notice||saved.key!==turnKey(doc)||assignee(doc.actor??doc)?.id!==game.user.id)return
    const existing=reminders.get(doc.uuid)
    if(existing?.notice===notice)return
    existing?.dialog.close()
    const model=reviewCompel(doc)
    if(!model.all.length)return
    const done=model.priorityMet
    const high=Math.max(...model.all.map(g=>g.value))
    const choices=model.all.filter(g=>done||g.value===high)
    const tie=!done&&choices.length>1
    const dialog=sheetDialog(tie?'Choose Priority':'Compel',doc.name+' · Round '+game.combat.round)
    dialog.classList.add('mutts-end-turn-prompt')
    const body=box(dialog,'turn-review pr-found pr-stack')
    function render(selected){
      body.replaceChildren()
      const pane=box(body,'pr-box pr-tint')
      const choosing=tie&&!selected
      pane.append(el('small',done?'Voluntary':choosing?'Tied for Highest Magnitude':'Priority'))
      for(const g of selected?[selected]:choices){
        const row=box(pane,'pr-pair')
        row.append(el('b',name(g)),el('strong','Magnitude '+g.value))
        if(choosing)row.append(button('Choose',()=>render(g)))
      }
      pane.append(el('span',done?'Fulfillment already recorded. Additional fulfillments require separate actions costing at least 1 AP.':
        choosing?'Choose one compulsion to fulfill first.':'Spend at least 1 AP on this compulsion before your next action.'))
      if(choosing)return
      body.append(el('small','Record fulfillment under Banes or at the end of your turn.'))
      const actions=box(body,'pr-controls')
      if(tie)actions.append(button('Back',()=>render()))
      actions.append(primary('Continue',()=>dialog.close()))
    }
    render()
    reminders.set(doc.uuid,{dialog,notice})
    dialog.onclose=()=>dialog.remove()
    document.body.append(dialog)
    dialog.show()
  }
  // Wait for the embedded effects and receipt in the same batch to be visible.
  for(const hook of ['updateActor','updateItem','updateActorDelta'])Hooks.on(hook,(doc,change)=>{
    if(change.flags?.mutts?.compelTurn||change[flag])globalThis.requestAnimationFrame(()=>notify(doc.syntheticActor??doc))
  })
  Hooks.on('updateCombat',()=>{
    for(const [id,{dialog}] of reminders){
      const doc=globalThis.fromUuidSync(id)
      if(!doc||doc.getFlag('mutts','compelTurn')?.key!==turnKey(doc)){
        dialog.close()
        reminders.delete(id)
      }
    }
  })
}
