// SRD, Flaw Tags. Only a primary effect receipt describes an incoming occurrence.
export function effectIndex(messageId,key,roll){
  if(!key.startsWith(messageId+'_'))return
  const match=/^(0|[1-9]\d*)(?:_([a-f0-9]{16}))?$/.exec(key.slice(messageId.length+1))
  if(!match)return
  const index=Number(match[1]),effect=roll.effects?.[index]
  if(effect && (!match[2] || (roll.removals || roll.multiremoval) && effect.action==='remove'))return index
}

export { matchesIncoming, matchesUse } from '@mutts/core/library/flaw-events'

// A mixed, incomplete or private resolution does not establish a single Skill-wide outcome.
export function skillOutcome(roll,results,complete){
  if(roll.delay?.released && roll.delay.noEligibleTargets)return 'failure'
  if(roll.tableOutcome)return ['Success','Failure'].includes(roll.tableOutcome)?roll.tableOutcome.toLowerCase():undefined
  // On-turn Universal rolls can cross zero after Support or Opposition.
  if(roll.taskRoll || roll.apRecipient || roll.healthTurn)return typeof roll.outcome==='boolean'?(roll.outcome?'success':'failure'):undefined
  if(!roll.effects?.length)return Number.isFinite(roll.degrees)?(roll.degrees<0?'failure':'success'):undefined
  if(!complete || !results.length)return
  const outcomes=new Set(results.map(r=>r.info?.effectOutcome))
  if(outcomes.size===1)return outcomes.values().next().value
}

// Preserve each row's position and its applied history when later effects qualify.
export function flawCardEntries(previous=[],matching,recorded){
  const remaining=new Map(matching.map(row=>[row.key,row]))
  const entries=[]
  for(const old of previous){
    const current=remaining.get(old.key)
    if(current || recorded(old.key))entries.push(current??old)
    remaining.delete(old.key)
  }
  return entries.concat([...remaining.values()])
}
