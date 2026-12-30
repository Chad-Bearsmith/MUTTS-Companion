import {inEncounter,departed} from './combat-recipients.js'
import {tableRoll,tableOutcomes} from './transfer-rules.js'
import {outstanding,rollExpired} from './roll-status.js'
import {interruptedZones,finishInterruptedZone} from './zone-recovery.js'
import {waitingResponse,requireResponses} from './responses.js'
import {roleControl} from './reaction-role.js'
import {correctionLinks,linkedRolls,reactionEvent} from './reaction-events.js'
import {reactionResult,reactionTotals} from '@mutts/core/library/reactions'
import {confirmRemovals,groupKey,removalId,removalOptions,selectableGroups} from './removal.js'
import {captureCardPosition} from './card-scroll.js'
import {zoneOf,fixed} from './zone-position.js'
import {zones,zone,moveTo} from './movement.js'
import {recipientReview} from './recipient-review.js'
import {recipientValues} from './recipient-values.js'
import {selectionId} from './card-history.js'
import {cardFlawEvents} from './flaw-events.js'
import {effectIndex} from './flaw-triggers.js'
import {requestResolution,resolutionRecipients,resolutionRecipient,declarationLocked} from './recipient-request.js'
import {appliedReceipt,commitReceipt} from './card-receipt.js'
import {cardRow,receiptLine,receiptInfo} from './card-row.js'
import {taskControl} from './effect-actions.js'
import { movement, ruleOf, effectIdentity } from './effect-rules.js'
import { button, choose, el, field, sheetDialog, showDialog, promptActions } from './controls.js'
import { finalDegrees } from './final-degrees.ts'
import { recipientAdjustments } from './incoming-degrees.js'
import { targetsSelf, resolutionRoll, sceneRecipients, rollRecipients } from './scene-recipients.js'
import { groupsOf } from './effect-panel.js'


// A token may disappear after declaration. Keep its slot until the GM
// explicitly replaces it. Never retire completed or partially applied slots.
export function missingSelections(flags,visible){
  const done=new Set(Object.values(flags.history??{}).flatMap(row=>row.selectionIds??[]))
  return Object.keys(flags.selectedRecipients??{}).filter(id=>
    flags.selectedRecipients[id]&&!visible.has(id)&&!done.has(id))
}
const draftByMessage=new WeakMap()
let disclosureId=0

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

