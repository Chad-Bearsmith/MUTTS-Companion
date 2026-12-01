import { sizeWealth } from '../../apps/foundry/src/wealth-input.js'
import { cleanupReview, canImprove } from './session-review.js'
import { effectsPage, groupsOf } from './effects-review.js'
import { detailsPage, initPortrait, portraitDialog, identity } from './details-review.js'
import { resourceReview } from './resource-review.js'
import './play-review.css'
import { characterBuild, markControl } from './build-review.js'
import './sheet.css'
import { reference } from '../../apps/foundry/src/exchange.ts'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { flawCost, flawStaticMagnitude, skillCost } from '@mutts/core/library/build-cost'
import { isEffectActive } from '@mutts/core/library/skill-totals'
import { changeResource, limits as scopeLimits, play, readTotal as scopeTotal, sheet, universals } from './model.js'

import { icon } from '../../apps/foundry/src/icons.js'
const $ = selector => document.querySelector(selector)
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const wealthReview = document.body.hasAttribute('data-wealth-review')
const tabs = ['Combat','Expertise','Independent','Flaws','Effects','Build','Details']
const openSkills = new Set()
const scroll = new Map()
let active = 'Combat'
let owner = null
const build = () => owner?.entity ?? sheet
const state = () => owner ? play.independent.find(s => s.id === owner.id).state : play.root
const sources = () => state().effects
const limits = () => scopeLimits(owner)
const readTotal = (entry, context) => scopeTotal(entry, context, state())
const entryById = id => [...universals, ...sheet.skills, ...build().skills].find(skill => skill.id === id)
const viewStates = new Map()

