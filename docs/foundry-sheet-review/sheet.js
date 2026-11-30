import './sheet.css'
import { reference } from '../../apps/foundry/src/exchange.ts'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { flawCost, flawStaticMagnitude, skillCost } from '@mutts/core/library/build-cost'
import { characterBudget } from '@mutts/core/library/build-profile'
import { isEffectActive } from '@mutts/core/library/skill-totals'
import { changeResource, limits as scopeLimits, play, readTotal as scopeTotal, sheet, universals } from './model.js'

const paths = {
  combat:'M13 2 4 14h7l-1 8 10-13h-8z', expertise:'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14',
  independent:'M4 5h7v7H4z M13 13h7v7h-7z M7 12v5h6', flaws:'m13 2-4 8 5 3-4 9 M4 3h16v18H4z', effects:'m12 2 2.5 6.5L21 11l-6.5 2.5L12 20l-2.5-6.5L3 11l6.5-2.5z',
  build:'m3 19 1-5L16 2l5 5L9 19l-6 1z M13 5l5 5', details:'M5 2h10l4 4v16H5z M14 2v5h5 M8 11h8 M8 15h7',
  health:'M12 21 3 12C-2 4 7 0 12 7c5-7 14-3 9 5z', stamina:'M2 13h5l3-9 4 16 3-8h5',
  chevron:'m9 5 7 7-7 7', die:'m12 2 10 7-3 10-7 3-8-4L2 8z M2 8l10 2 10-1 M12 10v12',
  moon:'M20 15a9 9 0 0 1-11-12A9 9 0 1 0 20 15z', sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  damage:'M12 2s-7 8-7 13a7 7 0 0 0 14 0c0-5-7-13-7-13z', wealth:'M3 7c0-4 17-4 17 0s-17 4-17 0z M3 7v5c0 4 17 4 17 0V7 M3 12v5c0 4 17 4 17 0v-5',
  bane:'m5 7 7 7 7-7 M5 13l7 7 7-7', boon:'m5 11 7-7 7 7 M5 17l7-7 7 7',
  mark:'M6 3h12v18l-6-4-6 4z', close:'m6 6 12 12 M6 18 18 6', sliders:'M3 7h6m5 0h7 M3 17h11m5 0h2 M9 4v6m6 4v6',
}
function icon(key) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[key] + '"/></svg>'
}
const $ = selector => document.querySelector(selector)
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const tabs = ['Combat','Expertise','Independent','Flaws','Effects','Build','Details']
let independentQuery = ''
const openSkills = new Set()
const scroll = new Map()
let active = 'Combat', query = '', notesDraft = play.notes
let owner = null
const build = () => owner?.entity ?? sheet
const state = () => owner ? play.independent.find(s => s.id === owner.id).state : play.root
const sources = () => state().effects
const limits = () => scopeLimits(owner)
const readTotal = (entry, context) => scopeTotal(entry, context, state())
const entryById = id => [...universals, ...sheet.skills, ...build().skills].find(skill => skill.id === id)
const viewStates = new Map()
let descriptionDraft = ''
function openSheet(next) {
  if (dialog.open) dialog.close()
  viewStates.set(owner?.id ?? 'root', { active, query, descriptionDraft })
  owner = next
  const saved = viewStates.get(owner?.id ?? 'root')
  query = saved?.query ?? ''
  descriptionDraft = saved?.descriptionDraft ?? owner?.description ?? ''
  const name = owner?.name ?? 'Mara Vale'
  $('.window').setAttribute('aria-label',name + ' sheet')
  $('.chrome-title').textContent = owner ? 'Independent Skill sheet' : 'Actor sheet'
  $('.byline h1').textContent = name
  $('.byline .overline').textContent = owner ? 'Independent Skill' : 'Character'
  $('.byline p').innerHTML = owner ? btn('← Mara Vale','parent') : 'Field surveyor · Flexible Basic Package'
  $('.portrait').hidden = Boolean(owner)
  updateHeader()
  navigate(saved?.active ?? 'Combat',false)
}
const signed = n => n > 0 ? '+' + n : String(n).replace('-','−')
const btn = (label, action, id = '', cls = '') => `<button class="${cls}" data-action="${action}" data-id="${id}">${label}</button>`
function theme(dark) {
  document.documentElement.classList.toggle('dark', dark)
  $('#theme').innerHTML = icon(dark ? 'sun' : 'moon') + (dark ? 'Light' : 'Dark')
  $('#theme').setAttribute('aria-label', 'Switch to ' + (dark ? 'light' : 'dark') + ' theme')
}
theme(matchMedia('(prefers-color-scheme: dark)').matches)
$('#theme').onclick = () => theme(!document.documentElement.classList.contains('dark'))
function updateHeader() {
  $('#universals').innerHTML = (owner ? [owner] : universals).map(s => {
    const { base, total } = readTotal(s)
    return `<button class="universal" data-action="roll" data-id="${s.id}" title="Inspect or roll ${s.name}"><span class="stat-label">${owner ? icon('health') : icon(s.id)}${owner ? 'Health' : s.name}</span><b class="stat-value">${total}</b><small>Base ${base} · ${signed(total-base)}</small></button>`
  }).join('')
  const thresholds = limits()
  function meter(key, name, threshold, caption) {
    const parentAP = owner && key === 'ap' && state().ap === null
    const resourceState = parentAP ? play.root : state()
    const n = resourceState[key]
    return `<section class="meter ${key}"><h3>${icon(key === 'ap' ? 'combat' : 'damage')}${name}</h3><div class="count-line"><b class="large-number">${n}</b><div class="stepper">${[-1,1].map(d =>
      `<button data-resource="${key}" data-owner="${parentAP ? 'parent' : 'self'}" data-delta="${d}" aria-label="${d > 0 ? 'Increase' : 'Decrease'} ${name}" title="${d > 0 ? 'Increase' : 'Decrease'} ${name}" ${(n === 0 && d < 0 || key === 'ap' && resourceState.defeated && d > 0) ? 'disabled' : ''}>${d > 0 ? '+' : '−'}</button>`).join('')}</div></div>
      <div class="track" aria-hidden="true"><i style="width:${Math.min(100,n/threshold*100)}%"></i></div><small>${caption} <b>${threshold}</b></small></section>`
  }
  const compactEffects = []
  const summaries = ['Bane','Boon'].map(kind => {
    const group = sources().filter(e => e.kind === kind && isEffectActive(e))
    if (!group.length) return ''
    // This fixture has exactly one condition per kind. Read its effective modifier from Core.
    const line = readTotal(owner ?? universals[1], 'initiative').modifiers.find(m => m.name === group[0].name)
    compactEffects.push(group[0].name + ' ' + Math.abs(line.amount))
    return `<button class="condition-link ${kind.toLowerCase()}" data-tab="Effects"><span class="emblem">${icon(kind.toLowerCase())}</span><span><b>${group[0].name}</b><small>${kind} · ${group.length} source${group.length === 1 ? '' : 's'}</small></span><strong title="Effective Magnitude">${Math.abs(line.amount)}</strong></button>`
  }).join('')
  $('#rail').innerHTML = `<h2>Resources</h2>${meter('damage','Damage Value',thresholds.defeat,'Defeat Threshold')}${owner && state().ap === null ? meter('ap','Mara Vale’s Action Points',scopeLimits().ap,'Parent AP Threshold') : meter('ap','Action Points',thresholds.ap,'Action Point Threshold')}
    ${state().defeated ? '<p><b>Defeated</b></p>' + btn('Record recovery','recover') : ''}${owner ? btn('Place as Token','scene',owner.id) : `<div class="wealth">${icon('wealth')}Wealth<b>${play.wealth} ¤</b></div>`}<section class="conditions"><h2>Active effects</h2>${summaries || '<small>No active effects</small>'}<button class="section-link" data-tab="Effects">Manage effects ${icon('chevron')}</button></section>`
  $('#rail-toggle').textContent = `Damage ${state().damage}${state().ap === null ? '' : ' · AP ' + state().ap} · ${compactEffects.join(' · ') || 'No effects'} ▾`
  $('#rail-toggle').setAttribute('aria-expanded', $('aside').classList.contains('open'))
}
$('#rail-toggle').onclick = () => { $('aside').classList.toggle('open'); updateHeader() }
function notes(value) {
  return `<div class="breakdown"><span>Base <b>${value.base ?? '—'}</b></span>${value.modifiers.map(m => `<span>${m.name} <b>${signed(m.amount)}</b> (${m.sources.map(escape).join(', ')})</span>`).join('')}<span>Adjusted <b>${value.total ?? '—'}</b></span></div>`
}
function group(title, contents, count) {
  return `<section class="group"><div class="group-head"><h3>${title}</h3><span class="count">${count}</span></div>${contents}</section>`
}
function card(s) {
  const expanded = openSkills.has(s.id), passive = s.function === 'Passive', child = Boolean(s.entity)
  const vals = readTotal(s), marked = state().improvement.some(i => i.skillId === s.id)
  const tracker = state().trackers.find(t => t.skillId === s.id)
  const counter = tracker ? `<div class="actions"><b>${tracker.count} / ${tracker.resetTo} charges</b>${btn('Spend charge','spend',s.id)}${btn('Restore charge','refill',s.id)}</div>` : ''
  const tags = s.tags.map(t => `<span class="tag">${t.category === 'Range' ? 'Range ' : ''}${tagDisplayName(t)}</span>`).join('')
  return `<article class="skill ${expanded ? 'expanded' : ''}"><div class="row">
    <button class="disclose" data-action="expand" data-id="${s.id}" aria-expanded="${expanded}">${icon('chevron')}<span><span class="skill-name">${s.name}${marked ? '<span aria-label="Improvement pending" title="Improvement pending">' + icon('mark') + '</span>' : ''}</span><span class="tags">${tags || '<small>Subordinate sheet</small>'}</span></span></button>
    <span class="total"><strong>${vals.total ?? '—'}</strong><small>${passive ? 'Static Mag.' : child ? 'Health' : 'Skill Total'}</small></span>
    ${passive ? btn('Inspect','expand',s.id,'minor') : child ? btn('Open','child',s.id,'minor') + btn('Scene','scene',s.id,'minor') : btn(icon('die') + 'Roll','roll',s.id,'roll')}</div>
    ${expanded ? `<div class="skill-info"><p>${s.description}</p>${passive ? 'Static Magnitude ' + vals.total : notes(vals)}${counter}<div class="actions">${btn('Edit Skill','edit',s.id)}${btn(marked ? 'Clear Improvement' : 'Mark Improvement','mark',s.id)}</div></div>` : ''}</article>`
}
function title(name, right='') { return `<div class="heading"><h2>${name}</h2>${right}</div>` }
function groups() {
  if (active === 'Combat') return ['Action','Reaction','Passive'].map(fn => {
    const items = build().skills.filter(s => s.function === fn)
    if (!items.length) return ''
    return group(fn,items.map(card).join(''),items.length)
  }).join('')
  const items = build().skills.filter(s => s.function === active && (s.name + ' ' + s.description).toLowerCase().includes((active === 'Independent' ? independentQuery : query).toLowerCase()))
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
      <small>${f.flawPoints} Flaw Points · Tag cost ${cost.total ?? '—'}</small><div class="actions">${btn('Edit Flaw','edit-flaw',f.id)}</div></article>`
  }).join('')
  if (active === 'Combat') pane.innerHTML = title('Combat Skills','<div class="roll-tools">' + untrainedButton + '<button data-tab="Build">' + icon('sliders') + 'Manage Skills</button></div>') + groups()
  if (active === 'Independent' || active === 'Expertise') {
    const expertise = active === 'Expertise'
    pane.innerHTML = title(active + ' Skills', expertise ? untrainedButton : '') +
      `<label class="search">Search ${active}<input id="search" type="search" value="${escape(expertise ? query : independentQuery)}" placeholder="Skill name or description"></label><div id="matches">${groups()}</div>`
  }
  if (active === 'Effects') pane.innerHTML = title('Effects') + ['Bane','Boon'].map(kind => {
    const effects = sources().filter(e => e.kind === kind)
    if (!effects.length) return group(kind + 's','<small>No sources</small>',0)
    const modifier = readTotal(owner ?? universals[1], 'initiative').modifiers.find(m => m.name === effects[0].name)
    return group(kind + 's', `<p class="subtle">${effects[0].name} · Effective Magnitude <b>${Math.abs(modifier?.amount ?? 0)}</b></p>` + effects.map(e =>
      `<div class="box"><div class="source-title"><h3>${e.source}</h3><strong>${e.current}</strong></div><small>${e.static ? 'Static baseline ' + e.baseline : 'Temporary'} · ${e.active ? 'Enabled' : 'Disabled'}</small><div class="actions">${btn(e.active ? 'Disable source' : 'Enable source','toggle',e.id)}${e.static && e.current !== e.baseline ? btn('Restore baseline','restore',e.id) : ''}</div></div>`).join(''), effects.length)
  }).join('')
  if (active === 'Build') {
    const budget = owner ? null : characterBudget(sheet)
    pane.innerHTML = title(owner ? 'Independent build' : 'Character build') + (owner ? `<div class="box source-title"><div><b>${owner.name} · ${owner.buildPoints} BP</b><small>${build().skills.reduce((sum,skill) => sum + (skill.buildPoints ?? 0),0)} BP invested in subordinate Skills</small></div>${btn('Edit Independent','edit',owner.id)}</div>` : `<div class="box"><h3>${sheet.creationPackage}</h3><div class="pool">Universal BP remaining <b>${budget.universalRemaining}</b></div><div class="pool">General BP remaining <b>${budget.pools.remaining.general}</b></div><div class="pool">Available Flaw BP <b>${budget.pools.remaining.flaws}</b></div></div>`) +
      group('Skills',build().skills.map(s => `<div class="box source-title"><div><b>${s.name}</b><small>${s.function} · ${s.buildPoints} BP</small></div>${btn('Edit Skill','edit',s.id)}</div>`).join(''),build().skills.length) + group('Flaws',build().flaws.map(f => `<div class="box source-title"><b>${escape(f.name)}</b>${btn('Edit Flaw','edit-flaw',f.id)}</div>`).join(''),build().flaws.length)
  }
  if (active === 'Details' && owner) pane.innerHTML = title('Independent details') + `<label>Description<textarea id="description">${escape(descriptionDraft)}</textarea></label>${btn('Save description','save-description')}`
  if (active === 'Details' && !owner) pane.innerHTML = title('Character details') + `<div class="box"><h3>Description</h3><p>${sheet.description}</p><label>Session notes<textarea id="notes">${escape(notesDraft)}</textarea></label>${btn('Save notes','save-notes','','primary')}<p class="status" role="status"></p></div>`
}
function navigate(tab, remember = true) {
  const scope = owner?.id ?? 'root'
  if (remember) scroll.set(scope + active,$('#page').scrollTop)
  active = tab
  const visibleTabs = owner ? tabs.filter(t => t !== 'Independent') : tabs
  $('.tabs').innerHTML = visibleTabs.map(t => `<button data-tab="${t}" ${active === t ? 'aria-current="page"' : ''}>${icon(t.toLowerCase())}${t}</button>`).join('')
  page()
  $('#page').scrollTop = scroll.get(scope + tab) || 0
}
const dialog = $('#dialog')
function modal(name, content) {
  dialog.innerHTML = `<div class="heading"><h2 id="dialog-title">${name}</h2><button data-action="close" aria-label="Close dialog" title="Close dialog">${icon('close')}</button></div>${content}`
  if (!dialog.open) dialog.showModal()
}
function roll(s) {
  if (readTotal(s).total === null) {
    modal(s.name, '<p>Skill Total unavailable. Review the Tag costs and saved base value.</p>' + btn('Edit Skill','edit',s.id))
    return
  }
  modal('Roll ' + s.name, `<label>Roll context<select id="context"><option value="ordinary">Ordinary</option><option value="other-target">Targeting others</option><option value="initiative">Initiative</option></select></label><div id="roll-values"></div>${btn('Preview roll card','sample',s.id,'primary')}`)
  function show() { $('#roll-values').innerHTML = notes(readTotal(s,$('#context').value)) }
  $('#context').onchange = show
  show()
}
function sample(s) {
  const context = $('#context').value, value = readTotal(s,context)
  const degrees = value.total - 33
  modal(s.name, `<span class="overline">Chat card preview</span><div class="result"><div class="result-head"><b>33</b><strong>Critical ${degrees < 0 ? 'failure' : 'success'}</strong></div><p>Sample d100 · Skill Total ${value.total}</p><p><strong>${Math.abs(degrees)}</strong> Degrees of ${degrees < 0 ? 'Failure' : 'Success'}</p></div>${notes(value)}<p>Choose the Critical outcome and resolve opposition at the table.</p><div class="actions">${btn('Prepare resource change','prepare')}</div>`)
}
// Basics & Dice Rules → Untrained Skill Rolls, Advantage & Disadvantage, Criticals.
function untrainedRoll() {
  modal('Untrained Skill Roll', `<form id="untrained-form"><p>Skill Total <b>25</b></p>
    <label>Difficulty Modifier<input name="difficulty" type="number" step="1" value="0" required></label>
    <label>Roll mode<select name="mode"><option>Ordinary</option><option>Advantage</option><option>Disadvantage</option></select></label>
    <button class="primary">Roll d100</button></form>`)
  $('#untrained-form').onsubmit = event => {
    event.preventDefault()
    const { difficulty, mode } = event.target.elements
    const total = 25 + difficulty.valueAsNumber
    if (!Number.isSafeInteger(total)) { difficulty.focus(); return }
    const die = Math.floor(Math.random() * 100) + 1
    const swapped = die === 100 ? 100 : (die % 10) * 10 + Math.floor(die / 10)
    let used = die
    if (mode.value === 'Advantage') used = Math.min(die,swapped)
    if (mode.value === 'Disadvantage') used = Math.max(die,swapped)
    const degrees = total - used
    const outcome = degrees >= 0 ? 'Success' : 'Failure'
    const critical = used === 100 || used % 11 === 0
    modal('Untrained Skill Roll', `<div class="result"><div class="result-head"><b>${used}</b><strong>${critical ? 'Critical ' : ''}${outcome}</strong></div>
      <p>d100 ${die} · ${mode.value}${mode.value === 'Ordinary' ? '' : ' · Swapped ' + swapped}</p>
      <p>Base 25 · Difficulty ${signed(difficulty.valueAsNumber)} · Adjusted total ${total}</p>
      <p><b>${Math.abs(degrees)}</b> Degrees of ${outcome}</p></div>`)
  }
}
function editFlaw(flaw) {
  modal('Edit Flaw', `<form id="flaw-form"><label>Name<input required name="flawName" value="${escape(flaw.name)}"></label>
    <label>Description<textarea name="description">${escape(flaw.description)}</textarea></label><button class="primary">Save draft</button></form>`)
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
    ${prior.lines.map(line => `<div class="pool">${line.label}<b>${line.amount} BP</b></div>`).join('')}<p id="estimate"></p><div class="actions"><button class="primary">Save draft</button></div></form>`)
  const form = $('#item-form')
  const preview = () => {
    const cost = skillCost(reference,{...s, buildPoints:form.elements.bp.valueAsNumber})
    $('#estimate').textContent = cost.result ?? cost.message ?? 'Enter Build Points'
  }
  form.oninput = preview
  preview()
  form.onsubmit = e => { e.preventDefault(); s.buildPoints = form.elements.bp.valueAsNumber; dialog.close(); updateHeader(); page() }
}
document.addEventListener('input', event => {
  if (event.target.id === 'description') descriptionDraft = event.target.value
  if (event.target.id === 'search') {
    if (active === 'Independent') independentQuery = event.target.value
    else query = event.target.value
    $('#matches').innerHTML = groups()
  }
  if (event.target.id === 'notes') { notesDraft = event.target.value; $('.status').textContent = 'Unsaved changes' }
})
document.addEventListener('click', event => {
  const b = event.target.closest('button')
  if (!b) return
  if (b.dataset.tab) {
    navigate(b.dataset.tab)
    if (!b.closest('.tabs')) { $('aside').classList.remove('open'); updateHeader(); $('#page').focus() }
    else $('.tabs [aria-current]').focus()
    return
  }
  if (b.dataset.resource) {
    changeResource(b.dataset.resource, Number(b.dataset.delta), b.dataset.owner === 'parent' ? null : owner)
    updateHeader()
    document.querySelector(`[data-resource="${b.dataset.resource}"][data-delta="${b.dataset.delta}"]`)?.focus()
    return
  }
  const { action, id } = b.dataset, s = entryById(id)
  const effect = sources().find(e => e.id === id)
  switch(action) {
    case 'expand':
      if (openSkills.has(id)) openSkills.delete(id); else openSkills.add(id)
      page(); document.querySelector(`[data-action="expand"][data-id="${id}"]`)?.focus(); break
    case 'mark':
      if (state().improvement.some(i => i.skillId === id)) state().improvement = state().improvement.filter(i => i.skillId !== id)
      else state().improvement.push({skillId:id,name:s.name,status:'pending'})
      page(); break
    case 'spend':
    case 'refill': {
      const tracker = state().trackers.find(t => t.skillId === id)
      tracker.count = Math.max(0, Math.min(tracker.resetTo, tracker.count + (action === 'spend' ? -1 : 1)))
      page()
      break
    }
    case 'untrained': untrainedRoll(); break
    case 'edit-flaw': editFlaw(build().flaws.find(f => f.id === id)); break
    case 'close': dialog.close(); break
    case 'roll': roll(s); break
    case 'sample': sample(s); break
    case 'edit': edit(s); break
    case 'toggle': effect.active = !effect.active; updateHeader(); page(); break
    case 'restore': effect.current = effect.baseline; updateHeader(); page(); break
    case 'recover':
      if (state().damage < limits().defeat) { state().defeated = false; updateHeader() }
      else modal('Record recovery','<p>Reduce Damage below the Defeat Threshold first.</p>')
      break
    case 'save-notes': play.notes = notesDraft; $('.status').textContent = 'Saved to this preview.'; break
    case 'child': openSheet(s); break
    case 'parent': openSheet(null); break
    case 'scene': showScene(id); break
    case 'save-description': owner.description = descriptionDraft; page(); break
    case 'prepare':
      modal('Resource change', `<form id="change-form"><label>Recipient<select required><option value="">Choose an Actor</option><option>${owner?.name ?? 'Mara Vale'}</option></select></label><label>Resource<select name="resource"><option value="damage">Damage Value</option>${state().ap === null ? '' : '<option value="ap">Action Points</option>'}</select></label><label>Signed change<input required name="amount" type="number" step="1" value="1" min="-9999" max="9999"></label><button class="primary">Apply to preview</button></form>`)
      $('#change-form').onsubmit = e => {
        e.preventDefault()
        const form = e.target.elements, key = form.resource.value, delta = form.amount.valueAsNumber
        if (key === 'ap' && state().defeated && delta > 0) { modal('Action Points','<p>AP is unavailable while Defeated.</p>'); return }
        changeResource(key,delta,owner); updateHeader(); modal('Change applied',`<p>${owner?.name ?? 'Mara Vale'} · ${key === 'ap' ? 'Action Points' : 'Damage Value'} ${signed(delta)}. Current value <b>${state()[key]}</b>.</p>`)
      }; break
  }
})
updateHeader()
navigate('Combat')

// The sample Scene stores only placement and the owning Item's identity.
const tokens = new Map()
function showScene(itemId) {
  const item = sheet.skills.find(s => s.id === itemId && s.entity)
  modal('Sample scene', `<p>Drag <b draggable="true" id="token-palette">${escape(item.name)}</b> to a square, or click an empty square to place it. Click a token to open its sheet.</p><div class="scene-grid"></div>`)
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