function proposalForm({tokenId,lockedPick,roll,effect,index,row,uuid,draft,scope,open,isAdded,message,values,declared,canResolve,notify}){
  const form=el('div')
  form.className='mc-action-form'
  const roller=roll.roller??roll.costRecipient
  const critical=roll.critical?(roll.degrees<0?'failure':'success'):null
  const movingTo=effect.action==='moveTo'
  const mover=movingTo && globalThis.fromUuidSync(roller)
  const initial=roll.critical && !roll.criticalChoiceRequired?field(form,'Degrees After Critical Choice',draft.initial??roll.degrees,'number'):null
  initial?.removeAttribute('min')
  function snapshot(){
    const selected=resolutionRecipient(roll,message,uuid,tokenId)
    const doc=selected?.observed??selected?.doc,readable=doc?.testUserPermission?.(globalThis.game.user,'OBSERVER')
    return {doc,readable,groups:readable?groupsOf(scope(doc).state.effects):[]}
  }
  const removal=lockedPick??(effect.action==='remove'?choose(form,'Condition to Reduce',[]):null)
  if(removal && !lockedPick)form.append(el('small','Review roll-time penalties and Disadvantage from the selected condition.'))
  const attempted=effect.action==='move'?choose(form,'Destination',[['','Choose Zone']]):null
  const destination=attempted && el('div'),current=attempted && el('small'),grid=attempted && el('div')
  if(destination){
    destination.className='zr'
    destination.hidden=true
    const header=el('div')
    header.className='pair'
    header.append(el('b','Destination'),current)
    grid.className='zp-grid'
    destination.append(header,grid)
    attempted.parentElement.after(destination)
  }
  let start,end
  const startZone=()=>zone(roll.originZone)??zone(start?.value)
  const endZone=()=>zone(declared)??zone(end?.value)
  if(movingTo){
    form.append(el('small','Mover · '+(mover?.name??roll.identity?.name??'Skill User')+' · Destination · '+(resolutionRecipient(roll,message,uuid,tokenId)?.label??'Target')))
    if(!startZone() || !endZone()){
      const pair=el('div');pair.className='mc-pair';form.append(pair)
      if(!startZone())start=choose(pair,'Your Zone at Use',[['','Choose Zone'],...zones])
      if(!endZone())end=choose(pair,'Target’s Zone at Use',[['','Choose Zone'],...zones])
    }
  }
  const sources=el('div');sources.className='mc-adjustments';form.append(sources)
  const totalLine=el('div'),final=el('div'),amountLine=el('div')
  totalLine.className=final.className=amountLine.className='mc-line'
  const preview=el('div');preview.className='mc-live-values';preview.append(totalLine,final);form.append(preview)
  const condition=effect.action.startsWith('condition.')||Boolean(removal)
  const unit=removal?'Magnitude Reduction':condition?'Magnitude':attempted?'Maximum Combat Zones':effect.action==='heal'?'Damage Recovered':'Damage'
  if(!['degrees','moveTo'].includes(effect.action))preview.append(amountLine)
  function calculate(state){
    const removed=removal && selectableGroups(effect,state.groups).find(g=>groupKey(g)===removal.value)
    const lines=recipientAdjustments(state.groups,effect,{own:roller?roller===state.doc?.uuid:null,unreducable:roll.unreducable,removed})
    const {opposing,support}=values()
    const delta=lines.reduce((n,l)=>n+l.amount,support)
    const result=state.readable && (!removal || removed) && finalDegrees(initial?initial.valueAsNumber:roll.degrees*(roll.criticalChoice==='double'?2:1),opposing,delta,critical,condition,roll)
    const moving=attempted?state.doc:mover
    const effects=attempted?state.groups:mover?.isOwner?groupsOf(scope(mover).state.effects):[]
    const immobile=moving && effects.find(g=>g.value && ruleOf(g.first)==='immobile')
    let move
    if(movingTo)move=moveTo(startZone(),endZone(),immobile?.value??0)
    if(attempted && result){
      const max=movement(result.degrees,0,0).max
      const token=tokenId && globalThis.fromUuidSync(tokenId),from=zoneOf(token)
      const choices=from?zones.filter(([z])=>Math.abs(Number(z)-from)<=max&&(!fixed(state.doc)||+z===from))
        :Array.from({length:Math.min(max,4)+1},(_,i)=>[String(i),i+' Zones · At the Table'])
      options(attempted,[['','Choose Destination'],...choices])
      if(draft.attempted!=null&&choices.some(([v])=>v===draft.attempted))attempted.value=draft.attempted
      if(choices.length===1)attempted.value=choices[0][0]
      const dest=Number(attempted.value)
      const distance=!attempted.value?NaN:from?Math.abs(dest-from):dest
      const resultMove=movement(result.degrees,distance,immobile?.value??0)
      move={...resultMove,max,attempted:distance,from,end:from?from+Math.sign(dest-from)*resultMove.moved:undefined,token:token?.uuid}
    }
    return {removed,lines,delta,result,move,immobile,opposing,support}

  }
  let displayed
  function signature(state,calc){
    return JSON.stringify([state.doc?.uuid,calc.opposing,calc.support,startZone(),endZone(),initial?.value,calc.result,calc.lines,calc.removed?.sources,calc.move,calc.immobile?.sources])
  }
  const resolve=async()=>{
    await requireResponses(message)
    const state=snapshot(),calc=calculate(state),reviewed=displayed
    function validate(){
      const latest=snapshot()
      if(!isAdded() || !canResolve() || !latest.doc?.isOwner || signature(latest,calculate(latest))!==reviewed){
        updateRow()
        throw new Error('The recipient or its conditions changed. Review the effect again.')
      }
    }
    validate()
    if((attempted || movingTo) && calc.result.degrees>=0 && critical!=='failure' &&
      (calc.move?.prevented===undefined || movingTo && (!mover?.isOwner || roll.reachable && calc.move.prevented)))throw new Error('Review the movement before confirming.')
    const degrees=calc.result.degrees
    const failed=degrees<0 || critical==='failure'
    const outcome=failed?'Failed':degrees===0 && effect.action!=='moveTo'?'Success · 0':undefined
    const signed=n=>n>0?'+'+n:String(n)
    const components=calc.lines.map(line=>line.name+' '+(line.ignored?'(Ignored)':signed(line.amount)))
    if(calc.support)components.push('Support '+signed(calc.support))
    const initialDegrees=initial?initial.valueAsNumber:roll.degrees*(roll.criticalChoice==='double'?2:1)
    const notes=['Initial '+initialDegrees,'Opposing '+calc.opposing,'Total Adjustment '+signed(calc.delta),
      ...(components.length?[components.join(', ')]:[]),...(roll.weak?['Weak']:[]),...(roll.minimal?['Minimal']:[]),'Final DoS '+degrees].join(' · ')
    await open(effect,effect.action==='degrees'?degrees:calc.result.amount,index,row,{direct:true,roll,message,outcome,notes,uuid:state.doc.uuid,roller,validate,removed:calc.removed,removalId:lockedPick?.id,selection:removal?.value,start:startZone(),end:endZone(),move:calc.move,immobile:calc.immobile&&effectIdentity(calc.immobile.first)})
  }
  const compact=!removal&&!movingTo&&!attempted&&effect.action!=='degrees'
  let amount='',review
  const apply=button(effect.action==='degrees'?(effect.tagName==='Support'?'Record Support':'Record Opposition'):'Confirm '+effect.label,()=>review?review():resolve())
  form.append(apply)
  if(lockedPick){
    form.classList.add('mc-removal-row')
    apply.classList.add('primary')
    preview.before(amountLine)
  }

  function updateRow(){
    const state=snapshot()
    if(start)start.value=draft.start??''
    if(end)end.value=draft.end??''
    if(removal && !lockedPick)options(removal,[['','Choose a Condition'],...selectableGroups(effect,state.groups).map(g=>[groupKey(g),g.first.kind+' · '+g.name])])
    if(removal && !lockedPick && draft.selection && [...removal.options].some(o=>o.value===draft.selection))removal.value=draft.selection
    const calc=calculate(state),result=calc.result
    if(attempted && !calc.move){
      destination.hidden=true
      attempted.parentElement.hidden=false
    }
    displayed=signature(state,calc)
    sources.replaceChildren()
    if(roll.weak)sources.append(el('small','Weak · Halve positive DoS before opposition.'))
    if(roll.minimal)sources.append(el('small','Minimal · Maximum 1 Final DoS after adjustments.'))
    for(const l of calc.lines){
      const line=el('div');line.className='mc-line'
      line.append(el('span',l.name),el('b',l.ignored?'Ignored':(l.amount>0?'+':'')+l.amount),el('small',[l.ignored,...l.sources].filter(Boolean).join(' · ')))
      sources.append(line)
    }
    totalLine.replaceChildren(el('span','Total Adjustment'),el('b',state.readable && Number.isFinite(calc.delta)?(calc.delta>0?'+':'')+calc.delta:'—'))
    final.replaceChildren(el('span','Final DoS'),el('b',result?.degrees??'—'))
    amountLine.replaceChildren(el('span',unit),el('b',result?.amount??'—'))
    if(lockedPick && calc.removed && result){
      totalLine.hidden=!calc.lines.length && !calc.delta
      const before=calc.removed.value
      amountLine.replaceChildren(el('span',calc.removed.name),el('b','Magnitude '+before+' → '+Math.max(0,before-result.amount)))
      apply.textContent='Apply Reduction'
    }
    if(attempted && calc.move){
      const m=calc.move
      attempted.parentElement.hidden=!!m.from
      destination.hidden=!m.from
      if(m.from){
        current.textContent='Current Zone '+m.from
        grid.replaceChildren()
        for(const [id,label] of zones){
          const b=button(id,()=>{
            attempted.value=id
            attempted.dispatchEvent(new globalThis.Event('input',{bubbles:true}))
          })
          b.ariaLabel=label
          b.ariaPressed=String(attempted.value===id)
          b.className=attempted.value===id?'dest':Number(id)===m.from?'curr':''
          b.disabled=![...attempted.options].some(o=>o.value===id)
          grid.append(b)
        }
      }
      amountLine.lastChild.textContent=m.max
      sources.append(el('small',m.prevented===undefined?'Choose a destination within the maximum.':m.prevented+' prevented · '+m.moved+' Combat Zones moved'+(m.end?' · Ends in Zone '+m.end:'')))
      apply.textContent='Confirm Movement'
    }
    if(movingTo){
      apply.textContent='Confirm Move To'
      sources.append(el('small','At Use · Zone '+(startZone()??'—')+' → Zone '+(endZone()??'—')))
      if(calc.move)sources.append(el('small',calc.move.attempted+' attempted · '+calc.move.prevented+' prevented · Ends in Zone '+calc.move.end))
    }
    apply.disabled=!state.doc?.isOwner||!result||Boolean(attempted && calc.move?.prevented===undefined)
    if(effect.action==='damage' && roll.declaredDamageId && result){
      apply.textContent='Apply '+result.amount+' '+effect.label

    }
    if(result && (result.degrees<=0 || critical==='failure')){
      const failed=result.degrees<0 || critical==='failure'
      apply.textContent=failed?'Confirm Failure':effect.action==='moveTo'?'Confirm Move To':'Confirm Success · 0'
      apply.disabled=!state.doc?.isOwner
    }
    if(!canResolve() || movingTo && result?.degrees>=0 && critical!=='failure' && (!mover?.isOwner || !calc.move || roll.reachable && calc.move.prevented))apply.disabled=true
    if(!form.hidden && state.readable && result && ['heal','damage'].includes(effect.action)){
      const before=scope(state.doc).state.damage,after=Math.max(0,before+(effect.action==='heal'?-1:1)*result.amount)
      amountLine.replaceChildren(el('span','Damage Value'),el('b',before+' → '+after))
    }
    if(compact&&result){
      form.classList.add('compact-result')
      const base=initial?initial.valueAsNumber:roll.degrees*(roll.criticalChoice==='double'?2:1)
      const failed=result.degrees<0||critical==='failure'
      amount=failed?'Failed':condition?'Magnitude '+result.amount:result.amount+(effect.action==='heal'?' Damage Recovered':' Damage')
      totalLine.hidden=true
      final.textContent=base+' − '+calc.opposing+' + '+calc.support+(calc.delta!==calc.support?' + ('+(calc.delta-calc.support)+')':'')+(roll.weak||roll.minimal?' → ':' = ')+result.degrees+' FDoS'
      if(condition)amountLine.textContent=failed?'No Effect':'Round up('+result.degrees+' ÷ 5) = '+result.amount
      apply.textContent=failed?'Resolve Failure':'Confirm'
    }
  }
  form.addEventListener('input',()=>{
    Object.assign(draft,{initial:initial?.value,start:start?.value,end:end?.value,attempted:attempted?.value,selection:removal?.value})
    updateRow()
    notify()
  })
  return {node:form,refresh:updateRow,resolve,canResolve,apply,compact,bind:fn=>{review=fn},
    summary:()=>amount,signature:()=>displayed,valid:()=>!apply.disabled,check:()=>draft.confirmed===displayed,confirm:()=>{draft.confirmed=displayed}}

}

