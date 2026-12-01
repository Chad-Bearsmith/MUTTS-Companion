// Combat Rules → Deployment, Surprise, Turns and Action Point Threshold.
import { button, choose, el, field, sheetDialog, showDialog } from './controls.js'
import { applyResource, currentScope } from './play.js'
import { rollDialog } from './roll.js'
import { universalRoll } from './sheet-model.js'
import { stableId } from './card-receipt.js'

function phaseAt(combat,round){
  const phases=combat.getFlag('mutts','roundPhases')??{}
  if(phases[round])return phases[round]
  const prior=Object.keys(phases).map(Number).filter(n=>n<round).sort((a,b)=>b-a)[0]
  return phases[prior]?.mode==='normal'?phases[prior]:{mode:'unset'}
}
function participates(combat,c,round){
  if(!c?.actor || c.token?.getFlag('mutts','independentItem'))return false
  const phase=phaseAt(combat,round)
  return phase.mode==='normal'||(phase.mode==='surprise' && phase.granted.includes(c.id))
}
function assignee(actor){
  const {game}=globalThis
  const players=game.users.filter(u=>u.active&&!u.isGM&&actor.testUserPermission(u,'OWNER')).sort((a,b)=>a.id.localeCompare(b.id))
  return (actor.type==='enemy'?null:players.find(u=>u.character?.id===actor.id)??players[0])??game.users.activeGM
}
function reference(combat,c,round,type){
  return {combat:combat.id,combatant:c.id,actor:c.actor.uuid,round,type}
}
export function awardKey(t){return 'turn_'+t.combat+'_'+t.round+'_'+t.combatant}
export function activeTurn(actor){
  const combat=globalThis.game.combat,c=combat?.combatant
  if(combat?.started && c?.actor?.uuid===actor.uuid && participates(combat,c,combat.round))
    return reference(combat,c,combat.round,'start')
}
function current(t){
  const combat=globalThis.game.combats.get(t.combat), c=combat?.combatants.get(t.combatant)
  if(!combat?.started || c?.actor?.uuid!==t.actor || !participates(combat,c,t.round))return null
  const latest=combat.getFlag('mutts','latestTurn')?.[c.id]??0
  if(latest>t.round)return null
  if(t.type==='start')return combat.round===t.round && combat.combatant?.id===c.id && !c.isDefeated && !currentScope(c.actor).state.defeated?c:null
  const index=combat.turns.findIndex(other=>other.id===c.id)
  return combat.round>t.round || (combat.round===t.round && combat.turn>index)?c:null
}
export function requireTurn(t){
  const c=current(t)
  if(!c)throw new Error('This turn prompt has expired.')
  return c
}

function balance(actor){
  const {state,limits}=currentScope(actor)
  return {ap:state.ap,threshold:limits.ap,excess:limits.ap==null?0:Math.max(0,state.ap-limits.ap)}
}
function reminder(t,dialog){
  const card=el('article');card.className='mutts-chat'
  const c=current(t), actor=c?.actor, start=t.type==='start'
  const key=awardKey(t)+(start?'':'_end')
  card.append(el('small','Round '+t.round+(dialog?'':' · '+t.name)),el('h3',start?'Stamina for Action Points':'Excess Action Points'))
  const saved=globalThis.fromUuidSync(t.actor)?.getFlag('mutts','appliedCards')?.[key]
  if(saved || !c){card.append(el('small',saved?'Applied':'Turn Expired'));return card}
  if(!actor.isOwner || (!globalThis.game.user.isGM && (actor.type==='enemy'||globalThis.game.user.id!==t.assignee)))return card
  if(start){
    card.append(button('Roll Stamina for AP',async()=>{
      requireTurn(t)
      const existing=globalThis.game.messages.get(await stableId(awardKey(t)+'/roll'))
      if(existing){globalThis.ui.chat.scrollBottom();throw new Error('Stamina was already rolled. Apply the Action Points on its roll card.')}
      dialog?.close()
      rollDialog(actor,'Stamina',context=>{
        const {record,state}=currentScope(actor)
        return universalRoll(record.sheet,state,'stamina',context)
      },false,actor,t)
    }))
  }else{
    const {ap,threshold,excess}=balance(actor)
    card.append(el('p',ap+' AP · Threshold '+threshold+' · '+excess+' Excess'))
    if(excess)card.append(button('Remove '+excess+' AP',async()=>{
      await applyResource(actor,'ap',-excess,key,true,()=>{
        requireTurn(t)
        if(balance(actor).excess!==excess){
          card.replaceWith(reminder(t,dialog))
          throw new Error('Action Points or the threshold changed. Review the current excess.')
        }
      })
      dialog?.close()
      card.replaceWith(reminder(t))
    }))
  }
  return card
}
async function send(combat,c,round,type){
  if(!participates(combat,c,round))return
  if(type==='start'?(c.isDefeated||currentScope(c.actor).state.defeated):!balance(c.actor).excess)return
  const owner=assignee(c.actor)
  if(!owner)return
  const t={...reference(combat,c,round,type),name:c.name,assignee:owner.id}
  const id=await stableId(awardKey(t)+'/'+type)
  if(globalThis.game.messages.has(id))return
  const whisper=[...new Set([owner.id,...globalThis.game.users.filter(u=>u.isGM).map(u=>u.id)])]
  await globalThis.ChatMessage.create({_id:id,whisper,content:reminder(t).outerHTML,flags:{mutts:{turnPrompt:t}}},{keepId:true})
}

