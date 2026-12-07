import {flawEvents} from './flaw-events.js'
import {requestResolution,resolutionRecipients} from './recipient-request.js'
import {appliedReceipt} from './card-receipt.js'
import {cardRow,receiptLine,receiptInfo} from './card-row.js'
import {taskControl} from './effect-actions.js'
import { movement, ruleOf, effectIdentity } from './effect-rules.js'
import { button, choose, el, field } from './controls.js'
import { finalDegrees } from './final-degrees.ts'
import { recipientAdjustments } from './incoming-degrees.js'
import { targetsSelf, sceneRecipients } from './scene-recipients.js'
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

function options(select,entries){
  const value=select.value
  if(select.options.length===entries.length && entries.every(([id,label],i)=>select.options[i].value===id && select.options[i].text===label))return
  select.replaceChildren(...entries.map(([id,label])=>new Option(label,id)))
  if(entries.some(([id])=>id===value))select.value=value
}

function proposalForm({roll,effect,index,row,uuid,draft,scope,open,isAdded,message}){
  const form=el('div')
  form.className='mc-action-form'
  const roller=roll.roller??roll.costRecipient
  const critical=roll.critical?(roll.degrees<0?'failure':'success'):null
  const opposing=field(form,'Opposing Final DoS',draft.opposing??0,'number')
  const initial=roll.critical && !roll.criticalChoiceRequired?field(form,'Degrees After Critical Choice',draft.initial??roll.degrees,'number'):null
  initial?.removeAttribute('min')
  function snapshot(){
    const selected=resolutionRecipients(roll,message).find(r=>r.doc.uuid===uuid)
    const doc=selected?.observed??selected?.doc,readable=doc?.testUserPermission?.(globalThis.game.user,'OBSERVER')
    return {doc,readable,groups:readable?groupsOf(scope(doc).state.effects):[]}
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
  if(!['degrees','moveTo'].includes(effect.action))preview.append(amountLine)
  function calculate(state){
    const removed=removal && selectableGroups(effect,state.groups).find(g=>groupKey(g)===removal.value)
    const lines=recipientAdjustments(state.groups,effect,{own:roller?roller===state.doc?.uuid:null,unreducable:roll.unreducable,removed})
    const delta=lines.reduce((n,l)=>n+l.amount,adjustment.valueAsNumber)
    const result=state.readable && opposing.validity.valid && (!removal || removed) && finalDegrees(initial?initial.valueAsNumber:roll.degrees*(roll.criticalChoice==='double'?2:1),opposing.valueAsNumber,delta,critical,condition,roll)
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
      if(!isAdded() || !latest.doc?.isOwner || signature(latest,calculate(latest))!==reviewed){
        updateRow()
        throw new Error('The recipient or its conditions changed. Review the effect again.')
      }
    }
    validate()
    const degrees=calc.result.degrees
    const failed=degrees<0 || critical==='failure'
    const outcome=failed?'Failed':degrees===0 && effect.action!=='moveTo'?'Success · 0':undefined
    await open(effect,effect.action==='degrees'?calc.result.degrees:calc.result.amount,index,row,{direct,roll,message,outcome,notes:'Final DoS '+calc.result.degrees+' · Opposing '+opposing.value+' · Adjustment '+adjustment.value,uuid:state.doc.uuid,roller,validate,removed:calc.removed,selection:removal?.value,move:calc.move,immobile:calc.immobile&&effectIdentity(calc.immobile.first)})
  }
  const apply=button(effect.action==='degrees'?'Record Opposition':'Confirm '+effect.label,()=>resolve(true))
  form.append(apply)
  const override=button('Adjust Application…',()=>resolve(false))
  if(!['degrees','move'].includes(effect.action))form.append(override)
  function updateRow(){
    const state=snapshot()
    if(removal)options(removal,[['','Choose a Condition'],...selectableGroups(effect,state.groups).map(g=>[groupKey(g),g.first.kind+' · '+g.name])])
    if(removal && draft.selection && [...removal.options].some(o=>o.value===draft.selection))removal.value=draft.selection
    const calc=calculate(state),result=calc.result
    displayed=signature(state,calc)
    sources.replaceChildren()
    if(roll.weak)sources.append(el('small','Weak · Halve positive DoS before opposition.'))
    if(roll.minimal)sources.append(el('small','Minimal · Maximum 1 Final DoS after adjustments.'))
    for(const l of calc.lines){
      const line=el('div');line.className='mc-line'
      line.append(el('span',l.name),el('b',l.ignored?'Ignored':(l.amount>0?'+':'')+l.amount),el('small',[l.ignored,...l.sources].filter(Boolean).join(' · ')))
      sources.append(line)
    }
    final.replaceChildren(el('span','Final DoS'),el('b',result?.degrees??'—'))
    amountLine.replaceChildren(el('span',unit),el('b',result?.amount??'—'))
    if(attempted && calc.move){
      const m=calc.move
      amountLine.lastChild.textContent=m.max
      sources.append(el('small',m.prevented===undefined?'Enter a distance within the maximum.':m.prevented+' prevented · '+m.moved+' Combat Zones moved'))
      apply.textContent='Confirm Movement'
    }
    if(result && effect.action==='moveTo')apply.textContent='Confirm Move To'
    apply.disabled=!state.doc?.isOwner||!result||Boolean(attempted && calc.move?.prevented===undefined)
    override.disabled=apply.disabled
    if(effect.action==='damage' && roll.declaredDamageId && result){
      apply.textContent='Apply '+result.amount+' '+effect.label

    }
    if(result && (result.degrees<=0 || critical==='failure')){
      const failed=result.degrees<0 || critical==='failure'
      apply.textContent=failed?'Confirm Failure':effect.action==='moveTo'?'Confirm Move To':'Confirm Success · 0'
      apply.disabled=!state.doc?.isOwner
      override.disabled=true
    }
    if(!form.hidden && state.readable && result && ['heal','damage'].includes(effect.action)){
      const before=scope(state.doc).state.damage,after=Math.max(0,before+(effect.action==='heal'?-1:1)*result.amount)
      amountLine.replaceChildren(el('span','Damage Value'),el('b',before+' → '+after))
    }
  }
  form.addEventListener('input',()=>{
    Object.assign(draft,{opposing:opposing.value,initial:initial?.value,adjustment:adjustment.value,attempted:attempted?.value,selection:removal?.value})
    updateRow()
  })
  return {node:form,refresh:updateRow}
}

