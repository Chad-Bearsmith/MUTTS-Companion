import {registerCardContent} from './card-content.js'
import {hasPendingUses} from './skill-controls.js'
import {combatFor,currentEncounter,needsDeployment,memberFor} from './encounter.js'
import { history, registerCompel } from './compel.js'
import {inEncounter} from './combat-recipients.js'
import {removed,tokenMoves} from './zone-position.js'
import {activeEntities,prepareTurnRefresh,dueNow} from './turn-boundary.js'
import { activationPrompt,placementOf } from './activation.js'
import {addResolutionButton,openCardPrompt} from './card-prompt.js'
import {postPrompt,promptData} from './prompt-message.js'
import {cardRow,receiptLine} from './card-row.js'
import {pendingRoll,pendingChildren} from './reaction-events.js'
import {formerSlot,advanceFormer,compareFormer} from './former-turn.js'
import {dueOnTurn, participates, navigateSurprise, phaseAt, turnIdentity} from './combat-phases.js'
// Combat Rules → Deployment, Surprise, Turns and Action Point Threshold.
import { button, el, sheetDialog, showDialog } from './controls.js'
import { cleanupDialog,documentUpdate,prepareCleanup } from './cleanup.js'
import {rollExpired} from './roll-status.js'
import { applyResource, currentScope, staminaAward, storedState } from './play.js'
import { rollDialog } from './roll.js'
import { universalRoll } from './sheet-model.js'
import { entities, locked, taskControl, turnTasks,prepareEffectTask,priorityGroups } from './effect-actions.js'
import { groupsOf } from './effect-panel.js'
import { ruleOf, effectIdentity } from './effect-rules.js'
import { skillBase } from '@mutts/core/library/skill-totals'
import { skillCost } from '@mutts/core/library/build-cost'
import { readItem, reference as library } from './exchange.ts'
import { adjusted } from './play.js'
import { rollProfile } from './chat-card.js'
import { commitReceipt, stableId } from './card-receipt.js'

export function assignee(actor){
  const {game}=globalThis
  const players=game.users.filter(u=>u.active&&!u.isGM&&actor.testUserPermission(u,'OWNER')).sort((a,b)=>a.id.localeCompare(b.id))
  return (actor.type==='enemy'?null:players.find(u=>u.character?.id===actor.id)??players[0])??game.users.activeGM
}
function participantDocument(combatant) {
  const link = combatant.token?.getFlag('mutts', 'independentItem')
  return link ? globalThis.fromUuidSync(link) : combatant.actor
}

// Record the actual cleanup owner while the token and embedded Item are still available.
export async function rememberDefeatedParticipants(combat, members) {
  if (!combat?.started) return
  const changes = {}
  for (const member of members) {
    const doc = participantDocument(member)
    if (!doc) continue
    if (!member.isDefeated) {
      const stored = doc.system?.portable && JSON.parse(doc.system.portable)
      if (!(stored?.play?.root?.defeated || stored?.session?.state?.defeated)) continue
    }
    changes['flags.mutts.defeatedParticipants.' + member.id] = (doc.actor ?? doc).uuid
  }
  if (Object.keys(changes).length) await combat.update(changes, {turnEvents:false})
}

export function cleanupParticipants(combat) {
  const { game } = globalThis
  const actors = new Map()
  function include(actor) {
    if(!actor || inOtherCombat(actor,combat))return
    const entry=actor.getFlag?.('mutts','combatEntry')
    if(entry?.id && (entry.id!==combat.id || entry.revision!==(actor.getFlag('mutts','cleanupRevision')??'initial')))return
    if (actor?.isOwner && assignee(actor)?.id === game.user.id) actors.set(actor.uuid, actor)
  }
  for (const member of combat.combatants) {
    const doc = participantDocument(member)
    include(doc?.actor ?? doc)
  }
  for (const uuid of new Set(Object.values(combat.getFlag?.('mutts','defeatedParticipants') ?? {}))) {
    const actor = globalThis.fromUuidSync(uuid)
    if (actor?.documentName === 'Actor') include(actor)
  }
  // Older encounters recorded automatic Enemy removals on the Actor.
  for(const actor of [...(game.actors??[]),...[...(combat.scene?.tokens??[])].map(token=>token.actor)]){
    if(combat.id && actor?.getFlag?.('mutts','combatEntry')?.id===combat.id)include(actor)
    const lock=actor?.getFlag?.('mutts','recoveryLock')
    if(actor?.type==='enemy' && lock?.recipient===actor.uuid && lock.combats?.includes(combat.id)) include(actor)
  }
  return [...actors.values()]
}

function reviewCombatEnd(combat) {
  if (!combat.started) return
  const { game } = globalThis
  for (const dialog of document.querySelectorAll('dialog[data-prompt]')) {
    if (promptData(game.messages.get(dialog.dataset.prompt),'turnPrompt')?.combat === combat.id) dialog.close()
  }

  const actors = cleanupParticipants(combat)
  if (!actors.length) return

  const dialog = sheetDialog('Combat Ended',combat.scene?.name)
  dialog.append(el('p', 'Review End Scene/Combat for the participants below.'))
  const list = el('div')
  list.className = 'magnitude-choices'
  const remaining=new Map()
  for (const actor of actors) {
    const token = actor.token
    let label = token?.name ?? actor.name
    if (token && actors.some(other => other !== actor && (other.token?.name ?? other.name) === label)) {
      label += ' · ' + (token.parent?.name ?? 'Scene') + ' (' + token.x + ', ' + token.y + ')'
      if (actors.some(other => other !== actor && other.token?.name === token.name &&
          other.token?.parent?.id === token.parent?.id && other.token?.x === token.x && other.token?.y === token.y)) label += ' · ' + token.id
    }
    const review = button(label, () => {
      const confirmation = cleanupDialog(actor, false, label,combat.id)
      confirmation.addEventListener('close', () => {
        if (confirmation.returnValue === 'confirmed') {
          remaining.delete(actor)
          review.remove()
          if (!list.childElementCount) dialog.close()
        }
      }, { once: true })
    })
    remaining.set(actor,{review,label})
    list.append(review)
  }
  const status=el('p')
  status.setAttribute('role','status')
  status.hidden=true
  const all=button('Resolve All Cleanups',async()=>{
    const failures=[]
    list.inert=true
    try{
      for(const [actor,{review,label}] of remaining){
        try{
          if(!cleanupParticipants(combat).includes(actor) || globalThis.fromUuidSync(actor.uuid)!==actor)
            throw new Error('The participant or its owner changed.')
          await prepareCleanup(actor).apply()
          remaining.delete(actor)
          review.remove()
        }catch(error){failures.push(label+' · '+error.message)}
      }
      if(!remaining.size)dialog.close()
      else {status.hidden=false;status.textContent=failures.join(' / ')}
    }finally{list.inert=false}
  })
  all.className='primary'
  const actions=el('div');actions.className='actions'
  actions.append(button('Later',()=>dialog.close()),all)
  if(actors.some(actor=>hasPendingUses(actor,combat.id)))dialog.append(el('p','Unresolved Skills and effects will be lost.'))
  dialog.append(list,status,actions)
  showDialog(dialog)
}

