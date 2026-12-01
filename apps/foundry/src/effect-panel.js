import { groupMagnitude, isEffectActive } from '@mutts/core/library/skill-totals'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { packLockKey } from '@mutts/core/domain/sheet'
import { conditionResets } from '@mutts/core/domain/play'
import { skillTargets, permanentSources } from '@mutts/core/library/automatic-play'
import { catalog, reference } from './exchange.ts'
import { receipt, sameCondition } from './magnitude.ts'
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
const pin={packId:catalog.id,contentVersion:catalog.contentVersion,rulesRevision:catalog.rulesRevision}
export function effectsPage(pane,{sheet,state,owner,opened,modal,getDialog,refresh,save,onError}) {
  const effects=state.effects
  const protectedIds=permanentSources(sheet,reference,owner)
  const button=(action,label,id)=>`<button data-effect="${action}" data-source="${esc(id)}">${label}</button>`
  function sourceRow(e) {
    const active=isEffectActive(e)
    return `<div class="source-row"><div><b>${esc(e.source)}</b><small>${e.static?'Static · Baseline '+e.baseline:'Temporary'} · ${active?'Active':'Inactive'}</small></div><b class="source-value">${e.current}</b><button class="icon-btn" data-effect="adjust" data-source="${esc(e.id)}" aria-label="Adjust ${esc(e.source)}" title="Adjust ${esc(e.source)}">${icon('sliders')}</button></div>`
  }
  function render(){
    pane.innerHTML='<div class="heading"><h2>Effects</h2></div>'+['Bane','Boon'].map(kind=>{
      const groups=groupsOf(effects.filter(e=>e.kind===kind))
      return `<section class="effect-section"><div class="section-head"><h3>${kind}s</h3>${button('add','+ Apply '+kind,kind)}</div>${groups.map(g=>`<details class="effect-card" data-group="${esc(g.first.id)}" ${opened.has(g.first.id)?'open':''}><summary><span class="emblem ${kind.toLowerCase()}">${icon(kind.toLowerCase())}</span><span class="effect-name"><strong>${esc(g.name)}</strong><small>${g.sources.length} ${g.sources.length===1?'source':'sources'}</small></span><span class="total"><strong>${g.value}</strong><small>Effective Magnitude</small></span>${icon('chevron')}</summary><div class="source-list">${g.sources.map(sourceRow).join('')}</div></details>`).join('')||'<p class="subtle">No '+kind+' sources.</p>'}</section>`
    }).join('')+'<button type="button" data-action="end-scene">End Scene/Combat</button>'
    pane.querySelectorAll('[data-group]').forEach(d=>d.ontoggle=()=>{if(d.open)opened.add(d.dataset.group);else opened.delete(d.dataset.group)})
    pane.querySelectorAll('[data-effect]').forEach(b=>b.onclick=()=>act(b.dataset.effect,b.dataset.source))
  }
  const finish=async()=>{
    const dialog=getDialog()
    const submit=dialog.querySelector('form button')
    submit.disabled=true
    try {await save?.(effects);dialog.close();refresh();if(!save)render()}
    catch(error){dialog.close();onError(error);refresh()}
  }
  function act(action,id){
    let dialog
    if(action==='add'){
      const defs=catalog.conditions.filter(d=>d.kind===id)
      const options=defs.map(d=>`<option value="${esc(d.id)}">${esc(d.label)}</option>`).join('')
      const bindings=skillTargets(owner?.entity?.skills??sheet.skills,owner)
      modal('Apply '+id,`<form><label>Condition<select name="condition">${options}</select></label><label>Source<input name="source" required></label><label data-binding>Binding<select name="target"><option value="">Choose a Binding</option>${bindings.map(b=>`<option value="${esc(b.id)}">${esc(b.label)}</option>`).join('')}</select></label><label data-variable>Condition Variable<input name="variable"></label><label>Duration<select name="duration"><option>Temporary</option><option>Static</option></select></label><label>Magnitude Input<select name="method"><option>Magnitude</option><option>Final Degrees of Success</option></select></label><label>Amount<input type="number" min="1" step="1" value="1" name="amount" required></label><button class="primary">Apply ${id}</button></form>`)
      dialog=getDialog()
      const form=dialog.querySelector('form'), f=form.elements
      const sync=()=>{const needs=/(boost|hinder)-x$/.test(f.condition.value);form.querySelector('[data-binding]').hidden=!needs;f.target.required=needs;f.variable.disabled=needs||!defs.find(d=>d.id===f.condition.value)?.label.match(/\b[XZ]\b/);form.querySelector('[data-variable]').hidden=f.variable.disabled}
      form.oninput=()=>f.amount.setCustomValidity('')
      f.condition.onchange=sync;sync()
      form.onsubmit=ev=>{
        ev.preventDefault();const def=defs.find(d=>d.id===f.condition.value),fixed=f.duration.value==='Static'
        const n=f.method.value==='Magnitude'?f.amount.valueAsNumber:Math.ceil(f.amount.valueAsNumber/5)
        if(!f.source.value.trim() || !Number.isSafeInteger(n) || n<1)return
        let effect
        try {effect=receipt({id:crypto.randomUUID(),catalog:{...pin,definitionId:def.id},name:def.label,kind:id,source:f.source.value.trim(),active:true,static:fixed,current:n,baseline:fixed?n:null, ...(!f.variable.disabled && f.variable.value.trim() && {variable:f.variable.value.trim()}),...(f.target.required&&{target:f.target.value,variable:f.target.selectedOptions[0].text})},effects,packLockKey(pin))} catch(error){f.amount.setCustomValidity(error.message);f.amount.reportValidity();return}
        const previous=!fixed&&effect.current>0&&effects.find(e=>e.active&&!e.static&&e.source===effect.source&&sameCondition(e,effect))
        if(previous){
          const next=effect.current>previous.current?effect.current:previous.current+1
          if(!Number.isSafeInteger(next)){f.amount.setCustomValidity('Magnitude out of range.');f.amount.reportValidity();return}
          previous.current=next
        }
        else if(effect.current||fixed) effects.push(effect)
        const group=effects.find(e=>sameCondition(e,effect));if(group)opened.add(group.id);finish()
      };return
    }
    const e=effects.find(e=>e.id===id)
    modal('Adjust '+effectDisplayName(e),`<div class="adjust-caption"><strong>${esc(e.source)}</strong><small>${e.static?'Static · Baseline '+e.baseline:'Temporary'} · Current Magnitude ${e.current}</small></div><form><label>Adjustment<select name="operation"><option value="increase">Increase This Source</option><option value="reduce">Reduce Matching Sources</option><option value="toggle">${e.active?'Disable':'Enable'} This Source</option>${e.static&&e.active&&conditionResets(e,false)&&e.baseline!==e.current?'<option value="restore">Restore Baseline</option>':''}${e.eligibility==='table'?'<option value="confirm">Change Eligibility Confirmation</option>':''}<option value="remove">Remove This Source</option></select></label><label data-reduction hidden>Reduction Input<select name="method"><option>Magnitude</option><option>Final Degrees of Success</option></select></label><label data-amount><span>Magnitude</span><input type="number" min="1" value="1" required name="amount"></label><p class="subtle" data-hint></p><button class="primary">Apply Adjustment</button></form>`)
    dialog=getDialog()
    const form=dialog.querySelector('form'),f=form.elements
    const change=()=>{form.querySelector('[data-reduction]').hidden=f.operation.value!=='reduce';form.querySelector('[data-amount] span').textContent=f.operation.value==='reduce'?f.method.value:'Magnitude';f.amount.disabled=!['increase','reduce'].includes(f.operation.value);form.querySelector('[data-amount]').hidden=f.amount.disabled;form.querySelector('[data-hint]').textContent=f.operation.value==='reduce'?'Reduces each active, eligible source of this condition.':f.operation.value==='remove'?'Removes this source from the sheet.':''}
    f.operation.onchange=f.method.onchange=change;change()
    form.onsubmit=ev=>{ev.preventDefault();const n=f.operation.value==='reduce' && f.method.value!=='Magnitude'?Math.ceil(f.amount.valueAsNumber/5):f.amount.valueAsNumber
      if(f.operation.value==='reduce')for(const other of [...effects]) {
        if(!sameCondition(e,other)||!isEffectActive(other)||protectedIds.has(other.id))continue
        other.current=Math.max(0,other.current-n);if(!other.current&&!other.static)effects.splice(effects.indexOf(other),1)
      }
      if(f.operation.value==='increase'){
        if(!Number.isSafeInteger(e.current+n)){f.amount.setCustomValidity('Magnitude out of range.');f.amount.reportValidity();f.amount.oninput=()=>f.amount.setCustomValidity('');return}
        e.current+=n
      }
      if(f.operation.value==='restore')e.current=e.baseline
      if(f.operation.value==='toggle')e.active=!e.active
      if(f.operation.value==='confirm'){if(e.conditionConfirmed)delete e.conditionConfirmed;else e.conditionConfirmed=true}
      if(f.operation.value==='remove')effects.splice(effects.indexOf(e),1)
      finish()
    }
  }
  render()
}
