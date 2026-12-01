import { movement, ruleOf, effectIdentity } from './effect-rules.js'
import { button, choose, el, field } from './controls.js'
import { finalDegrees } from './final-degrees.ts'
import { recipientAdjustments } from './incoming-degrees.js'
import { sceneRecipients } from './scene-recipients.js'
import { groupsOf } from './effect-panel.js'
import { matchesBinding } from './conditions.js'

function groupKey(group){
  return JSON.stringify([group.first.kind,group.name,group.first.target??null,group.first.catalog?.definitionId??null])
}
function selectableGroups(effect,groups){
  return groups.filter(g=>g.value>0 && (!effect.removeKind||effect.removeKind===g.first.kind) &&
    (!effect.binding||matchesBinding(g.first,effect.binding)))
}

export function resolutionView(roll,scope,open){
  const pane=el('details')
  pane.dataset.sceneRecipients=''
  pane.append(el('summary','Resolve Effects'))
  const target=choose(pane,'Recipient',[['','Choose a Scene Token']])
  const notice=el('small');pane.append(notice)
  const opposing=field(pane,'Opposing Final DoS',0,'number')
  const initial=roll.critical?field(pane,'Degrees After Critical Choice',roll.degrees,'number'):null
  initial?.removeAttribute('min')
  const critical=roll.critical?(roll.degrees<0?'failure':'success'):null
  const rows=[]
  function recipient(){return sceneRecipients().find(r=>r.doc.uuid===target.value)}
  function snapshot(){
    const selected=recipient()
    const doc=selected?.doc
    const readable=doc?.testUserPermission(globalThis.game.user,'OBSERVER')
    return {doc,label:selected?.label,readable,groups:readable?groupsOf(scope(doc).state.effects):[]}
  }
  function options(select,entries){
    const value=select.value
    if(select.options.length===entries.length && entries.every(([id,label],i)=>select.options[i].value===id && select.options[i].text===label))return
    select.replaceChildren(...entries.map(([id,label])=>new Option(label,id)))
    if(entries.some(([id])=>id===value))select.value=value
  }
  function refresh(){
    options(target,[['','Choose a Scene Token'],...sceneRecipients().map(r=>[r.doc.uuid,r.label])])
    const state=snapshot()
    notice.textContent=!target.options[1]?'No visible recipients in this scene.':
      state.doc&&!state.readable?'An observer or owner can review recipient conditions.':
      state.doc&&!roll.roller&&!roll.costRecipient?'Older roll. Review Hidden and Unreducable manually.':''
    for(const update of rows)update(state)
  }
  const roller=roll.roller??roll.costRecipient
  for(const [index,effect] of roll.effects.entries()){
    const row=el('details');row.className='mc-effect'
    const title=el('summary',effect.label),figure=el('b')
    title.append(figure);row.append(title)
    const removal=effect.action==='remove'?choose(row,'Condition to Reduce',[]):null
    if(removal)row.append(el('small','Review roll-time penalties and Disadvantage from the selected condition.'))
    const attempted=effect.action==='move'?field(row,'Combat Zones Attempted',0,'number'):null
    const sources=el('div');sources.className='mc-adjustments';row.append(sources)
    const adjustment=field(row,'Effect DoS Adjustment',0,'number');adjustment.removeAttribute('min')
    const final=el('div'),amountLine=el('div')
    final.className=amountLine.className='mc-line'
    row.append(final)
    const condition=effect.action.startsWith('condition.')||Boolean(removal)
    const unit=removal?'Magnitude Reduction':condition?'Magnitude':attempted?'Maximum Combat Zones':effect.action==='heal'?'Damage Recovered':'Damage'
    if(effect.action!=='degrees')row.append(amountLine)
    function calculate(state){
      const removed=removal && selectableGroups(effect,state.groups).find(g=>groupKey(g)===removal.value)
      const lines=recipientAdjustments(state.groups,effect,{own:roller?roller===state.doc?.uuid:null,unreducable:roll.unreducable,removed})
      const delta=lines.reduce((n,l)=>n+l.amount,adjustment.valueAsNumber)
      const result=state.readable && (!removal || removed) && finalDegrees(initial?initial.valueAsNumber:roll.degrees,opposing.valueAsNumber,delta,critical,condition)
      const immobile=attempted && state.groups.find(g=>g.value && ruleOf(g.first)==='immobile')
      const move=attempted&&result?movement(result.degrees,attempted.valueAsNumber,immobile?.value??0):null
      return {removed,lines,result,move,immobile}
    }
    let displayed
    function signature(state,calc){
      return JSON.stringify([state.doc?.uuid,calc.result,calc.lines,calc.removed?.sources,calc.move,calc.immobile?.sources])
    }
    const apply=button('Apply '+effect.label+'…',async()=>{
      const state=snapshot(),calc=calculate(state),reviewed=displayed
      function validate(){
        const latest=snapshot()
        if(!latest.doc?.isOwner || signature(latest,calculate(latest))!==reviewed){
          refresh()
          throw new Error('The recipient or its conditions changed. Review the effect again.')
        }
      }
      validate()
      await open(effect,calc.result.amount,index,row,{uuid:state.doc.uuid,roller,validate,removed:calc.removed,selection:removal?.value,move:calc.move,immobile:calc.immobile&&effectIdentity(calc.immobile.first)})
    })
    if(effect.action!=='degrees')row.append(apply)
    rows.push(state=>{
      if(removal)options(removal,[['','Choose a Condition'],...selectableGroups(effect,state.groups).map(g=>[groupKey(g),g.first.kind+' · '+g.name])])
      const calc=calculate(state),result=calc.result
      displayed=signature(state,calc)
      sources.replaceChildren()
      for(const l of calc.lines){
        const line=el('div');line.className='mc-line'
        line.append(el('span',l.name),el('b',l.ignored?'Ignored':(l.amount>0?'+':'')+l.amount),el('small',[l.ignored,...l.sources].filter(Boolean).join(' · ')))
        sources.append(line)
      }
      figure.textContent=(effect.action==='degrees'?result?.degrees:result?.amount)??'—'
      final.replaceChildren(el('span','Final DoS'),el('b',result?.degrees??'—'))
      amountLine.replaceChildren(el('span',unit),el('b',result?.amount??'—'))
      if(attempted && calc.move){
        const m=calc.move
        amountLine.lastChild.textContent=m.max
        figure.textContent=m.max
        sources.append(el('small',m.prevented===undefined?'Enter a distance within the maximum.':m.prevented+' prevented · '+m.moved+' Combat Zones moved'))
        apply.textContent='Confirm Movement'
      }
      apply.disabled=!state.doc?.isOwner||!result||Boolean(attempted && calc.move?.prevented===undefined)
    })
    pane.append(row)
  }
  pane.append(button(roll.effects.length?'Resolve Another Effect…':'Choose an Effect…',()=>open(undefined,undefined,undefined,pane,{uuid:target.value,roll,base:initial?initial.valueAsNumber:roll.degrees,opposing:opposing.valueAsNumber})))
  function updateList(){if(pane.open)refresh()}
  pane.addEventListener('toggle',updateList)
  pane.addEventListener('mutts-recipients-changed',updateList)
  target.addEventListener('focus',updateList)
  target.addEventListener('pointerdown',updateList)
  target.addEventListener('change',()=>{
    opposing.value=0
    for(const input of pane.querySelectorAll('.mc-effect input'))input.value=0
    for(const select of pane.querySelectorAll('.mc-effect select'))select.value=''
    refresh()
  })
  pane.addEventListener('input',refresh)
  return pane
}
