import { zoneMagnitudeLabel } from '@mutts/core/library/environmental-magnitude'
import { alphabetical } from './skill-tags.js'
import { explanations } from './conditions.js'
import { groupMagnitude, isEffectActive } from '@mutts/core/library/skill-totals'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { ruleOf, effectIdentity, frozen } from './effect-rules.js'
import { bindFortune, fortuneTargets, permanentSources } from '@mutts/core/library/automatic-play'
import { catalog, reference } from './exchange.ts'
import { sameCondition } from './magnitude.ts'
import { icon } from './icons.js'

export const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
export function groupsOf(effects) {
  const groups=[]
  for(const source of effects) {
    let g=groups.find(g=>sameCondition(g.first,source))
    if(!g){g={first:source,name:effectDisplayName(source),sources:[]};groups.push(g)}
    g.sources.push(source)
  }
  for(const g of groups) {
    const enabled=g.sources.filter(isEffectActive)
    g.value=g.first.automation?.stacking==='sum'?enabled.reduce((n,e)=>n+e.current,0):groupMagnitude(enabled)
  }
  return groups
}
// Sort the rendered groups only. Keep the representative used for rules and source identity.
export function displayEffectGroups(effects) {
  const byName = alphabetical(groupsOf(effects))
  return ['Bane','Boon'].flatMap(kind => byName.filter(g => g.first.kind === kind))
    .map(g => ({ ...g, sources: alphabetical(g.sources, e => e.source) }))
}

