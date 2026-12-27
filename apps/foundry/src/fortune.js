import {nextModes} from './critical.js'
import {currentScope} from './play.js'
import {groupsOf} from './effect-panel.js'
import {fortuneGroups,fortuneMode,effectIdentity} from './effect-rules.js'
import {modeReason} from '@mutts/core/library/dice'
import {icon} from './icons.js'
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
  if(parent && currentScope(doc).state.effects.some(e=>e.needsTarget))
    parent.append(el('small','Choose the target for Fortune or Misfortune in Effects before using it.'))
  const signature=gs=>JSON.stringify(gs.map(g=>[effectIdentity(g.first),g.value,g.sources.map(e=>e.id)]))
  const expected=signature(initial)
  const sources=[...initial.map(g=>g.name+' '+g.value),profile.lucky && 'Lucky',profile.unlucky && 'Unlucky',
    queued.nextAdvantage && 'Next Roll Advantage',queued.nextDisadvantage && 'Next Roll Disadvantage'].filter(Boolean)
  const effective=()=>rollMode(initial,profile,mode.value)
  if(parent && sources.length){
    const text=el('small')
    const refresh=()=>{text.textContent=sources.join(' · ')+' · '+({ordinary:'Advantage and Disadvantage Cancel',advantage:'Roll with Advantage',disadvantage:'Roll with Disadvantage'}[effective()])}
    parent.append(text);refresh();mode.oninput=refresh
  }
  function tasks(){
    if(expected!==signature(matching()) || JSON.stringify(nextModes(doc).ids)!==JSON.stringify(queued.ids))throw new Error('Roll modifiers changed. Reopen the roll to review its sources.')
    return fortuneTasks(doc,initial,effective())
  }
  tasks.sources=sources
  tasks.automatic=rollMode(initial,profile,'ordinary')
  tasks.nextModes=queued.ids
  tasks.mode=effective
  return tasks
}

// Keep the situational choice independent from the actual mode used at roll time.
export function displayMode(mode,fortunes,area){
  const wrapper=mode.parentElement
  wrapper.hidden=!!fortunes.sources.length
  if(!wrapper.hidden)return
  const label=value=>value[0].toUpperCase()+value.slice(1)
  const summary=el('div'), value=el('div'), result=el('b'), edit=el('button')
  summary.className='mode-summary'
  value.className='roll-value'
  value.setAttribute('aria-live','polite')
  value.append(el('small','Roll Mode'),result)
  edit.type='button'
  edit.title='Edit Situational Modifier'
  edit.setAttribute('aria-label',edit.title)
  edit.innerHTML=icon('build')
  summary.append(value,edit)
  wrapper.after(summary)
  const reason=el('small'), options=el('div')
  reason.className='mode-reason'
  options.className='roll-options'
  options.setAttribute('role','group')
  options.setAttribute('aria-label','Situational Modifier')
  options.append(el('b','Situational Modifier'))
  area.append(reason,options)
  function expand(open){
    options.hidden=!open
    edit.setAttribute('aria-expanded',String(open))
  }
  edit.onclick=()=>expand(options.hidden)
  expand(false)
  const buttons=Array.from(mode.options,option=>{
    const choice=el('button',option.value==='ordinary'?'None':option.text)
    choice.type='button'
    choice.onclick=()=>{
      mode.value=option.value
      expand(false)
      refresh()
      edit.focus()
      mode.dispatchEvent(new globalThis.Event('input',{bubbles:true}))
    }
    options.append(choice)
    return choice
  })
  function refresh(){
    result.textContent=result.dataset.mode=label(fortunes.mode())
    reason.textContent=modeReason(fortunes.sources,label(fortunes.automatic),label(mode.value))
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(mode.selectedIndex===i)))
  }
  refresh()
}
