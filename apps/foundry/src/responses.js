// SRD · Reaction Skills. Use the visible scene and the same inspected Skill
// and payment dialog as the sheet. Never enumerate a non-owned sheet.
import {relevantEvent} from '@mutts/core/library/reactions'
import { targeting } from '@mutts/core/library/targeting'
import { isSharedSkill } from '@mutts/core/library/shared-skills'
import { sceneRecipients } from './scene-recipients.js'
import { eligibleEvent, reactionEvent, eventScope, recentEvents } from './reaction-events.js'
import { readItem } from './exchange.ts'
import { hasRule } from './declarations.js'
import {actionPointTerms,canFund} from './payment.js'
import {selectionId} from './card-history.js'
import {rollExpired} from './roll-status.js'
import {icon} from './icons.js'
import { currentScope,checkCosts } from './play.js'
import { entryCard } from './sheet-model.js'
import { rollDialog } from './roll.js'
import { availability } from './skill-controls.js'
import { tokenFor, tokenSide, zoneOf } from './zone-position.js'
import { button, el, sheetDialog, showDialog } from './controls.js'

const waiting=new WeakMap()
export const waitingResponse=message=>Boolean(waiting.get(message))
const mode=()=>globalThis.game.settings.get('mutts','reactionMode')


function options(message,event,scene){
  const facts=scene.map(({token,doc})=>{
    const t=globalThis.fromUuidSync(token)
    return {key:token,zone:zoneOf(t),side:tokenSide(t),state:doc.isOwner?currentScope(doc).state:undefined}
  })
  const result=[]
  for(const {doc,token,label} of scene){
    if(!doc.isOwner)continue
    const actor=doc.actor??doc
    const {record,state}=currentScope(doc)
    if(state.recoveryLocked)continue
    const items=Array.from(actor.items??[]).filter(i=>i.type==='skill'&&i.system.portable)
    const entries=items.map(i=>readItem(i).entry)
    const children=doc.actor?readItem(doc).entry.entity?.skills??[]:[]
    const skills=doc.actor?[...children,...entries.filter(s=>isSharedSkill(s))]:entries.filter(s=>!hasRule(s,'unique.shared-only'))
    for(const entry of skills){
      if(entry.function!=='Reaction'||!eligibleEvent(message,event,doc,entry))continue
      if(state.defeated&&!(hasRule(entry,'restriction.automatic')&&hasRule(entry,'unique.innate')))continue
      const rules=targeting(entry,facts.find(r=>r.key===token),facts,false,relevantEvent(entry,event))
      const targets=scene.filter(r=>!rules.reasons.get(r.token))
      if(!targets.length)continue
      const card=entryCard(entry,entry.id,{sheet:record.sheet,state,editable:true})
      const status=availability(doc,entry,state)
      const automatic=hasRule(entry,'restriction.automatic')
      let unavailable=card.spent||status.expended||automatic&&status.blockers.length>0
      let cost=''
      try {
        const {profile}=card.inspect('ordinary')
        const payment=actionPointTerms(profile)
        if(payment){
          payment.counter=profile.costs?.find(c=>c.freeUse)?.counter
          cost=payment.innate?'Innate':(payment.amount??'?')+' AP'
          if(globalThis.game.combat?.started&&!canFund(doc,{...profile,payment}))unavailable=true
        }
        checkCosts(doc,profile.costs?.filter(c=>!c.freeUse&&c.kind!=='ap'&&
          (automatic||c.counterLabel!=='Charges')),entry.id)
      }catch(e){
        unavailable=true
        cost=e.message
      }
      const inspect=(...args)=>{
        const latest=doc.actor&&children.includes(entry)?readItem(doc).entry.entity?.skills:
          Array.from(actor.items).filter(i=>i.type==='skill'&&i.system.portable).map(i=>readItem(i).entry)
        const skill=latest.find(s=>s.id===entry.id)
        if(!skill||!doc.isOwner)throw new Error('Reaction unavailable.')
        const live=currentScope(doc)
        return entryCard(skill,entry.id,{sheet:live.record.sheet,state:live.state,editable:true}).inspect(...args)
      }
      result.push({actor,doc,label,entry,automatic,unavailable,cost,card,targets,inspect,
        markOwner:children.includes(entry)?doc:actor})
    }
  }
  return result.sort((a,b)=>Number(b.automatic)-Number(a.automatic))
}

