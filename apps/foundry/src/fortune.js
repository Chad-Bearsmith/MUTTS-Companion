import { currentScope } from './play.js'
import { groupsOf } from './effect-panel.js'
import { fortuneGroups, fortuneMode, effectIdentity } from './effect-rules.js'
import { el } from './controls.js'

export function fortuneReview(doc,profile,mode,parent){
  function matching(){return fortuneGroups(groupsOf(currentScope(doc).state.effects),profile)}
  const initial=matching()
  const signature=gs=>JSON.stringify(gs.map(g=>[effectIdentity(g.first),g.value,g.sources.map(e=>e.id)]))
  const expected=signature(initial)
  mode.value=fortuneMode(initial)
  if(initial.length){
    const text=el('small',initial.map(g=>g.name+' '+g.value).join(' · ')+(initial.some(g=>g.first.kind==='Bane')&&initial.some(g=>g.first.kind==='Boon')?' · Advantage and Disadvantage cancel':''))
    parent.append(text)
  }
  return ()=>{
    if(expected!==signature(matching()))throw new Error('Fortune or Misfortune changed. Reopen the roll to review its sources.')
    return initial.filter(g=>mode.value===(g.first.kind==='Boon'?'advantage':'disadvantage')).map(g=>({
      doc:doc.uuid,kind:'fortune',label:'Reduce '+g.name,group:effectIdentity(g.first),sources:g.sources.map(e=>e.id)
    }))
  }
}