function applicationHistory(message,recipients) {
  const records=[],local=new Set(),prefix=message.id+'_'
  for(const {doc} of receiptRecipients(recipients)){
    for(const key of Object.keys(doc.getFlag('mutts','appliedCards')??{})){
      if(!key.startsWith(prefix) || !appliedReceipt(doc,key))continue
      const info=receiptInfo(doc,key)
      records.push({key,uuid:doc.uuid,doc,name:info?.name??doc.name,info})
      local.add(info?.transaction)
    }
  }
  function include(entries){
    for(const [transaction,archive] of Object.entries(entries??{})){
      if(!archive.key.startsWith(prefix)||local.has(transaction))continue
      local.add(transaction)
      records.push({key:archive.key,uuid:archive.recipient,name:archive.name,info:archive})
    }
  }
  for(const actor of globalThis.game.actors)if(actor.isOwner)include(actor.getFlag('mutts','tokenHistory'))
  include(message.getFlag('mutts','history'))
  return records
}

function showReceipt(record,body,follow){
  const {doc,key,name,info}=record
  body.append(doc?receiptLine(doc,key):el('small',[name,info?.details??info?.label??'Applied',info?.review].filter(Boolean).join(' · ')))
  if(doc){
    const events=flawEvents(doc,key)
    if(events)follow.append(events)
  }
  if(doc && info?.task)follow.append(taskControl(info.task,key+'_event'))
}