export function applicationHistory(message,recipients) {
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
  const line=doc?receiptLine(doc,key):el('small',[name,info?.details??info?.label??'Applied',info?.review].filter(Boolean).join(' · '))
  body.append(line)
  if(doc && info?.task)follow.append(taskControl(info.task,key+'_event'))
  return line
}

export function rollFlawEvents(message,roll,card){
  const history=()=>applicationHistory(message,resolutionRecipients(roll,message))
  const complete=()=>{
    const groups=card.querySelectorAll('[data-roll-effect]')
    return groups.length===roll.effects?.length && [...groups].every(node=>node.classList.contains('mc-applied'))
  }
  return cardFlawEvents(message,roll,history,complete)
}

const recording=new Set()
function tableResolution(message,roll){
  const section=el('section')
  section.className='mc-action'
  if(roll.tableOutcome){
    section.append(el('strong','✓ Resolved at the Table · '+roll.tableOutcome))
    return section
  }
  section.dataset.resolutionPending=''
  section.append(el('strong','Manual Resolution'),el('p','Resolve the effects at the table.'))
  const allowed=()=> (globalThis.game.user.isGM || message.isAuthor) && message.canUserModify(globalThis.game.user,'update')
  if(!allowed()){
    section.append(el('small','Awaiting the roller or GM.'))
    return section
  }
  section.classList.add('mc-manual-resolution')
  const actions=el('div')
  actions.className='mc-table-outcomes'
  for(const outcome of tableOutcomes(roll)){
    actions.append(button(outcome,async()=>{
      if(recording.has(message.id))return
      recording.add(message.id)
      try{
        await requireResponses(message)
        const live=message.getFlag('mutts','rollCard')
        if(!allowed() || !tableRoll(message.id,message.flags.mutts) || live.tableOutcome ||
          rollExpired(live) || outstanding(message,live) || (live.delay && !live.delay.released) ||
          (live.criticalChoiceRequired && !live.criticalChoice) || !tableOutcomes(live).includes(outcome))
          throw new Error('Review the current roll.')
        await message.update({'flags.mutts.rollCard.tableOutcome':outcome})
      }finally{recording.delete(message.id)}
    }))
  }
  section.append(actions)
  return section
}

