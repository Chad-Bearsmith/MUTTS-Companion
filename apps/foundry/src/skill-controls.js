import {skillAvailability} from '@mutts/core/library/skill-availability'
import {el,button,sheetDialog,showDialog} from './controls.js'
import {matchesTableEvent,tableFields,defaultTableEvent} from '@mutts/core/library/reactions'
import {choose,field} from './controls.js'
import {responseShortcut} from './responses.js'
import {icon} from './icons.js'
import {openCardPrompt} from './card-prompt.js'
import {rollExpired,outstanding} from './roll-status.js'
import {reviewedCritical} from './critical.js'
import {pendingEffects} from './transfer-rules.js'
import {casterCombats,casterEncounter} from './turns.js'
import {currentScope,storedState} from './play.js'
import {declaredLabels} from './roll-targets.js'

// A Shared Skill has one portable id, but each roller has separate costs and timing.
import {removed} from './zone-position.js'
import {deploying} from './combat-phases.js'
export function skillMessages(roller,id){
  return Array.from(globalThis.game.messages).flatMap(message=>{
    const roll=message.flags?.mutts?.rollCard
    if(roll?.roller!==roller.uuid || roll.skillId!==id || rollExpired(roll))return []
    return [{message,roll}]
  })
}

export function availability(roller,entry,state,history){
  const combat=casterEncounter(casterCombats(roller.uuid))
  const last=combat && (history??skillMessages(roller,entry.id)).filter(({roll})=>roll.cooldown?.combat===combat.id).at(-1)?.roll.cooldown.round
  return skillAvailability(entry,state,combat?.round,last)
}

export function unresolved(history){
  const rows=[]
  for(const [index,{message,roll}] of history.entries()){
    if(!message.visible || !message.isContentVisible || message.getFlag('mutts','groupRoll'))continue
    // Read the same receipts as Transfer Skill, without rendering chat history.
    const flags=message.flags.mutts, reviewed=reviewedCritical(message,roll)
    if(outstanding(message,reviewed) || pendingEffects(message.id,reviewed,flags.selectedRecipients,Object.values(flags.history??{}),flags.removals))
      rows.unshift({message,roll:reviewed,number:index+1})
  }
  return rows
}

// Cleanup expires the same visible, unresolved cards as the pending-use picker.
export function hasPendingUses(actor) {
  const docs = [actor, ...actor.items]
  if (docs.some(doc => Object.keys(doc.getFlag('mutts', 'delayedEffects') ?? {}).length)) return true
  const rollers = new Set(docs.map(doc => doc.uuid))
  return globalThis.game.messages.some(message => {
    const roll = message.flags?.mutts?.rollCard
    return roll?.sceneRevision !== undefined && rollers.has(roll.roller) && !rollExpired(roll) &&
      unresolved([{ message, roll }]).length > 0
  })
}

function statusText(status){
  if(status.expended)return 'All Uses expended'
  return [status.depleted?'Charges depleted':'',status.locked?'On cooldown until Round '+status.ready:''].filter(Boolean).join(' · ')
}

async function offer(roller,card,start,returning=false){
  const history=skillMessages(roller,card.portableId)
  const uses=unresolved(history)
  const status=availability(roller,card.entry,currentScope(roller).state,history)
  const spent=card.spent||status.expended
  if(!uses.length){
    if(!returning&&!spent)start()
    return
  }
  const dialog=sheetDialog('Pending Uses',roller.name+' · '+card.name)
  const list=el('div')
  list.className='pending-uses'
  for(const {message,roll,number} of uses){
    const row=button('',async()=>{dialog.close();await openCardPrompt(message,false,()=>offer(roller,card,start,true))})
    const summary=el('span')
    const round=roll.useRound??roll.cooldown?.round
    const delay=roll.delay&&!roll.delay.released
    const labels=await declaredLabels(message,roll)
    summary.append(el('small',(round?'Round '+round+' · ':'')+'Use '+number),
      el('strong',labels.join(', ')||'At the Table'),
      el('small',delay?roll.delay.when:'Skill Total '+roll.total+' · '+(roll.degrees<0?'Failure ':'Initial DoS ')+roll.degrees))
    const state=el('b',delay?'Delayed':roll.criticalChoiceRequired&&!roll.criticalChoice?'Critical':'Ready')
    if(delay)state.className='waiting'
    row.append(summary,state,el('span','›'))
    list.append(row)
  }
  dialog.append(list)
  const notice=statusText(status)
  if(notice)dialog.append(el('small',notice))
  const footer=el('footer'),next=button('New Roll',()=>{dialog.close();start()})
  footer.className='actions'
  next.className='primary';next.disabled=spent||deploying(roller)
  next.insertAdjacentHTML('afterbegin',icon('die'))
  footer.append(button('Close',()=>dialog.close()),next)
  dialog.append(footer)
  showDialog(dialog)
}