export function resolutionView(message,roll,scope,open){
  // Independent Skill sheets roll their own Health using the Independent profile.
  const plainCheck=roll.fn==='Untrained' || roll.fn==='Independent' || (roll.fn==='Universal' && roll.skillId==='health')
  if(plainCheck && !roll.effects.length){
    const history=el('div')
    for(const receipt of applicationHistory(message,sceneRecipients())){
      const manual=message.id+'_manual'
      if(receipt.key===manual || receipt.key.startsWith(manual+'_'))showReceipt(receipt,history,history)
    }
    return history
  }
  const state=draftByMessage.get(message)??{selected:'',added:new Set(),drafts:new Map()}
  draftByMessage.set(message,state)
  const pane=el('div'),bar=el('div'),count=el('small')
  pane.dataset.sceneRecipients=''
  pane.dataset.recipientMessage=message.id
  bar.className='mc-recipient-bar'
  const self=targetsSelf(roll)
  const target=self?null:choose(bar,'Recipient',[])
  const action=self?null:el('button')
  const selfName=self?el('strong'):null
  if(self)bar.append(el('small','Recipient'),selfName)
  else {target.before(count);action.type='button';bar.append(action)}
  pane.append(bar)
  let recipients=[],history=[]
  const groups=[...roll.effects,null].map((effect,index)=>{
    const key=message.id+'_'+(effect?index:'manual')
    const group=cardRow(key,effect?.label??'Resolve Another Effect',undefined,'',Boolean(effect))
    const follow=el('div');pane.append(group.node,follow)
    return {...group,follow,key,index,effect,editors:new Map(),signature:null}
  })
  function relevant(group,record){return record.key===group.key || record.key.startsWith(group.key+'_')}
  function enrolled(uuid){return self?uuid===roll.roller:state.added.has(uuid)||history.some(r=>r.uuid===uuid && groups.some(g=>relevant(g,r)))}
  function controls(){
    if(self){selfName.textContent=recipients[0]?.label??'Unavailable';return}
    options(target,[['','Choose a Scene Token'],...recipients.map(r=>[r.doc.uuid,(enrolled(r.doc.uuid)?'✓ ':'')+r.label])])
    target.value=recipients.some(r=>r.doc.uuid===state.selected)?state.selected:''
    const id=target.value,hasReceipt=history.some(r=>r.uuid===id&&groups.some(g=>relevant(g,r)))
    count.textContent=String(recipients.filter(r=>enrolled(r.doc.uuid)).length)
    count.title='Recipients added to effects'
    action.disabled=!id||hasReceipt
    action.textContent=hasReceipt?'✓ Added':enrolled(id)?'Remove':'Add'
  }
  function refresh(){
    recipients=resolutionRecipients(roll,message)
    history=applicationHistory(message,recipients)
    const requested=Object.values(message.getFlag('mutts','requestedTokens')??{})
    for(const r of recipients)if(requested.includes(r.token) || roll.delay?.targets==='now' && roll.delay.tokens?.includes(r.token))state.added.add(r.doc.uuid)
    for(const record of history){
      if(!record.uuid && record.info?.token){
        const matches=recipients.filter(r=>(record.info.tokens??[record.info.token]).includes(r.token))
        record.uuid=matches[0]?.doc.uuid
        record.aliases=matches.map(r=>r.doc.uuid)
      }
    }
    controls()
    for(const g of groups){
      const records=history.filter(r=>relevant(g,r))
      const added=recipients.filter(r=>enrolled(r.doc.uuid))
      const pending=added.filter(r=>!records.some(record=>(record.uuid===r.doc.uuid || record.aliases?.includes(r.doc.uuid))))
      const done=records.length>0&&!pending.length
      const names=[...new Set(records.map(r=>r.name).filter(Boolean))]
      g.update(done,records.length?(records.every(r=>r.info?.label==='Failed')?'Failed':'Resolved')+(names.length?' · '+names.join(', '):'')+(pending.length?' · '+pending.length+' Pending':''):added.length?added.length+' Recipient'+(added.length===1?'':'s'):'')
      g.node.classList.toggle('mc-with-recipients',names.length>0)
      if(!g.effect){
        const applications=new Set(records.map(r=>r.info?.transaction??r.key))
        if(state.manualRecords && [...applications].some(id=>!state.manualRecords.has(id)))g.setOpen(false)
        state.manualRecords=applications
      }
      const damageGroup=!g.effect && roll.declaredDamageId && groups.find(group=>group.effect?.action==='damage')
      const damageRecipients=damageGroup && history.filter(r=>relevant(damageGroup,r)).map(r=>r.uuid)
      const signature=JSON.stringify([damageRecipients,added.map(r=>[r.doc.uuid,r.label,r.doc.isOwner,Boolean(r.observed)]),requested,records.map(r=>[r.key,r.uuid,r.name,r.info?.transaction])])
      if(g.signature!==signature){
        g.signature=signature
        g.body.replaceChildren()
        g.follow.replaceChildren()
        for(const record of records)showReceipt(record,g.body,g.follow)
        g.editors.clear()
        for(const {doc,label} of added){
          if(g.effect && !pending.some(r=>r.doc.uuid===doc.uuid) && !(roll.multiremoval&&g.effect.action==='remove'))continue
          const uuid=doc.uuid,section=el('div')
          section.className='mc-recipient-effect';section.append(el('strong',label))
          g.body.append(section)
          if(!doc.isOwner){
            const recipient=recipients.find(r=>r.doc.uuid===uuid)
            const sent=requested.includes(recipient.token)
            if(sent || !message.isAuthor)section.append(el('small',sent?'Awaiting GM Resolution':'The roller or GM can request resolution.'))
            else section.append(button('Request GM Resolution',()=>requestResolution(message,recipient)))
            if(!g.effect || !recipient.observed)continue
          }
          const isAdded=()=>enrolled(uuid)
          if(!g.effect){
            if(damageGroup)section.append(el('small',damageRecipients.includes(uuid)
              ?roll.declaredDamage+' Damage Already Applied':'Use the '+roll.declaredDamage+' Damage section above.'))
            const launch=button('Choose an Effect…',()=>open(undefined,undefined,undefined,g.node,{roll,uuid,message,validate:()=>{
              if(!isAdded())throw new Error('Add the recipient to this card first.')
            }}))
            launch.disabled=!doc.isOwner;section.append(launch);continue
          }
          const id=g.key+'/'+uuid,draft=state.drafts.get(id)??{}
          state.drafts.set(id,draft)
          const editor=proposalForm({roll,effect:g.effect,index:g.index,row:g.node,uuid,draft,scope,open,isAdded,message})
          section.append(editor.node);g.editors.set(uuid,editor)
        }
        if(!added.length&&!records.length)g.body.append(el('small',self?'The Skill user is unavailable.':'Add a recipient above.'))
      }
      for(const editor of g.editors.values())editor.refresh()
    }
  }
  if(target)target.onchange=()=>{state.selected=target.value;controls()}
  if(action)action.onclick=()=>{
    const uuid=target.value
    if(!uuid||!sceneRecipients().some(r=>r.doc.uuid===uuid))return refresh()
    if(history.some(r=>r.uuid===uuid&&groups.some(g=>relevant(g,r))))return refresh()
    const adding=!state.added.has(uuid)
    if(adding)state.added.add(uuid)
    else {
      state.added.delete(uuid)
      for(const group of groups)state.drafts.delete(group.key+'/'+uuid)
    }
    refresh()
    if(adding)for(const group of groups)if(group.effect)group.setOpen(true)
    for(const other of document.querySelectorAll('[data-recipient-message]')){
      if(other!==pane && other.dataset.recipientMessage===message.id)other.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
    }
  }
  pane.addEventListener('mutts-recipients-changed',refresh)
  pane.addEventListener('mutts-turn-refresh',refresh)
  refresh()
  return pane
}