function reference(combat,c,round,type){
  return {combat:combat.id,combatant:c.id,actor:c.actor.uuid,round,type}
}
export function awardKey(t){return 'turn_'+t.combat+'_'+t.round+'_'+t.combatant}
export function activeTurn(actor,combat=currentEncounter()){
  const c=combat?.combatant
  if(combat?.started && c?.actor?.uuid===actor.uuid && participates(combat,c,combat.round))
    return reference(combat,c,combat.round,'start')
}
function current(t){
  const combat=globalThis.game.combats.get(t.combat), c=combat?.combatants.get(t.combatant)
  if(!combat?.started || c?.actor?.uuid!==t.actor || !participates(combat,c,t.round))return null
  const latest=combat.getFlag('mutts','latestTurn')?.[c.id]??0
  const index=combat.turns.findIndex(other=>other.id===c.id)
  // The last granted Surprise turn can run directly into the same actor's first Normal turn.
  const uninterruptedEnd=t.type==='end' && combat.round===t.round+1 && latest===combat.round && combat.combatant?.id===c.id &&
    !combat.turns.some((other,i)=>i!==index && !(combat.settings?.skipDefeated && other.isDefeated) &&
      participates(combat,other,i>index?t.round:combat.round))
  if(latest>t.round && !uninterruptedEnd)return null
  if(t.type==='start')return combat.round===t.round && combat.combatant?.id===c.id?c:null
  return combat.round>t.round || (combat.round===t.round && combat.turn>index)?c:null
}
// A confirmed MUTTS recovery can precede the GM clearing Foundry’s tracker marker.
export function recoveryFlag(doc,before,after){
  if(doc.documentName!=='Actor'||!before.defeated||after.defeated)return {}
  const keys=globalThis.game.combats.filter(c=>c.started && c.combatant?.actor?.uuid===doc.uuid && participates(c,c.combatant,c.round))
    .map(c=>awardKey(reference(c,c.combatant,c.round,'start')))
  // Older manual Stamina cards had no record of eligibility at roll time.
  return {'flags.mutts.recoveredTurns':keys,'flags.mutts.lastRecovery':globalThis.game.time?.serverTime??Date.now()}
}
function canRollStamina(c,t){
  return !currentScope(c.actor).state.defeated && (!c.isDefeated||c.actor.getFlag?.('mutts','recoveredTurns')?.includes(awardKey(t)))
}
export function requireTurn(t,allowDefeated=false){
  const c=current(t)
  if(!c || (!allowDefeated && t.type==='end' && (c.parent?.getFlag('mutts','latestTurn')?.[c.id]??0)>t.round))throw new Error('This turn prompt has expired.')
  if(!allowDefeated && t.type==='start' && !canRollStamina(c,t))throw new Error('This turn prompt has expired for Stamina.')
  return c
}

