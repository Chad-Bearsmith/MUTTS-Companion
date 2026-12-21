// SRD, Flaw Tags. Only a primary effect receipt describes an incoming occurrence.
export function effectIndex(messageId,key,roll){
  if(!key.startsWith(messageId+'_'))return
  const match=/^(0|[1-9]\d*)(?:_([a-f0-9]{16}))?$/.exec(key.slice(messageId.length+1))
  if(!match)return
  const index=Number(match[1]),effect=roll.effects?.[index]
  if(effect && (!match[2] || (roll.removals || roll.multiremoval) && effect.action==='remove'))return index
}

const normalized=value=>String(value??'').trim().replace(/^\[(.*)\]$/,'$1').trim().toLowerCase()
const same=(a,b)=>Boolean(normalized(a)) && normalized(a)===normalized(b)

export function matchesIncoming(rule,binding,effect,success,category){
  if(!success || !effect)return false
  const kind=effect.action==='damage'?'damage':/^condition\.(bane|boon)\./.exec(effect.action)?.[1]
  if(!kind)return false
  if(rule==='flaw.n-on-x'){
    if(category && category.toLowerCase()!==kind)return false
    if(effect.conditionName)return same(binding,effect.conditionName) || same(binding,effect.conditionName+' '+kind)
    return same(binding,effect.tagName)
  }
  return rule==='flaw.n-on-'+kind
}

export function matchesUse(rule,binding,roll,outcome){
  if(roll.summoned)return rule==='flaw.n-when-summon' || rule==='flaw.n-when-summon-x' && same(binding,roll.skillName)
  const skill=roll.skillName??(['health','stamina'].includes(roll.skillId)?roll.skillId:roll.name)
  const bound=[skill,...(roll.flawSkillTags??[])].some(name=>same(binding,name))
  switch(rule){
    case 'flaw.n-when-x':return bound
    case 'flaw.n-when-success':return outcome==='success'
    case 'flaw.n-when-failure':return outcome==='failure'
    case 'flaw.n-when-x-success':return bound && outcome==='success'
    case 'flaw.n-when-x-failure':return bound && outcome==='failure'
    default:return false
  }
}

// A mixed, incomplete or private resolution does not establish a single Skill-wide outcome.
export function skillOutcome(roll,results,complete){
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
