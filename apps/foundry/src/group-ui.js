import {registerCardContent} from './card-content.js'
import { inActiveCombat } from './encounter.js'
import { registerGroupControl } from './group-control.js'
import { button, choose, el, field, difficultyField, promptActions, sheetDialog, showDialog } from './controls.js'
import { characters, contributions, contributionTerms, participate, registerParticipation, titleOf } from './group-roll.js'
import { canManage, canRoll, groupCheck } from './group-check.js'
import { openCardPrompt } from './card-prompt.js'

function skillPicker(parent,actors,row,choices) {
  const actor=choices ? choose(parent,'Character',actors.map(a=>[a.id,a.name])) : null
  const skill=choose(parent,'Contributing Skill',[])
  const selected=()=>actor ? actors.find(a=>a.id===actor.value) : actors[0]
  parent.dataset.groupAccess=''
  parent.addEventListener('refreshGroup',()=>{
    if(!choices){
      // Assisting and Edit have a fixed Character, but its Skills change too.
      if(!characters(globalThis.game.user).includes(actors[0]))return parent.close()
      return refresh()
    }
    const prior=actor.value
    actors=choices()
    if(!actors.length)return parent.close()
    actor.replaceChildren(...actors.map(a=>new Option(a.name,a.id)))
    if(actors.some(a=>a.id===prior))actor.value=prior
    else {
      actor.prepend(new Option('Choose a Character…',''))
      actor.value=''
    }
    refresh()
  })
  function refresh() {
    // Seed an edit once. A cleared selection must stay empty on later updates.
    const previous=skill.options.length ? skill.value : row?.unavailable ? '' : row?.key
    skill.disabled=!selected()
    const options=selected()?contributions(selected()):[]
    skill.replaceChildren(...options.map(o=>new Option(o.label+' · '+o.value.total,o.key)))
    if(options.some(o=>o.key===previous))skill.value=previous
    else if(previous!==undefined || row?.unavailable) {
      skill.prepend(new Option('Choose a replacement…',''))
      skill.value=''
    }
  }
  if(actor)actor.onchange=refresh
  refresh()
  return ()=>{
    if(!selected() || inActiveCombat(selected()))throw new Error('Choose an available Character.')
    if(!skill.value)throw new Error('Choose an available Skill.')
    return {actor:selected().id,key:skill.value}
  }
}

export function createRoll(actor) {
  const {game}=globalThis
  if(actor ? !actor.isOwner || actor.type!=='character' || inActiveCombat(actor) : !game.user.isGM)return
  const dialog=sheetDialog(actor?'Assisting Skill Roll':'Group Skill Roll',actor?.name??game.user.name)
  const pick=actor && skillPicker(dialog,[actor])
  const text=field(dialog,'Description · Optional','')
  text.maxLength=90
  text.placeholder='Cross the ravine together'
  const difficulty=difficultyField(dialog)
  dialog.append(promptActions(dialog,button('Create Roll',async()=>{
    await participate({job:'create',...pick?.(),description:text.value,difficulty:Number(difficulty.value)})
    dialog.close()
  })))
  showDialog(dialog)
}

function contribution(message,state,actors,row,choices) {
  const dialog=sheetDialog('Contribute a Skill',titleOf(state))
  if(state.description)dialog.append(el('p',state.description))
  if(!choices)dialog.append(el('strong',actors[0].name))
  const pick=skillPicker(dialog,actors,row,choices)
  const submit=button(row?'Update Contribution':'Join Roll',async()=>{
    await participate({id:message.id,job:'join',...pick()})
    dialog.close()
  })
  dialog.append(promptActions(dialog,submit))
  showDialog(dialog)
}

function invite(message,players) {
  const dialog=sheetDialog('Request Participation',titleOf(message.getFlag('mutts','groupRoll')))
  dialog.dataset.groupAccess=''
  const list=el('div'),note=el('small')
  const checked=new Set(players().map(user=>user.id))
  const selected=()=>players().filter(user=>checked.has(user.id)).map(user=>user.id)
  const send=button('Send Requests',async()=>{
    const users=selected()
    if(!users.length)return refresh()
    await participate({id:message.id,job:'invite',users})
    dialog.close()
  })
  function refresh(){
    const eligible=players()
    for(const id of checked)if(!eligible.some(u=>u.id===id))checked.delete(id)
    list.replaceChildren()
    for(const user of eligible){
      const line=el('div'),check=el('input')
      line.className='group-person'
      check.type='checkbox'
      check.checked=checked.has(user.id)
      check.setAttribute('aria-label',user.name)
      check.onchange=()=>{
        if(check.checked)checked.add(user.id)
        else checked.delete(user.id)
        send.disabled=!checked.size
      }
      const caption=el('b',user.name)
      if(user.character?.visible)caption.append(el('small',user.character.name))
      line.append(check,caption,el('small','Connected'))
      list.append(line)
    }
    note.textContent=eligible.length?'':'No connected players have an eligible Character.'
    note.hidden=!!eligible.length
    send.disabled=!checked.size
  }
  dialog.append(list,note,promptActions(dialog,send))
  dialog.addEventListener('refreshGroup',refresh)
  refresh()
  showDialog(dialog)
}