export function effectsPage(pane,{activations=new Map(),targets=[],sheet,state,liveEffects,owner,disclosures,modal,getDialog,refresh,save,openApply,assist,onError}) {
  const effects=state.effects
  const protectedIds=permanentSources(sheet,reference,owner)
  const button=(action,label,id)=>`<button data-effect="${action}" data-source="${esc(id)}">${label}</button>`
  const reducible=e=>!e.environment && isEffectActive(e)&&!protectedIds.has(e.id)
  const increasable=e=>!e.environment && !(e.noReset && e.baseline===0) && Number.isSafeInteger(e.current+1)&&isEffectActive(e.current===0&&e.static?{...e,current:1}:e)
  function reduceSource(source,amount){
    source.current=Math.max(0,source.current-amount)
    if(!source.current&&!source.static)effects.splice(effects.indexOf(source),1)
  }
  function reduceMatching(effect,amount){
    for(const other of [...effects])if(sameCondition(effect,other)&&reducible(other))reduceSource(other,amount)
  }
  function actionButton(operation,content,id,hint,enabled=true){
    return `<button type="button" data-effect="${operation}" data-source="${esc(id)}" title="${esc(hint)}" aria-label="${esc(hint)}" ${enabled?'':'disabled'}>${content}</button>`
  }
  function sourceRow(e){
    const name=esc(e.source || 'Unnamed Source'), id=esc(e.id)
    if(e.environment)return `<div class="source-row"><span></span><div class="source-description"><b>${name}</b><small>Environmental · ${e.current?'Active':'Suppressed'}</small></div><strong>${esc(zoneMagnitudeLabel(e))}</strong></div>`
    const enabled=e.active&&(activations.has(e.id)||e.eligibility!=='table'||e.conditionConfirmed)
    const hint=e.eligibility==='table'?'Confirm eligibility and enable '+name:'Enable '+name
    const missing = e.catalog?.packId === catalog.id && (!ruleOf(e) || !catalog.conditions.some(c => c.id === e.catalog.definitionId))
    const sourceName=e.source || 'Unnamed Source'
    const actions = e.automatic ? '' : `<div class="source-actions">${actionButton('edit-source',icon('build'),e.id,'Edit Source: '+sourceName)}${actionButton('remove-source',icon('trash'),e.id,'Remove Source: '+sourceName)}</div>`
    return `<div class="source-row"><input class="source-enabled" type="checkbox" data-enable="${id}" aria-label="Enable ${name}" title="${hint}" ${enabled?'checked':''}>
      <div class="source-description"><b>${name}</b><small>${e.static?'Static · Baseline '+(e.baseline ?? '—'):'Temporary'} · ${isEffectActive(e)?'Active':activations.has(e.id)&&!e.active?'Inactive · Locked':e.eligibility==='table'?'Confirm at Table':'Inactive'}${explanations.has(e)?' · '+esc(explanations.get(e)):''}</small>${missing ? '<small>Review this source. Its official condition is unavailable in this release.</small>' : ''}${actions}</div>
      <span class="stepper effect-stepper">${actionButton('source-minus','−',e.id,'Decrease '+e.source,reducible(e))}<b class="source-value">${e.current}</b>${actionButton('source-plus','+',e.id,'Increase '+e.source,increasable(e))}</span>
      </div>`
  }
  function stepper(group){
    return '<span class="total"><span class="stepper effect-stepper">'+
      actionButton('minus','−',group.first.id,'Reduce '+group.name+' by 1 on Each Eligible Source',group.sources.some(reducible))+
      '<strong>'+group.value+'</strong>'+
      actionButton('plus','+',group.first.id,'Increase '+group.name+' by 1',group.sources.some(increasable))+'</span><small>Effective Magnitude</small></span>'
  }
  function render(){
    const display = displayEffectGroups(effects)
    pane.innerHTML='<div class="heading"><h2>Effects</h2></div>'+['Bane','Boon'].map(kind=>{
      const groups=display.filter(g=>g.first.kind===kind)
      return `<section class="effect-section"><div class="section-head"><h3>${kind}s</h3>${button('add','+ Apply '+kind,kind)}</div>${groups.map(g=>`<details class="effect-card" data-group="${esc(g.first.id)}" ${disclosures.isOpen(g.sources)?'open':''}><summary><span class="emblem ${kind.toLowerCase()}">${icon(kind.toLowerCase())}</span><span class="effect-name"><strong>${esc(g.name)}</strong><small>${g.sources.length} ${g.sources.length===1?'source':'sources'}</small></span>${stepper(g)}${icon('chevron')}</summary><div class="source-list">${g.sources.map(sourceRow).join('')}</div></details>`).join('')||'<p class="subtle">No '+kind+' sources.</p>'}</section>`
    }).join('')
    for(const effect of effects.filter(e=>e.needsTarget && !e.environment)){
      const label=document.createElement('label')
      label.textContent=effectDisplayName(effect)+' · '+effect.source
      const select=document.createElement('select')
      select.add(new Option('Choose a Skill or Tag…',''))
      for(const t of fortuneTargets(effect,targets))select.add(new Option(t.label+' · '+(t.category??t.detail),t.id))
      select.onchange=async()=>{
        if(saving || !select.value)return
        saving=select.disabled=true
        try{
          await save(effects.map(e=>e===effect?bindFortune(e,targets,select.value):e))
          refresh()
        }catch(error){onError(error);select.value=''}
        finally{saving=select.disabled=false}
      }
      label.append(select)
      pane.querySelector('.heading').after(label)
    }
    const cards = new Map(Array.from(pane.querySelectorAll('[data-group]'), card => [card.dataset.group, card]))
    for(const g of display){
      const details = cards.get(g.first.id)
      let lastOpen = details.open
      details.ontoggle = () => {
        if (details.open === lastOpen) return
        lastOpen = details.open
        disclosures.setOpen(g.sources, lastOpen)
      }
      const kind=({'disable-x':'spend-disable','controlled-by-x':'controlled-act','compel-x':'compel-x'})[ruleOf(g.first)]
      if(!kind||!g.value || (kind==='spend-disable' && !g.sources.some(reducible)))continue
      const peers=groupsOf(effects).filter(other=>other.value && ruleOf(other.first)===ruleOf(g.first))
      if(kind==='controlled-act' && peers.some(other=>other.value>g.value))continue
      if(kind==='controlled-act' && peers.filter(other=>other.value===g.value).length>1 && peers.every(other=>other.value<=g.value)){
        const tie=document.createElement('small')
        tie.textContent='Tied for highest · Choose the priority by confirming here.'
        details.append(tie)
      }
      const label=kind==='spend-disable'?'Spend 1 AP to Reduce':kind==='compel-x'?'Compulsion Fulfilled':'Forced Action'
      details.append(assist({kind,label,group:effectIdentity(g.first)}))
    }
    pane.querySelectorAll('[data-enable]').forEach(box=>box.onchange=()=>{
      const manage=activations.get(box.dataset.enable)
      if(!manage)return act('toggle',box.dataset.enable)
      box.checked=!box.checked
      manage()
    })
    pane.querySelectorAll('[data-effect]').forEach(b=>b.onclick=event=>{event.preventDefault();act(b.dataset.effect,b.dataset.source)})
  }
  let saving=false
  const finish=async(dialog=getDialog())=>{
    saving=true
    const submit=dialog?.querySelector('form button[type=submit], form button.primary')
    if(submit)submit.disabled=true
    try {await save?.(effects);dialog?.close();refresh();if(!save)render()}
    catch(error){dialog?.close();onError(error);refresh()}
    finally{saving=false}
  }
  function manageSource(effect, remove) {
    if (!effect || effect.automatic) return
    const title = remove ? 'Remove Source' : 'Edit Source'
    const condition = esc(effectDisplayName(effect))
    const details = remove
      ? `<p>Remove <b>${esc(effect.source || 'Unnamed Source')}</b> from <b>${condition}</b>? This removes only this ${effect.static ? 'Static' : 'temporary'} source.</p><p>Current Magnitude ${effect.current}${effect.static ? ' · Static Baseline '+(effect.baseline ?? '—') : ''}</p>`
      : `<p>${effect.kind} · <b>${condition}</b></p>
        <label>Source Name<input name="source" value="${esc(effect.source)}" required></label>
        <label>Current Magnitude<input type="number" name="current" value="${effect.current}" ${frozen(effect,liveEffects())?'disabled':''} min="0" step="1" required></label>
        ${effect.static ? `<label>Static Baseline<input type="number" name="baseline" value="${effect.baseline ?? ''}" min="0" step="1"></label>` : ''}`
    modal(title, `<form>${details}<div class="actions"><button type="button" data-cancel>Cancel</button><button type="submit" class="primary">${remove ? title : 'Save Changes'}</button></div></form>`)
    const dialog = getDialog(), form = dialog.querySelector('form')
    form.querySelector('[data-cancel]').onclick = () => dialog.close()
    let reviewed=JSON.stringify(effect)
    const status=document.createElement('p')
    status.setAttribute('role','status')
    form.querySelector('.actions').before(status)
    form.oninput = event => event.target.setCustomValidity('')
    form.onsubmit = async event => {
      event.preventDefault()
      if (saving) return
      const latest=liveEffects()
      const expected=JSON.stringify(latest)
      const index=latest.findIndex(source=>source.id===effect.id)
      const target=latest[index]
      if(!target || target.automatic) {
        status.textContent='This source is no longer available for manual editing.'
        return
      }
      if(JSON.stringify(target)!==reviewed) {
        reviewed=JSON.stringify(target)
        status.textContent='Source changed. Current values: '+target.source+' · Magnitude '+target.current+
          (target.static?' · Static Baseline '+(target.baseline??'—'):' · Temporary')+'. Review before confirming again.'
        return
      }
      if (remove) latest.splice(index,1)
      else {
        const { source, current, baseline } = form.elements
        current.disabled=frozen(target,latest)
        if(current.disabled && current.valueAsNumber!==target.current){
          current.value=String(target.current)
          status.textContent='This Boon is inactivated. Its Magnitude is frozen. Review before saving.'
          return
        }
        if (!source.value.trim()) source.setCustomValidity('Enter a source name.')
        for (const input of [current, baseline]) {
          if (input?.value && !Number.isSafeInteger(input.valueAsNumber)) input.setCustomValidity('Enter a whole number within the supported range.')
        }
        if (!form.reportValidity()) return
        if (!target.static && target.current > 0 && current.valueAsNumber === 0) {
          dialog.close()
          manageSource(target, true)
          return
        }
        target.source = source.value.trim()
        target.current = current.valueAsNumber
        if (baseline && target.static) target.baseline = baseline.value === '' ? null : baseline.valueAsNumber
      }
      saving=true
      const submit=form.querySelector('[type=submit]')
      submit.disabled=true
      try {await save(latest,expected);dialog.close();refresh()}
      catch(error){status.textContent=error.message}
      finally{saving=false;submit.disabled=false}
    }
  }
  function act(action,id){
    if(saving)return
    let dialog
    if(action==='add'){
      openApply(id);return
    }
    const e=effects.find(e=>e.id===id)
    if(action==='edit-source' || action==='remove-source') return manageSource(e, action==='remove-source')
    if(action==='minus'){
      reduceMatching(e,1);finish(null);return
    }
    if(action==='plus'){
      const sources=alphabetical(effects.filter(other=>sameCondition(other,e)&&increasable(other)), other=>other.source)
      if(sources.length===1){sources[0].current++;finish(null);return}
      if(!sources.length)return
      modal('Increase '+effectDisplayName(e),'<div class="magnitude-choices">'+sources.map(source=>
        `<button type="button"><span>${esc(source.source)}<small>${source.static?'Static · Baseline '+source.baseline:'Temporary'}</small></span><strong>${source.current} → ${source.current+1}</strong></button>`
      ).join('')+'</div>')
      dialog=getDialog()
      dialog.querySelectorAll('.magnitude-choices button').forEach((b,i)=>b.onclick=()=>{
        if(saving)return
        sources[i].current++;finish(dialog)
      });return
    }
    if(action==='source-minus'&&reducible(e))reduceSource(e,1)
    else if(action==='source-plus'&&increasable(e))e.current++
    else if(action==='toggle'){
      if(e.eligibility==='table'){
        e.active=!(e.active&&e.conditionConfirmed)
        if(e.active)e.conditionConfirmed=true
        else delete e.conditionConfirmed
      }else e.active=!e.active
    }
    else return
    finish(null)
  }
  render()
}