function choose(message,event,rows){
  const dialog=sheetDialog('Reactions',event.label)
  for(const r of rows){
    const line=el('div'),info=el('div')
    info.className='mutts-response-summary'
    line.className='prompt-row'
    info.append(el('strong',r.label+' · '+r.entry.name),el('small',
      (r.automatic?'Automatic · ':'')+'Skill Total '+r.card.value+' · '+r.cost+' · '+r.targets.map(t=>t.label).join(', ')))
    const use=button(r.unavailable?'Unavailable':'Roll',()=>{
      if(!eligibleEvent(message,event,r.doc,r.entry))throw new Error('Review this trigger again.')
      dialog.close()
      rollDialog(r.actor,r.entry.name,r.inspect,false,r.markOwner,undefined,r.doc,undefined,undefined,message.id)
    })
    if(!r.unavailable){
      use.title='Roll · '+r.entry.name
      use.setAttribute('aria-label',use.title)
      use.classList.add('mutts-response-roll')
      use.innerHTML=icon('die')
    }
    use.disabled=Boolean(r.unavailable)
    line.append(info,use)
    dialog.append(line)
  }
  showDialog(dialog)
}

export function reactionControls(message){
  const host=el('section')
  host.className='mutts-response'
  host.dataset.reactionMessage=message.id
  let revision=0
  async function update(){
    const current=++revision
    const scope=(message.flags.mutts.rollCard??message.flags.mutts.movement)?.eventScope
    if(scope&&scope!==eventScope()){
      host.replaceChildren()
      waiting.delete(message)
      return
    }
    const scene=sceneRecipients()
    const event=mode()!=='Manual'&&await reactionEvent(message,scene)
    if(current!==revision)return
    const stage=event?.outcomes?'After Resolution':'Before Resolution'
    const key=message.id+'/'+stage
    const rows=event?options(message,event,scene):[]
    const mandatory=rows.some(r=>r.automatic&&!r.unavailable)
    const hold=mandatory||mode()==='Guided'&&rows.some(r=>!r.unavailable)
    if(waitingResponse(message)!==hold){
      waiting.set(message,hold)
      refreshParent(message.id)
    }
    host.replaceChildren()
    if(!rows.length)return
    const line=el('div')
    line.className='prompt-row'
    line.append(button((mandatory?'Automatic Reaction':'React')+' · '+rows.length,()=>choose(message,event,rows)))
    // A GM may control several combatants. Passing for one must not
    // silently pass for every other responder on the same client.
    const actors=new Set(rows.map(r=>r.actor))
    for(const actor of actors){
      if(rows.some(r=>r.actor===actor&&r.automatic&&!r.unavailable))continue
      line.append(button(actors.size===1?'Pass':'Pass · '+actor.name,async()=>{
        const prev=actor.getFlag('mutts','reactionPasses')??[]
        await actor.setFlag('mutts','reactionPasses',[...prev.slice(-99),key])
        await update()
      }))
    }
    host.append(el('small',stage),line)
  }
  host.addEventListener('mutts-reaction-refresh',update)
  void update()
  return host
}

function refreshParent(id){
  for(const node of document.querySelectorAll('[data-stamina-award],[data-effect-review]'))
    node.dispatchEvent(new globalThis.Event('mutts-turn-refresh'))
  for(const node of document.querySelectorAll('[data-recipient-message]')){
    if(node.dataset.recipientMessage===id)node.dispatchEvent(new globalThis.Event('mutts-turn-refresh'))
  }
}

// Sheet and tracker shortcuts use the same trigger eligibility and roll
// dialog as chat. Resolve events on demand, including cards scrolled away.
export function responseShortcut(roller){
  return button('Reactions',async()=>{
    const scene=sceneRecipients()
    const events=await recentEvents()
    const dialog=sheetDialog('Reactions',roller?.name??'Combat')
    let count=0
    for(const [id,event] of events){
      const message=globalThis.game.messages.get(id)
      if(!message)continue
      const rows=options(message,event,scene).filter(r=>!roller||r.doc.uuid===roller.uuid)
      if(!rows.length)continue
      count++
      dialog.append(button(event.label+' · '+rows.length,()=>{
        dialog.close()
        choose(message,event,rows)
      }))
    }
    if(!count)dialog.append(el('p','No eligible Reactions.'))
    showDialog(dialog)
  })
}