const signed=n=>n<0?'− '+Math.abs(n):'+ '+n
function summary(state,check) {
  const body=el('section')
  body.className='group-contributions'
  if(state.description)body.append(el('b',state.description))
  body.append(el('small','Difficulty Modifier · '+signed(state.difficulty)))
  body.append(el('strong','Contributions · '+state.rows.length))
  for(const r of [...state.rows,...state.invites]) {
    const line=el('div'), name=el('b',r.name)
    line.className='group-person'
    name.append(el('small',r.actor ? r.label+(r.unavailable?' · Unavailable':r===check.roller?' · Roller':'') : r.pending?'Invited':'Declined'))
    line.append(name)
    if(r.actor && !r.unavailable)line.append(el('strong',r.total))
    body.append(line)
  }
  if(!state.rows.length)body.append(el('small','Waiting for contributions.'))
  if(state.rows.length>=2 && check.roller) {
    const box=el('div'), line=el('div')
    line.className='group-person'
    box.className='group-total'
    line.append(el('b','Adjusted Skill Total'),el('strong',check.total))
    box.append(line,el('small',check.roller.name+' · '+check.roller.total+' '+signed(check.bonus)+' '+signed(state.difficulty)),
      el('small','Contributions · '+check.sum+' ÷ 5 = '+check.bonus))
    body.append(box)
  }
  return body
}

function groupCard(message,state) {
  const {game}=globalThis, user=game.user
  const card=el('article'), actions=el('div')
  card.className='mutts-chat'
  actions.className='group-actions'
  const check=groupCheck(state.rows,state.initiator,state.chosen,state.difficulty)
  const manager=canManage(state,user)
  const send=(job,extra)=>participate({id:message.id,revision:state.revision,job,...extra})
  function action(label,fn,primary=false) {
    const node=button(label,fn)
    if(primary)node.className='primary'
    actions.append(node)
    return node
  }
  const content=summary(state,check)
  card.append(el('h3',titleOf(state)),content)
  if(state.phase==='cancelled') {card.append(el('small','Roll Cancelled'));return card}
  if(state.phase==='open') {
    // An unused Character can join or leave combat without changing the
    // contribution rows. Refresh locally on every open chat and prompt copy.
    card.dataset.groupAccess=''
    function eligibleButton(node,eligible){
      function refresh(){
        node.hidden=node.disabled=!eligible()
      }
      card.addEventListener('refreshGroup',refresh)
      refresh()
      return node
    }
    const unused=()=>{
      const live=message.getFlag('mutts','groupRoll')
      if(live?.phase!=='open'||(!user.isGM && live.rows.some(r=>r.user===user.id)))return []
      return characters(user).filter(a=>!live.rows.some(r=>r.actor===a.id))
    }
    const own=state.rows.filter(r=>r.user===user.id)
    const invitations=state.invites.filter(i=>i.pending)
    const invited=invitations.some(i=>i.user===user.id)
    const lines=content.querySelectorAll('.group-person')
    state.rows.forEach((r,index)=>{
      const actor=game.actors.get(r.actor)
      if(actor && r.user===user.id)lines[index].append(eligibleButton(
        button('Edit',()=>contribution(message,state,[actor],r)),()=>characters(user).includes(actor)))
      if(r.actor!==state.initiator && (manager || r.user===user.id))
        lines[index].append(button(r.user===user.id?'Withdraw':'Remove',()=>send('withdraw',{actor:r.actor})))
    })
    if(!own.length || user.isGM)eligibleButton(action('Join Roll',()=>{
      const choices=unused()
      if(choices.length)contribution(message,state,choices,undefined,unused)
    },invited),()=>unused().length)
    if(invited)action('Decline',()=>send('decline'))
    if(manager){
      state.invites.forEach((i,index)=>{
        if(i.pending)lines[state.rows.length+index].append(button('Cancel Request',()=>send('dismiss',{user:i.user})))
      })
      const players=()=>{
        const live=message.getFlag('mutts','groupRoll')
        if(live?.phase!=='open')return []
        return game.users.filter(u=>u.active && u.id!==user.id && characters(u).length &&
          !live.rows.some(r=>r.user===u.id) && !live.invites.some(i=>i.pending && i.user===u.id))
      }
      eligibleButton(action('Request Participation',()=>invite(message,players)),()=>players().length)
      const lead=check.eligible.length>1 && choose(card,'Choose Roller',check.eligible.map(r=>[r.actor,r.name]))
      if(lead){
        lead.value=check.roller.actor
        lead.onchange=()=>{
          const next=groupCheck(state.rows,state.initiator,lead.value,state.difficulty)
          const lines=content.querySelectorAll('.group-person b small')
          state.rows.forEach((r,i)=>{lines[i].textContent=r.label+(r===next.roller?' · Roller':'')})
          content.querySelector('.group-total').replaceWith(summary(state,next).querySelector('.group-total'))
        }
      }
      action('Finalize Contributions',()=>send('finalize',{chosen:lead?.value??check.roller?.actor}),true).disabled=
        state.rows.length<2 || invitations.length>0 || !check.roller
    }
    if(manager || invited)card.dataset.resolutionPending=''
  }else if(state.phase==='ready'){
    if(manager)action('Reopen',()=>send('reopen'))
    if(canRoll(state,user)){
      const mode=choose(card,'Roll Mode',[['ordinary','Ordinary'],['advantage','Advantage'],['disadvantage','Disadvantage']])
      const actor=globalThis.game.actors.get(check.roller.actor)
      const option=actor?.isOwner && contributions(actor).find(o=>o.key===check.roller.key)
      const terms=option && contributionTerms(option)
      if(terms?.costs.length)card.append(el('small',terms.costs.join(' · ')))
      const timing=terms?.flexible && choose(card,'Resolve',[['now','Immediately'],['later','Delay']])
      if(terms?.turns)card.append(el('small','Delayed '+terms.turns+' · No turn clock outside combat'))
      action('Roll D100',()=>send('roll',{mode:mode.value,...(timing && {timing:timing.value})}),true)
      card.dataset.resolutionPending=''
    }else card.append(el('small','Waiting for '+check.roller.name+' to roll.'))
  }
  if(manager) {
    const more=el('details')
    more.append(el('summary','Roll Options'),button('Cancel Roll',()=>send('cancel')))
    card.append(more)
  }
  card.append(actions)
  return card
}