function balance(actor){
  const {state,limits}=currentScope(actor)
  return {ap:state.ap,threshold:limits.ap,excess:limits.ap==null?0:Math.max(0,state.ap-limits.ap)}
}
function openRollCard(id) {
  const {ui,game,CONFIG} = globalThis
  const message = game.messages.get(id)
  if (!message?.visible || !message.isContentVisible) throw new Error('This roll card is unavailable.')
  ui.sidebar.expand()
  ui.sidebar.changeTab('chat','primary')
  const row = ui.chat.element?.querySelector('[data-message-id="'+id+'"]')
  if (row) row.scrollIntoView({block:'center'})
  else new CONFIG.ChatMessage.popoutClass({message}).render({force:true})
}
// Delay / Delayed N. The original roll owns the release and its frozen Skill Total.
function pendingDelays(combat,member,through=Infinity){
  const rollers=new Set(entities(member.actor).map(entity=>entity.uuid))
  return globalThis.game.messages.filter(message=>{
    if(message.timestamp>through || !message.visible || !message.isContentVisible)return false
    const roll=message.getFlag('mutts','rollCard'),delay=roll?.delay
    return delay && !rollExpired(roll) && !delay.released && rollers.has(roll.roller) &&
      (!delay.combat || delay.combat===combat.id && delay.caster===member.id)
  })
}
function appendDelayedActions(card,t,member,through){
  const pending=pendingDelays(member.parent,member,through).filter(m=>dueNow(m.getFlag('mutts','rollCard').delay,member.parent,member,'start'))
  if(!pending.length)return
  const row=cardRow(awardKey(t)+'/delays','Delayed Actions',false,String(pending.length))
  row.node.dataset.delayReminders=''
  const count=member.parent.getFlag('mutts','effectClock')?.[member.id]?.count??0
  for(const message of pending){
    const {name,roller,delay}=message.getFlag('mutts','rollCard')
    const remaining=Number.isSafeInteger(delay.due)?Math.max(0,delay.due-count):null
    const status=remaining===null?delay.when:remaining===0?'Due Now':remaining+' Turn'+(remaining===1?'':'s')+' Remaining'
    row.node.dataset.turnPending=''
    const source=globalThis.fromUuidSync(roller)
    const line=el('div'),caption=el('div')
    line.className='prompt-row'
    caption.className='mc-inline-receipt'
    caption.append(el('strong',name),el('small',(source?.documentName==='Item'?source.name+' · ':'')+status))
    line.append(caption,button('Open Roll',()=>openCardPrompt(message)))
    row.body.append(line)
  }
  card.append(row.node)
}
function reminder(t,dialog,message){
  const card=el('article');card.className='mutts-chat';card.dataset.turnReview=''
  const c=current(t), actor=c?.actor??globalThis.fromUuidSync(t.actor), start=t.type==='start'
  const key=awardKey(t)+(start?'':'_end')
  if(!dialog)card.append(el('small','Round '+t.round+' · '+t.name),el('h3',start?'Start of Turn':'End of Turn'))
  if(!c)card.append(el('small','Turn Expired'))
  if(!actor?.isOwner || (!globalThis.game.user.isGM && (actor.type==='enemy'||globalThis.game.user.id!==t.assignee)))return card
  const refresh=()=>{
    if(!card.isConnected)return
    const active=document.activeElement
    const focused=card.contains(active) && active.matches('input')?active:null
    const inputs=[...card.querySelectorAll('input')]
    if(dialog && !current(t)){dialog.close();return}
    const next=reminder(t,dialog,message)
    if(message && card.closest('.message-content'))addResolutionButton(message,next)
    card.replaceWith(next)
    if(dialog && !next.querySelector('[data-turn-pending]') && (card.querySelector('[data-turn-pending]') || !next.querySelector('[data-delay-reminders]')))dialog.close()
    if(focused)next.querySelectorAll('input')[inputs.indexOf(focused)]?.focus({preventScroll:true})
  }
  card.addEventListener('mutts-turn-refresh',refresh)
  const first=el('div')
  if(start)card.append(first)
  if(t.automatic?.length){
    const auto=el('details')
    auto.append(el('summary',t.automatic.length+' Automatic Refresh'+(t.automatic.length===1?'':'es')))
    for(const text of t.automatic)auto.append(el('div','✓ '+text))
    card.append(auto)
  }
  if(start&&c)for(const doc of activeEntities(c)){
    const priority=priorityGroups(currentScope(doc).state.effects,'compel-x')
    if(priority.length&&!history(doc,currentScope(doc).state.effects).intervals.some(s=>s.priorityMet))card.append(el('p',(priority.length>1?'Choose Priority · ':'')+priority.map(g=>g.name).join(' / ')+' · Spend at least 1 AP before other actions.'))
  }
  let displayed
  for(const [index,task] of (t.tasks??[]).entries()){
    const doc=globalThis.fromUuidSync(task.doc)
    if(!doc?.isOwner || removed(doc))continue
    const taskKey=awardKey(t)+'_'+t.type+'_'+index
    if(doc!==actor && doc!==displayed)card.append(el('h4',doc.name))
    displayed=doc
    const validate=()=>{
      if(removed(doc))throw new Error('This Independent is unsummoned.')
      return requireTurn(t,true)
    }
    if(task.kind==='health'){
      const rolled=globalThis.game.messages.find(m=>m.isContentVisible && m.getFlag('mutts','rollCard')?.healthTurn?.key===taskKey)
      if(!rolled && (!c || !currentScope(doc).state.defeated || locked(doc)))continue
      const health=cardRow(taskKey+'/roll',doc.name+' · Defeated Health',Boolean(rolled),rolled?'Rolled':'Roll Health')
      if(!rolled || (!doc.getFlag('mutts','appliedCards')?.[taskKey] && currentScope(doc).state.defeated && !locked(doc)))health.node.dataset.turnPending=''
      card.append(health.node)
      if(rolled){health.body.append(button('Open Health Roll Card',()=>openRollCard(rolled.id)));continue}
      health.body.append(button('Roll '+doc.name+' Health',()=>{
        validate()
        rollDialog(actor,'Defeated Health',context=>{
          const {record,state}=currentScope(doc)
          if(doc===actor)return universalRoll(record.sheet,state,'health',context)
          const entry=readItem(doc).entry
          const base=skillBase(entry,skillCost(library,entry),record.sheet).total
          return {base,profile:rollProfile(entry,record.play.root,record.sheet.sheetType),...adjusted(base,{id:'health',universal:true,tags:entry.tags},state.effects,context)}
        },false,actor,undefined,doc,{key:taskKey,turn:{combat:t.combat,actor:t.actor,combatant:t.combatant,round:t.round,type:t.type},validate:()=>{
          const combatant=validate()
          if(!currentScope(doc).state.defeated || locked(doc))throw new Error('Recovery is unavailable.')
          return combatant
        }})
      }))
    }else card.append(taskControl(task,taskKey,validate,refresh,!c))
  }
  if(start)for(const [id,uuid] of Object.entries(actor.getFlag('mutts','turnEvents')?.[key]??{})){
    const doc=globalThis.fromUuidSync(uuid),task=doc?.getFlag('mutts','cardPrompts')?.[id]
    if(doc?.isOwner && !removed(doc) && task)card.append(el('small',doc.name),taskControl(task,id+'_event',()=>{},refresh))
  }
  if(start)for(const message of globalThis.game.messages){
    const task=promptData(message,'effectTask')
    if(task?.turn!==awardKey(t)||!message.isContentVisible)continue
    const doc=globalThis.fromUuidSync(task.doc)
    if(doc?.isOwner && !removed(doc)){card.append(el('small',doc.name),taskControl(task,message.id+'_event',()=>{},refresh))}
  }
  if(start && c && message)appendDelayedActions(card,t,c,message.timestamp)
  const saved=actor.getFlag('mutts','appliedCards')?.[key]
  if(saved){
    const applied=cardRow(key,start?'Stamina · Action Points':'Excess Action Points',true)
    applied.body.append(receiptLine(actor,key));(start?first:card).append(applied.node);return card
  }
  if(!c)return card
  if(start){
    if(!canRollStamina(c,t))return card
    card.dataset.turnReview=key
    const rolled=globalThis.game.messages.find(m=>m.isContentVisible && m.getFlag('mutts','rollCard')?.apTurn && awardKey(m.getFlag('mutts','rollCard').apTurn)===key)
    if(rolled){
      const award=staminaAward(rolled,rolled.getFlag('mutts','rollCard'),dialog?'popup':'reminder')
      award.querySelector('.mc-action-body').append(button('Open Stamina Roll Card',()=>openRollCard(rolled.id)))
      first.append(award)
      return card
    }
    const stamina=cardRow(key+'/roll','Stamina',false,'Roll for AP')
    stamina.node.dataset.turnPending=''
    first.append(stamina.node)
    stamina.body.append(button('Roll Stamina for AP',async()=>{
      requireTurn(t)
      const existing=globalThis.game.messages.get(await stableId(awardKey(t)+'/roll'))
      if(existing)return openRollCard(existing.id)
      rollDialog(actor,'Stamina',context=>{
        const {record,state}=currentScope(actor)
        return universalRoll(record.sheet,state,'stamina',context)
      },false,actor,t)
    }))
  }else{
    if((c.parent?.getFlag('mutts','latestTurn')?.[c.id]??0)>t.round)return card
    const {ap,threshold,excess}=balance(actor)
    const limit=cardRow(key,'Excess Action Points',!excess,excess+' AP')
    limit.node.toggleAttribute('data-turn-pending',excess>0)
    card.append(limit.node)
    limit.body.append(el('p',ap+' AP · Threshold '+threshold+' · '+excess+' Excess'))
    if(excess)limit.body.append(button('Remove '+excess+' AP',async()=>{
      await applyResource(actor,'ap',-excess,key,true,()=>{
        requireTurn(t)
        if(balance(actor).excess!==excess){
          refresh()
          throw new Error('Action Points or the threshold changed. Review the current excess.')
        }
      })
      refresh()
    }))
  }
  return card
}
async function send(combat,c,round,type,automatic=[]){
  if(!participates(combat,c,round))return
  const tasks=activeEntities(c).flatMap(doc=>turnTasks(doc,type)).filter(t=>!['autonomous','free','compel-x'].includes(t.kind))
  if(!tasks.length && (c.isDefeated||currentScope(c.actor).state.defeated) && !pendingDelays(combat,c).length)return
  const owner=assignee(c.actor)
  if(!owner)return
  const t={...reference(combat,c,round,type),name:c.name,assignee:owner.id,tasks,automatic}
  const id=await stableId(awardKey(t)+'/'+type)
  if(globalThis.game.messages.has(id))return
  await postPrompt(c.actor,id,'turnPrompt',t,owner.id)
}

