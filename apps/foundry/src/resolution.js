import {appliedReceipt} from './card-receipt.js'
import {cardRow,receiptLine,receiptInfo} from './card-row.js'
import {taskControl} from './effect-actions.js'
import { movement, ruleOf, effectIdentity } from './effect-rules.js'
import { button, choose, el, field } from './controls.js'
import { finalDegrees } from './final-degrees.ts'
import { recipientAdjustments } from './incoming-degrees.js'
import { sceneRecipients } from './scene-recipients.js'
import { groupsOf } from './effect-panel.js'
import { matchesBinding } from './conditions.js'

const draftByMessage=new WeakMap()

function groupKey(group){
  return JSON.stringify([group.first.kind,group.name,group.first.target??null,group.first.catalog?.definitionId??null])
}
function selectableGroups(effect,groups){
  return groups.filter(g=>g.value>0 && (!effect.removeKind||effect.removeKind===g.first.kind) &&
    (!effect.binding||matchesBinding(g.first,effect.binding)))
}

function receiptRecipients(recipients){
  const docs=new Map(recipients.filter(r=>r.doc.isOwner).map(r=>[r.doc.uuid,r]))
  // Linked actors and their Independents still own receipts after their token leaves the scene.
  for(const actor of globalThis.game.actors){
    if(!actor.isOwner)continue
    for(const doc of [actor,...actor.items]){
      if(doc.getFlag('mutts','appliedCards') && !docs.has(doc.uuid))docs.set(doc.uuid,{doc,label:doc.name})
    }
  }
  return docs.values()
}

