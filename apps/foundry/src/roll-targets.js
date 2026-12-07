// SRD · Targeting. The table declares eligibility and Combat Zones. Read the
// user's native targets once so later canvas changes cannot rewrite the roll.
import {el,button,choose,sheetDialog,showDialog,promptActions} from './controls.js'
import {rollRecipients,targetsSelf} from './scene-recipients.js'
import {selectionId} from './card-history.js'
import {zone,zones} from './movement.js'

export function rollTargets(roller,onChange){
  const area=el('section'),header=el('div'),summary=el('span'),fields=el('div')
  area.className='mutts-roll-targets';header.className='prompt-row'
  const chooseTargets=button('Choose Targets',pick)
  const caption=el('div')
  caption.append(el('strong','Targets'),summary)
  header.append(caption,chooseTargets);area.append(header)
  const origin=choose(area,'Your Zone at Use',[['','Choose Zone'],...zones])
  area.append(fields)
  const native=new Set(Array.from(globalThis.game.user?.targets??[],t=>t.document.uuid))
  const destinations=new Map()
  let selected,profile,signature,otherTarget=false
  function rows(){return rollRecipients({...profile,roller:roller.uuid},undefined,undefined,undefined,id=>native.has(id))}
  function chosen(available){
    if(targetsSelf(profile))return [{target:roller.uuid,label:roller.name,isMover:true}]
    return available.filter(r=>selected.has(r.token)).map(r=>({target:r.token,label:r.label,isMover:r.doc.uuid===roller.uuid}))
  }
  function movesTo(){return profile?.effects?.some(e=>e.action==='moveTo')}
  function render(value,deferred=false,timed=false){
    profile=value
    const moving=movesTo()
    origin.parentElement.hidden=!moving
    header.hidden=Boolean(deferred)
    fields.hidden=Boolean(deferred)
    area.hidden=!(moving || !deferred && (timed || ['Action','Reaction'].includes(profile?.fn)))
    if(area.hidden || deferred){otherTarget=false;return}
    const available=rows()
    if(!targetsSelf(profile))selected??=new Set(available.filter(r=>native.has(r.token)).map(r=>r.token))
    const targets=chosen(available)
    const self=targetsSelf(profile)
    otherTarget=!self && available.some(r=>selected.has(r.token) && r.doc.uuid!==roller.uuid)
    chooseTargets.hidden=self
    summary.textContent=self?roller.name+' · Self':targets.length===1?targets[0].label:targets.length?targets.length+' Selected':'Declared at Table'
    const places=moving?(targets.length?targets.filter(r=>!r.isMover):[{target:'table',label:'Table Target'}]):[]
    const next=JSON.stringify(places)
    if(next===signature)return
    signature=next;fields.replaceChildren()
    for(const {target,label} of places){
      const input=choose(fields,label+' · Zone at Use',[['','Choose Zone'],...zones])
      input.value=destinations.get(target)??''
      input.onchange=()=>destinations.set(target,input.value)
    }
  }
  function pick(){
    const dialog=sheetDialog('Choose Targets',roller.name)
    dialog.dataset.sceneRecipients=''
    const list=el('div'),draft=new Set(rows().filter(r=>selected.has(r.token)).map(r=>r.token))
    list.className='mutts-recipient-list'
    function populate(){
      list.replaceChildren()
      for(const {token,label} of rows()){
        const line=el('label'),box=el('input');box.type='checkbox';box.checked=draft.has(token)
        box.onchange=()=>{if(box.checked)draft.add(token);else draft.delete(token)}
        line.append(box,el('span',label));list.append(line)
      }
      if(!list.childElementCount)list.append(el('small','No visible tokens in this scene.'))
    }
    const save=button('Apply Selection',()=>{
      const visible=new Set(rows().map(r=>r.token))
      if([...draft].some(id=>!visible.has(id))){
        for(const id of draft)if(!visible.has(id))draft.delete(id)
        populate();throw new Error('A target is no longer visible. Review the selection.')
      }
      selected=draft;onChange();dialog.close()
    })
    const hint=profile.tags?.filter(t=>/^(?:Multitarget |Explosive |\d+ Targets?$|Automatic$)/.test(t)).join(' · ')
    dialog.append(el('p',hint||'One target by default. Leave unchecked for a target declared at the table.'),list,promptActions(dialog,save))
    dialog.addEventListener('mutts-recipients-changed',populate)
    populate();showDialog(dialog)
  }
  function read(value,deferred,timed){
    render(value,deferred,timed)
    if(area.hidden)return
    const originZone=movesTo()?zone(origin.value):undefined
    if(movesTo() && !originZone)throw new Error('Choose your Combat Zone at use before rolling.')
    if(deferred)return {originZone,targets:[]}
    const available=rows()
    if(!targetsSelf(profile) && [...selected].some(id=>!available.some(r=>r.token===id)))throw new Error('A target is no longer visible. Choose Targets to review the selection.')
    const targets=chosen(available)
    if(!originZone)return {targets}
    const declared=targets.map(r=>({...r,zone:r.isMover?originZone:zone(destinations.get(r.target))}))
    const tableZone=targets.length?undefined:zone(destinations.get('table'))
    if(declared.some(r=>!r.zone) || !targets.length && !tableZone)throw new Error('Choose each target’s Combat Zone at use before rolling.')
    return {targets:declared,originZone,tableZone}
  }
  return {area,render,read,targetsOthers:()=>otherTarget}
}

// The public message contains only message-specific IDs. Resolve names for the
// current viewer when opening roll details, including after recipients are edited.
export function displayDeclaredTargets(message,roll,card){
  if(!roll.declaredTargets?.length)return
  const line=card.querySelector('[data-targets-at-roll]'),fold=line.closest('details')
  const names=line.querySelector('b')
  let revision=0
  async function refresh(){
    const current=++revision
    names.textContent=roll.declaredTargets.length
    if(!fold.open)return
    const visible=rollRecipients(roll).flatMap(r=>targetsSelf(roll)?[[roll.roller,r.label]]:
      [[r.token,r.label],...(r.aliasTokens??[]).map(id=>[id,globalThis.fromUuidSync(id)?.name])])
    const entries=await Promise.all(visible.filter(([id,label])=>id && label).map(async ([id,label])=>[await selectionId(message,id),label]))
    if(current!==revision)return
    const labels=new Map(entries)
    names.textContent=roll.declaredTargets.map(id=>labels.get(id)??'Unavailable').join(', ')
  }
  line.dataset.sceneRecipients=''
  fold.addEventListener('toggle',refresh)
  line.addEventListener('mutts-recipients-changed',refresh)
}