export async function startPending(combat,c,round){
  const waiting=combat.getFlag('mutts','formerStart')
  if(waiting && waiting.round===round && waiting.member===c.id){
    if(globalThis.game.user.isActiveGM)await resumeStart(combat)
    const id=combat.getFlag('mutts','formerStart')?.message
    if(id){
      globalThis.ui.notifications.info('Resolve the earlier Initiative position in chat first.')
      const message=globalThis.game.messages.get(id)
      if(message?.visible && message.isContentVisible)openRollCard(id)
      return true
    }
  }
  const clock=combat.getFlag('mutts','effectClock')?.[c.id]
  if(clock?.round===round && clock.starting){
    if(globalThis.game.user.isActiveGM)await resumePlacement(combat)
    if(combat.getFlag('mutts','effectClock')?.[c.id]?.starting){
      globalThis.ui.notifications.info('Preparing the start of this turn.')
      return true
    }
  }
  const key=awardKey(reference(combat,c,round,'start'))
  const message=globalThis.game.messages.get(await stableId(key+'/start'))
  const t=promptData(message,'turnPrompt')
  if(!t){
    if((combat.getFlag('mutts','effectClock')?.[c.id]?.round??0)<round){
      globalThis.ui.notifications.info('Preparing the start of this turn.')
      return true
    }
    return false
  }
  if(!reminder(t,undefined,message).querySelector('[data-turn-pending]'))return false
  showTurn(t,message)
  return true
}

function showTurn(t,message){
    if(document.querySelector('dialog[data-prompt="'+message.id+'"]'))return
    const dialog=sheetDialog(t.type==='start'?'Start of Turn':'End of Turn',t.name+' · Round '+t.round)
    const review=reminder(t,dialog,message)
    if(!review.querySelector('[data-turn-pending],[data-delay-reminders]'))return
    dialog.append(review)
    let stack=document.querySelector('.mutts-turn-prompts')
    if(!stack){
      stack=el('div');stack.className='mutts-turn-prompts'
      document.body.append(stack)
    }
    dialog.dataset.prompt=message.id
    stack.append(dialog)
    dialog.onclose=()=>{dialog.remove();if(!stack.children.length)stack.remove()}
    dialog.show()
}

// Deployment Round · publish readiness only after the GM's AP batch. On
// the owning client, wait for its own Actor and Item updates as well.
// Deployment Round · late additions use the same AP reset as combat start.
function inOtherCombat(actor,combat){
  return globalThis.game?.combats?.some?.(c=>c.id!==combat.id && c.started && memberFor(actor,undefined,c))
}

export async function resetDeploymentPools(actors,combat,clearAP=true){
  const resets=[]
  for(const actor of new Set(actors)){
    for(const member of entities(actor)){
      const data=JSON.parse(member.system.portable)
      const state=storedState(member,data)
      const patch={}
      if(clearAP && state?.ap){
        state.ap=0
        patch['system.portable']=JSON.stringify(data)
      }
      if(combat?.id && actor.getFlag?.('mutts','combatEntry')?.id!==combat.id){
        if(member===actor)patch['flags.mutts.combatEntry']={id:combat.id,revision:actor.getFlag?.('mutts','cleanupRevision')??'initial'}
        const schedules=member.getFlag?.('mutts','delayedEffects')
        for(const [key,row] of Object.entries(schedules??{})){
          if(row.combat!==combat.id)patch['flags.mutts.delayedEffects.-='+key]=null
        }
      }
      if(Object.keys(patch).length)resets.push(documentUpdate(member,patch))
    }
  }
  if(resets.length)await globalThis.foundry.documents.modifyBatch(resets)
}

// Place Token outside combat may have made an Unsummoned token visible.
// Restore the encounter's deployment without repeating any Summon effects.
export async function reconcileEntry(member){
  const combat=member.parent,actor=member.actor
  if(!combat?.started || !actor?.system?.portable || actor.type==='environment' ||
    member.token?.flags?.mutts?.independentItem)return
  const prior=placementOf(member)
  // An actual removal clears AP separately. Merely reopening a previously
  // placed token or reconnecting the GM must not erase earned AP.
  if(!prior && (combat.round===1 || needsDeployment(member)))await resetDeploymentPools([actor],combat)
  if(!prior)return
  const scene=member.token?.parent ?? combat.scene
  if(!scene?.tokens)return
  const updates=[]
  for(const item of entities(actor).slice(1)){
    const zone=prior.children?.[readItem(item).entry.id]
    if(zone===undefined)continue
    for(const token of scene.tokens){
      const flags=token.flags?.mutts
      if(flags?.independentItem!==item.uuid)continue
      if(zone===null ? !flags.removed || !token.hidden : flags.removed)
        updates.push(...tokenMoves(token,zone).updates)
    }
  }
  if(updates.length)await globalThis.foundry.documents.modifyBatch([
    {action:'update',documentName:'Token',parent:scene,updates,muttsRelocate:true,animate:false}])
}

function poolsCleared(member) {
  return entities(member.actor).every(doc=>!storedState(doc,JSON.parse(doc.system.portable))?.ap)
}

