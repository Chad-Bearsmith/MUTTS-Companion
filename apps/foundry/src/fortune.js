import {nextModes} from './critical.js'
import {currentScope} from './play.js'
import {groupsOf} from './effect-panel.js'
import {fortuneGroups,fortuneMode,effectIdentity} from './effect-rules.js'
import {el} from './controls.js'

export function fortuneTasks(doc,groups,mode){
  const mutual=groups.some(g=>g.first.kind==='Boon') && groups.some(g=>g.first.kind==='Bane')
  const adjustable=groups.map(g=>({...g,sources:g.sources.filter(e=>!e.environment)})).filter(g=>g.sources.length)
  if(!adjustable.length)return []
  if(mutual)return [{kind:'fortune-cancel',doc:doc.uuid,label:'Reduce Fortune and Misfortune',groups:adjustable.map(g=>({group:effectIdentity(g.first),sources:g.sources.map(e=>e.id)}))}]
  return adjustable.filter(g=>mode===(g.first.kind==='Boon'?'advantage':'disadvantage')).map(g=>({
    doc:doc.uuid,kind:'fortune',label:'Reduce '+g.name,group:effectIdentity(g.first),sources:g.sources.map(e=>e.id)
  }))
}
export function rollMode(groups,profile,situation){
  return fortuneMode(groups,{...profile,lucky:profile.lucky || situation==='advantage',unlucky:profile.unlucky || situation==='disadvantage'})
}
export function fortuneReview(doc,profile,mode,parent,ignored){
  const queued=nextModes(doc)
  profile={...profile,...queued}
  function matching(){return fortuneGroups(groupsOf(currentScope(doc).state.effects.filter(e=>!ignored?.has(e.id))),profile)}
  const initial=matching()
  const signature=gs=>JSON.stringify(gs.map(g=>[effectIdentity(g.first),g.value,g.sources.map(e=>e.id)]))
  const expected=signature(initial)
  const sources=[...initial.map(g=>g.name+' '+g.value),profile.lucky && 'Lucky',profile.unlucky && 'Unlucky',
    queued.nextAdvantage && 'Next Roll Advantage',queued.nextDisadvantage && 'Next Roll Disadvantage'].filter(Boolean)
  const effective=()=>rollMode(initial,profile,mode.value)
  if(sources.length){
    const text=el('small')
    const refresh=()=>{text.textContent=sources.join(' · ')+' · '+({ordinary:'Advantage and Disadvantage Cancel',advantage:'Roll with Advantage',disadvantage:'Roll with Disadvantage'}[effective()])}
    parent.append(text);refresh();mode.oninput=refresh
  }
  function tasks(){
    if(expected!==signature(matching()) || JSON.stringify(nextModes(doc).ids)!==JSON.stringify(queued.ids))throw new Error('Roll modifiers changed. Reopen the roll to review its sources.')
    return fortuneTasks(doc,initial,effective())
  }
  tasks.nextModes=queued.ids
  tasks.mode=effective
  return tasks
}
