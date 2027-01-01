import {itemHeader} from './play-read.js'
import {combatFor,memberFor,needsDeployment} from './encounter.js'
import {button, choose, el, field, promptActions, sheetDialog, showDialog} from './controls.js'

// Scope Deployment restrictions to actual members of a started encounter.
export function deploying(doc){
  const combat=combatFor(doc)
  return !!combat && (combat.round===1 || needsDeployment(memberFor(doc,doc?.token,combat),combat))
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

export function participates(combat,c,round){
  if(!c?.actor || c.token?.getFlag('mutts','independentItem') || alreadyActed(combat,c,round))return false
  const phase=phaseAt(combat,round)
  return phase.mode==='normal'||(phase.mode==='surprise' && phase.granted?.includes(c.id))
}

// The Player may see the new turn before the active GM commits its clock.
// Count this start exactly once, including a granted Surprise turn.
export function dueOnTurn(combat,caster,turns) {
  const clock=combat.getFlag('mutts','effectClock')?.[caster.id]
  const starting=combat.combatant===caster && participates(combat,caster,combat.round) &&
    (clock?.round??0)<combat.round
  return (clock?.count??0)+turns+Number(starting)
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

// Combat Rules · one turn per combatant per round. Recreating a tracker
// entry keeps its token identity. Two tokens of one Actor remain distinct.
export function turnIdentity(c) {
  return c?.tokenId && c.sceneId ? [c.sceneId,c.tokenId,c.actorId].join('_') : undefined
}
export function alreadyActed(combat,c,round) {
  const key=turnIdentity(c)
  const grant=key && combat.getFlag('mutts','tokenTurns')?.[key]
  return grant?.round===round && grant.member!==c.id
}

export function navigateSurprise(combat,data,options){
  const phase=phaseAt(combat,data.round)
  if(data.turn==null || phase.mode==='deployment')return
  if(phase.mode!=='surprise' && !alreadyActed(combat,combat.turns[data.turn],data.round))return
  const direction=options.direction
  if(direction!==1 && direction!==-1)return
  let i=data.turn
  for(;i>=0 && i<combat.turns.length;i+=direction){
    const c=combat.turns[i]
    if(alreadyActed(combat,c,data.round) || (combat.settings.skipDefeated && c.isDefeated))continue
    if(phase.mode!=='surprise' || (phase.granted?.includes(c.id) && c.actor && !c.token?.getFlag('mutts','independentItem')))break
  }
  if(i<0 || i>=combat.turns.length){
    data.round+=direction
    i=direction<0?combat.turns.length-1:0
    if(direction>0 && combat.settings.skipDefeated)i=Math.max(0,combat.turns.findIndex(c=>!c.isDefeated))
  }
  data.turn=i
  options.worldTime.delta=combat.getTimeDelta(combat.round,combat.turn,data.round,i)
}

// Combat Rules · Action Points. The Manual Reaction setting still uses
// tracker membership. A map token by itself never enables an AP pool.
export function canHoldAP(doc,c=combatFor(doc)){
  if(!c?.started || c.active===false || c.round===1)return false
  const m=memberFor(doc,doc?.token,c)
  if(!m || needsDeployment(m,c))return false
  if(m?.isDefeated && !doc.actor)return false
  if(doc.actor && doc.system?.portable){
    const id=itemHeader(doc).id
    if(doc.actor.getFlag('mutts','placements')?.[c.id]?.children?.[id]===null)return false
  }
  return true
}