// Use an event on the live control, so closed sheets leave no global listeners.
export function registerSkillControls(){
  const refresh=message=>{
    const roll=message?.flags?.mutts?.rollCard
    for(const node of document.querySelectorAll('.mutts-desk [data-skill-action]')){
      if(!roll || (node.dataset.roller===roll.roller && node.dataset.skillAction===roll.skillId))
        node.dispatchEvent(new globalThis.Event('refreshSkill'))
    }
  }
  for(const hook of ['createChatMessage','updateChatMessage','deleteChatMessage'])
    globalThis.Hooks.on(hook,message=>{if(message.flags?.mutts?.rollCard)refresh(message)})
  for(const hook of ['updateCombat','deleteCombat','createCombatant','deleteCombatant'])globalThis.Hooks.on(hook,()=>refresh())
}

function tableTrigger(root,cards){
  const dialog=sheetDialog('Declare Trigger','At the Table')
  const fields=el('section'),list=el('section')
  const event={...defaultTableEvent}
  dialog.append(fields,el('small','Check range, conditions and individual outcomes at the table. Results stay unlinked.'),list)
  function update(){
    list.replaceChildren()
    for(const card of cards){
      if(!matchesTableEvent(card.entry,event))continue
      const control=Array.from(root.querySelectorAll('[data-skill-action]')).find(n=>n.dataset.skillAction===card.portableId)
      if(!control)continue
      const use=button(card.name,()=>{dialog.close();control.click()})
      use.disabled=control.disabled
      list.append(use)
    }
    if(!list.children.length)list.append(el('small','No matching Reactions.'))
  }
  function render(){
    fields.replaceChildren()
    for(const {key,label,values} of tableFields(event,cards.map(c=>c.entry))){
      const input=values?choose(fields,label,values.map(v=>[v,v||'Unknown'])):field(fields,label,event[key])
      input.value=event[key]
      input.addEventListener(values?'change':'input',()=>{
        event[key]=input.value
        if(key==='kind'){Object.assign(event,{tag:'',initial:'',origin:'Other'});render()}
        update()
      })
    }
  }
  render()
  update()
  showDialog(dialog)
}

export function bindSkills(root,roller,cards,editable){
  const reactions=cards.filter(c=>c.entry?.function==='Reaction')
  if(editable&&reactions.length){
    const heading=root.querySelector('[data-panel="Combat"] .heading')
    const tracked=globalThis.game.combat?.started&&globalThis.game.settings?.get?.('mutts','reactionMode')!=='Manual'
    if(heading)heading.append(tracked?responseShortcut(roller):button('Declare Trigger',()=>tableTrigger(root,reactions)))
  }
  for(const node of root.querySelectorAll('[data-skill-action]')){
    const card=cards.find(c=>c.portableId===node.dataset.skillAction)
    node.dataset.roller=roller.uuid
    function refresh(){
      const history=skillMessages(roller,card.portableId)
      const status=availability(roller,card.entry,card.playState,history)
      const uses=unresolved(history)
      const spent=card.spent||status.expended
      const glyph=spent?'expended':status.depleted?'depleted':status.locked?'cooldown':'die'
      node.innerHTML=icon(glyph)
      node.dataset.state=glyph
      if(glyph==='cooldown')node.append(String(status.ready))
      if(uses.length){
        const count=el('span',String(uses.length));count.className='pending-count'
        node.append(count)
      }
      const title=[uses.length?uses.length+' pending '+(uses.length===1?'use':'uses'):'Roll',card.name,statusText(status)].filter(Boolean).join(' · ')
      node.title=title;node.setAttribute('aria-label',title)
      node.disabled=removed(roller)||(spent||deploying(roller))&&!uses.length
      const timing=node.closest('.skill').querySelector('[data-last-use]')
      if(timing)timing.textContent=status.ready!==undefined?'Last used in Round '+status.last+' · Available in Round '+status.ready:''
    }
    node.addEventListener('refreshSkill',refresh)
    void refresh()
    node.chooseRoll=start=>offer(roller,card,start)
  }
  if(!editable)return
  for(const group of root.querySelectorAll('[data-skill-counter]')){
    const input=group.querySelector('input')
    async function update(delta){
      const {state}=currentScope(roller)
      const tracker=state.trackers.find(t=>t.id===group.dataset.skillCounter&&t.automatic)
      const count=delta?tracker?.count+delta:input.valueAsNumber
      if(!tracker || !Number.isSafeInteger(count) || count<0 || count>tracker.resetTo){
        if(tracker)input.value=tracker.count
        throw new Error('Enter a whole number within the counter range.')
      }
      tracker.count=count
      const stored=JSON.parse(roller.system.portable)
      storedState(roller,stored).trackers=state.trackers
      await roller.update({'system.portable':JSON.stringify(stored)})
    }
    const run=delta=>update(delta).catch(error=>globalThis.ui.notifications.error(error.message))
    input.onchange=()=>run(0)
    input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();input.blur()}}
    for(const step of group.querySelectorAll('button'))step.onclick=()=>run(Number(step.dataset.step))
  }
}