function openSheet(next) {
  if (dialog.open) dialog.close()
  viewStates.set(owner?.id ?? 'root', {active})
  owner = next
  const saved = viewStates.get(owner?.id ?? 'root')
  updateHeader()
  navigate(saved?.active ?? 'Combat',false)
}
const signed = n => n > 0 ? '+' + n : String(n).replace('-','−')
const btn = (label, action, id = '', cls = '') => `<button class="${cls}" data-action="${action}" data-id="${escape(id)}">${label}</button>`
function theme(dark) {
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.classList.toggle('theme-dark', dark)
  $('#theme').innerHTML = icon(dark ? 'sun' : 'moon') + (dark ? 'Light' : 'Dark')
  $('#theme').setAttribute('aria-label', 'Switch to ' + (dark ? 'light' : 'dark') + ' theme')
}
theme(matchMedia('(prefers-color-scheme: dark)').matches)
$('#theme').onclick = () => theme(!document.documentElement.classList.contains('dark'))
function updateHeader() {
  const name=owner?.name??identity.name, art=(owner?owner.entity:sheet)?.art
  $('.window').setAttribute('aria-label',name+' Sheet')
  $('.chrome-title').textContent=owner?'Independent Skill Sheet':'Actor Sheet'
  $('.byline h1').textContent=name
  $('.byline .overline').textContent=owner?'Independent Skill':'Character'
  $('.byline p').innerHTML=owner?btn('← '+escape(identity.name),'parent'):escape(sheet.creationPackage??'')
  $('.art-button img').hidden=!art
  if(art)$('.art-button img').src=art
  $('.art-button .initials').textContent=art?'':name.slice(0,1)

  $('#universals').innerHTML = (owner ? [owner] : universals).map(s => {
    const { base, total } = readTotal(s)
    return `<button class="universal" data-action="roll" data-id="${escape(s.id)}" title="Inspect or roll ${escape(s.name)}"><span class="stat-label">${owner ? icon('health') : icon(s.id)}${owner ? 'Health' : s.name}</span><b class="stat-value">${total}</b><small>Base ${base} · ${signed(total-base)}</small></button>`
  }).join('')
  const thresholds = limits()
  function meter(key, name, threshold, caption) {
    const parentAP = owner && key === 'ap' && state().ap === null
    const resourceState = parentAP ? play.root : state()
    const n = key === 'wealth' ? (play.wealth??0) : resourceState[key]
    const sizing = key==='wealth' ? ' title="'+n+'" style="--wealth-digits:'+String(n).length+'"' : ''
    const step=d=>`<button data-resource="${key}" data-owner="${parentAP ? 'parent' : 'self'}" data-delta="${d}" aria-label="${d > 0 ? 'Increase' : 'Decrease'} ${escape(name)}" title="${d > 0 ? 'Increase' : 'Decrease'} ${escape(name)}" ${(n === 0 && d < 0 || key === 'ap' && resourceState.defeated && d > 0 || key === 'wealth' && n === Number.MAX_SAFE_INTEGER && d > 0) ? 'disabled' : ''}>${d > 0 ? '+' : '−'}</button>`
    return `<section class="meter ${key}"><h3>${icon(key === 'ap' ? 'combat' : key)}${escape(name)}</h3><div class="count-line stepper">${step(-1)}<label class="typed-resource"><input type="number" step="1" min="0" aria-label="${escape(name)}" data-balance="${key}" data-original="${n}" value="${n}"${sizing}>${key==='wealth'?' ¤':''}</label>${step(1)}</div>
      ${key === 'wealth' ? '' : `<div class="track" aria-hidden="true"><i style="width:${Math.min(100,n/threshold*100)}%"></i></div><small>${caption} <b>${threshold}</b></small>`}</section>`
  }
  const activeGroups=groupsOf(sources().filter(isEffectActive))
  const compactEffects=activeGroups.map(g=>g.name+' '+g.value)
  const summaries=activeGroups.map(g=>`<button class="condition-link ${g.first.kind.toLowerCase()}" data-tab="Effects"><span class="emblem">${icon(g.first.kind.toLowerCase())}</span><span><b>${escape(g.name)}</b><small>${g.first.kind} · ${g.sources.length} ${g.sources.length===1?'source':'sources'}</small></span><strong>${g.value}</strong></button>`).join('')
  $('#rail').innerHTML = `<h2>Resources</h2>${meter('damage','Damage Value',thresholds.defeat,'Defeat Threshold')}${owner && state().ap === null ? meter('ap',identity.name+'’s Action Points',scopeLimits().ap,'Parent AP Threshold') : meter('ap','Action Points',thresholds.ap,'Action Point Threshold')}
    ${state().defeated ? '<p><b>Defeated</b></p>' + btn('Record Recovery','recover') : ''}${owner ? btn('Place as Token','scene',owner.id) : meter('wealth','Wealth')}<section class="conditions"><h2>Active Effects</h2>${summaries || '<small>No active effects</small>'}<button class="section-link" data-tab="Effects">Manage Effects ${icon('chevron')}</button></section>`
  $('#rail-toggle').textContent = `Damage ${state().damage}${state().ap === null ? '' : ' · AP ' + state().ap} · ${compactEffects.join(' · ') || 'No effects'} ▾`
  $('#rail-toggle').setAttribute('aria-expanded', $('aside').classList.contains('open'))
}
$('#rail-toggle').onclick = () => { $('aside').classList.toggle('open'); updateHeader() }
function notes(value) {
  return `<div class="breakdown"><span>Base <b>${value.base ?? '—'}</b></span>${value.modifiers.map(m => `<span>${escape(m.name)} <b>${signed(m.amount)}</b> (${m.sources.map(escape).join(', ')})</span>`).join('')}<span>Adjusted <b>${value.total ?? '—'}</b></span></div>`
}
function group(title, contents, count) {
  return `<section class="group"><div class="group-head"><h3>${title}</h3><span class="count">${count}</span></div>${contents}</section>`
}
function card(s) {
  const expanded = openSkills.has(s.id), passive = s.function === 'Passive', child = Boolean(s.entity)
  const vals = readTotal(s)
  const tracker = state().trackers.find(t => t.skillId === s.id)
  const counter = tracker ? `<div class="actions"><span>Charges</span><span class="stepper charge-counter"><button data-action="spend" data-id="${escape(s.id)}" aria-label="Spend Charge" title="Spend Charge">−</button><b>${tracker.count} / ${tracker.resetTo}</b><button data-action="refill" data-id="${escape(s.id)}" aria-label="Restore Charge" title="Restore Charge">+</button></span></div>` : ''
  const tags = s.tags.map(t => `<span class="tag">${t.category === 'Range' ? 'Range ' : ''}${escape(tagDisplayName(t))}</span>`).join('')
  return `<article class="skill ${expanded ? 'expanded' : ''}"><div class="row">${markControl(s,state())}
    <button class="disclose" data-action="expand" data-id="${escape(s.id)}" aria-expanded="${expanded}">${icon('chevron')}<span><span class="skill-name">${escape(s.name)}</span><span class="tags">${tags || '<small>Subordinate sheet</small>'}</span></span></button>
    <span class="total"><strong>${vals.total ?? '—'}</strong><small>${passive ? 'Static Mag.' : child ? 'Health' : 'Skill Total'}</small></span>
    ${passive ? btn('Inspect','expand',s.id,'minor') : child ? btn('Open','child',s.id,'minor') + btn('Scene','scene',s.id,'minor') : btn(icon('die') + 'Roll','roll',s.id,'roll')}</div>
    ${expanded ? `<div class="skill-info"><p>${escape(s.description)}</p>${passive ? 'Static Magnitude ' + vals.total : notes(vals)}${counter}<div class="actions">${btn('Edit Skill','edit',s.id)}</div></div>` : ''}</article>`
}
function title(name, right='') { return `<div class="heading"><h2>${escape(name)}</h2>${right}</div>` }
function groups() {
  if (active === 'Combat') return ['Action','Reaction','Passive'].map(fn => {
    const items = build().skills.filter(s => s.function === fn)
    if (!items.length) return ''
    return group(fn,items.map(card).join(''),items.length)
  }).join('')
  const items = build().skills.filter(s => s.function === active)
  return items.length ? items.map(card).join('') : `<small>No matching ${active} Skills.</small>`
}
function page() {
  const pane = $('#page')
  const untrainedButton = btn(icon('die') + 'Untrained Skill Roll','untrained')
  if (active === 'Flaws') pane.innerHTML = title('Flaws') + build().flaws.map(f => {
    const cost = flawCost(reference,f)
    const tags = [f.bane, ...f.tags].filter(Boolean)
    return `<article class="box"><div class="source-title"><h3>${escape(f.name)}</h3><b>Static Magnitude ${flawStaticMagnitude(f,cost) ?? '—'}</b></div>
      <p>${escape(f.description)}</p><div class="tags">${tags.map(t => `<span class="tag">${escape(t.category)} · ${escape(tagDisplayName(t))}</span>`).join('')}</div>
      <small>${f.flawPoints} Flaw Points · Tag Cost ${cost.total ?? '—'}</small><div class="actions">${btn('Edit Flaw','edit-flaw',f.id)}</div></article>`
  }).join('')
  if (active === 'Combat') pane.innerHTML = title('Combat Skills',untrainedButton) + groups()
  if (active === 'Independent' || active === 'Expertise') {
    const expertise = active === 'Expertise'
    pane.innerHTML=title(active+' Skills',expertise?untrainedButton:'')+groups()
  }
  if(active==='Effects')effectsPage(pane,{state:state(),owner,modal,dialog,refresh:updateHeader})
  if(active==='Build' && !owner){
    characterBuild(pane,{modal,dialog,refresh:updateHeader})
    return
  }
  if (active === 'Build') {
    pane.innerHTML=title('Independent Build')+`<div class="box source-title"><div><b>${escape(owner.name)} · ${owner.buildPoints} BP</b><small>${build().skills.reduce((sum,s)=>sum+(s.buildPoints??0),0)} BP invested in subordinate Skills</small></div>${btn('Edit Independent','edit',owner.id)}</div>`+
      group('Skills',build().skills.map(s => `<div class="box source-title">${markControl(s,state())}<div><b>${escape(s.name)}</b><small>${s.function} · ${s.buildPoints} BP</small></div>${btn('Edit Skill','edit',s.id)}</div>`).join(''),build().skills.length) + group('Flaws',build().flaws.map(f => `<div class="box source-title"><b>${escape(f.name)}</b>${btn('Edit Flaw','edit-flaw',f.id)}</div>`).join(''),build().flaws.length)+btn('End Session','end-session')
  }
  if(active==='Details')detailsPage(pane,{owner,modal,dialog,refresh:refreshSheet,portrait:choosePortrait,loaded:()=>{messages.reset();openSkills.clear();scroll.clear();viewStates.clear();openSheet(null);navigate('Details')}})

}
function navigate(tab, remember = true) {
  const scope = owner?.id ?? 'root'
  if (remember) scroll.set(scope + active,$('#page').scrollTop)
  active = tab
  const visibleTabs = owner ? tabs.filter(t => t !== 'Independent') : tabs
  $('.sheet-tabs').innerHTML = visibleTabs.map(t => `<button data-tab="${t}" ${active === t ? 'aria-current="page"' : ''}>${icon(t.toLowerCase())}${t}</button>`).join('')
  page()
  $('#page').scrollTop = scroll.get(scope + tab) || 0
}
const dialog = $('#dialog')
function modal(name, content) {
  dialog.innerHTML = `<div class="heading"><h2 id="dialog-title">${escape(name)}</h2><button data-action="close" aria-label="Close Dialog" title="Close Dialog">${icon('close')}</button></div>${content}`
  if (!dialog.open) dialog.showModal()
}
const messages=resourceReview({dialog,modal,refresh:refreshSheet})
function cleanup(session){cleanupReview(session,{modal,dialog,refresh:refreshSheet,post:messages.post,name:identity.name})}
function refreshSheet(){updateHeader();page()}
function choosePortrait(){portraitDialog(owner,modal,dialog,refreshSheet)}
function commitBalance(input) {
  if(input.value==='')input.value='0'
  const n=input.valueAsNumber, key=input.dataset.balance, parent=owner && key==='ap' && state().ap===null
  const current=key==='wealth'?play.wealth??0:(parent?play.root:state())[key]
  if(!Number.isSafeInteger(n)||n<0){input.value=current;if(key==='wealth')sizeWealth(input);return}
  if(key==='wealth')sizeWealth(input)
  if(current===n)return
  try{
    if(key==='wealth')play.wealth=n
    else messages.adjust(key,n-current,parent?null:owner)
  }catch(error){input.value=current;modal('Resource Adjustment','<p>'+escape(error.message)+'</p>');return}
  // Keep the current target alive through blur so the next click still lands.
  const meter=input.closest('.meter')
  input.value=key==='wealth'?play.wealth:(parent?play.root:state())[key]
  input.dataset.original=input.value
  const threshold=key==='damage'?limits().defeat:(parent?scopeLimits():limits()).ap
  const track=meter.querySelector('.track i')
  if(track)track.style.width=Math.min(100,Number(input.value)/threshold*100)+'%'
  meter.querySelector('[data-delta="-1"]').disabled=Number(input.value)===0
  if(key==='wealth')meter.querySelector('[data-delta="1"]').disabled=n===Number.MAX_SAFE_INTEGER
  setTimeout(()=>{if(!dialog.open && !document.activeElement?.closest('#rail'))updateHeader()},0)
}
function normalize(input){
  if(input?.matches('input[type=number]') && input.value==='' && !input.validity.badInput){
    input.value='0';input.dispatchEvent(new Event('input',{bubbles:true}))
  }
}
document.addEventListener('focusout',e=>{normalize(e.target);if(e.target.dataset.balance)commitBalance(e.target)})
document.addEventListener('keydown',e=>{
  if(e.key==='Enter' && e.target.matches('input[type=number]')){normalize(e.target);if(e.target.dataset.balance){e.preventDefault();e.target.blur()}}
})
document.addEventListener('click',e=>{const submit=e.target.closest('button');if(submit?.type==='submit')submit.form?.querySelectorAll('input[type=number]').forEach(normalize)},true)
function editFlaw(flaw) {
  modal('Edit Flaw', `<form id="flaw-form"><label>Name<input required name="flawName" value="${escape(flaw.name)}"></label>
    <label>Description<textarea name="description">${escape(flaw.description)}</textarea></label><button class="primary">Save Draft</button></form>`)
  $('#flaw-form').onsubmit = event => {
    event.preventDefault()
    const fields = event.target.elements
    if (!fields.flawName.value.trim()) { fields.flawName.focus(); return }
    flaw.name = fields.flawName.value.trim()
    flaw.description = fields.description.value
    dialog.close()
    page()
  }
}
function edit(s) {
  const prior = skillCost(reference,s)
  modal('Edit ' + s.name, `<form id="item-form"><label>Build Points<input type="number" name="bp" required min="0" max="99999" step="1" value="${s.buildPoints}"></label>
    ${prior.lines.map(line => `<div class="pool">${escape(line.label)}<b>${line.amount} BP</b></div>`).join('')}<p id="estimate"></p><div class="actions"><button class="primary">Save Draft</button></div></form>`)
  const form = $('#item-form')
  const preview = () => {
    const cost = skillCost(reference,{...s, buildPoints:form.elements.bp.valueAsNumber})
    $('#estimate').textContent = cost.result ?? cost.message ?? 'Enter Build Points'
  }
  form.oninput = preview
  preview()
  form.onsubmit = e => { e.preventDefault(); s.buildPoints = form.elements.bp.valueAsNumber; dialog.close(); updateHeader(); page() }
}
document.addEventListener('change', event => {
  const id = event.target.dataset.improve
  if (!id) return
  const skill = entryById(id)
  const scope = state()
  if (!skill || !canImprove(skill) || scope.improvement.some(m => m.skillId === id && m.status === 'resolved')) return
  if(event.target.checked && skill.function==='Passive'){
    event.target.checked=false
    modal('Confirm Training','<p>Mark '+escape(skill.name)+' after its Training Cost has been paid for this session.</p><div class="actions"><button data-action="close">Cancel</button><button class="primary" data-trained>Mark Trained Skill</button></div>')
    dialog.querySelector('[data-trained]').onclick=()=>{scope.improvement.push({skillId:id,name:skill.name,status:'pending'});dialog.close();refreshSheet()}
    return
  }
  scope.improvement = scope.improvement.filter(m => m.skillId !== id)
  if (event.target.checked) scope.improvement.push({skillId:id,name:skill.name,status:'pending'})
},true)
document.addEventListener('click', event => {
  const b = event.target.closest('button')
  if (!b) return
  if (b.dataset.tab) {
    navigate(b.dataset.tab)
    if (!b.closest('.sheet-tabs')) { $('aside').classList.remove('open'); updateHeader(); $('#page').focus() }
    else $('.sheet-tabs [aria-current]').focus()
    return
  }
  if (b.dataset.resource) {
    if (b.dataset.resource === 'wealth') play.wealth = Math.max(0,play.wealth + Number(b.dataset.delta))
    else changeResource(b.dataset.resource, Number(b.dataset.delta), b.dataset.owner === 'parent' ? null : owner)
    updateHeader()
    document.querySelector(`[data-resource="${b.dataset.resource}"][data-delta="${b.dataset.delta}"]`)?.focus()
    return
  }
  const { action, id } = b.dataset, s = entryById(id)
  const effect = sources().find(e => e.id === id)
  switch(action) {
    case 'expand':
      if (openSkills.has(id)) openSkills.delete(id); else openSkills.add(id)
      page(); document.querySelector(`[data-action="expand"][data-id="${escape(id)}"]`)?.focus(); break
    case 'spend':
    case 'refill': {
      const tracker = state().trackers.find(t => t.skillId === id)
      tracker.count = Math.max(0, Math.min(tracker.resetTo, tracker.count + (action === 'spend' ? -1 : 1)))
      page()
      break
    }
    case 'untrained': messages.roll(null,readTotal,state()); break
    case 'end-scene': cleanup(false); break
    case 'end-session': cleanup(true); break
    case 'chat': messages.chat(); break
    case 'portrait': choosePortrait(); break
    case 'edit-flaw': editFlaw(build().flaws.find(f => f.id === id)); break
    case 'close': dialog.close(); break
    case 'roll': messages.roll(s,readTotal,state()); break
    case 'edit': edit(s); break
    case 'toggle': effect.active = !effect.active; updateHeader(); page(); break
    case 'restore': effect.current = effect.baseline; updateHeader(); page(); break
    case 'recover':
      if (state().damage < limits().defeat) { state().defeated = false; updateHeader() }
      else modal('Record Recovery','<p>Reduce Damage below the Defeat Threshold first.</p>')
      break
    case 'child': openSheet(s); break
    case 'parent': openSheet(null); break
    case 'scene': showScene(id); break

  }
})
if (wealthReview) {
  play.wealth = 123456
  $('aside').classList.add('open')
}
$('#rail').addEventListener('input', event => {
  if (event.target.dataset.balance === 'wealth') sizeWealth(event.target)
})
initPortrait($('.portrait').src)
updateHeader()
navigate(document.body.hasAttribute('data-build-review') ? 'Build' : document.body.hasAttribute('data-play-review')?'Effects':'Combat')