// The GM may reconnect after the creation hook, including when opening
// an encounter saved with a pending placement on an earlier system version.
export async function resetPendingEntries() {
  const {game}=globalThis
  if(!game.user.isActiveGM)return
  // Upgrade existing sheets and resume after a missed departure hook.
  const outside=Array.from(game.actors??[]).filter(a=>a.type!=='environment' && a.system?.portable &&
    !Array.from(game.combats).some(c=>c.started && memberFor(a,undefined,c)))
  await resetDeploymentPools(outside)
  for(const combat of game.combats){
    const roots=[]
    if(!combat.started || combat.active===false)continue
    for(const member of combat.combatants){
      if(member.flags?.mutts?.lateDeployment && !placementOf(member) &&
        !member.token?.flags?.mutts?.independentItem && member.actor?.system?.portable &&
        member.actor.type!=='environment')roots.push(member.actor)
    }
    await resetDeploymentPools(roots,combat)
    await resumePlacement(combat)
  }
}

// A placement can arrive while the GM views a different Scene or is reconnecting.
// Recheck inside the same queue used by turn changes and former Initiative slots.
export function resumePlacement(combat) {
  const member=combat?.combatant, round=combat?.round
  if(!member?.actor || !(round>1))return
  const pending=()=>{
    const clock=combat.getFlag('mutts','effectClock')?.[member.id]
    if(clock?.round===round)return !!clock.starting
    return (clock?.round??0)<round && !!placementOf(member)
  }
  if(!pending())return
  return queueClock(combat,async()=>{
    if(!globalThis.game.user.isActiveGM || !combat.started || combat.active===false ||
      combat.round!==round || combat.combatant!==member || !pending())return
    await startAfterFormer(combat,member,round)
  })
}

export function deploymentReady(combat, member) {
  return !!member?.actor && combat.combatant===member && combat.round===1 &&
    combat.getFlag('mutts','deploymentReady')===member.id && poolsCleared(member)
}

