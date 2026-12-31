import {combatFor,scopedCombat} from './encounter.js'
// SRD · Targeting. Freeze eligible recipients when the declaration is paid.
import {roleControl} from './reaction-role.js'
import {targetOffer} from './reaction-preview.js'
import {recentEvents,reactionEvent,eventOffer,eligibleEvent} from './reaction-events.js'
import {eventTags,relevantEvent,triggerRole} from '@mutts/core/library/reactions'
import {targeting,redirectTargets} from '@mutts/core/library/targeting'
import {zoneOf,tokenSide} from './zone-position.js'
import {currentScope} from './play.js'
import {el,button,choose,sheetDialog,showDialog,promptActions} from './controls.js'
import {eventRows,reactionToken,reactionScene,rollRecipients,targetFacts,targetsSelf} from './scene-recipients.js'
import {selectionId} from './card-history.js'

// Interpose is a selection. Deferred cards keep the original trigger for
// targeting, but can redirect only recipients still pending at release.
export function interposePlan(event,guard,targets,keys,role,roller){
  if(!event || !guard || !keys?.includes('x:interpose') ||
      !keys.some(k=>k==='defend'||k==='oppose'))return
  if(event.recipients.includes(guard)&&!event.pending?.includes(guard))return
  const plan=redirectTargets(event.source,event.pending??[],targets.map(t=>t.target===roller?guard:t.target),guard,role)
  if(plan.from.length)return plan
}

