// SRD · Targeting. Track combat membership separately from range, visibility
// and Zone placement. A noncombatant on the scene can still be targeted.
import {selectionId,stableId} from './card-history.js'
import {removed,tokenDoc} from './zone-position.js'
import {outstanding,rollExpired} from './roll-status.js'
import {pendingEffects} from './transfer-rules.js'

export function inEncounter(combat,doc,token){
  if(!doc || token?.flags?.mutts?.removed || removed(doc,combat))return false
  const actor=doc.actor??doc
  return Array.from(combat.combatants??[]).some(member=>{
    const link=member.token?.flags?.mutts?.independentItem
    if(link)return link===doc.uuid
    if(token && !doc.actor && member.token?.uuid)return member.token.uuid===token.uuid
    return member.actor?.uuid===actor.uuid
  })
}

// A token can stay on the canvas after deletion of its Combatant. Check
// membership again before opening a Reaction or committing a recipient effect.
export function departed(roll,key,doc,uuid,combat=globalThis.game?.combat){
  if(!combat?.started || !roll.eventScope?.startsWith(combat.id+'/') || !roll.combatMembers?.includes(key))return false
  const token=uuid && globalThis.fromUuidSync?.(uuid)
  return !inEncounter(combat,tokenDoc(token)??doc,token)
}

export function trackedSelections(targets,ids,combat=globalThis.game.combat){
  if(!combat?.started)return []
  return targets.flatMap(({target,environment},i)=>{
    if(environment)return []
    const value=globalThis.fromUuidSync(target)
    const token=value?.documentName==='Token'?value:undefined
    const link=token?.flags?.mutts?.independentItem
    const doc=link?globalThis.fromUuidSync(link):token?.actor??value
    return inEncounter(combat,doc,token)?[ids[i]]:[]
  })
}

// Produce one private-ID receipt for each outstanding effect or Remove pick.
// Keep completed effects and environmental targets separate.
export async function absentReceipts(message,available){
  const {rollCard:roll,selectedRecipients,history={},removals}=message.flags.mutts
  const records=Object.values(history),changes={}
  for(const [id,selected] of Object.entries(selectedRecipients??{})){
    if(!selected || available.has(id) || roll.environmentTargets?.includes(id))continue
    for(const [i,effect] of roll.effects.entries()){
      const picks=effect.action==='remove'?(roll.removals?.[id]?.[i]??removals?.[id]?.[i]):undefined
      for(const pick of picks??[null]){
        const key=message.id+'_'+i+(pick?'_'+pick:'')
        if(records.some(r=>r.key===key && r.selectionIds?.includes(id)))continue
        const transaction=await stableId(key+'/absent/'+id)
        changes['flags.mutts.history.'+transaction]={key,selectionIds:[id],label:'Failed',
          details:'Failed · Target left combat',effectOutcome:'failure'}
      }
    }
  }
  return changes
}

const resolving=new WeakSet()
export async function settleDeparted(message,combat,held){
  const flags=message.flags?.mutts,roll=flags?.rollCard
  if(!roll?.eventScope?.startsWith(combat.id+'/') || !roll.declaredTargets?.length ||
    !roll.effects?.length || !flags.selectedRecipients || resolving.has(message) ||
    roll.delay&&!roll.delay.released || roll.criticalChoiceRequired&&!roll.criticalChoice ||
    rollExpired(roll) || outstanding(message,roll) ||
    !pendingEffects(message.id,roll,flags.selectedRecipients,Object.values(flags.history??{}),flags.removals))return
  const scene=combat.scene??globalThis.game.scenes?.get(message.speaker?.scene)
  if(!scene?.tokens || message.speaker?.scene && scene.id!==message.speaker.scene)return
  resolving.add(message)
  try{
    const signature=()=>JSON.stringify([message.flags.mutts,Array.from(combat.combatants,c=>c.id),
      Array.from(scene.tokens,t=>[t.uuid,t.flags?.mutts?.removed])])
    const before=signature()
    const available=new Set()
    const include=async(uuid,doc,token)=>{
      if(!doc || removed(doc,combat) || token?.flags?.mutts?.removed)return
      const id=await selectionId(message,uuid)
      if(!roll.combatMembers?.includes(id)||inEncounter(combat,doc,token))available.add(id)
    }
    if(roll.selfTarget)await include(roll.roller,globalThis.fromUuidSync(roll.roller))
    await Promise.all(Array.from(scene.tokens,t=>{
      const link=t.flags?.mutts?.independentItem
      return include(t.uuid,link?globalThis.fromUuidSync(link):t.actor,t)
    }))
    const changes=await absentReceipts(message,available)
    if(!Object.keys(changes).length || await held(message) || signature()!==before || rollExpired(roll))return
    await message.update(changes)
  }finally{resolving.delete(message)}
}