export function registerTurns(){
  registerCompel()
  const {Hooks,game}=globalThis
  let frame=0
  const refresh=()=>{
    if(frame)return
    frame=globalThis.requestAnimationFrame(()=>{
      frame=0
      for(const card of document.querySelectorAll('[data-effect-review],[data-delay-review],[data-turn-review],[data-payment-review],[data-stamina-award],[data-deployment-prompt]'))card.dispatchEvent(new globalThis.Event('mutts-turn-refresh'))
    })
  }
  for(const event of ['updateActor','updateItem','createActiveEffect','deleteActiveEffect','updateActiveEffect','updateCombatant','deleteCombatant','createCombatant','updateCombat','deleteCombat','canvasReady','createChatMessage'])Hooks.on(event,refresh)
  for(const event of ['updateChatMessage','deleteChatMessage'])Hooks.on(event,message=>{
    if(message.getFlag('mutts','rollCard')?.delay)return refresh()
    for(const card of document.querySelectorAll('[data-delay-parent]'))
      if(card.dataset.delayParent===message.id)card.dispatchEvent(new globalThis.Event('mutts-turn-refresh'))
  })
  for(const event of ['updateActor','updateItem','updateCombatant'])Hooks.on(event,async doc=>{
    if(!game.user.isActiveGM)return
    const link=doc.documentName==='Combatant'&&doc.token?.getFlag('mutts','independentItem')
    const actor=link?globalThis.fromUuidSync(link):doc.documentName==='Combatant'?doc.actor:doc
    if(!actor?.system?.portable)return
    const stored=JSON.parse(actor.system.portable)
    if(!(doc.isDefeated || stored.play?.root?.defeated || stored.session?.state?.defeated))return
    for(const combat of game.combats.filter(c=>c.started && c.combatants.some(x=>x.actor?.uuid===(actor.actor??actor).uuid)))
      await releaseControlled(combat,actor,'defeat')
  })
  // Document batches publish the receipt and embedded effects together.
  // Resume on the next frame, after all documents in the batch are current.
  let resumeFrame
  const resume=()=>{
    if(!game.user?.isActiveGM || resumeFrame || !game.combats?.some(c=>c.started && c.getFlag('mutts','formerStart')))return
    resumeFrame=globalThis.requestAnimationFrame(()=>{
      resumeFrame=undefined
      for(const combat of game.combats)if(combat.started && combat.getFlag('mutts','formerStart'))void resumeStart(combat)
    })
  }
  for(const event of ['ready','userConnected','updateActor','updateItem','updateToken','updateActorDelta','deleteActor','deleteItem','deleteToken','updateChatMessage','deleteChatMessage'])
    Hooks.on(event,resume)
  Hooks.on('deleteCombat',combat=>{
    if(!combat.started)return
    if(game.user.isActiveGM){
      const roots=[...new Set(combat.combatants.map(c=>c.actor).filter(a=>a?.system?.portable && a.type!=='environment' && !inOtherCombat(a,combat)))]
      void resetDeploymentPools(roots)
    }
    reviewCombatEnd(combat)
  })
  Hooks.on('updateChatMessage',(message,changes)=>{
    if(!changes.flags?.mutts?.rollCard?.delay?.dueNow)return
    const roll=message.getFlag('mutts','rollCard')
    if(!roll?.delay?.released && !rollExpired(roll) && (message.author?.active?message.isAuthor:game.user.isActiveGM))
      void openCardPrompt(message,true)
  })
  Hooks.on('deleteCombatant',async (c,_options,userId)=>{
    if(game.user.isActiveGM && c.parent?.started){
      if(c.actor?.system?.portable && c.actor.type!=='environment' && !c.token?.getFlag('mutts','independentItem') &&
          !memberFor(c.actor,undefined,c.parent) && !inOtherCombat(c.actor,c.parent))await resetDeploymentPools([c.actor],c.parent)
      if(c.parent.turns && !c.token?.getFlag('mutts','independentItem')){
        const removed=formerSlot(c)
        await queueClock(c.parent,async()=>{
          if(!hasDelayedWork(c.parent,c.id))return
          const clock=c.parent.getFlag('mutts','effectClock')?.[c.id]??{round:0,count:0}
          await c.parent.setFlag('mutts','effectClock.'+c.id,{...clock,removed})
        })
      }
      if(!c.actor)return
      // Player removals cannot write bookkeeping flags on the parent Combat.
      if (!game.users.get(userId)?.isGM) await rememberDefeatedParticipants(c.parent,[c])
      const doc=globalThis.fromUuidSync(c.token?.getFlag('mutts','independentItem')??c.actor.uuid)
      if(doc)await releaseControlled(c.parent,doc,'removed')
    }
  })
  for(const event of ['combatRound','combatTurn'])Hooks.on(event,navigateSurprise)
  // Late arrivals need one explicit Deployment even after Round 1. The
  // tracker remains the entry point if a player closes it or reconnects.
  Hooks.on('preCreateCombatant',member=>{
    if(member.parent?.started)
      member.updateSource({'flags.mutts.lateDeployment':true})
  })
  function late(member){
    return !!member?.parent && member.parent===currentEncounter() && member.parent.round>1 && member.parent.combatants.get(member.id)===member &&
      member.actor?.system?.portable && !member.token?.flags?.mutts?.independentItem && needsDeployment(member)
  }
  // A Player can see the new combatant before the GM's AP reset arrives.
  // Wait for the actual balances before capturing the declaration snapshot.
  const waitingForReset=new Set()
  function offerLate(member){
    waitingForReset.delete(member)
    if(!late(member) || !member.actor.isOwner || assignee(member.actor)?.id!==game.user.id)return
    if(!poolsCleared(member)){
      waitingForReset.add(member)
      return
    }
    if(!document.querySelector('dialog.boon-prompt[open]'))
      activationPrompt(member.actor,undefined,undefined,member)
  }
  for(const event of ['updateActor','updateItem','updateActorDelta','updateToken','deleteCombatant','deleteCombat'])
    Hooks.on(event,()=>{for(const member of [...waitingForReset])offerLate(member)})
  // New and imported sheets may carry a pool from another session.
  // Never use the currently viewed map to decide if a pool should be lost.
  function normalizeAP(doc,change){
    if(!change.system?.portable || doc.type==='environment' || doc.pack || !game.combats)return
    const data=JSON.parse(change.system.portable)
    const pool=doc.documentName==='Actor'?data.play?.root:data.session?.state
    if(!pool?.ap || game.combats.some(c=>c.started && memberFor(doc,undefined,c)))return
    pool.ap=0
    change.system.portable=JSON.stringify(data)
  }
  for(const type of ['Actor','Item']){
    Hooks.on('preUpdate'+type,normalizeAP)
    Hooks.on('preCreate'+type,(doc)=>{
      const patch={system:{portable:doc.system?.portable}}
      normalizeAP(doc,patch)
      if(patch.system.portable!==doc.system?.portable)doc.updateSource(patch)
    })
  }
  Hooks.on('createActor',actor=>{
    if(game.user.isActiveGM && game.combats && actor.type!=='environment' && !actor.pack && actor.system?.portable &&
        !game.combats.some(c=>c.started && memberFor(actor,undefined,c)))return resetDeploymentPools([actor])
  })
  Hooks.on('ready',resetPendingEntries)
  Hooks.on('userConnected',user=>{if(user.isGM)return resetPendingEntries()})
  Hooks.on('createCombatant',async member=>{
    if(game.user.isActiveGM)await reconcileEntry(member)
    offerLate(member)
  })
  Hooks.on('updateActor',(doc,changes)=>{
    const placements=changes.flags?.mutts?.placements
    if(!placements)return
    for(const id of Object.keys(placements)){
      const combat=game.combats?.get(id)
      if(!combat?.started || combat.active===false)continue
      globalThis.ui.combat?.render()
      if(game.user.isActiveGM && combat.combatant?.actor===doc)void resumePlacement(combat)
    }
  })
  Hooks.on('canvasReady',()=>{
    if(game.user.isActiveGM)void resumePlacement(currentEncounter())
  })
  let pendingDeployment
  function offerDeployment(){
    if(!pendingDeployment)return
    const {combat,member}=pendingDeployment
    if(combat.combatant!==member || !combat.started || placementOf(member)) {
      pendingDeployment=undefined
      return
    }
    if(!deploymentReady(combat,member))return
    pendingDeployment=undefined
    if(assignee(member.actor)?.id===game.user.id)activationPrompt(member.actor,undefined,undefined,member)
  }
  Hooks.on('updateCombat',(combat,changes)=>{
    if(game.user.isActiveGM && combat.started && changes.round>1){
      const missing=combat.combatants.map(m=>m.actor).filter(a=>a?.system?.portable && a.type!=='environment' &&
        a.getFlag('mutts','combatEntry')?.id!==combat.id && !inOtherCombat(a,combat))
      // A restored world can already be past Deployment. Register its
      // participants without touching the AP earned on their current turn.
      if(missing.length)void resetDeploymentPools(missing,combat,false)
    }
    const id=changes.flags?.mutts?.deploymentReady
    const member=combat.combatant
    if(!id || member?.id!==id || !member.actor?.isOwner || member.token?.getFlag('mutts','independentItem'))return
    pendingDeployment={combat,member}
    offerDeployment()
  })
  for(const event of ['updateActor','updateItem','updateActorDelta','updateToken'])Hooks.on(event,offerDeployment)
  Hooks.on('renderCombatTracker',(tracker,element)=>{
    const header=element.querySelector('.combat-tracker-header')
    header?.querySelector('[data-mutts-phase]')?.remove()
    const combat=tracker.viewed
    if(!header || !combat?.started)return
    const phase=phaseAt(combat,combat.round).mode
    const label=el('small',phase[0].toUpperCase()+phase.slice(1)+' Round')
    label.dataset.muttsPhase=''
    header.append(label)
    header.querySelectorAll('[data-late-deployment]').forEach(b=>b.remove())
    for(const member of combat.combatants){
      if(!member.actor?.isOwner || !late(member))continue
      const control=button('Deployment · '+member.name,()=>{
        if(!late(member))return
        if(!poolsCleared(member))throw new Error('Wait for the GM to finish resetting Action Points.')
        activationPrompt(member.actor,undefined,undefined,member)
      })
      control.dataset.lateDeployment=member.id
      header.append(control)
    }
    const member=combat.combatant
    if(phase==='deployment'&&member?.actor?.isOwner&&!member.token?.getFlag('mutts','independentItem')&&!placementOf(member)){
      header.append(button('Deployment',()=>{
        if(!deploymentReady(combat,member))throw new Error('Wait for the GM to finish resetting Action Points.')
        if(!placementOf(member))activationPrompt(member.actor,undefined,undefined,member)
      }))
    }
  })
  function closeExpiredTurns(){
    for(const dialog of document.querySelectorAll('dialog[data-prompt]')){
      const prompt=promptData(game.messages.get(dialog.dataset.prompt),'turnPrompt')
      if(prompt && !current(prompt))dialog.close()
    }
  }
  Hooks.on('deleteCombatant',closeExpiredTurns)
  Hooks.on('combatTurnChange',async(combat,previous,next)=>{
    closeExpiredTurns()
    if(!combat.started || !next || (previous && !(next.round>previous.round || (next.round===previous.round && next.turn>previous.turn))))return
    if(phaseAt(combat,next.round).mode==='deployment'){
      if(game.user.isActiveGM){
        // A participant waiting for placement must not retain precombat AP.
        const roots=combat.combatants.filter(c=>!c.token?.getFlag('mutts','independentItem'))
          .map(c=>c.actor).filter(a=>a?.system?.portable && a.type!=='environment')
        await resetDeploymentPools(roots,combat)
        if(combat.started && combat.round===next.round && combat.combatant?.id===next.combatantId)
          await combat.setFlag('mutts','deploymentReady',next.combatantId)
      }
    }
    offerLate(combat.combatant)
    if(!game.user.isActiveGM || !previous)return
    const incoming=combat.combatants.get(next.combatantId)
    const round=next.round
    await queueClock(combat,()=>startAfterFormer(combat,incoming,round))
  })
  Hooks.on('createChatMessage',message=>{
    const t=promptData(message,'turnPrompt')
    if(!t || game.user.id!==t.assignee || !current(t))return
    showTurn(t,message)
  })
  registerCardContent(Hooks,(message,element)=>{
    const t=promptData(message,'turnPrompt')
    if(t && message.isContentVisible)element.querySelector('.message-content')?.replaceChildren(reminder(t,undefined,message))
  })
}