export function registerGroupRolls() {
  const {game,Hooks}=globalThis
  registerParticipation()
  const documents=['Actor','Item','ActiveEffect','Combatant','Combat']
  const changes=documents.flatMap(type=>['create','update','delete'].map(action=>action+type))
  for(const hook of [...changes,'userConnected','updateUser','updateChatMessage']){
    Hooks.on(hook,()=>{
      for(const node of document.querySelectorAll('[data-group-access]'))
        node.dispatchEvent(new globalThis.Event('refreshGroup'))
    })
  }
  registerGroupControl(Hooks,game,()=>createRoll())
  registerCardContent(Hooks,(message,element)=>{
    const state=message.getFlag('mutts','groupRoll')
    if(!state || !message.author?.isGM || !message.visible || !message.isContentVisible)return
    if(state.phase==='result'){
      const detail=el('details')
      detail.append(el('summary','Contributions · '+state.rows.length),summary(state,groupCheck(state.rows,state.initiator,state.chosen,state.difficulty)))
      element.querySelector('.mutts-chat')?.append(detail)
    }else element.querySelector('.message-content')?.replaceChildren(groupCard(message,state))
  })
  const last=new Map()
  function prompt(message){
    const state=message.getFlag('mutts','groupRoll')
    if(!state || !message.author?.isGM)return
    const id=game.user.id
    const reason=state.phase==='open' ? state.invites.some(i=>i.user===id && i.pending)?'invited':state.rows.some(r=>r.user===id && r.unavailable)?'replace':state.creator===id?'creator':''
      : state.phase==='ready' && state.rows.some(r=>r.actor===state.chosen && r.user===id)?'roller':''
    const roll=message.getFlag('mutts','rollCard')
    if(state.phase==='result' && roll?.criticalChoiceRequired && (roll.degrees<0 || roll.pendingCritical) && !roll.criticalChoice && game.user.isActiveGM &&
        last.get(message.id)!=='critical'){
      last.set(message.id,'critical')
      void openCardPrompt(message,true)
      return
    }
    const previous=last.get(message.id)
    if(previous==='critical' && !roll?.criticalChoice)return
    last.set(message.id,reason)
    if(reason && previous!==reason)void openCardPrompt(message,true)
  }
  Hooks.on('createChatMessage',prompt)
  Hooks.on('updateChatMessage',prompt)
  Hooks.on('deleteChatMessage',message=>last.delete(message.id))
}