export function rollTargets(roller,onChange,deployment,fn,initialTrigger){
  const area=el('section'),header=el('div'),summary=el('span')
  area.className='mutts-roll-targets';header.className='prompt-row'
  const chooseTargets=button('Choose Targets',pick)
  const caption=el('div')
  caption.append(el('strong','Targets'),summary)
  header.append(caption,chooseTargets);area.append(header)
  // Keep the native selection live until an explicit dialog choice overrides it.
  let manual=false, invalid=false
  const nativeTargets=()=>new Set(Array.from(globalThis.game.user?.targets??[],t=>t.document.uuid))
  let selected,profile,entry,rules,count=0
  const tracked=()=>!!(profile?.delay ? scopedCombat(profile) : combatFor(roller))
  const needsTrigger=()=>fn==='Reaction'&&tracked()&&(globalThis.game.settings.get('mutts','reactionMode')!=='Manual'||entry?.tags.some(t=>t.reference?.definitionId==='restriction.automatic'))
  const missing=()=>!area.hidden&&(invalid||tracked()&&!count||needsTrigger()&&!events?.has(trigger?.value))
  const locked=!!initialTrigger
  const triggerSummary=el('small')
  const triggerArea=el('div')
  triggerArea.hidden=true
  let trigger,events,allEvents,ready,suggested
  const interpose=el('input'),offer=el('label')
  interpose.type='checkbox'
  offer.append(interpose,el('span','Interpose'))
  offer.hidden=true
  offer.className='mutts-check'
  const preview=el('small')
  const roleArea=el('div')
  let chosenRole,role,roleOptions
  area.append(roleArea,offer,preview)
  function scoped(event){
    return !rules.automatic && event?.recipients.length>1 && (rules.adjustment || profile.eventTags?.some(k=>['defend','oppose','support'].includes(k)))
  }
  interpose.onchange=onChange
  function refreshTriggers(){
    if(!trigger || !allEvents || !entry)return
    const previous=trigger.value||initialTrigger||''
    suggested=undefined
    events=new Map([...allEvents].filter(([id,event])=>{
      const message=globalThis.game.messages.get(id)
      const candidate=message && eventOffer(message,event,roller,entry)
      if(id===previous)suggested=candidate
      return candidate
    }))
    trigger.length=1
    for(const [id,event] of events)trigger.add(new Option(event.label,id))
    if(previous&&!events.has(previous)){
      const stale=new Option('Unavailable',previous)
      stale.disabled=true
      trigger.add(stale)
    }
    trigger.value=previous
    initialTrigger=undefined
    triggerArea.hidden=!events.size&&!previous
    trigger.parentElement.hidden=locked
    triggerSummary.textContent=locked?events.get(previous)?.label??'Trigger unavailable':''
  }
  async function validateTrigger(declaration){
    const id=trigger?.value
    if(!id&&initialTrigger)throw new Error("Wait for the trigger review.")
    if(!id&&needsTrigger())throw new Error('Choose a trigger event.')
    if(!id)return
    const message=globalThis.game.messages.get(id)
    const event=await reactionEvent(message)
    if(!eligibleEvent(message,event,roller,entry,undefined,false) || JSON.stringify(event)!==JSON.stringify(events?.get(id)))
      throw new Error('Trigger unavailable or already used. Review the trigger event.')
    // A funding dialog can outlive a condition that made the Reaction legal.
    const available=rows()
    if(rules.triggerProblem)throw new Error(rules.triggerProblem)
    if(declaration){
      const ids=targetsSelf(profile)?available.map(r=>r.token??r.doc.uuid):declaration.targets.map(r=>r.target)
      if(rules.roleFor(ids,declaration.role)!==declaration.role)throw new Error('Review the Reaction role.')
      const issue=rules.problem(ids,tracked())
      if(issue)throw new Error(issue)
    }
    return event
  }
  if(fn==='Reaction'){
    trigger=choose(triggerArea,'Trigger',[['',tracked()?(needsTrigger()?'Choose Trigger':'Manual Trigger'):'At the Table']])
    trigger.disabled=Boolean(initialTrigger)
    ready=(tracked()?recentEvents():Promise.resolve(new Map())).then(list=>{
      allEvents=list
      refreshTriggers()
      if(trigger.value)onChange()
    })
    triggerArea.append(triggerSummary)
    trigger.onchange=()=>{chosenRole=undefined;interpose.checked=false;manual=false;onChange()}
  }
  function rows(all=false){
    const native=nativeTargets()
    const event=trigger?.value?events?.get(trigger.value):profile.trigger
    const pinTrigger=event && !entry?.tags.some(t=>t.reference?.definitionId==='unique.dynamic')
    const prefer=id=>pinTrigger
      ? event.source===id || event.recipients.includes(id) : native.has(id)
    const live=profile.delay ? globalThis.fromUuidSync(roller.uuid) : roller
    const token=reactionToken(live,event)
    const absent=profile.delay && !token && (!live || profile.delay.caster)
    const options=absent && targetsSelf(profile) ? [] : rollRecipients({...profile,roller:roller.uuid},undefined,undefined,undefined,
      targetsSelf(profile) && token ? id=>id===token.uuid : prefer)
    const source=absent
      ? {key:roller.uuid,zone:profile.delay.origin?.zone,side:profile.delay.origin?.side}
      : {key:token?.uuid??roller.uuid,zone:zoneOf(token),side:tokenSide(token),state:currentScope(live).state}
    const facts=options.map(r=>targetFacts(r,currentScope,deployment))
    // Self Only and other restricted pickers still need condition facts
    // for every participant, including nonselectable Environmental Zones.
    if(event && entry?.tags.some(t=>['restriction.if-recipient-x','restriction.if-source-x'].includes(t.reference?.definitionId))){
      for(const row of eventRows(reactionScene(),event)){
        if((row.token===event.source || event.recipients.includes(row.token)) && !facts.some(f=>f.key===row.token))
          facts.push({...targetFacts(row,currentScope),conditionOnly:true})
      }
    }
    if (suggested && event && tracked() && suggested.tags.some(t=>t.reference?.definitionId==='unique.ignore')) {
      const preview=targetOffer(suggested,source,facts,event,facts.map(r=>r.key))
      if (preview) suggested=preview.skill
    }
    const combat=tracked()
    rules=targeting(entry??{tags:[]},source,facts,!!deployment,event&&entry?relevantEvent(entry,event):event,combat,!combat)
    return options.map((r,i)=>({...r,reason:rules.reasons.get(facts[i].key)})).filter(r=>all||!r.reason)
  }
  function chosen(available){
    if(targetsSelf(profile))return [{target:roller.uuid,label:roller.name,isMover:true}]
    return available.filter(r=>selected.has(r.token)).map(r=>({target:r.token,label:r.label,isMover:r.doc.uuid===roller.uuid,...(r.environment&&{environment:true})}))
  }
  function render(value,deferred=false,timed=false,skill){
    entry=skill
    profile=value
    refreshTriggers()
    area.hidden=fn==='Expertise' || profile?.fn==='Expertise' || deferred || !(timed || ['Action','Reaction'].includes(profile?.fn))
    if(area.hidden)return deferred?'deferred':undefined
    const available=rows()
    if(!targetsSelf(profile)){
      const ids=manual?[...selected]:(trigger?.value||profile.trigger)?(available.length===1?[available[0].token]:[]):rules.manualTrigger?[]:[...nativeTargets()]
      invalid=!rules.automatic && (ids.some(id=>!available.some(r=>r.token===id)) || (invalid && !manual && !ids.length))
      selected=new Set(rules.expand(ids))
    }
    const targets=chosen(available)
    count=targets.length
    const event=events?.get(trigger?.value)??profile.trigger
    const guard=reactionToken(profile.delay?globalThis.fromUuidSync(roller.uuid):roller,event)?.uuid
    const ids=targets.map(t=>t.target===roller.uuid?guard:t.target)
    const options=event?rules.roles(event.source):[]
    roleOptions=scoped(event)&&event.recipients.includes(event.source)&&options.length?options:undefined
    role=rules.roleFor(ids,options.includes(chosenRole)?chosenRole:undefined)
    roleArea.hidden=!(role && roleOptions?.length===2)
    if(!roleArea.hidden){
      roleArea.replaceChildren()
      const label=available.find(r=>r.token===event.source)?.label??roller.name
      roleArea.append(roleControl(label,role,value=>{chosenRole=value;onChange()},interpose.checked,false,ids.length>1,ids.length>1))
    }
    const swap=interposePlan(event,guard,targets,profile.delay?profile.eventTags:entry&&eventTags(entry),role,roller.uuid)
    offer.hidden=!swap
    interpose.disabled=interpose.hidden=rules.automatic
    interpose.checked=!!swap && (rules.automatic || interpose.checked)
    preview.hidden=!interpose.checked
    if(interpose.checked)preview.textContent=(swap.all?'All Pending Targets · ':'')+swap.from.map(id=>globalThis.fromUuidSync(id)?.name??'Target').join(', ')+' → '+roller.name
    const self=targetsSelf(profile)
    chooseTargets.hidden=self||rules.automatic
    summary.textContent=tracked()&&!available.length?'No eligible targets.':self?roller.name+' · Self':rules.automatic?
      'Automatic · '+(targets.map(r=>r.label).join(', ')||'No eligible targets'):invalid?'Review ineligible targets':targets.length===1?targets[0].label:targets.length?targets.length+' Selected':tracked()?'Choose a target':'At the Table'
    if(targets.length)return targets.some(row=>!row.isMover)?'other-target':'ordinary'
  }
  function pick(){
    if(!selected||targetsSelf(profile))return
    const dialog=sheetDialog('Choose Targets',roller.name)
    dialog.dataset.sceneRecipients=''
    const parent=area.closest('dialog')
    const close=()=>dialog.close()
    parent?.addEventListener('close',close,{once:true})
    dialog.addEventListener('close',()=>parent?.removeEventListener('close',close),{once:true})
    const list=el('div'),draft=new Set(rows().filter(r=>selected.has(r.token)).map(r=>r.token))
    list.className='mutts-recipient-list'
    const show=el('input'),hintRow=el('label')
    show.type='checkbox';show.checked=invalid;show.onchange=populate;hintRow.append(show,el('span','Show Ineligible'))
    hintRow.className='mutts-check'
    const total=el('strong'),heading=el('div')
    heading.className='prompt-row'
    heading.append(total,hintRow)
    dialog.append(heading)
    const event=trigger?.value?events.get(trigger.value):profile.trigger
    let draftRole=chosenRole
    if(event && rules.roles(event.source).includes('Initiator') && !rules.reasons.get(event.source) && rules.reasons.has(event.source) &&
      (entry?.tags.some(t=>t.category==='Opposition')||profile.eventTags?.some(k=>['defend','oppose'].includes(k))))
      dialog.append(el('small','Oppose the initiator to protect all unresolved targets.'))
    function populate(){
      list.replaceChildren()
      const all=rows(true)
      table.hidden=tracked()||rules.automatic
      const eligible=new Set(all.filter(r=>!r.reason).map(r=>r.token))
      for(const token of draft)if(!eligible.has(token))draft.delete(token)
      for(const token of rules.expand([...draft]))draft.add(token)
      hintRow.hidden=!all.some(r=>r.reason)
      save.disabled=!draft.size||!!rules.problem([...draft])
      total.textContent=rules.area && tracked()
        ? draft.size+' Selected · Up to '+rules.limit+' Combat Zone'+(rules.limit===1?'':'s')
        : draft.size+(!rules.area && rules.limit<Infinity?' of '+rules.limit:'')+' Selected'
      for(const {token,label,reason} of all.filter(r=>!r.reason||show.checked)){
        for(const {zone,targets:next} of rules.choices([...draft],token)){
          const line=el('label'),box=el('input');box.type='checkbox';box.checked=draft.has(token)
          box.disabled=!!reason||rules.automatic||!box.checked&&!!rules.problem(next)
          line.className='mutts-check'
          box.onchange=()=>{
            draft.clear();for(const id of next)draft.add(id)
            populate()
          }
          line.append(box,el('span',zone?label+' · Zone '+zone:label))
          const role=event&&triggerRole(event,token)
          const showRoles=box.checked && token===event?.source && scoped(event) && rules.roles(token).length===2
          if(role&&!showRoles)line.append(el('small',rules.roles(token).join(' · ')||role))
          if(reason)line.append(el('small',reason))
          list.append(line)
          if(showRoles)
            list.append(roleControl(label,draftRole??'Initiator',value=>{draftRole=value;populate()},false,false,draft.size>1))
        }
      }
      if(!list.childElementCount)list.append(el('small',all.length?'No eligible targets.':'No visible tokens in this scene.'))
    }
    const save=button('Confirm',()=>{
      const visible=new Set(rows().map(r=>r.token))
      if([...draft].some(id=>!visible.has(id))){
        for(const id of draft)if(!visible.has(id))draft.delete(id)
        populate();throw new Error('A target is no longer visible. Review the selection.')
      }
      const issue=rules.problem([...draft],true);if(issue)throw new Error(issue)
      manual=true;chosenRole=draftRole;interpose.checked=false;selected=draft;onChange();dialog.close()
    })
    const hint=profile.tags?.filter(t=>/^(?:Multitarget |Explosive |\d+ Targets?$|Automatic$)/.test(t)).join(' · ')
    if(hint)dialog.append(el('small',hint))
    dialog.append(list,promptActions(dialog,save))
    const table=button('At the Table',()=>{if(!tracked()){manual=true;selected=new Set();onChange();dialog.close()}})
    save.before(table)
    dialog.addEventListener('mutts-recipients-changed',populate)
    populate();showDialog(dialog)
  }
  function read(value,deferred,timed,skill){
    const context=render(value,deferred,timed,skill)
    if(area.hidden)return
    const available=rows()
    if(!targetsSelf(profile)&&[...selected].some(id=>!available.some(r=>r.token===id)))throw new Error('A target is no longer visible or eligible. Review the selection.')
    if(!targetsSelf(profile) && invalid)throw new Error('Ineligible target. Use Choose Targets to correct it.')
    const targets=chosen(available)
    if(targetsSelf(profile)&&!available.length)throw new Error('Self is ineligible.')
    if(trigger?.value&&!targets.length)throw new Error('Choose a trigger participant.')
    // Eligibility uses scene keys. Self receipts intentionally keep the portable
    // Actor or Independent document identity for resolution off the canvas.
    const issue=rules.problem(targetsSelf(profile)
      ? available.map(r=>r.token??r.doc.uuid) : targets.map(t=>t.target),tracked())
    if(issue)throw new Error(issue)
    return {targets,context,role,roleOptions,interpose:!offer.hidden&&interpose.checked}
  }
  function targets(){
    if(area.hidden || !profile?.effects?.some(e=>e.action==='remove'))return []
    const available=rows()
    return chosen(available).map(t=>{
      const r=targetsSelf(profile)?{doc:roller}:available.find(r=>r.token===t.target)
      return {...t,doc:r?.observed??r?.doc}
    })
  }
  return {missing,ready,suggested:()=>suggested,noneEligible:()=>tracked()&&!rows().length,area,render,read,targets,triggerArea,validateTrigger,triggerId:()=>trigger?.value}
}