// Match payment and timing to the same encounter as targeting.
export function casterEncounter(combats){
  return combats.find(c=>c===globalThis.game.combat)??combats.find(c=>c.active)??combats[0]
}

export function casterCombats(roller){
  const source=roller && globalThis.fromUuidSync(roller)
  if(!source)return []
  const combat=combatFor(source)
  return combat?[combat]:[]
}

function combatEntities(combat){
  const roots=new Map()
  for(const c of combat.combatants)if(c.actor&&!c.token?.getFlag('mutts','independentItem'))roots.set(c.actor.uuid,c.actor)
  for(const t of combat.scene?.tokens??[])if(t.actor&&!t.getFlag('mutts','independentItem'))roots.set(t.actor.uuid,t.actor)
  return [...roots.values()].flatMap(entities)
}

async function notifyTask(doc,task,event){
  const id=await stableId(doc.uuid+'/'+event)
  if(globalThis.game.messages.has(id))return
  const owner=assignee(doc.actor??doc)
  if(task.turn){
    const source=globalThis.game.messages.get(await stableId(task.turn+'/start'))
    const turn=promptData(source,'turnPrompt'),actor=turn && globalThis.fromUuidSync(turn.actor)
    if(actor && turn.assignee===owner?.id){
      if(doc.getFlag('mutts','cardPrompts')?.[id])return
      const changes={['flags.mutts.cardPrompts.'+id]:{...task,doc:doc.uuid}}
      const link={['flags.mutts.turnEvents.'+task.turn+'.'+id]:doc.uuid}
      await globalThis.foundry.documents.modifyBatch(doc===actor?[documentUpdate(doc,{...changes,...link})]:[documentUpdate(doc,changes),documentUpdate(actor,link)])
      return
    }
  }
  await postPrompt(doc,id,'effectTask',{...task,doc:doc.uuid},owner?.id)
}

async function releaseControlled(combat,controller,event){
  const controllers=event.startsWith('turn/') && controller.documentName==='Actor'?entities(controller):[controller]
  const ids=new Set(controllers.map(d=>d.uuid))
  for(const doc of combatEntities(combat)){
    // A bound controller is recorded on the received effect. Avoid exporting unrelated sheets.
    if(!doc.effects.some(e=>e.getFlag('mutts','condition')?.includes('condition.bane.controlled-by-x')) &&
      !doc.system.portable?.includes('condition.bane.controlled-by-x'))continue
    const groups=groupsOf(currentScope(doc).state.effects)
    for(const g of groups.filter(g=>g.value && ruleOf(g.first)==='controlled-by-x' && ids.has(g.first.target))){
      const sources=g.sources.map(e=>e.id)
      const release=prepareEffectTask(doc,{kind:'release',group:effectIdentity(g.first),sources})
      if(release)await globalThis.foundry.documents.modifyBatch([...release.operations,documentUpdate(doc,release.changes)])
    }
  }
}

// Count granted turns, including Surprise. Visiting the same round again cannot advance a delay twice.
async function begin(combat,c,round){
  if(!participates(combat,c,round) || needsDeployment(c,combat))return
  const last=combat.getFlag('mutts','effectClock')?.[c.id]??{round:0,count:0}
  const ref=reference(combat,c,round,'start')
  const clock='effectClock.'+c.id
  const turn=awardKey(ref)
  let count=last.count, automatic
  if(last.round<round){
    // One batch advances the clock, grants AP and refreshes Free uses. A
    // reconnect can replay the prompt from this receipt without paying again.
    count++
    const refresh=prepareTurnRefresh(c,ref,turn)
    automatic=refresh.automatic
    const next={round,count,starting:true}
    const key=turnIdentity(c)
    const changes={
      ['flags.mutts.'+clock]:next,
      ...(key && {['flags.mutts.tokenTurns.'+key]:{member:c.id,round}}),
    }
    if(refresh.ops.length){
      await globalThis.foundry.documents.modifyBatch([...refresh.ops,documentUpdate(combat,changes)])
    }else if(key)await combat.update(changes)
    else await combat.setFlag('mutts',clock,next)
  }else{
    if(last.round!==round || !last.starting)return
    automatic=entities(c.actor).flatMap(doc=>{
      const receipt=doc.getFlag('mutts','turnRefresh')
      return receipt?.key===turn ? receipt.lines : []
    })
  }
  // Both prompt kinds use stable per-turn IDs. Finished releases remove
  // their own sources and cannot be applied again after a reconnect.
  await send(combat,c,round,'start',automatic)
  await releaseControlled(combat,c.actor,'turn/'+round)
  await delayedTasks(combat,c.id,count,turn)
  if(combat.getFlag('mutts','effectClock')?.[c.id]?.round===round)
    await combat.setFlag('mutts',clock+'.starting',null)
}

