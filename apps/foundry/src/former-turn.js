import {phaseAt} from './combat-phases.js'

// Capture the tie order while Foundry still has the previous turn list.
// Never create a replacement combatant, grant AP or fire ordinary turn events.
export function formerSlot(member){
  const {turns,round,turn}=member.parent
  const index=turns.findIndex(c=>c.id===member.id)
  const before=turns.slice(0,Math.max(0,index)).filter(c=>c.initiative===member.initiative).map(c=>c.id)
  return {initiative:member.initiative??null,before,first:round+Number(index>=0 && index<=turn)}
}

export function advanceFormer(combat,id,clock,incoming,round,onGrant){
  const slot=clock.removed
  const passed=incoming && ((incoming.initiative??-Infinity)<(slot.initiative??-Infinity) ||
    (incoming.initiative===slot.initiative && !slot.before.includes(incoming.id)))
  // A former last turn is crossed on entry to the next round.
  const through=passed?round:round-1
  let count=clock.count
  for(let r=Math.max(clock.round+1,slot.first);r<=through;r++){
    const phase=phaseAt(combat,r)
    if(phase.mode==='normal' || (phase.mode==='surprise' && phase.granted?.includes(id))){
      count++
      onGrant?.(count,r)
    }
  }
  return {...clock,round:Math.max(clock.round,through),count}
}

// Compare the crossed rounds first. A removed last actor from the previous
// round acts before a faster actor at the start of this one.
export function compareFormer(a,b){
  return a.round-b.round || (b.slot.initiative??-Infinity)-(a.slot.initiative??-Infinity) ||
    (a.slot.before.includes(b.id)?1:b.slot.before.includes(a.id)?-1:0)
}
