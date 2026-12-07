import {hasRule} from './declarations.js'

export function spentSkill(entry,state){
  if(!entry || !state)return false
  if(state.trackers?.some(t=>t.skillId===entry.id && t.scope==='Persistent' && t.automatic && t.count===0 && hasRule(entry,'reward.uses')))return true
  if(!hasRule(entry,'reward-restriction.no-reset'))return false
  const sources=state.effects.filter(e=>e.noReset && entry.tags.some(t=>e.id==='auto:'+entry.id+'/'+t.id))
  return sources.length>0 && sources.every(e=>e.current===0)
}