export function registerResponses(){
  const {Hooks}=globalThis
  Hooks.once('init',()=>globalThis.game.settings.register('mutts','reactionMode',{
    name:'Reactions',scope:'world',config:true,type:String,default:'Assisted',
    choices:{Assisted:'Assisted',Guided:'Guided',Manual:'At the Table'},onChange:()=>refresh(),
  }))
  Hooks.on('renderCombatTracker',(_app,root)=>{
    const combat=globalThis.game.combat
    const header=root?.querySelector?.('.combat-tracker-header, .combat-tracker .encounter-controls')
    if(!header||!combat?.started||combat.round===1||mode()==='Manual'||header.querySelector('.mutts-reactions'))return
    const entry=responseShortcut()
    entry.classList.add('mutts-reactions')
    header.append(entry)
  })
  function refresh(){
    for(const node of document.querySelectorAll('[data-reaction-message]'))
      node.dispatchEvent(new globalThis.Event('mutts-reaction-refresh'))
  }
  for(const hook of ['createChatMessage','updateChatMessage','deleteChatMessage'])Hooks.on(hook,m=>{
    const roll=m.flags?.mutts?.rollCard
    if(!roll?.triggerMessage)return
    if(roll.interpose&&!roll.delay&&hook==='createChatMessage')void applyInterpose(m,roll)
    refreshParent(roll.triggerMessage)
    refresh()
  })
  for(const hook of ['updateUser','updateCombat','updateToken','updateActor','updateItem'])Hooks.on(hook,refresh)
}

// Non-Skill occurrences have no D100. Only a real step or a turn effect can
// use this path. Changes to a zone's projected Banes/Boons never call it.
export async function offerOccurrence(token,details,label){
  if(!token||mode()==='Manual')return
  const movement={...details,token:token.uuid,pending:true,eventScope:eventScope()}
  const probe={visible:true,isContentVisible:true,id:globalThis.foundry.utils.randomID(),flags:{mutts:{movement}}}
  const scene=sceneRecipients()
  const event=await reactionEvent(probe,scene)
  if(!event||!options(probe,event,scene).length)return
  const data=globalThis.ChatMessage.applyMode({
    speaker:globalThis.ChatMessage.getSpeaker({token}),
    content:el('p',label).outerHTML,flags:probe.flags,
  },token.hidden?'gm':undefined)
  return globalThis.ChatMessage.create(data)
}

async function applyInterpose(child,roll){
  const {game}=globalThis
  const parent=game.messages.get(roll.triggerMessage)
  if(!parent?.isContentVisible||!child.isContentVisible||!(game.users.activeGM?game.user.isActiveGM:parent.isAuthor))return
  const roller=globalThis.fromUuidSync(roll.roller)
  const token=tokenFor(roller)
  if(!token||!child.author||!(roller.actor??roller).testUserPermission(child.author,'OWNER')||
    !roll.eventTags?.includes('x:interpose')||!roll.eventTags.some(k=>k==='defend'||k==='oppose')||
    rollExpired(roll)||rollExpired(parent.flags.mutts.rollCard)||
    roll.interpose!==await selectionId(parent,token.uuid))return
  const flags=parent.flags.mutts
  if(!flags.rollCard||!flags.selectedRecipients)return
  const changed={}
  const targets=Object.values(roll.linkTargets??{})
  for(const [id,selected] of Object.entries(flags.selectedRecipients)){
    if(!selected||!targets.includes('all')&&!targets.includes(id))continue
    if(Object.values(flags.history??{}).some(h=>h.selectionIds?.includes(id)))continue
    changed[id]=false
  }
  if(Object.keys(changed).length){
    changed[roll.interpose]=true
    await parent.update({'flags.mutts.selectedRecipients':changed})
  }
}
