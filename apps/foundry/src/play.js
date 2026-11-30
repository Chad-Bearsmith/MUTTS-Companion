import { applyDefeatThreshold, conditionResets, emptyEntityPlay } from '@mutts/core/domain/play'
import { packLockKey } from '@mutts/core/domain/sheet'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { effectiveThresholds, isEffectActive, modifiedTotal, sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'
import { skillCost } from '@mutts/core/library/build-cost'
import { permanentSources, skillTargets, syncAutomaticPlay } from '@mutts/core/library/automatic-play'
import { sameCondition, receipt } from './magnitude.ts'
import { catalog, effectSource, exportActor, readEffects, readItem, reference } from './exchange.ts'
import { button, choose, el, field, numberValue } from './controls.js'

const { Hooks, CONFIG } = globalThis
const openSheets = new WeakSet()
const pin = { packId: catalog.id, contentVersion: catalog.contentVersion, rulesRevision: catalog.rulesRevision }
const catalogKey = packLockKey(pin)
export function adjusted(base, skill, effects, context = 'ordinary') {
  return modifiedTotal(base, skill, effects, catalogKey, context)
}

export function actorBackup(actor) {
  return exportActor({ name: actor.name, type: actor.type, system: actor.system, items: [...actor.items], effects: actor.effects })
}

function requireOwner(doc) {
  if (!doc?.isOwner) throw new Error('An owner of the recipient or a GM must apply this change.')
}

function scope(record, independent) {
  if (!independent) return record.play.root
  return record.play.independent.find(s => s.id === independent.id)?.state ?? emptyEntityPlay(null)
}

function thresholds(doc, record, state, independent) {
  const { sheet } = record
  const base = independent ? skillBase(independent, skillCost(reference, independent, JSON.parse(doc.actor.system.portable).packs), sheet).total
    : sheetUniversalTotal(sheet, 'health')
  return effectiveThresholds(state, adjusted(base, { id: 'health', universal: true, tags: independent?.tags }, state.effects),
    independent ? undefined : adjusted(sheetUniversalTotal(sheet, 'stamina'), { id: 'stamina', universal: true }, state.effects),
    independent ? undefined : sheet)
}

function currentScope(doc) {
  const item = doc.documentName === 'Item'
  const record = actorBackup(item ? doc.actor : doc).characters[0]
  const independent = item ? readItem(doc).entry : undefined
  const state = scope(record, independent)
  return { record, state, limits: thresholds(doc, record, state, independent) }
}

function storedState(doc, stored) {
  if (doc.documentName === 'Actor') return stored.play.root
  if (!stored.session) {
    const orders = [...doc.actor.items].map(i => JSON.parse(i.system.portable).session?.order ?? -1)
    stored.session = { order: Math.max(-1, ...orders) + 1, state: emptyEntityPlay(null) }
  }
  return stored.session.state
}

const resourceNames = { damage: 'Damage', ap: 'Action Points' }

async function applyResource(doc, resource, delta, cardId) {
  requireOwner(doc)
  if (!Object.hasOwn(resourceNames, resource) || !Number.isSafeInteger(delta) || !delta) throw new Error('Choose a non-zero whole number.')
  if (cardId && doc.getFlag('mutts', 'appliedCards')?.[cardId]) throw new Error('This card was already applied.')
  const { state, record, limits } = currentScope(doc)
  if (state[resource] === null || (resource === 'ap' && state.defeated && delta > 0)) throw new Error('AP is unavailable for this recipient.')
  if (doc.type === 'enemy' && resource === 'damage' && delta < 0 && record.play.enemyDamageLocked) throw new Error('Damage recovery is locked.')
  const next = Math.max(0, state[resource] + delta)
  if (!Number.isSafeInteger(next)) throw new Error('Amount out of range.')
  const result = applyDefeatThreshold({ ...state, [resource]: next }, limits.defeat)
  const stored = JSON.parse(doc.system.portable)
  const target = storedState(doc, stored)
  Object.assign(target, { ap: result.ap, damage: result.damage, defeated: result.defeated })
  const update = { 'system.portable': JSON.stringify(stored) }
  if (cardId) update[`flags.mutts.appliedCards.${cardId}`] = true
  await doc.update(update)
}

function cardControls(parent) {
  const recipients = globalThis.game.actors.filter(a => a.visible)
  const recipient = choose(parent, 'Card recipient', [['', 'Choose an Actor'], ...recipients.map(a => [a.id, a.name])])
  const resource = choose(parent, 'Resource', Object.entries(resourceNames))
  const amount = field(parent, 'Signed change', 1, 'number')
  amount.removeAttribute('min')
  parent.append(button('Post resource card', async () => {
    const actor = globalThis.game.actors.get(recipient.value)
    const delta = Number(amount.value)
    if (!actor?.visible || !delta || !Number.isSafeInteger(delta)) throw new Error('Choose a recipient and a non-zero whole number.')
    const label = el('p', `${actor.name}: ${resourceNames[resource.value]} ${delta > 0 ? '+' : ''}${delta}`)
    await CONFIG.ChatMessage.documentClass.create({ content: label.outerHTML,
      flags: { mutts: { resourceCard: { actorId: actor.id, resource: resource.value, delta } } } })
  }))
}

export function registerCards() {
  Hooks.on('renderChatMessageHTML', (message, element) => {
    const card = message.getFlag('mutts', 'resourceCard')
    if (!card || !Object.hasOwn(resourceNames, card.resource) || !Number.isSafeInteger(card.delta)) return
    const actor = globalThis.game.actors.get(card.actorId)
    if (!actor?.isOwner) return
    const applied = actor.getFlag('mutts', 'appliedCards')?.[message.id]
    const control = button(applied ? 'Applied' : 'Apply resource change', async () => {
      await applyResource(actor, card.resource, card.delta, message.id)
      control.replaceWith(el('span', 'Applied'))
    })
    control.disabled = Boolean(applied)
    const confirmation = el('div', `${actor.name} · ${resourceNames[card.resource]} ${card.delta > 0 ? '+' : ''}${card.delta} `)
    confirmation.append(control)
    element.querySelector('.message-content')?.append(confirmation)
  })
}

function amountFrom(input, mode) {
  const n = numberValue(input)
  if (!Number.isSafeInteger(n) || n < 1) throw new Error('Enter a positive whole number.')
  // Magnitude & Final Degrees of Success; R02 Always Round Up.
  return mode.value === 'degrees' ? Math.ceil(n / 5) : n
}

async function enforceThreshold(doc) {
  const { state, limits } = currentScope(doc)
  const result = applyDefeatThreshold(state, limits.defeat)
  if (result.damage === state.damage && result.defeated === state.defeated && result.ap === state.ap) return
  const stored = JSON.parse(doc.system.portable)
  Object.assign(storedState(doc, stored), { damage: result.damage, ap: result.ap, defeated: result.defeated })
  await doc.update({ 'system.portable': JSON.stringify(stored) })
}

function nextEffectOrder(doc) {
  return 1 + Math.max(-1, ...doc.effects.map(e => e.flags.mutts?.order ?? -1))
}

function conditionControls(parent, doc, skills, independent) {
  const change = (label, action) => button(label, async () => {
    requireOwner(doc)
    await action()
    await enforceThreshold(doc)
  })

  const stored = JSON.parse(doc.system.portable)
  const legacy = storedState(doc, stored).effects
  if (legacy.length) {
    parent.append(el('p', legacy.map(e => `${e.name} (${e.current})`).join(', ')), change('Convert saved conditions to Active Effects', async () => {
      const latest = JSON.parse(doc.system.portable)
      const old = storedState(doc, latest)
      const sources = old.effects.map(effectSource)
      if (!sources.length) return
      old.effects = []
      await doc.update({ 'system.portable': JSON.stringify(latest), effects: [...doc.effects.map(e => e.toObject()), ...sources] })
    }))
    return
  }
  const mode = choose(parent, 'Magnitude input', [['magnitude', 'Entered Magnitude'], ['degrees', 'Final Degrees of Success ÷ 5 (round up)']])
  const amount = field(parent, 'Amount to apply or reduce', 1, 'number')
  parent.append(change('Refresh Static Tag sources', async () => {
    const { record } = currentScope(doc)
    const owner = doc.actor ?? doc
    const synced = syncAutomaticPlay(record.play, record.sheet, reference, JSON.parse(owner.system.portable).packs, catalog)
    const updated = scope({ ...record, play: synced }, independent).effects.filter(e => e.automatic)
    const byId = new Map(updated.map(e => [e.id, e]))
    const remove = [], updates = []
    for (const native of doc.effects) {
      const [old] = readEffects([], [native])
      if (!old?.automatic) continue
      const replacement = byId.get(old.id)
      if (!replacement) remove.push(native.id)
      else {
        updates.push({ _id: native.id, ...effectSource(replacement, native.flags.mutts.order) })
        byId.delete(old.id)
      }
    }
    if (updates.length) await doc.updateEmbeddedDocuments('ActiveEffect', updates)
    if (remove.length) await doc.deleteEmbeddedDocuments('ActiveEffect', remove)
    if (byId.size) await doc.createEmbeddedDocuments('ActiveEffect', [...byId.values()].map((effect, index) => effectSource(effect, nextEffectOrder(doc) + index)))
  }))
  for (const effect of doc.effects) {
    const [data] = readEffects([], [effect])
    if (!data) continue
    const line = el('div')
    line.className = 'mutts-entry'
    const description = `${effectDisplayName(data)} · ${data.kind} · ${data.source || 'Unspecified source'} · current ${data.current}${data.static ? ' / Static ' + (data.baseline ?? '—') : ''}`
    line.append(el('span', description), change('Reduce', async () => {
      const reduction = amountFrom(amount, mode)
      const protectedIds = permanentSources(currentScope(doc).record.sheet, reference, independent)
      const updates = [], remove = []
      for (const native of doc.effects) {
        const [latest] = readEffects([], [native])
        if (!latest || !isEffectActive(latest) || !sameCondition(latest, data)) continue
        if (latest.automatic && latest.static && protectedIds.has(latest.id)) continue
        const current = Math.max(0, latest.current - reduction)
        if (!latest.static && !current) remove.push(native.id)
        else updates.push({ _id: native.id, 'flags.mutts.condition': JSON.stringify({ ...latest, current }) })
      }
      if (updates.length) await doc.updateEmbeddedDocuments('ActiveEffect', updates)
      if (remove.length) await doc.deleteEmbeddedDocuments('ActiveEffect', remove)
    }), change(effect.disabled ? 'Enable' : 'Disable', async () => {
      await effect.update({ disabled: !effect.disabled })
    }))
    if (data.eligibility === 'table') line.append(change(data.conditionConfirmed ? 'Withdraw eligibility' : 'Confirm eligibility', async () => {
      const [latest] = readEffects([], [effect])
      if (latest.conditionConfirmed) delete latest.conditionConfirmed
      else latest.conditionConfirmed = true
      await effect.update({ 'flags.mutts.condition': JSON.stringify(latest) })
    }))
    if (data.active && data.static && data.baseline !== null && conditionResets(data, false)) line.append(change('Restore baseline', async () => {
      const [latest] = readEffects([], [effect])
      await effect.update({ 'flags.mutts.condition': JSON.stringify({ ...latest, current: latest.baseline }) })
    }))
    parent.append(line)
  }
  const definition = choose(parent, 'Condition', catalog.conditions.map(d => [d.id, d.kind + ' · ' + d.label]))
  const target = choose(parent, 'Binding for targeted conditions', [['', 'Choose when applicable'], ...skillTargets(skills, independent).map(t => [t.id, t.label])])
  const variable = field(parent, 'Condition variable (if applicable)', '')
  const type = choose(parent, 'Duration', [['temporary', 'Temporary'], ['static', 'Static']])
  const source = field(parent, 'Condition source', '')
  parent.append(change('Apply condition', async () => {
    const d = catalog.conditions.find(d => d.id === definition.value)
    if (!source.value.trim()) throw new Error('Enter the source for this application.')
    const magnitude = amountFrom(amount, mode)
    const fixed = type.value === 'static'
    const targeted = /(?:boost|hinder)-x$/.test(d.id)
    if (targeted && !target.value) throw new Error('Choose the affected Skill, Function or Tag.')
    const value = receipt({ id: crypto.randomUUID(), name: d.label, kind: d.kind, active: true,
      source: source.value.trim(), current: magnitude, baseline: fixed ? magnitude : null, static: fixed,
      catalog: { ...pin, definitionId: d.id }, ...(variable.value.trim() && { variable: variable.value.trim() }), ...(targeted && { target: target.value, variable: target.selectedOptions[0].text }) },
      currentScope(doc).state.effects, catalogKey)
    if (!fixed && value.current > 0) {
      for (const native of doc.effects) {
        const [old] = readEffects([], [native])
        if (!old || old.static || !old.active || old.source !== value.source || !sameCondition(old, value)) continue
        // Banes & Boons: replace a lower temporary Magnitude, otherwise add one.
        const current = value.current > old.current ? value.current : old.current + 1
        if (!Number.isSafeInteger(current)) throw new Error('Magnitude out of range.')
        await native.update({ 'flags.mutts.condition': JSON.stringify({ ...old, current }) })
        return
      }
    }
    if (value.current || fixed) await doc.createEmbeddedDocuments('ActiveEffect', [effectSource(value, nextEffectOrder(doc))])
  }))
}

export function appendPlay(root, doc, record, independent) {
  const details = el('details')
  details.open = openSheets.has(doc)
  details.addEventListener('toggle', () => {
    if (!details.isConnected) return
    if (details.open) openSheets.add(doc)
    else openSheets.delete(doc)
  })
  details.append(el('summary', 'Assisted play'))
  const state = scope(record, independent)
  const limits = thresholds(doc, record, state, independent)
  details.append(el('p', `Damage ${state.damage} / ${limits.defeat ?? '—'} · AP ${state.ap ?? '—'} · AP threshold ${limits.ap ?? '—'} · ${state.defeated ? 'Defeated' : 'Active'}`))
  const skills = independent ? independent.entity?.skills ?? [] : record.sheet.skills
  const choices = [{ id: 'health', name: 'Health', universal: true, tags: independent?.tags }]
  if (!independent) choices.push({ id: 'stamina', name: 'Stamina', universal: true })
  choices.push(...skills.filter(s => s.function !== 'Passive'))
  const selection = choose(details, 'Inspect Skill', choices.map(s => [s.id, s.name]))
  const context = choose(details, 'Roll context', [['ordinary', 'Ordinary'], ['other-target', 'Targeting others'], ['initiative', 'Initiative']])
  const breakdown = el('p')
  function showTotal() {
    const skill = choices.find(s => s.id === selection.value)
    const owner = doc.documentName === 'Item' ? doc.actor : doc
    const packs = JSON.parse(owner.system.portable).packs
    let base
    if (skill.id === 'health' && independent) base = skillBase(independent, skillCost(reference, independent, packs), record.sheet).total
    else if (skill.universal) base = sheetUniversalTotal(record.sheet, skill.id)
    else base = skillBase(skill, skillCost(reference, skill, packs), record.sheet).total
    const result = adjusted(base, skill, state.effects, context.value)
    breakdown.textContent = [`Base ${base ?? '—'} · Adjusted ${result.total ?? '—'}`,
      ...result.modifiers.map(m => `${m.name} ${m.amount > 0 ? '+' : ''}${m.amount} (${m.sources.join(', ')})`)].join(' · ')
  }
  selection.addEventListener('change', showTotal)
  context.addEventListener('change', showTotal)
  showTotal()
  details.append(breakdown)
  const controls = el('fieldset')
  controls.disabled = !doc.isOwner
  for (const [key, label] of Object.entries(resourceNames)) {
    if (state[key] === null) continue
    for (const delta of [-1, 1]) controls.append(button(`${label} ${delta > 0 ? '+1' : '−1'}`, () => applyResource(doc, key, delta)))
  }
  if (state.defeated) controls.append(button('Record recovery', async () => {
    requireOwner(doc)
    const { record, state, limits } = currentScope(doc)
    if (doc.type === 'enemy' && record.play.enemyDamageLocked) throw new Error('Recovery is locked.')
    if (limits.defeat !== null && state.damage >= limits.defeat) throw new Error('Reduce Damage below the Defeat Threshold first.')
    const stored = JSON.parse(doc.system.portable)
    storedState(doc, stored).defeated = false
    await doc.update({ 'system.portable': JSON.stringify(stored) })
  }))
  conditionControls(controls, doc, skills, independent)
  details.append(controls)
  if (!independent) cardControls(details)
  root.append(details)
}