// Only the active GM writes these flags, separately from player turn updates.
const clockJobs=new WeakMap()
function queueClock(combat,job){
  const pending=(clockJobs.get(combat)??Promise.resolve()).then(job).catch(error=>globalThis.console.error('MUTTS delayed timing',error))
  clockJobs.set(combat,pending)
  return pending
}

function delayedRolls(combat,caster){
  return globalThis.game.messages.filter(message=>{
    const roll=message.getFlag('mutts','rollCard'),delay=roll?.delay
    return delay?.combat===combat.id && delay.caster===caster && Number.isSafeInteger(delay.due) &&
      !delay.released && !delay.dueNow && !rollExpired(roll)
  })
}

function hasDelayedWork(combat,caster){
  return delayedRolls(combat,caster).length || !schedules(combat,caster).next().done
}

function resumeStart(combat){
  return queueClock(combat,async()=>{
    const wait=combat.getFlag('mutts','formerStart')
    if(!wait || !combat.started || !globalThis.game.user.isActiveGM)return
    const incoming=combat.combatant
    if(wait.member!==incoming?.id || wait.round!==combat.round)return
    await startAfterFormer(combat,incoming,combat.round)
  })
}

function pendingFormerCard(id){
  const message=globalThis.game.messages.get(id)
  if(!message)return false
  const roll=message.getFlag('mutts','rollCard')
  if(roll)return !rollExpired(roll) && (pendingRoll(message)||pendingChildren(message).length>0)
  const task=promptData(message,'effectTask')
  if(!task)return false
  const doc=globalThis.fromUuidSync(task.doc)
  if(doc?.getFlag('mutts','delayedEffects')?.[task.schedule])return true
  // An application can create a second prompt (e.g. immediate Regenerate).
  const key=id+'_event'
  return !!doc?.getFlag('mutts','cardReceipts')?.[key]?.task && !doc.getFlag('mutts','appliedCards')?.[key+'_event']
}

// Delayed N / Delayed N X. Keep just the chat pointer on Combat. Private
// effect details stay on the receiving document. Recompute from the original
// clocks until the last receipt is committed, including after a GM reconnect.
export async function startAfterFormer(combat,incoming,round){
  const waiting=combat.getFlag('mutts','formerStart')
  if(waiting && waiting.member===incoming?.id && waiting.round===round && pendingFormerCard(waiting.message))return
  const work=[], clocks=[]
  for(const [id,clock] of Object.entries(combat.getFlag('mutts','effectClock')??{})){
    if(!clock.removed || combat.combatants.has(id) || clock.round>=round)continue
    const grants=new Map()
    const next=advanceFormer(combat,id,clock,incoming,round,(n,r)=>grants.set(n,r))
    if(next.round<=clock.round)continue
    const rolls=delayedRolls(combat,id), effects=[...schedules(combat,id)]
    clocks.push({id,next:rolls.length||effects.length?next:null})
    const add=(due,row)=>{
      if(due<=next.count)work.push({id,slot:clock.removed,round:grants.get(due)??clock.round,...row})
    }
    for(const row of effects)add(row.task.due,row)
    for(const message of rolls)add(message.getFlag('mutts','rollCard').delay.due,{message})
  }
  const first=work.sort(compareFormer)[0]
  if(first && incoming){
    const {message,doc,task,schedule}=first
    if(!message && !inEncounter(combat,doc)){
      await doc.unsetFlag('mutts','delayedEffects.'+schedule)
      return startAfterFormer(combat,incoming,round)
    }
    const id=message?.id??await stableId(doc.uuid+'/'+schedule+'/due')
    await combat.setFlag('mutts','formerStart',{member:incoming.id,round,message:id})
    if(message)await message.setFlag('mutts','rollCard.delay.dueNow',true)
    else await notifyTask(doc,{kind:'delayed',schedule,label:task.label+' · Due Now',application:task.application},schedule+'/due')
    return
  }
  for(const {id,next} of clocks){
    if(next)await combat.setFlag('mutts','effectClock.'+id,next)
    else await combat.unsetFlag('mutts','effectClock.'+id+'.removed')
  }
  if(incoming && round>(combat.getFlag('mutts','latestTurn')?.[incoming.id]??0))
    await combat.setFlag('mutts','latestTurn.'+incoming.id,round)
  if(incoming)await begin(combat,incoming,round)
  if(waiting)await combat.unsetFlag('mutts','formerStart')
}

function* schedules(combat,caster){
  const targets=new Map()
  const consider=doc=>{if(doc?.getFlag('mutts','delayedEffects'))targets.set(doc.uuid,doc)}
  for(const actor of globalThis.game.actors){consider(actor);for(const item of actor.items)consider(item)}
  for(const scene of globalThis.game.scenes)for(const token of scene.tokens){
    if(token.actorLink || !(token.delta?.getFlag('mutts','delayedEffects')||token.delta?.items.some(i=>i.getFlag('mutts','delayedEffects'))))continue
    if(!token.actor)continue
    consider(token.actor);for(const item of token.actor.items)consider(item)
  }
  for(const doc of targets.values())for(const [schedule,task] of Object.entries(doc.getFlag('mutts','delayedEffects'))){
    if(task.combat===combat.id && task.caster===caster)yield {doc,schedule,task}
  }
}

export async function delayedTasks(combat,caster,count,turn){
  for(const {doc,schedule,task} of schedules(combat,caster)){
    if(task.due>count)continue
    if(!inEncounter(combat,doc)){
      await doc.unsetFlag('mutts','delayedEffects.'+schedule)
      continue
    }
    await notifyTask(doc,{kind:'delayed',turn,schedule,label:turn?task.label:task.label+' · Due Now',application:task.application},schedule+'/due')
  }
}

export async function scheduleDelayed(doc,roller,turns,application,key,validate,combatId,review){
  const combat=casterCombats(roller).find(c=>c.id===combatId),source=globalThis.fromUuidSync(roller)
  const caster=combat?.combatants.find(c=>c.actor?.uuid===(source?.actor??source)?.uuid && !c.token?.getFlag('mutts','independentItem'))
  if(!combat?.started||!caster)throw new Error('A delayed condition needs its Skill user in an active combat.')
  if(!Number.isSafeInteger(application.magnitude)||application.magnitude<1)throw new Error('Enter a positive whole Magnitude.')
  await commitReceipt(doc,key,'Schedule '+application.source+' · '+turns+' turn(s)',()=>{
    validate()
    const due=dueOnTurn(combat,caster,turns)
    return {review,changes:{['flags.mutts.delayedEffects.'+key]:{combat:combat.id,caster:caster.id,application,due,label:application.source}}}
  })
}