export function resolutionView(message,roll,scope,open){
  const originallySelf=targetsSelf(roll)
  roll=resolutionRoll(roll,message)
  if(tableRoll(message.id,message.flags?.mutts))return tableResolution(message,roll)
  const manual=message.id+'_manual'
  const isManual=r=>!r.key.includes('_flaw_') && (r.key===manual || r.key.startsWith(manual+'_'))
  const archived=el('div')
  for(const receipt of applicationHistory(message,sceneRecipients()).filter(isManual))showReceipt(receipt,archived,archived)
  if(!roll.effects.length)return archived

  const state=draftByMessage.get(message)??{added:new Set(),drafts:new Map(),excluded:new Set()}
  draftByMessage.set(message,state)
  const pane=el('div'),bar=el('div'),count=el('small')
  pane.dataset.sceneRecipients=''
  if(roll.declaredZones)pane.dataset.declaredDestinations=''
  pane.dataset.recipientMessage=message.id
  bar.className='mc-recipient-bar'
  const self=targetsSelf(roll)
  const toggle=el('button');toggle.type='button';toggle.className='mc-recipient-toggle'
  toggle.dataset.cardAnchor=message.id+'/recipients'
  toggle.append(el('strong',self?'Recipient':'Recipients'),count);bar.append(toggle)
  const editTargets=button('Edit Targets',pickRecipients)
  if(!self && !(roll.reachable && roll.declaredZones))bar.append(editTargets)
  const notify=()=>{for(const other of document.querySelectorAll('[data-recipient-message]'))if(other.dataset.recipientMessage===message.id)other.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))}
  const reactions=recipientValues(message,state,notify)
  reactions.host.id='mutts-recipient-values-'+ ++disclosureId
  toggle.setAttribute('aria-controls',reactions.host.id)
  const disclosure=state.disclosure??={open:false,targets:new Set(),done:false}
  function displayDisclosure(){
    reactions.host.hidden=!disclosure.open
    toggle.setAttribute('aria-expanded',String(disclosure.open))
  }
  toggle.onclick=()=>{disclosure.open=!disclosure.open;notify()}
  displayDisclosure()
  const linked=el('div')
  pane.append(bar,linked,reactions.host)
  let recipients=[],history=[],requested=[]
  const groups=roll.effects.map((effect,index)=>{
    const key=message.id+'_'+index
    const group=cardRow(key,effect.label)
    group.node.dataset.rollEffect=''
    const follow=el('div');pane.append(group.node,follow)
    return {...group,follow,key,index,effect,editors:new Map(),signature:null}
  })
  const review=recipientReview({state,message,roll,reactions,notify,groups})
  if(archived.childElementCount)pane.append(archived)
  function relevant(group,record){return effectIndex(message.id,record.key,roll)===group.index}
  function locked(uuid){
    return history.some(r=>(r.uuid===uuid || r.aliases?.includes(uuid)) && (isManual(r)||groups.some(g=>relevant(g,r))))
  }
  const selectionIds=state.selectionIds??=new Map()
  const conditionIds=state.conditionIds??=new Map()
  const targetKey=r=>selectionIds.get(self?roll.roller:r.token??r.doc.uuid)
  function declaredFor(g,key){
    if(!roll.removals || g.effect.action!=='remove')return
    return roll.removals[key]?.[g.index]??message.getFlag('mutts','removals')?.[key]?.[g.index]
  }
  function preferSelected(token){return Boolean(message.getFlag('mutts','selectedRecipients')?.[selectionIds.get(token)])}
  function enrolled(uuid){
    if(self)return uuid===roll.roller
    if(locked(uuid) || state.added.has(uuid))return true
    const token=recipients.find(r=>r.doc.uuid===uuid)?.token
    const selected=message.getFlag('mutts','selectedRecipients')??{}
    if(state.excluded.has(uuid))return false
    const shared=selected[selectionIds.get(token)]
    return requested.includes(token) || (shared ?? (roll.delay?.targets==='now' && roll.delay.tokens?.includes(token)))
  }
  function visibleSelections(rows=recipients){
    if(!globalThis.game.user.isGM||self||!roll.declaredTargets?.length||
       (message.speaker?.scene&&message.speaker.scene!==globalThis.canvas?.scene?.id))return
    const tokens=rows.flatMap(r=>[r.token??r.doc.uuid,...r.aliasTokens??[]])
    if(tokens.some(t=>!selectionIds.has(t)))return
    return new Set(tokens.map(t=>selectionIds.get(t)))
  }
  function unavailableSelections(){
    const visible=visibleSelections()
    return visible?missingSelections(message.flags.mutts,visible):[]
  }
  function refresh(){
    const restore=captureCardPosition(pane)
    recipients=resolutionRecipients(roll,message,preferSelected)
    history=applicationHistory(message,recipients)
    const shared=message.getFlag('mutts','selectedRecipients')??{}
    const selected=Object.keys(shared).filter(id=>shared[id])
    // Resolve only tokens already visible to this viewer. Unseen selections still keep the card pending.
    requested=Object.values(message.getFlag('mutts','requestedTokens')??{})
    const missing=recipients.filter(r=>selected.length || self || state.added.has(r.doc.uuid) || requested.includes(r.token) || roll.delay?.tokens?.includes(r.token) || locked(r.doc.uuid)).flatMap(r=>self?[roll.roller]:[r.token??r.doc.uuid,...r.aliasTokens??[]]).filter(key=>!selectionIds.has(key))
    if(missing.length){
      Promise.all(missing.map(async key=>selectionIds.set(key,await selectionId(message,key)))).then(refresh)
    }
    for(const record of history){
      if(!record.uuid && (record.info?.token || record.info?.selectionIds?.length)){
        const matches=recipients.filter(r=>(record.info.tokens??[record.info.token]).includes(r.token) || record.info.selectionIds?.includes(selectionIds.get(r.token)))
        record.name??=matches[0]?.label
        record.uuid=matches[0]?.doc.uuid
        record.aliases=matches.map(r=>r.doc.uuid)
      }
    }
    count.textContent=self?(recipients[0]?.label??'Unavailable'):recipients.filter(r=>enrolled(r.doc.uuid)).length+' selected'
    const addedRows=recipients.filter(r=>enrolled(r.doc.uuid))
    const belongs=(h,r)=>h.uuid===r.doc.uuid || h.aliases?.includes(r.doc.uuid)
    const hasRecord=(r,g)=>{
      const ids=declaredFor(g,targetKey(r))
      if(ids)return ids.every(id=>history.some(h=>belongs(h,r) && h.key===g.key+'_'+id))
      return history.some(h=>relevant(g,h) && belongs(h,r))
    }
    const roster=addedRows.filter(r=>selectionIds.get(self?roll.roller:r.token??r.doc.uuid)).map(r=>({
      recipient:r,key:selectionIds.get(self?roll.roller:r.token??r.doc.uuid),label:r.label,editable:r.doc.isOwner || message.isAuthor || globalThis.game.user.isGM,
      pending:groups.some(g=>(!r.environment || g.effect.action==='remove') && (!hasRecord(r,g) || !roll.removals && roll.multiremoval && g.effect.action==='remove' && !(r.doc.isOwner && appliedReceipt(r.doc,message.id+'_blocked'))))
    }))
    const links=linkedRolls(message)
    linked.replaceChildren(...links.map(l=>{
      if(l.pending)return el('div','Awaiting Reaction · '+l.label)
      const results=l.redirect?[reactionResult(l,l.redirect.to)].filter(Boolean):l.results
      return el('div','✓ '+l.label+(results.length?' · '+results.map(r=>r.value+' FDoS').join(', '):''))
    }))
    const name=id=>recipients.find(r=>targetKey(r)===id ||
      (originallySelf&&id===roll.declaredTargets?.[0]&&r.doc.uuid===roll.roller))?.label??'Unavailable'
    for(const {from,to} of Object.values(message.getFlag('mutts','redirects')??{}))
      linked.append(el('small',name(to)+' · Interposed for '+from.map(name).join(', ')))
    reactions.draw(roster)
    for(const g of groups){
      const records=history.filter(r=>relevant(g,r))
      const added=recipients.filter(r=>enrolled(r.doc.uuid) && (!r.environment || g.effect.action==='remove'))
      const pending=added.filter(r=>!hasRecord(r,g))
      const covered=new Set(added.filter(r=>!pending.includes(r)).map(r=>selectionIds.get(self?roll.roller:r.token)))
      // Private Actor receipts take precedence for display. The public index carries selection IDs.
      for(const receipt of Object.values(message.getFlag('mutts','history')??{})){
        if(relevant(g,receipt))for(const id of receipt.selectionIds??[]){
          const ids=declaredFor(g,id)
          if(!ids || ids.every(pick=>records.some(r=>r.key===g.key+'_'+pick)))covered.add(id)
        }
      }
      const skipped=addedRows.filter(r=>r.environment && g.effect.action!=='remove')
      for(const r of skipped)for(const token of [r.token,...r.aliasTokens??[]])covered.add(selectionIds.get(token))
      const zoneOnly=id=>g.effect.action!=='remove' && roll.environmentTargets?.includes(id)
      const outstanding=selected.some(id=>!zoneOnly(id) && !covered.has(id) && declaredFor(g,id)?.length!==0)
      const done=(records.length>0 || skipped.length>0 || added.length>0 || selected.some(zoneOnly)) && !pending.length && !outstanding
      const names=[...new Set(records.map(r=>r.name).filter(Boolean))]
      const declared=added.map(r=>declaredFor(g,targetKey(r)))
      const count=declared.length && declared.every(Array.isArray)?declared.flat().length:null
      const progress=count!==null && !done && selected.every(id=>added.some(r=>targetKey(r)===id)) ? records.length+' of '+count+' Resolved' : ''
      let hint=added.length?added.length+' Recipient'+(added.length===1?'':'s'):''
      if(records.length){
        hint=records.every(r=>r.info?.label==='Failed')?'Failed':'Resolved'
        if(names.length)hint+=' · '+names.join(', ')
        if(pending.length)hint+=' · '+pending.length+' Pending'
        else if(outstanding)hint+=' · Awaiting Other Recipients'
      }else if(done && added.length)hint='No Conditions Selected'
      g.update(done,progress || hint)
      g.node.classList.toggle('mc-with-recipients',names.length>0)
      const lists=new Map(),hashes=[]
      if(roll.removals && g.effect.action==='remove'){
        for(const r of pending){
          const key=targetKey(r)
          if(!key)continue
          const ids=declaredFor(g,key)
          if(!ids)continue
          const options=removalOptions(r.observed??r.doc,g.effect,scope)
          if(!options)continue
          const matches=new Map()
          for(const group of options){
            const value=groupKey(group),cacheKey=key+'/'+value
            const id=conditionIds.get(cacheKey)
            if(id)matches.set(id,value)
            else hashes.push(removalId(message,key,value).then(hash=>conditionIds.set(cacheKey,hash)))
          }
          lists.set(r.doc.uuid,ids.filter(id=>!records.some(h=>belongs(h,r)&&h.key===g.key+'_'+id)).map(id=>({id,value:matches.get(id)})))
        }
      }
      if(hashes.length){Promise.all(hashes).then(refresh);continue}
      const signature=JSON.stringify([[...lists],added.map(r=>[r.doc.uuid,r.label,r.doc.isOwner,Boolean(r.observed),declaredFor(g,targetKey(r)),selectionIds.get(self?roll.roller:r.token??r.doc.uuid),Boolean(r.doc.isOwner && appliedReceipt(r.doc,message.id+'_reachable')),Boolean(r.doc.isOwner && appliedReceipt(r.doc,message.id+'_blocked'))]),requested,records.map(r=>[r.key,r.uuid,r.name,r.info?.transaction])])
      if(g.signature!==signature){
        g.signature=signature
        g.byRecipient=new Map()
        g.body.replaceChildren()
        g.follow.replaceChildren()
        for(const record of records){
          const line=showReceipt(record,g.body,g.follow)
          if(record.uuid){
            line.dataset.cardAnchor=g.key+'/'+record.uuid
            const rows=g.byRecipient.get(record.uuid)??[]
            rows.push(line);g.byRecipient.set(record.uuid,rows)
          }
        }
        g.editors.clear()
        for(const {doc,label,token} of added){
          const legacyRepeat=!roll.removals && roll.multiremoval && g.effect.action==='remove'
          if(!legacyRepeat && !pending.some(r=>r.doc.uuid===doc.uuid))continue
          const uuid=doc.uuid,section=el('div')
          g.byRecipient.set(uuid,[...g.byRecipient.get(uuid)??[],section])
          section.dataset.cardAnchor=g.key+'/'+uuid
          section.className='mc-recipient-effect'
          if(!self || !roll.removals || g.effect.action!=='remove')section.append(el('strong',label))
          g.body.append(section)
          if(!doc.isOwner){
            const recipient=recipients.find(r=>r.doc.uuid===uuid)
            const selectionKey=targetKey(recipient)
            if(message.isAuthor && roll.removals && g.effect.action==='remove' && !declaredFor(g,selectionKey)){
              if(selectionKey)section.append(confirmRemovals(message,roll,selectionKey,g.index,recipient.observed??doc,scope))
              continue
            }
            const sent=requested.includes(recipient.token)
            if(sent || !message.isAuthor)section.append(el('small',sent?'Awaiting GM Resolution':'The roller or GM can request resolution.'))
            else section.append(button('Request GM Resolution',()=>requestResolution(message,recipient)))
            if(!recipient.observed)continue
          }
          const isAdded=()=>enrolled(uuid) && recipients.some(r=>r.doc.uuid===uuid && r.token===token)
          const id=g.key+'/'+uuid,draft=state.drafts.get(id)??{}
          state.drafts.set(id,draft)
          const key=selectionIds.get(self?roll.roller:token??uuid)
          if(!key)continue
          const declared=roll.declaredZones?.[key]??(roll.tableZone && String(roll.tableZone))
          const blocked=()=>doc.isOwner && appliedReceipt(doc,message.id+'_blocked')
          const needsReachability=roll.reachable && roll.effects.some(e=>e.action==='moveTo')
          const canResolve=()=>!departed(roll,key,doc,token) && !linkedRolls(message).some(l=>l.pending) && !waitingResponse(message) && reactions.valid(key) && !blocked() && (!needsReachability || doc.isOwner && appliedReceipt(doc,message.id+'_reachable'))
          if(needsReachability && g.effect.action==='moveTo' && doc.isOwner && !blocked()){
            if(!canResolve())section.append(button('Confirm Destination Reachable',()=>commitReceipt(doc,message.id+'_reachable','Destination Reachable',()=>{
              if(!isAdded() || blocked())throw new Error('Review the current recipient.')
              return {changes:{},details:(declared?'Declared Zone '+declared:'Destination')+' remains reachable.'}
            })))
            section.append(button('Destination Became Unreachable',()=>commitReceipt(doc,message.id+'_blocked','Failed',()=>{
              if(!isAdded())throw new Error('Review the current recipient.')
              const receipts=Object.keys(doc.getFlag('mutts','cardReceipts')??{}).filter(k=>appliedReceipt(doc,k))
              const relatedKeys=groups.filter(group=>!receipts.some(k=>effectIndex(message.id,k,roll)===group.index)).map(group=>group.key)
              if(!relatedKeys.length)throw new Error('All effects have been resolved.')
              return {changes:{},relatedKeys,value:'Failed',details:(declared?'Declared Zone '+declared:'Destination')+' became unreachable.',review:()=>({effectOutcome:'failure'})}
            })))
          }
          const values=()=>{
            const totals=reactionTotals(linkedRolls(message),key)
            return {opposing:totals.opposing+reactions.get(key,'opposing'),support:totals.support+reactions.get(key,'support')}
          }
          const create=(lockedPick,editorId,fields)=>{
            const editor=proposalForm({tokenId:token,lockedPick,roll,effect:g.effect,index:g.index,row:g.node,uuid,draft:fields,scope,open,isAdded,message,values,declared,canResolve,notify})
            section.append(editor.node);g.editors.set(editorId,editor)
          }
          if(!roll.removals || g.effect.action!=='remove'){create(undefined,uuid,draft);continue}
          const remaining=lists.get(uuid)
          if(!remaining){
            if(message.isAuthor || globalThis.game.user.isGM){
              const readable=added.find(r=>r.doc.uuid===uuid)?.observed??doc
              section.append(confirmRemovals(message,roll,key,g.index,readable,scope))
            }
            else section.append(el('small','Awaiting selections from the roller or GM.'))
            continue
          }
          for(const pick of remaining){
            const editorId=id+'/'+pick.id
            if(!pick.value){
              section.append(el('small','A selected condition is no longer available.'))
              if(doc.isOwner)section.append(button('Record Unavailable',async()=>{await requireResponses(message);return commitReceipt(doc,g.key+'_'+pick.id,'Unavailable',()=>{
                if(!isAdded() || !canResolve() || !doc.isOwner)throw new Error('Review the recipient.')
                return {changes:{},details:'Selected condition unavailable · No reduction'}
              })}))
              continue
            }
            const fields=state.drafts.get(editorId)??{}
            state.drafts.set(editorId,fields)
            create(pick,editorId,fields)
          }
        }
        if(!added.length&&!records.length)g.body.append(el('small',self?'The Skill user is unavailable.':skipped.length?'This effect only applies to participants.':'Add a recipient above.'))
      }
      for(const editor of g.editors.values())editor.refresh()
    }
    if(!missing.length){
      const targets=new Set(addedRows.map(r=>r.doc.uuid))
      const done=groups.every(g=>g.node.classList.contains('mc-applied'))
      if(!targets.size)disclosure.open=false
      else if(done!==disclosure.done || [...targets].some(id=>!disclosure.targets.has(id)))disclosure.open=true
      Object.assign(disclosure,{targets,done})
    }
    if(!missing.length){
      review(roster,history,belongs)
      if(roster.length)count.textContent=roster.filter(r=>!r.pending).length+' of '+roster.length+' Resolved'
    }
    const interrupted=interruptedZones(message,visibleSelections())
    if(interrupted.length)count.textContent=interrupted.reduce((n,z)=>n+z.pending.length,0)+' Pending · Zone Unavailable'
    const finished=selected.length && !missing.length && !unavailableSelections().length &&
      !interrupted.length && groups.every(g=>g.node.classList.contains('mc-applied'))
    if(finished && !roster.length)count.textContent=selected.length+' of '+selected.length+' Resolved'
    editTargets.hidden=declarationLocked(roll)&&!globalThis.game.user.isGM || finished ||
      !!roster.length && !missing.length && !unavailableSelections().length && !interrupted.length && roster.every(r=>!r.pending)
    editTargets.textContent=addedRows.length||roll.declaredTargets?.length?'Edit Targets':'Add'
    toggle.disabled=!addedRows.length
    displayDisclosure()
    const card=pane.closest('.mutts-chat')
    if(card)restore?.(card)
    pane.closest('.mutts-chat')?.querySelector('[data-flaw-events]')?.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
  }
  async function pickRecipients(){
    const parent=roll.triggerMessage && globalThis.game.messages.get(roll.triggerMessage)
    const event=parent && await reactionEvent(parent)
    const source=!roll.automatic && roll.roleOptions?.length===2 && event?.source
    // Keep existing links first, then prefer the trigger's exact token
    // when a GM adds a linked Actor back to the pending selection.
    const participants=new Set(event?[event.source,...event.recipients]:[])
    const priority=token=>preferSelected(token)?2:Number(participants.has(token))
    let role=roll.reactionRole??roll.roleOptions?.[0]
    const dialog=sheetDialog('Edit Targets',roll.name)
    dialog.dataset.sceneRecipients=''
    const list=el('div'),edits=new Map()
    // Preserve the paid declaration and its original range check. Only an
    // explicit Interpose swap or GM correction can change this checklist.
    const fixedTargets=declarationLocked(roll)
    const correction=el('input')
    correction.type='checkbox'
    if(fixedTargets && globalThis.game.user.isGM){
      const label=el('label')
      label.className='mutts-check'
      label.append(correction,el('span','GM Correction'))
      correction.onchange=()=>{role=roll.reactionRole??roll.roleOptions?.[0];edits.clear();rendered=undefined;populate()}
      dialog.append(label)
    }
    const hint=el('small')
    const recovery=el('div')
    if(fixedTargets)dialog.append(hint,recovery)
    const frozen=()=>declarationLocked(roll,globalThis.game.user.isGM,correction.checked)
    function valid(){
      const pending=visibleRows().filter(r=>!locked(r.doc.uuid))
      const selected=pending.filter(r=>edits.get(r.doc.uuid)??enrolled(r.doc.uuid))
      return !frozen()&&(!globalThis.game.combat?.started||selected.length>0)&&(!fixedTargets||
        selected.length===pending.filter(r=>enrolled(r.doc.uuid)).length+unavailableSelections().length)
    }
    list.className='mutts-recipient-list'
    const visibleRows=()=>rollRecipients(roll,undefined,undefined,undefined,priority)
    let rendered
    function populate(){
      refresh()
      const rows=visibleRows()
      const absent=unavailableSelections()
      hint.textContent=frozen()?'Targets locked at roll.':absent.length?
        'Replace '+absent.length+' unavailable target'+(absent.length===1?'':'s')+'. Resolved targets stay locked.':'Only unresolved targets can change.'
      const interrupted=interruptedZones(message,visibleSelections())
      const signature=JSON.stringify(interrupted)+absent.join()+JSON.stringify(rows.map(({doc,label})=>[doc.uuid,label,locked(doc.uuid),enrolled(doc.uuid)]))
      if(rendered===signature)return
      rendered=signature
      recovery.replaceChildren()
      const recoveryOnly=!!interrupted.length && !absent.length && !rows.some(r=>enrolled(r.doc.uuid)&&!locked(r.doc.uuid))
      list.hidden=apply.hidden=hint.hidden=recoveryOnly
      if(interrupted.length){
        recovery.append(el('small',frozen()?'Restore the missing Zone or enable GM Correction.':'Only pending selections on the missing Zone will fail.'))
        if(!frozen())for(const zone of interrupted){
          const prefix=interrupted.length>1?'Missing Zone '+zone.number+' · ':''
          recovery.append(button(prefix+'Fail Remaining Selections ('+zone.pending.length+')',async()=>{
            if(!correction.checked || edits.size)throw new Error('Finish target edits separately.')
            await finishInterruptedZone(message,zone,
              ()=>visibleSelections(resolutionRecipients(message.flags.mutts.rollCard,message,preferSelected)),requireResponses)
            notify()
            dialog.close()
          }))
        }
      }
      const focused=list.contains(document.activeElement)?document.activeElement.value:null
      list.replaceChildren()
      for(const {doc,label,token} of rows){
        const line=el('label'),box=el('input')
        line.className='mutts-check'
        box.type='checkbox';box.value=doc.uuid
        box.disabled=locked(doc.uuid)||frozen()
        box.checked=locked(doc.uuid) || (edits.get(doc.uuid)??enrolled(doc.uuid))
        box.onchange=()=>{if(!frozen())edits.set(doc.uuid,box.checked);apply.disabled=!valid();if(source&&token===source){rendered=undefined;populate()}}
        line.append(box,el('span',label))
        if(locked(doc.uuid))line.append(el('small','Resolved'))
        list.append(line)
        if(source&&source===token&&box.checked&&!box.disabled)
          list.append(roleControl(label,role,value=>{
            role=value
            edits.set(doc.uuid,true)
            rendered=undefined
            populate()
          },!!roll.interpose))
        if(doc.uuid===focused && !box.disabled)box.focus()
      }
      apply.disabled=!valid()
      if(!list.childElementCount)list.append(el('small','No visible recipients in this scene.'))
    }
    const apply=button('Confirm',async()=>{
      refresh()
      const rows=visibleRows().filter(r=>edits.has(r.doc.uuid) && !locked(r.doc.uuid))
      if(frozen()||rows.length!==edits.size||!valid())throw new Error('Review the pending targets.')
      const changes={}
      const absent=unavailableSelections()
      if(fixedTargets&&correction.checked&&globalThis.game.user.isGM)
        for(const id of absent)changes['flags.mutts.selectedRecipients.-='+id]=null
      const shared=message.isAuthor || globalThis.game.user.isGM
      const zones=new Set(roll.environmentTargets??[])
      const members=new Set(roll.combatMembers??[])
      for(const id of absent)zones.delete(id)
      for(const {doc,token,environment} of rows){
        if(!shared || !token)continue
        const id=await selectionId(message,token)
        selectionIds.set(token,id)
        const checked=edits.get(doc.uuid)
        if(checked&&environment)zones.add(id)
        else zones.delete(id)
        if(checked && !environment && globalThis.game.combat?.started && inEncounter(globalThis.game.combat,doc,globalThis.fromUuidSync(token)))
          members.add(id)
        // A delayed Skill can have preselected tokens outside the shared checklist.
        const keep=checked || roll.delay?.tokens?.includes(token)
        changes['flags.mutts.selectedRecipients.'+(keep?id:'-='+id)]=keep?checked:null
        if(checked)continue
        for(const [key,value] of Object.entries(message.getFlag('mutts','requestedTokens')??{})){
          if(token===value)changes['flags.mutts.requestedTokens.-='+key]=null
        }
      }
      if(shared && members.size)changes['flags.mutts.rollCard.combatMembers']=[...members]
      if(shared && (zones.size || roll.environmentTargets?.length))
        changes['flags.mutts.rollCard.environmentTargets']=[...zones]
      if(roll.triggerMessage && correction.checked && globalThis.game.user.isGM){
        const added=rows.filter(r=>edits.get(r.doc.uuid)&&r.token).map(r=>({target:r.token}))
        const removed=rows.filter(r=>!edits.get(r.doc.uuid)&&r.token).map(r=>selectionIds.get(r.token))
        Object.assign(changes,await correctionLinks(message,roll,[...absent,...removed],added,undefined,role))
      }
      if(!valid()||absent.join()!==unavailableSelections().join()||rows.some(r=>locked(r.doc.uuid)))
        throw new Error('Review the pending targets.')
      if(Object.keys(changes).length)await message.update(changes)
      for(const {doc,token} of rows){
        const id=doc.uuid,checked=edits.get(id)
        if(!token || !shared){
          if(checked){state.added.add(id);state.excluded.delete(id)}
          else{state.added.delete(id);state.excluded.add(id)}
        }
        if(!checked){
          for(const group of groups)state.drafts.delete(group.key+'/'+id)
        }
      }
      for(const other of document.querySelectorAll('[data-recipient-message]')){
        if(other.dataset.recipientMessage===message.id)other.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
      }
      dialog.close()
    })
    dialog.append(list)
    dialog.append(promptActions(dialog,apply))
    dialog.addEventListener('mutts-recipients-changed',populate)
    populate()
    showDialog(dialog)
  }
  pane.addEventListener('mutts-recipients-changed',refresh)
  pane.addEventListener('mutts-turn-refresh',refresh)
  refresh()
  return pane
}
