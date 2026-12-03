import { alphabetical } from './skill-tags.js'
import { sceneRecipients } from './scene-recipients.js'
import { explanations } from './conditions.js'
import { groupMagnitude, isEffectActive } from '@mutts/core/library/skill-totals'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { ruleOf, effectIdentity } from './effect-rules.js'
import { skillTargets, permanentSources } from '@mutts/core/library/automatic-play'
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

export function effectsPage(pane,{sheet,state,owner,disclosures,modal,getDialog,refresh,save,apply,assist,onError}) {
  const effects=state.effects
  const protectedIds=permanentSources(sheet,reference,owner)
  const button=(action,label,id)=>`<button data-effect="${action}" data-source="${esc(id)}">${label}</button>`
  const reducible=e=>isEffectActive(e)&&!protectedIds.has(e.id)
  const increasable=e=>Number.isSafeInteger(e.current+1)&&isEffectActive(e.current===0&&e.static?{...e,current:1}:e)
  function reduceSource(source,amount){
    source.current=Math.max(0,source.current-amount)
    if(!source.current&&!source.static)effects.splice(effects.indexOf(source),1)
  }
  function reduceMatching(effect,amount){
    for(const other of [...effects])if(sameCondition(effect,other)&&reducible(other))reduceSource(other,amount)
  }
  function step(operation,symbol,id,hint,enabled){
    return `<button type="button" data-effect="${operation}" data-source="${esc(id)}" title="${esc(hint)}" aria-label="${esc(hint)}" ${enabled?'':'disabled'}>${symbol}</button>`
  }
  function sourceRow(e){
    const name=esc(e.source || 'Unnamed Source'), id=esc(e.id)
    const enabled=e.active&&(e.eligibility!=='table'||e.conditionConfirmed)
    const hint=e.eligibility==='table'?'Confirm eligibility and enable '+name:'Enable '+name
    const missing = e.catalog?.packId === catalog.id && (!ruleOf(e) || !catalog.conditions.some(c => c.id === e.catalog.definitionId))
    const actions = e.automatic ? '' : `<div class="source-actions">${button('edit-source','Edit Source',e.id)}${button('remove-source','Remove Source',e.id)}</div>`
    return `<div class="source-row"><input class="source-enabled" type="checkbox" data-enable="${id}" aria-label="Enable ${name}" title="${hint}" ${enabled?'checked':''}>
      <div class="source-description"><b>${name}</b><small>${e.static?'Static · Baseline '+(e.baseline ?? '—'):'Temporary'} · ${isEffectActive(e)?'Active':e.eligibility==='table'?'Confirm at Table':'Inactive'}${explanations.has(e)?' · '+esc(explanations.get(e)):''}</small>${missing ? '<small>Review this source. Its official condition is unavailable in this release.</small>' : ''}${actions}</div>
      <span class="stepper effect-stepper">${step('source-minus','−',e.id,'Decrease '+e.source,reducible(e))}<b class="source-value">${e.current}</b>${step('source-plus','+',e.id,'Increase '+e.source,increasable(e))}</span>
      </div>`
  }
  function stepper(group){
    return '<span class="total"><span class="stepper effect-stepper">'+
      step('minus','−',group.first.id,'Reduce '+group.name+' by 1 on Each Eligible Source',group.sources.some(reducible))+
      '<strong>'+group.value+'</strong>'+
      step('plus','+',group.first.id,'Increase '+group.name+' by 1',group.sources.some(increasable))+'</span><small>Effective Magnitude</small></span>'
  }
  function render(){
    const display = displayEffectGroups(effects)
    pane.innerHTML='<div class="heading"><h2>Effects</h2></div>'+['Bane','Boon'].map(kind=>{
      const groups=display.filter(g=>g.first.kind===kind)
      return `<section class="effect-section"><div class="section-head"><h3>${kind}s</h3>${button('add','+ Apply '+kind,kind)}</div>${groups.map(g=>`<details class="effect-card" data-group="${esc(g.first.id)}" ${disclosures.isOpen(g.sources)?'open':''}><summary><span class="emblem ${kind.toLowerCase()}">${icon(kind.toLowerCase())}</span><span class="effect-name"><strong>${esc(g.name)}</strong><small>${g.sources.length} ${g.sources.length===1?'source':'sources'}</small></span>${stepper(g)}${icon('chevron')}</summary><div class="source-list">${g.sources.map(sourceRow).join('')}</div></details>`).join('')||'<p class="subtle">No '+kind+' sources.</p>'}</section>`
    }).join('')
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
      if(!kind||!g.value)continue
      const label=kind==='spend-disable'?'Spend 1 AP to Reduce':kind==='compel-x'?'Compulsion Fulfilled':'Forced Action'
      details.append(assist({kind,label,group:effectIdentity(g.first)}))
    }
    pane.querySelectorAll('[data-enable]').forEach(box=>box.onchange=()=>act('toggle',box.dataset.enable))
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
        <label>Current Magnitude<input type="number" name="current" value="${effect.current}" min="0" step="1" required></label>
        ${effect.static ? `<label>Static Baseline<input type="number" name="baseline" value="${effect.baseline ?? ''}" min="0" step="1"></label>` : ''}`
    modal(title, `<form>${details}<div class="actions"><button type="button" data-cancel>Cancel</button><button type="submit" class="primary">${remove ? title : 'Save Changes'}</button></div></form>`)
    const dialog = getDialog(), form = dialog.querySelector('form')
    form.querySelector('[data-cancel]').onclick = () => dialog.close()
    form.oninput = event => event.target.setCustomValidity('')
    form.onsubmit = event => {
      event.preventDefault()
      if (saving) return
      if (remove) effects.splice(effects.indexOf(effect), 1)
      else {
        const { source, current, baseline } = form.elements
        if (!source.value.trim()) source.setCustomValidity('Enter a source name.')
        for (const input of [current, baseline]) {
          if (input?.value && !Number.isSafeInteger(input.valueAsNumber)) input.setCustomValidity('Enter a whole number within the supported range.')
        }
        if (!form.reportValidity()) return
        if (!effect.static && effect.current > 0 && current.valueAsNumber === 0) {
          dialog.close()
          manageSource(effect, true)
          return
        }
        effect.source = source.value.trim()
        effect.current = current.valueAsNumber
        if (baseline) effect.baseline = baseline.value === '' ? null : baseline.valueAsNumber
      }
      finish(dialog)
    }
  }
  function act(action,id){
    if(saving)return
    let dialog
    if(action==='add'){
      const defs=alphabetical(catalog.conditions.filter(d=>d.kind===id), d=>d.label)
      const options=defs.map(d=>`<option value="${esc(d.id)}">${esc(d.label)}</option>`).join('')
      const controllers=sceneRecipients().map(r=>'<option value="'+esc(r.doc.uuid)+'">'+esc(r.label)+'</option>').join('')
      const bindings=skillTargets(owner?.entity?.skills??sheet.skills,owner)
      modal('Apply '+id,`<form>
        <label>Condition<select name="condition">${options}</select></label>
        <label data-binding><span>Applies to</span><select name="target"><option value="">Choose a Skill or Tag</option>${bindings.map(b=>`<option value="${esc(b.id)}">${esc(b.label)}</option>`).join('')}</select></label>
        <label data-controller hidden>Controller<select name="controller"><option value="">Choose a Scene Token</option>${controllers}</select></label>
        <label data-variable>Condition Variable<input name="variable"></label>
        <div class="prompt-fields"><label>Magnitude Input<select name="method"><option>Magnitude</option><option>Final Degrees of Success</option></select></label>
        <label>Amount<input type="number" min="1" step="1" value="1" name="amount" required></label></div>
        <div class="prompt-fields"><label>Source<input name="source" required></label><label>Duration<select name="duration"><option>Temporary</option><option>Static</option></select></label></div>
        <footer class="actions"><button type="button" data-cancel>Cancel</button><button class="primary">Apply ${id}</button></footer></form>`)
      dialog=getDialog()
      const form=dialog.querySelector('form'), f=form.elements
      form.querySelector('[data-cancel]').onclick=()=>dialog.close()
      function sync(){
        const condition=defs.find(d=>d.id===f.condition.value)
        const control=f.condition.value==='condition.bane.controlled-by-x'
        form.querySelector('[data-controller]').hidden=!control;f.controller.required=control
        const needs=/(boost|hinder)-x$/.test(f.condition.value)
        const binding=form.querySelector('[data-binding]')
        binding.hidden=!needs;f.target.required=needs
        if(needs)binding.querySelector('span').textContent=condition.label.replace(/ X$/,'')+' Applies to'
        f.variable.required=f.condition.value.endsWith('.z')
        f.variable.disabled=control||needs||!condition?.label.match(/\b[XZ]\b/)
        form.querySelector('[data-variable]').hidden=f.variable.disabled
      }
      form.oninput=()=>{f.amount.setCustomValidity('');f.variable.setCustomValidity('')}
      f.condition.onchange=sync;sync()
      form.onsubmit=ev=>{
        ev.preventDefault();const def=defs.find(d=>d.id===f.condition.value),fixed=f.duration.value==='Static'
        const n=f.method.value==='Magnitude'?f.amount.valueAsNumber:Math.ceil(f.amount.valueAsNumber/5)
        if(def.id.endsWith('.z') && !f.variable.value.trim()){f.variable.setCustomValidity('Enter a condition name.');f.variable.reportValidity();return}
        if(!f.source.value.trim() || !Number.isSafeInteger(n) || n<1)return
        saving=true
        const args={definitionId:def.id,source:f.source.value.trim(),magnitude:n,fixed,variable:f.target.required?f.target.selectedOptions[0].text:f.variable.value.trim(),target:f.controller.required?f.controller.value:f.target.required?f.target.value:''}
        if(f.controller.required){const row=sceneRecipients().find(r=>r.doc.uuid===args.target);if(!row){saving=false;onError(new Error('Choose a visible controller.'));return}args.variable=row.doc.name}
        apply(args).then(()=>{dialog.close();refresh()}).catch(onError).finally(()=>{saving=false})
      };return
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
