// SRD · Targeting. Freeze eligible recipients when the declaration is paid.
import {targeting} from '@mutts/core/library/targeting'
import {zoneOf,tokenSide,tokenFor,removed} from './zone-position.js'
import {currentScope} from './play.js'
import {el,button,sheetDialog,showDialog,promptActions} from './controls.js'
import {rollRecipients,targetsSelf} from './scene-recipients.js'
import {selectionId} from './card-history.js'

export function rollTargets(roller,onChange,deployment){
  const area=el('section'),header=el('div'),summary=el('span')
  area.className='mutts-roll-targets';header.className='prompt-row'
  const chooseTargets=button('Choose Targets',pick)
  const caption=el('div')
  caption.append(el('strong','Targets'),summary)
  header.append(caption,chooseTargets);area.append(header)
  const native=new Set(Array.from(globalThis.game.user?.targets??[],t=>t.document.uuid))
  let selected,profile,entry,rules
  function rows(all=false){
    const options=rollRecipients({...profile,roller:roller.uuid},undefined,undefined,undefined,id=>native.has(id))
    const token=tokenFor(roller)
    const source={key:token?.uuid??roller.uuid,zone:zoneOf(token),side:tokenSide(token),state:currentScope(roller).state}
    const facts=options.map(r=>{
      const t=r.token&&globalThis.fromUuidSync(r.token)
      const doc=r.observed??r.doc
      return {key:r.token??doc.uuid,zone:zoneOf(t),side:tokenSide(t),removed:removed(doc)||!!deployment&&r.environment,
        state:doc?.isOwner||r.observed?currentScope(doc).state:undefined}
    })
    rules=targeting(entry??{tags:[]},source,facts,!!deployment,profile.trigger)
    return options.map((r,i)=>({...r,reason:rules.reasons.get(facts[i].key)})).filter(r=>all||!r.reason)
  }
  function chosen(available){
    if(targetsSelf(profile))return [{target:roller.uuid,label:roller.name,isMover:true}]
    return available.filter(r=>selected.has(r.token)).map(r=>({target:r.token,label:r.label,isMover:r.doc.uuid===roller.uuid}))
  }
  function render(value,deferred=false,timed=false,skill){
    entry=skill
    profile=value
    area.hidden=deferred || !(timed || ['Action','Reaction'].includes(profile?.fn))
    if(area.hidden)return deferred?'deferred':undefined
    const available=rows()
    if(!targetsSelf(profile)){
      const ids=selected?[...selected]:available.filter(r=>native.has(r.token)).map(r=>r.token)
      selected=new Set(rules.expand(ids))
    }
    const targets=chosen(available)
    const self=targetsSelf(profile)
    chooseTargets.hidden=self
    summary.textContent=self?roller.name+' · Self':targets.length===1?targets[0].label:targets.length?targets.length+' Selected':'Declared at Table'
    if(targets.length)return targets.some(row=>!row.isMover)?'other-target':'ordinary'
  }
  function pick(){
    if(!selected||targetsSelf(profile))return
    const dialog=sheetDialog('Choose Targets',roller.name)
    dialog.dataset.sceneRecipients=''
    const list=el('div'),draft=new Set(rows().filter(r=>selected.has(r.token)).map(r=>r.token))
    list.className='mutts-recipient-list'
    const show=el('input'),hintRow=el('label')
    show.type='checkbox';show.onchange=populate;hintRow.append(show,el('span','Show Ineligible'))
    dialog.append(hintRow)
    function populate(){
      list.replaceChildren()
      for(const {token,label,reason} of rows(show.checked)){
        const line=el('label'),box=el('input');box.type='checkbox';box.checked=draft.has(token)
        box.disabled=!!reason||rules.automatic||!box.checked&&!!rules.problem(rules.toggle([...draft],token))
        if(reason)line.append(el('small',reason))
        box.onchange=()=>{
          const next=rules.toggle([...draft],token)
          draft.clear();for(const id of next)draft.add(id)
          populate()
        }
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
      const issue=rules.problem([...draft]);if(issue)throw new Error(issue)
      selected=draft;onChange();dialog.close()
    })
    const hint=profile.tags?.filter(t=>/^(?:Multitarget |Explosive |\d+ Targets?$|Automatic$)/.test(t)).join(' · ')
    dialog.append(el('p',hint||'One target by default. Leave unchecked for a target declared at the table.'),list,promptActions(dialog,save))
    dialog.addEventListener('mutts-recipients-changed',populate)
    populate();showDialog(dialog)
  }
  function read(value,deferred,timed,skill){
    const context=render(value,deferred,timed,skill)
    if(area.hidden)return
    const available=rows()
    if(!targetsSelf(profile) && [...selected].some(id=>!available.some(r=>r.token===id)))throw new Error('A target is no longer visible. Choose Targets to review the selection.')
    const targets=chosen(available)
    if(targetsSelf(profile)&&!available.length)throw new Error('Self is ineligible.')
    const issue=rules.problem(targets.map(t=>t.target))
    if(issue)throw new Error(issue)
    return {targets,context}
  }
  function targets(){
    if(area.hidden || !profile?.effects?.some(e=>e.action==='remove'))return []
    const available=rows()
    return chosen(available).map(t=>{
      const r=targetsSelf(profile)?{doc:roller}:available.find(r=>r.token===t.target)
      return {...t,doc:r?.observed??r?.doc}
    })
  }
  return {area,render,read,targets}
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