// The public message contains only message-specific IDs. Resolve names for the
// current viewer when opening roll details, including after recipients are edited.
export async function declaredLabels(message,roll){
    if(!roll.declaredTargets?.length)return []
    const visible=rollRecipients(roll).flatMap(r=>targetsSelf(roll)?[[roll.roller,r.label]]:
      [[r.token,r.label],...(r.aliasTokens??[]).map(id=>[id,globalThis.fromUuidSync(id)?.name])])
    const entries=await Promise.all(visible.filter(([id,label])=>id && label).map(async ([id,label])=>[await selectionId(message,id),label]))
    const labels=new Map(entries)
    return roll.declaredTargets.map(id=>labels.get(id)??'Unavailable')
}

export function displayDeclaredTargets(message,roll,card){
  if(!roll.declaredTargets?.length)return
  const line=card.querySelector('[data-targets-at-roll]'),fold=line.closest('details')
  const names=line.querySelector('b')
  let revision=0
  async function refresh(){
    const current=++revision
    names.textContent=roll.declaredTargets.length
    if(!fold.open)return
    const selected=await declaredLabels(message,roll)
    if(current!==revision)return
    names.textContent=selected.join(', ')
  }
  line.dataset.sceneRecipients=''
  fold.addEventListener('toggle',refresh)
  line.addEventListener('mutts-recipients-changed',refresh)
}
