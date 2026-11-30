import './sheet.css'
import { reference } from '../../apps/foundry/src/exchange.ts'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { skillCost } from '@mutts/core/library/build-cost'
import { characterBudget } from '@mutts/core/library/build-profile'
import { isEffectActive } from '@mutts/core/library/skill-totals'
import { changeResource, limits, play, readTotal, sheet, universals } from './model.js'

const paths = {
  combat:'M13 2 4 14h7l-1 8 10-13h-8z', expertise:'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14',
  effects:'m12 2 2.5 6.5L21 11l-6.5 2.5L12 20l-2.5-6.5L3 11l6.5-2.5z',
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
const tabs = ['Combat','Expertise','Effects','Build','Details']
const openSkills = new Set()
const scroll = new Map()
let active = 'Combat', query = '', notesDraft = play.notes
const sources = () => play.root.effects
const allEntries = [...universals, ...sheet.skills, ...sheet.skills.find(s => s.entity).entity.skills]
const entryById = id => allEntries.find(skill => skill.id === id)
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
  $('#universals').innerHTML = universals.map(s => {
    const { base, total } = readTotal(s)
    return `<button class="universal" data-action="roll" data-id="${s.id}" title="Inspect or roll ${s.name}"><span class="stat-label">${icon(s.id)}${s.name}</span><b class="stat-value">${total}</b><small>Base ${base} · ${signed(total-base)}</small></button>`
  }).join('')
  const thresholds = limits()
  function meter(key, name, threshold, caption) {
    const n = play.root[key]
    return `<section class="meter ${key}"><h3>${icon(key === 'ap' ? 'combat' : 'damage')}${name}</h3><div class="count-line"><b class="large-number">${n}</b><div class="stepper">${[-1,1].map(d =>
      `<button data-resource="${key}" data-delta="${d}" aria-label="${d > 0 ? 'Increase' : 'Decrease'} ${name}" title="${d > 0 ? 'Increase' : 'Decrease'} ${name}" ${(n === 0 && d < 0 || key === 'ap' && play.root.defeated && d > 0) ? 'disabled' : ''}>${d > 0 ? '+' : '−'}</button>`).join('')}</div></div>
      <div class="track" aria-hidden="true"><i style="width:${Math.min(100,n/threshold*100)}%"></i></div><small>${caption} <b>${threshold}</b></small></section>`
  }
  const compactEffects = []
  const summaries = ['Bane','Boon'].map(kind => {
    const group = sources().filter(e => e.kind === kind && isEffectActive(e))
    if (!group.length) return ''
    // This fixture has exactly one condition per kind. Read its effective modifier from Core.
    const line = readTotal(universals[1], 'initiative').modifiers.find(m => m.name === group[0].name)
    compactEffects.push(group[0].name + ' ' + Math.abs(line.amount))
    return `<button class="condition-link ${kind.toLowerCase()}" data-tab="Effects"><span class="emblem">${icon(kind.toLowerCase())}</span><span><b>${group[0].name}</b><small>${kind} · ${group.length} source${group.length === 1 ? '' : 's'}</small></span><strong title="Effective Magnitude">${Math.abs(line.amount)}</strong></button>`
  }).join('')
  $('#rail').innerHTML = `<h2>Resources</h2>${meter('damage','Damage Value',thresholds.defeat,'Defeat Threshold')}${meter('ap','Action Points',thresholds.ap,'Action Point Threshold')}
    ${play.root.defeated ? '<p><b>Defeated</b></p>' + btn('Record recovery','recover') : ''}<div class="wealth">${icon('wealth')}Wealth<b>${play.wealth} ¤</b></div><section class="conditions"><h2>Active effects</h2>${summaries || '<small>No active effects</small>'}<button class="section-link" data-tab="Effects">Manage effects ${icon('chevron')}</button></section>`
  $('#rail-toggle').textContent = `Damage ${play.root.damage} · AP ${play.root.ap} · ${compactEffects.join(' · ') || 'No effects'} ▾`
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
  const vals = readTotal(s), marked = play.root.improvement.some(i => i.skillId === s.id)
  const tracker = play.root.trackers.find(t => t.skillId === s.id)
  const counter = tracker ? `<div class="actions"><b>${tracker.count} / ${tracker.resetTo} charges</b>${btn('Spend charge','spend',s.id)}${btn('Restore charge','refill',s.id)}</div>` : ''
  const tags = s.tags.map(t => `<span class="tag">${t.category === 'Range' ? 'Range ' : ''}${tagDisplayName(t)}</span>`).join('')
  return `<article class="skill ${expanded ? 'expanded' : ''}"><div class="row">
    <button class="disclose" data-action="expand" data-id="${s.id}" aria-expanded="${expanded}">${icon('chevron')}<span><span class="skill-name">${s.name}${marked ? '<span aria-label="Improvement pending" title="Improvement pending">' + icon('mark') + '</span>' : ''}</span><span class="tags">${tags || '<small>Subordinate sheet</small>'}</span></span></button>
    <span class="total"><strong>${vals.total ?? '—'}</strong><small>${passive ? 'Static Mag.' : child ? 'Health' : 'Skill Total'}</small></span>
    ${passive ? btn('Inspect','expand',s.id,'minor') : child ? btn('Open','child',s.id,'minor') : btn(icon('die') + 'Roll','roll',s.id,'roll')}</div>
    ${expanded ? `<div class="skill-info"><p>${s.description}</p>${passive ? 'Static Magnitude ' + vals.total : notes(vals)}${counter}<div class="actions">${btn('Edit Skill','edit',s.id)}${btn(marked ? 'Clear Improvement' : 'Mark Improvement','mark',s.id)}</div></div>` : ''}</article>`
}
function title(name, right='') { return `<div class="heading"><h2>${name}</h2>${right}</div>` }
function groups() {
  if (active === 'Combat') return ['Action','Reaction','Passive','Independent'].map(fn => {
    const items = sheet.skills.filter(s => s.function === fn)
    return group(fn,items.map(card).join(''),items.length)
  }).join('')
  const items = sheet.skills.filter(s => s.function === 'Expertise' && (s.name + ' ' + s.description).toLowerCase().includes(query.toLowerCase()))
  return items.length ? items.map(card).join('') : '<small>No matching Expertise Skills.</small>'
}
function page() {
  const pane = $('#page')
  if (active === 'Combat') pane.innerHTML = title('Combat Skills','<button data-tab="Build">' + icon('sliders') + 'Manage Skills</button>') + groups()
  if (active === 'Expertise') pane.innerHTML = title('Expertise Skills') + `<label class="search">Search Expertise<input id="search" type="search" value="${escape(query)}" placeholder="Skill name or description"></label><div id="matches">${groups()}</div>`
  if (active === 'Effects') pane.innerHTML = title('Effects') + ['Bane','Boon'].map(kind => {
    const effects = sources().filter(e => e.kind === kind)
    const modifier = readTotal(universals[1], 'initiative').modifiers.find(m => m.name === effects[0].name)
    return group(kind + 's', `<p class="subtle">${effects[0].name} · Effective Magnitude <b>${Math.abs(modifier?.amount ?? 0)}</b></p>` + effects.map(e =>
      `<div class="box"><div class="source-title"><h3>${e.source}</h3><strong>${e.current}</strong></div><small>${e.static ? 'Static baseline ' + e.baseline : 'Temporary'} · ${e.active ? 'Enabled' : 'Disabled'}</small><div class="actions">${btn(e.active ? 'Disable source' : 'Enable source','toggle',e.id)}${e.static && e.current !== e.baseline ? btn('Restore baseline','restore',e.id) : ''}</div></div>`).join(''), effects.length)
  }).join('')
  if (active === 'Build') {
    const budget = characterBudget(sheet)
    pane.innerHTML = title('Character build') + `<div class="box"><h3>${sheet.creationPackage}</h3><div class="pool">Universal BP remaining <b>${budget.universalRemaining}</b></div><div class="pool">General BP remaining <b>${budget.pools.remaining.general}</b></div><div class="pool">Available Flaw BP <b>${budget.pools.remaining.flaws}</b></div></div>` +
      group('Skills',sheet.skills.map(s => `<div class="box source-title"><div><b>${s.name}</b><small>${s.function} · ${s.buildPoints} BP</small></div>${btn('Edit Skill','edit',s.id)}</div>`).join(''),sheet.skills.length)
  }
  if (active === 'Details') pane.innerHTML = title('Character details') + `<div class="box"><h3>Description</h3><p>${sheet.description}</p><label>Session notes<textarea id="notes">${escape(notesDraft)}</textarea></label>${btn('Save notes','save-notes','','primary')}<p class="status" role="status"></p></div>`
}
function navigate(tab) {
  scroll.set(active,$('#page').scrollTop)
  active = tab
  $('.tabs').innerHTML = tabs.map(t => `<button data-tab="${t}" ${active === t ? 'aria-current="page"' : ''}>${icon(t.toLowerCase())}${t}</button>`).join('')
  page()
  $('#page').scrollTop = scroll.get(tab) || 0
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
  form.onsubmit = e => { e.preventDefault(); s.buildPoints = form.elements.bp.valueAsNumber; dialog.close(); page() }
}
document.addEventListener('input', event => {
  if (event.target.id === 'search') { query = event.target.value; $('#matches').innerHTML = groups() }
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
    changeResource(b.dataset.resource, Number(b.dataset.delta))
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
      if (play.root.improvement.some(i => i.skillId === id)) play.root.improvement = play.root.improvement.filter(i => i.skillId !== id)
      else play.root.improvement.push({skillId:id,name:s.name,status:'pending'})
      page(); break
    case 'spend':
    case 'refill': {
      const tracker = play.root.trackers.find(t => t.skillId === id)
      tracker.count = Math.max(0, Math.min(tracker.resetTo, tracker.count + (action === 'spend' ? -1 : 1)))
      page()
      break
    }
    case 'close': dialog.close(); break
    case 'roll': roll(s); break
    case 'sample': sample(s); break
    case 'edit': edit(s); break
    case 'toggle': effect.active = !effect.active; updateHeader(); page(); break
    case 'restore': effect.current = effect.baseline; updateHeader(); page(); break
    case 'recover':
      if (play.root.damage < limits().defeat) { play.root.defeated = false; updateHeader() }
      else modal('Record recovery','<p>Reduce Damage below the Defeat Threshold first.</p>')
      break
    case 'save-notes': play.notes = notesDraft; $('.status').textContent = 'Saved to this preview.'; break
    case 'child':
      modal(s.name, `<span class="overline">Independent Skill</span><p>${s.description}</p><div class="pool">Health Skill Total<b>${readTotal(s).total}</b></div><div class="pool">Damage Value<b>${play.independent[0].state.damage}</b></div><div class="pool">Subordinate Skill<b>${s.entity.skills[0].name}</b></div><div class="actions">${btn('Edit Trail signs','edit','signs')}</div>`); break
    case 'prepare':
      modal('Resource change', `<form id="change-form"><label>Recipient<select required><option value="">Choose an Actor</option><option>Mara Vale</option></select></label><label>Resource<select name="resource"><option value="damage">Damage Value</option><option value="ap">Action Points</option></select></label><label>Signed change<input required name="amount" type="number" step="1" value="1" min="-9999" max="9999"></label><button class="primary">Apply to preview</button></form>`)
      $('#change-form').onsubmit = e => {
        e.preventDefault()
        const form = e.target.elements, key = form.resource.value, delta = form.amount.valueAsNumber
        if (key === 'ap' && play.root.defeated && delta > 0) { modal('Action Points','<p>AP is unavailable while Defeated.</p>'); return }
        changeResource(key,delta); updateHeader(); modal('Change applied',`<p>Mara Vale · ${key === 'ap' ? 'Action Points' : 'Damage Value'} ${signed(delta)}. Current value <b>${play.root[key]}</b>.</p>`)
      }; break
  }
})
updateHeader()
navigate('Combat')
