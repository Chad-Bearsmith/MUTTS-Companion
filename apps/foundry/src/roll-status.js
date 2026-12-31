import {memberFor,combatFor} from './encounter.js'
import {recordedOnCard} from './card-row.js'

// SRD edition 42 → Criticals and [Automatic]. Use the Tags at roll time.
export function gmChoosesCritical(roll){
  return roll.degrees<0 || roll.automatic===true
}

export function rollEncounter(roll){
  return roll?.encounterId??roll?.delay?.combat??roll?.apTurn?.combat??roll?.eventScope?.split('/')[0]
}

// SRD 53 · Order of Operations & Resolutions. Keep paid records readable.
// The first entry in a fight expires earlier tasks even if the scene continues.
// A combat receipt stays live while its caster is temporarily absent.
export function rollExpired(roll,ending){
  if(!roll?.roller || !globalThis.fromUuidSync)return false
  const user=globalThis.fromUuidSync(roll.roller)
  const actor=user?.actor??user
  if(!actor)return !!globalThis.game?.ready
  if(roll.sceneRevision!==undefined && (actor.getFlag?.('mutts','cleanupRevision')??'initial')!==roll.sceneRevision)return true
  const scope=rollEncounter(roll)
  const combats=globalThis.game?.combats
  if(scope && scope!=='table'){
    // A combat-end review needs to see what was pending at deletion.
    if(scope===ending)return false
    return !!combats?.get && !combats.get(scope)?.started
  }
  const last=actor.getFlag?.('mutts','combatEntry')?.id
  return !!(combatFor(actor) || combats?.some?.(c=>c.started && memberFor(actor,undefined,c)) ||
    (last && last!==roll.previousEncounter))
}

// New manual awards are checked before the die is rolled. A legacy, unclaimed
// manual award from before recovery cannot establish that it was rolled legally.
// Turn-bound awards are independently validated against the live turn.
export function staminaAwardIssue(actor, message, roll, defeated) {
  if (roll.staminaEligible === false || (!roll.staminaEligible && !roll.apTurn &&
      message.timestamp <= (actor.getFlag('mutts','lastRecovery') ?? 0))) return 'Stamina award expired.'
  if (defeated) return 'Cannot gain AP while Defeated.'
}

export function outstanding(message,roll){
  if(roll?.funding)return !roll.costReceipt
  if(roll?.sceneRevision===undefined)return false
  const user=globalThis.fromUuidSync(roll.roller)
  const paid=key=>recordedOnCard(message,key) || [user,user?.actor].some(doc=>doc?.getFlag('mutts','appliedCards')?.[key])
  return Boolean((roll.payment && !roll.payment.innate && !paid(message.id+'_payment')) ||
    roll.costs?.some((_,i)=>!paid(message.id+'_cost_'+i)))
}

export function checkRoll(message,key){
  const roll=message?.getFlag?.('mutts','rollCard')
  if(rollExpired(roll))throw new Error('This roll has expired.')
  if(roll && /^\d/.test(key.slice(message.id.length+1)) && outstanding(message,roll))
    throw new Error('Pay the Skill costs first.')
}