export function resolutionView(message,roll,scope,open){
  const drafts=draftByMessage.get(message)??new Map()
  draftByMessage.set(message,drafts)
  const pane=el('div')
  pane.dataset.sceneRecipients=''
  const critical=roll.critical?(roll.degrees<0?'failure':'success'):null
  const rows=[]
  let recipients=[],historyDocs=[]
  function options(select,entries){
    const value=select.value
    if(select.options.length===entries.length && entries.every(([id,label],i)=>select.options[i].value===id && select.options[i].text===label))return
    select.replaceChildren(...entries.map(([id,label])=>new Option(label,id)))
    if(entries.some(([id])=>id===value))select.value=value
  }
  function refresh(){recipients=sceneRecipients();historyDocs=[...receiptRecipients(recipients)];for(const update of rows)update()}
  const roller=roll.roller??roll.costRecipient
  // Each effect has its own recipient and draft, including the manual resolution row.
  for(const [index,effect] of [...roll.effects,null].entries()){
    const manual=!effect
    const key=message.id+'_'+(manual?'manual':index)
    const prefix=key+'_'
    const draft=drafts.get(key)??{}
    drafts.set(key,draft)
    const {node:row,body,update}=cardRow(key,manual?'Resolve Another Effect':effect.label)
    const form=el('div'),history=el('div'),followups=el('div')
    form.className='mc-action-form'
    let previous=''
    const another=button('Apply to Another Recipient',()=>{draft.adding=true;draft.target='';target.value='';opposing.value=0;draft.opposing='0';if(!manual){adjustment.value=0;draft.adjustment='0'}row.open=true;refresh()})
    body.append(history,form,another)
    pane.append(row,followups)
    const target=choose(form,'Recipient',[['','Choose a Scene Token']])
    const notice=el('small');form.append(notice)
    const opposing=field(form,'Opposing Final DoS',draft.opposing??0,'number')
    const initial=roll.critical?field(form,'Degrees After Critical Choice',draft.initial??roll.degrees,'number'):null
    initial?.removeAttribute('min')
    function snapshot(){
      const selected=sceneRecipients().find(r=>r.doc.uuid===target.value)
      const doc=selected?.doc,readable=doc?.testUserPermission(globalThis.game.user,'OBSERVER')
      return {doc,label:selected?.label,readable,groups:readable?groupsOf(scope(doc).state.effects):[]}
    }
    function syncHistory(){
      const records=[]
      for(const recipient of historyDocs){
        const {doc}=recipient
        for(const id of Object.keys(doc.getFlag('mutts','appliedCards')??{}))
          if((id===key || id.startsWith(prefix)) && appliedReceipt(doc,id))records.push({doc,id,info:receiptInfo(doc,id)})
      }
      const local=new Set(records.map(r=>r.info?.transaction))
      for(const actor of globalThis.game.actors){
        if(!actor.isOwner)continue
        for(const [transaction,archive] of Object.entries(actor.getFlag('mutts','tokenHistory')??{})){
          if(local.has(transaction) || !(archive.key===key || archive.key.startsWith(prefix)))continue
          records.push({id:archive.key,archive})
          local.add(transaction)
        }
      }
      for(const [transaction,archive] of Object.entries(message.getFlag('mutts','history')??{})){
        if(!local.has(transaction) && (archive.key===key || archive.key.startsWith(prefix)))
          records.push({id:archive.key,archive})
      }
      const signature=JSON.stringify(records.map(r=>[r.doc?.uuid,r.id,r.info?.details,r.archive]))
      if(previous!==signature){
        const newReceipt=Boolean(signature!=='[]' && previous && previous!==signature)
        previous=signature
        if(newReceipt || draft.count!=null && records.length>draft.count)draft.adding=false
        draft.count=records.length
        history.replaceChildren(...records.map(r=>r.doc?receiptLine(r.doc,r.id):
          el('small',[r.archive.name,r.archive.details??r.archive.label??'Applied',r.archive.review].filter(Boolean).join(' · '))))
        followups.replaceChildren(...records.filter(r=>r.info?.task).map(r=>taskControl(r.info.task,r.id+'_event')))
      }
      const done=records.length>0&&!draft.adding
      const choices=recipients.filter(({doc})=>manual||roll.multiremoval&&effect?.action==='remove'||!records.some(r=>(r.doc?.uuid??r.archive?.recipient)===doc.uuid))
      options(target,[['','Choose a Scene Token'],...choices.map(r=>[r.doc.uuid,r.label])])
      if(choices.some(r=>r.doc.uuid===draft.target))target.value=draft.target
      form.hidden=done;another.hidden=!done||!choices.length
      if(records.length && draft.adding)another.hidden=true
      update(done,done?(records.length>1?records.length+' Applications':(records[0].doc?'Applied · '+records[0].doc.name:'Applied')):'')
      notice.textContent=!choices.length?'No available recipients in this scene.':''
      return snapshot()
    }
    for(const event of ['input','change'])target.addEventListener(event,()=>{draft.target=target.value})
    form.addEventListener('input',()=>{draft.opposing=opposing.value;draft.initial=initial?.value})
    if(manual){
      const launch=button('Choose an Effect…',()=>open(undefined,undefined,undefined,row,{roll}))
      form.replaceChildren(launch)
      rows.push(syncHistory)
      continue
    }
    const removal=effect.action==='remove'?choose(form,'Condition to Reduce',[]):null
    if(removal)form.append(el('small','Review roll-time penalties and Disadvantage from the selected condition.'))
    const attempted=effect.action==='move'?field(form,'Combat Zones Attempted',draft.attempted??0,'number'):null
    const sources=el('div');sources.className='mc-adjustments';form.append(sources)
    const pair=el('div');pair.className='mc-pair'
    form.append(pair);pair.append(opposing.parentElement)
    const adjustment=field(pair,'Effect DoS Adjustment',draft.adjustment??0,'number');adjustment.removeAttribute('min')
    const final=el('div'),amountLine=el('div')
    final.className=amountLine.className='mc-line'
    const preview=el('div');preview.className='mc-live-values';preview.append(final);form.append(preview)
    const condition=effect.action.startsWith('condition.')||Boolean(removal)
    const unit=removal?'Magnitude Reduction':condition?'Magnitude':attempted?'Maximum Combat Zones':effect.action==='heal'?'Damage Recovered':'Damage'
    if(effect.action!=='degrees')preview.append(amountLine)
    function calculate(state){
      const removed=removal && selectableGroups(effect,state.groups).find(g=>groupKey(g)===removal.value)
      const lines=recipientAdjustments(state.groups,effect,{own:roller?roller===state.doc?.uuid:null,unreducable:roll.unreducable,removed})
      const delta=lines.reduce((n,l)=>n+l.amount,adjustment.valueAsNumber)
      const result=state.readable && opposing.validity.valid && (!removal || removed) && finalDegrees(initial?initial.valueAsNumber:roll.degrees,opposing.valueAsNumber,delta,critical,condition)
      const immobile=attempted && state.groups.find(g=>g.value && ruleOf(g.first)==='immobile')
      const move=attempted&&result?movement(result.degrees,attempted.valueAsNumber,immobile?.value??0):null
      return {removed,lines,result,move,immobile}
    }
    let displayed
    function signature(state,calc){
      return JSON.stringify([state.doc?.uuid,calc.result,calc.lines,calc.removed?.sources,calc.move,calc.immobile?.sources])
    }
    const resolve=async(direct)=>{
      const state=snapshot(),calc=calculate(state),reviewed=displayed
      function validate(){
        const latest=snapshot()
        if(!latest.doc?.isOwner || signature(latest,calculate(latest))!==reviewed){
          refresh()
          throw new Error('The recipient or its conditions changed. Review the effect again.')
        }
      }
      validate()
      await open(effect,effect.action==='degrees'?calc.result.degrees:calc.result.amount,index,row,{direct,notes:'Final DoS '+calc.result.degrees+' · Opposing '+opposing.value+' · Adjustment '+adjustment.value,uuid:state.doc.uuid,roller,validate,removed:calc.removed,selection:removal?.value,move:calc.move,immobile:calc.immobile&&effectIdentity(calc.immobile.first)})
    }
    const apply=button(effect.action==='degrees'?'Record Opposition':'Confirm '+effect.label,()=>resolve(true))
    form.append(apply)
    const override=button('Adjust Application…',()=>resolve(false))
    if(!['degrees','move'].includes(effect.action))form.append(override)
    function updateRow(){
      const state=syncHistory()
      if(removal)options(removal,[['','Choose a Condition'],...selectableGroups(effect,state.groups).map(g=>[groupKey(g),g.first.kind+' · '+g.name])])
      if(removal && draft.selection && [...removal.options].some(o=>o.value===draft.selection))removal.value=draft.selection
      const calc=calculate(state),result=calc.result
      displayed=signature(state,calc)
      sources.replaceChildren()
      for(const l of calc.lines){
        const line=el('div');line.className='mc-line'
        line.append(el('span',l.name),el('b',l.ignored?'Ignored':(l.amount>0?'+':'')+l.amount),el('small',[l.ignored,...l.sources].filter(Boolean).join(' · ')))
        sources.append(line)
      }
      if(form.hidden===false){
        const n=effect.action==='degrees'?result?.degrees:result?.amount
        update(false,n==null?'Choose Recipient':n+' '+(effect.action==='degrees'?'DoS':unit))
      }
      final.replaceChildren(el('span','Final DoS'),el('b',result?.degrees??'—'))
      amountLine.replaceChildren(el('span',unit),el('b',result?.amount??'—'))
      if(attempted && calc.move){
        const m=calc.move
        amountLine.lastChild.textContent=m.max
        if(!form.hidden)update(false,m.max+' Zones')
        sources.append(el('small',m.prevented===undefined?'Enter a distance within the maximum.':m.prevented+' prevented · '+m.moved+' Combat Zones moved'))
        apply.textContent='Confirm Movement'
      }
      apply.disabled=!state.doc?.isOwner||!result||Boolean(attempted && calc.move?.prevented===undefined)
      override.disabled=apply.disabled
      if(!form.hidden && state.readable && result && ['heal','damage'].includes(effect.action)){
        const before=scope(state.doc).state.damage,after=Math.max(0,before+(effect.action==='heal'?-1:1)*result.amount)
        amountLine.replaceChildren(el('span','Damage Value'),el('b',before+' → '+after))
      }
    }
    rows.push(updateRow)
    target.onchange=()=>{opposing.value=0;adjustment.value=0;Object.assign(draft,{opposing:'0',adjustment:'0',attempted:'0',selection:''});if(attempted)attempted.value=0;if(removal)removal.value='';updateRow()}
    form.addEventListener('input',()=>{draft.adjustment=adjustment.value;draft.attempted=attempted?.value;draft.selection=removal?.value;updateRow()})
  }
  pane.addEventListener('mutts-recipients-changed',refresh)
  pane.addEventListener('mutts-turn-refresh',refresh)
  refresh()
  return pane
}