// The sample Scene stores only placement and the owning Item's identity.
const tokens = new Map()
function showScene(itemId) {
  const item = sheet.skills.find(s => s.id === itemId && s.entity)
  modal('Sample Scene', `<p>Drag <b draggable="true" id="token-palette">${escape(item.name)}</b> to a square, or click an empty square to place it. Click a token to open its sheet.</p><div class="scene-grid"></div>`)
  const grid = $('.scene-grid')
  function draw() {
    grid.replaceChildren()
    for (let cell = 0; cell < 24; cell++) {
      const occupant = tokens.get(cell)
      const target = document.createElement('button')
      const label = occupant ? sheet.skills.find(s => s.id === occupant).name : ''
      target.textContent = label
      target.setAttribute('aria-label', label ? 'Open ' + label : 'Place token on square ' + (cell + 1))
      target.onclick = () => {
        if (occupant) openSheet(sheet.skills.find(s => s.id === occupant))
        else { tokens.set(cell,itemId); draw() }
      }
      target.draggable = Boolean(occupant)
      target.ondragstart = e => e.dataTransfer.setData('text/mutts-cell', String(cell))
      target.ondragover = e => e.preventDefault()
      target.ondrop = e => {
        e.preventDefault()
        if (occupant) return
        const from = e.dataTransfer.getData('text/mutts-cell')
        if (from && tokens.has(Number(from))) {
          tokens.set(cell,tokens.get(Number(from)))
          tokens.delete(Number(from))
        } else if (e.dataTransfer.getData('text/mutts-item') === itemId) tokens.set(cell,itemId)
        draw()
      }
      grid.append(target)
    }
  }
  $('#token-palette').ondragstart = e => e.dataTransfer.setData('text/mutts-item',itemId)
  draw()
}
