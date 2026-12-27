import {button, choose, el, field, promptActions, sheetDialog, showDialog} from './controls.js'

// Scope Deployment restrictions to actual members of a started encounter.
export function deploying(doc){
  const actor=doc?.actor??doc
  const combats=Array.from(globalThis.game?.combats??[])
  const current=globalThis.game?.combat
  if(current&&!combats.includes(current))combats.unshift(current)
  const members=combats.filter(c=>c.started && Array.from(c.combatants??[]).some(m=>
    actor?.uuid && m.actor?.uuid===actor.uuid && !m.token?.getFlag?.('mutts','independentItem')))
  const combat=members.find(c=>c===current)??members.find(c=>c.active)??members[0]
  return combat?.round===1
}

export function roundSchedule(granted) {
  return granted?.length
    ? {1:{mode:'deployment'},2:{mode:'surprise',granted},3:{mode:'normal'}}
    : {1:{mode:'deployment'},2:{mode:'normal'}}
}

export function phaseAt(combat,round) {
  const saved=combat.getFlag('mutts','roundPhases')??{}
  return saved[round]??{mode:round<=1?'deployment':'normal'}
}

const starting=new WeakMap()
export function startWithSchedule(combat,start) {
  if(starting.has(combat))return starting.get(combat)
  const pending=reviewStart(combat,start).finally(()=>starting.delete(combat))
  starting.set(combat,pending)
  return pending
}

async function reviewStart(combat,start) {
  if(!globalThis.game.user.isGM || combat.started)return combat
  if(combat.getFlag('mutts','roundPhases')?.[1])return start()
  const dialog=sheetDialog('Is There a Surprise Round?')
  const choice=choose(dialog,'Surprise Round',[['no','No'],['yes','Yes']])
  const list=el('fieldset')
  list.className='turn-roster'
  list.append(el('legend','Grant a Surprise Turn'))
  const boxes=combat.turns.filter(c=>c.actor && !c.token?.getFlag('mutts','independentItem'))
    .map(c=>[c.id,field(list,c.name,false,'checkbox')])
  const note=el('p')
  function refresh(){
    list.hidden=choice.value==='no'
    note.textContent=list.hidden?'Round 1 is Deployment. Normal rounds begin in Round 2.':
      'Round 1 is Deployment. Selected combatants take turns in Round 2. Normal rounds begin in Round 3.'
  }
  choice.onchange=refresh
  refresh()
  let schedule
  dialog.append(note,list,promptActions(dialog,button('Start Combat',()=>{
    const granted=boxes.filter(([id,box])=>box.checked && combat.combatants.has(id)).map(([id])=>id)
    if(choice.value==='yes' && !granted.length)throw new Error('Select at least one combatant for the Surprise Round.')
    schedule=roundSchedule(choice.value==='yes'?granted:[])
    dialog.close()
  })))
  const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}))
  showDialog(dialog)
  await closed
  if(!schedule || combat.started)return combat
  // Build 370 passes this mutable update to combatStart immediately before its native update.
  const hook=globalThis.Hooks.on('combatStart',(doc,data)=>{
    if(doc===combat)data['flags.mutts.roundPhases']=schedule
  })
  try{return await start()}finally{globalThis.Hooks.off('combatStart',hook)}
}

export function navigateSurprise(combat,data,options){
  const phase=phaseAt(combat,data.round)
  if(phase.mode!=='surprise' || data.turn==null)return
  const direction=options.direction
  if(direction!==1 && direction!==-1)return
  let i=data.turn
  for(;i>=0 && i<combat.turns.length;i+=direction){
    const c=combat.turns[i]
    if(phase.granted?.includes(c.id) && c.actor && !c.token?.getFlag('mutts','independentItem') && !(combat.settings.skipDefeated && c.isDefeated))break
  }
  if(i<0 || i>=combat.turns.length){
    data.round+=direction
    i=direction<0?combat.turns.length-1:0
    if(direction>0 && combat.settings.skipDefeated)i=Math.max(0,combat.turns.findIndex(c=>!c.isDefeated))
  }
  data.turn=i
  options.worldTime.delta=combat.getTimeDelta(combat.round,combat.turn,data.round,i)
}
