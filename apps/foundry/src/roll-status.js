import {recordedOnCard} from './card-row.js'

// SRD edition 42 → Criticals and [Automatic]. Use the Tags at roll time.
export function gmChoosesCritical(roll){
  return roll.degrees<0 || roll.automatic===true
}

// Skill Rules → costs and end-of-scene cleanup. Keep older rolls readable.
export function rollExpired(roll){
  if(roll?.sceneRevision===undefined)return false
  const user=globalThis.fromUuidSync(roll.roller)
  const actor=user?.actor??user
  return !!actor && (actor.getFlag('mutts','cleanupRevision')??'initial')!==roll.sceneRevision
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
  if(rollExpired(roll))throw new Error('This scene has ended.')
  if(roll && /^\d/.test(key.slice(message.id.length+1)) && outstanding(message,roll))
    throw new Error('Pay the Skill costs first.')
}