function configure(combat){
  const dialog=sheetDialog('Round Phase')
  const round=field(dialog,'Round',Math.max(1,combat.round),'number')
  round.min='1'
  const mode=choose(dialog,'Phase',[['deployment','Deployment'],['surprise','Surprise'],['normal','Normal']])
  const list=el('fieldset'),legend=el('legend','Combatants Granted a Surprise Turn')
  list.className='turn-roster';list.append(legend)
  const boxes=combat.turns.map(c=>[c.id,field(list,c.name,false,'checkbox')])
  const sync=()=>{
    const phase=phaseAt(combat,round.valueAsNumber)
    mode.value=phase.mode==='unset'?'deployment':phase.mode
    for(const [id,box] of boxes)box.checked=phase.granted?.includes(id)??false
    list.hidden=mode.value!=='surprise'
  }
  mode.onchange=()=>{list.hidden=mode.value!=='surprise'}
  round.onchange=sync;sync()
  dialog.append(list,el('p','Set Deployment and Surprise for their rounds. Normal continues into later rounds until changed.'),button('Save Phase',async()=>{
    if(!round.reportValidity())return
    const n=round.valueAsNumber
    await combat.setFlag('mutts','roundPhases.'+n,{mode:mode.value,granted:boxes.filter(([,box])=>box.checked).map(([id])=>id)})
    dialog.close()
    if(n===combat.round && combat.started)await send(combat,combat.combatant,n,'start')
  }))
  showDialog(dialog)
}

export function registerTurns(){
  const {Hooks,game}=globalThis
  Hooks.on('renderCombatTracker',(tracker,element)=>{
    const combat=tracker.viewed
    if(!game.user.isGM || !combat)return
    const phase=phaseAt(combat,Math.max(1,combat.round)).mode
    const control=button('Round Phase · '+(phase==='unset'?'Choose':phase[0].toUpperCase()+phase.slice(1)),()=>configure(combat))
    control.dataset.muttsPhase=''
    const header=element.querySelector('.combat-tracker-header')
    const old=header?.querySelector('[data-mutts-phase]')
    if(old)old.replaceWith(control)
    else header?.append(control)
  })
  Hooks.on('combatTurnChange',async(combat,previous,next)=>{
    for(const dialog of document.querySelectorAll('.mutts-turn-prompts [data-prompt]')){
      const prompt=game.messages.get(dialog.dataset.prompt)?.getFlag('mutts','turnPrompt')
      if(prompt && !current(prompt))dialog.close()
    }
    if(!game.user.isActiveGM || !combat.started || !(next.round>previous.round || (next.round===previous.round && next.turn>previous.turn)))return
    const outgoing=combat.combatants.get(previous.combatantId),incoming=combat.combatants.get(next.combatantId)
    const round=next.round, priorRound=previous.round
    if(incoming && round>(combat.getFlag('mutts','latestTurn')?.[incoming.id]??0))
      await combat.setFlag('mutts','latestTurn.'+incoming.id,round)
    if(priorRound && outgoing)await send(combat,outgoing,priorRound,'end')
    if(incoming)await send(combat,incoming,round,'start')
  })
  Hooks.on('createChatMessage',message=>{
    const t=message.getFlag('mutts','turnPrompt')
    if(!t || game.user.id!==t.assignee || !current(t))return
    const dialog=sheetDialog(t.name+' · Turn '+(t.type==='start'?'Start':'End'))
    dialog.append(reminder(t,dialog),button('Later',()=>dialog.close()))
    let stack=document.querySelector('.mutts-turn-prompts')
    if(!stack){
      stack=el('div');stack.className='mutts-turn-prompts'
      document.body.append(stack)
    }
    dialog.dataset.prompt=message.id
    stack.append(dialog)
    dialog.onclose=()=>{dialog.remove();if(!stack.children.length)stack.remove()}
    dialog.show()
  })
  Hooks.on('renderChatMessageHTML',(message,element)=>{
    const t=message.getFlag('mutts','turnPrompt')
    if(t && message.isContentVisible)element.querySelector('.message-content')?.replaceChildren(reminder(t))
  })
}
