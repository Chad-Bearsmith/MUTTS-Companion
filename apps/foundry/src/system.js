import { characterBudget, enemyBudget, spentSkillBP } from '@mutts/core/library/build-profile'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import { skillBase, sheetUniversalTotal, sheetFlawMagnitude } from '@mutts/core/library/skill-totals'
import { creationPackages, enemyTiers, enemyThreats } from '@mutts/core/domain/sheet-type'
import { skillFunctions } from '@mutts/core/domain/sheet'
import { tagSnapshot } from '@mutts/core/library/reference'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { exportActor, itemSource, newActor, newItem, previewImport, readItem, reference } from './exchange.ts'

const { foundry, Hooks, CONFIG } = globalThis
const { ActorSheetV2, ItemSheetV2 } = foundry.applications.sheets
const limit = 32 * 1024 * 1024

function el(tag, text) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}

function button(label, action) {
  const node = el('button', label)
  node.type = 'button'
  node.addEventListener('click', async () => {
    node.disabled = true
    try { await action() } catch (error) { globalThis.ui.notifications.error(error.message) }
    finally { node.disabled = false }
  })
  return node
}

function field(parent, label, value, type = 'text') {
  const wrapper = el('label', label)
  const input = el(type === 'textarea' ? 'textarea' : 'input')
  if (type !== 'textarea') input.type = type
  if (type === 'number') { input.min = '0'; input.step = '1' }
  input.value = value ?? ''
  wrapper.append(input)
  parent.append(wrapper)
  return input
}

function numberValue(input) {
  if (!input.validity.valid) throw new Error('Enter a non-negative whole number or leave the value blank.')
  return input.value === '' ? null : Number(input.value)
}

function choose(parent, label, entries) {
  const wrapper = el('label', label)
  const select = el('select')
  for (const [value, name] of entries) select.add(new Option(name, value))
  wrapper.append(select)
  parent.append(wrapper)
  return select
}

function actorData(actor) {
  return { name: actor.name, type: actor.type, system: actor.system, items: Array.from(actor.items) }
}

async function importFile(file, owner) {
  if (!file) return
  if (file.size > limit) throw new Error('Choose a character export of 32 MiB or less.')
  const preview = previewImport(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()))
  const { record, packs, warnings } = preview
  const dialog = el('dialog')
  const title = el('h2', 'Import a new Actor')
  const status = el('p')
  status.setAttribute('role', 'alert')
  dialog.append(title, el('p', record.name), el('p',
    `${preview.actor.type} · ${record.sheet.skills.length} Skills · ${record.sheet.flaws.length} Flaws`))
  for (const p of packs) dialog.append(el('p', `Embedded pack: ${p.manifest.packId} ${p.manifest.contentVersion}`))
  for (const warning of warnings) dialog.append(el('p', warning))
  dialog.append(status, button('Create new Actor', async () => {
    try {
      const created = await CONFIG.Actor.documentClass.create(preview.actor)
      if (!created) throw new Error('Actor creation was cancelled.')
      dialog.close()
      await created.sheet.render({ force: true })
    } catch (error) { status.textContent = error.message }
  }), button('Cancel', () => dialog.close()))
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  owner.body.append(dialog)
  dialog.showModal()
}

function importButton() {
  return button('Import Companion character', () => {
    const picker = el('input')
    picker.type = 'file'
    picker.accept = '.json,application/json'
    picker.addEventListener('change', () => importFile(picker.files[0], document).catch(e => globalThis.ui.notifications.error(e.message)), { once: true })
    picker.click()
  })
}

function exportFile(actor) {
  const backup = exportActor(actorData(actor))
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  if (blob.size > limit) throw new Error('This export exceeds the Companion file limit of 32 MiB.')
  const link = el('a')
  link.href = URL.createObjectURL(blob)
  link.download = `${actor.name.replace(/[^\p{L}\p{N}_-]+/gu, '-') || 'character'}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function summary(entry, sheet, packs) {
  if ('function' in entry) {
    const cost = skillCost(reference, entry, packs)
    const base = skillBase(entry, cost, sheet)
    const value = entry.function === 'Passive' ? `Static Magnitude ${base.magnitude ?? '—'}` : `Skill Total ${base.total ?? '—'}`
    return `${entry.function} · ${entry.buildPoints ?? '—'} BP · Tag cost ${cost.total ?? '—'} BP · ${value}`
  }
  const cost = flawCost(reference, entry, packs)
  return `${entry.flawPoints ?? '—'} Flaw Points · Tag cost ${cost.total ?? '—'} FP · Static Magnitude ${sheetFlawMagnitude(entry, cost, sheet) ?? '—'}`
}

function group(parent, enabled) {
  const controls = el('fieldset')
  controls.disabled = !enabled
  parent.append(controls)
  return controls
}

function assertCurrent(doc, original) {
  if (!doc.isOwner || doc.name !== original.name || doc.system.portable !== original.portable)
    throw new Error('This document changed or is read-only. Reopen the sheet to review the current values.')
}

class MuttsActorSheet extends ActorSheetV2 {
  static DEFAULT_OPTIONS = { classes: ['mutts-sheet'], tag: 'div', position: { width: 560, height: 'auto' } }

  async _renderHTML() {
    const actor = this.document
    const backup = exportActor(actorData(actor))
    const { sheet } = backup.characters[0]
    const original = { name: actor.name, portable: actor.system.portable }
    const root = el('section')
    const controls = group(root, this.isEditable)
    const name = field(controls, 'Name', actor.name)
    const description = field(controls, 'Description', sheet.description, 'textarea')
    const health = field(controls, 'Health BP', sheet.health.buildPoints, 'number')
    const stamina = field(controls, 'Stamina BP', sheet.stamina.buildPoints, 'number')
    let profile, tier, threat
    if (actor.type === 'enemy') {
      tier = choose(controls, 'Enemy tier', enemyTiers.map(value => [value, value]))
      threat = choose(controls, 'Threat', enemyThreats.map(value => [value, value]))
      tier.value = sheet.enemyProfile?.tier ?? 'Basic'
      threat.value = sheet.enemyProfile?.threat ?? 'Foe'
    } else {
      profile = choose(controls, 'Creation package', [['', 'No package selected'], ...creationPackages.map(value => [value, value])])
      profile.value = sheet.creationPackage ?? ''
    }
    controls.append(button('Save Actor', async () => {
      assertCurrent(actor, original)
      if (!name.value.trim()) throw new Error('Enter an Actor name.')
      const stored = JSON.parse(original.portable)
      stored.sheet.description = description.value
      stored.sheet.health.buildPoints = numberValue(health)
      stored.sheet.stamina.buildPoints = numberValue(stamina)
      if (profile?.value) stored.sheet.creationPackage = profile.value
      else if (profile) delete stored.sheet.creationPackage
      if (tier && threat && (sheet.enemyProfile || tier.value !== 'Basic' || threat.value !== 'Foe'))
        stored.sheet.enemyProfile = { tier: tier.value, threat: threat.value }
      stored.character.updatedAt = new Date().toISOString()
      await actor.update({ name: name.value.trim(), 'system.portable': JSON.stringify(stored) })
    }))
    root.append(el('p', `Health Total ${sheetUniversalTotal(sheet, 'health') ?? '—'} · Stamina Total ${sheetUniversalTotal(sheet, 'stamina') ?? '—'}`))
    const budget = actor.type === 'enemy' ? enemyBudget(sheet) : characterBudget(sheet)
    if (budget) root.append(el('p', `BP remaining · Universal ${budget.universalRemaining} · General ${budget.pools.remaining.general} · Flaws ${budget.pools.remaining.flaws} · Over budget ${budget.overBudget}`))
    root.append(el('p', `Non-Universal Skills · ${spentSkillBP(sheet.skills)} BP invested`), el('h3', 'Skills and Flaws'))
    for (const item of [...actor.items].sort((a, b) => a.sort - b.sort)) {
      const { entry } = readItem(item)
      const row = el('div')
      row.className = 'mutts-entry'
      row.append(button(item.name, () => item.sheet.render({ force: true })), el('span', summary(entry, sheet, backup.contentPacks ?? [])))
      if (this.isEditable) row.append(button('Remove', async () => {
        const confirmed = await foundry.applications.api.DialogV2.confirm({ window: { title: 'Remove Item' },
          content: '<p>Remove this Item and its subordinate build and play data from the Actor?</p>' })
        if (confirmed && item.isOwner) await item.delete()
      }))
      root.append(row)
    }
    if (this.isEditable) {
      const add = group(root, true)
      const fn = choose(add, 'New Skill function', skillFunctions.map(f => [f, f]))
      async function addItem(source) {
        source.sort = Math.max(0, ...Array.from(actor.items, item => item.sort)) + 1
        const [created] = await actor.createEmbeddedDocuments('Item', [source])
        if (created) await created.sheet.render({ force: true })
      }
      add.append(button('Add Skill', () => addItem(newItem('skill', 'New Skill', fn.value))),
        button('Add Flaw', () => addItem(newItem('flaw', 'New Flaw'))))
    }
    if (actor.isOwner) root.append(button('Export Companion character', () => exportFile(actor)))
    if (CONFIG.Actor.documentClass.canUserCreate(globalThis.game.user)) root.append(importButton())
    return root
  }

  _replaceHTML(result, content) { content.replaceChildren(result) }
}

class MuttsItemSheet extends ItemSheetV2 {
  static DEFAULT_OPTIONS = { classes: ['mutts-sheet'], tag: 'div', position: { width: 520, height: 'auto' } }

  async _renderHTML() {
    const item = this.document
    const original = { name: item.name, portable: item.system.portable }
    const { entry, session } = readItem(item)
    const actor = item.actor ? exportActor(actorData(item.actor)) : null
    const root = el('section')
    root.append(el('p', summary(entry, actor?.characters[0].sheet, actor?.contentPacks ?? [])))
    const controls = group(root, this.isEditable)
    const name = field(controls, 'Name', entry.name)
    const description = field(controls, 'Description', entry.description, 'textarea')
    const skill = 'function' in entry
    const points = field(controls, skill ? 'Build Points' : 'Flaw Points', skill ? entry.buildPoints : entry.flawPoints, 'number')
    const staticValue = !skill || entry.function === 'Passive'
    const manual = field(controls, staticValue ? 'Manual Static Magnitude' : 'Manual Skill Total', staticValue ? entry.magnitude : entry.total, 'number')
    const current = el('div')
    controls.append(current)
    const options = reference.tags.filter(t => t.category !== 'Function' && (skill ? !t.contexts.every(c => c === 'Flaw') : t.contexts.includes('Flaw')))
    const tag = choose(controls, 'Official Tag', options.map(t => [t.id, `${t.label} · ${t.category}`]))
    const details = el('details')
    details.append(el('summary', 'Tag details and bindings'))
    controls.append(details)
    const tags = field(details, 'Tag instances (JSON)', JSON.stringify(entry.tags, null, 2), 'textarea')
    const bane = !skill && field(details, 'Bane Tag (JSON)', JSON.stringify(entry.bane, null, 2), 'textarea')
    function renderTags() {
      current.replaceChildren()
      const entries = JSON.parse(tags.value)
      const flawBane = bane && JSON.parse(bane.value)
      function row(instance, index) {
        const isBane = index === null
        const line = el('div')
        line.append(el('strong', tagDisplayName(instance)))
        for (const [v, variable] of instance.variables.entries()) {
          const input = field(line, variable.name, variable.value)
          input.addEventListener('input', () => {
            const content = JSON.parse(isBane ? bane.value : tags.value)
            const target = isBane ? content : content[index]
            target.variables[v].value = input.value
            const source = isBane ? bane : tags
            source.value = JSON.stringify(content, null, 2)
          })
        }
        line.append(button('Remove Tag', () => {
          if (isBane) bane.value = 'null'
          else tags.value = JSON.stringify(JSON.parse(tags.value).filter((_, i) => i !== index), null, 2)
          renderTags()
        }))
        current.append(line)
      }
      entries.forEach(row)
      if (flawBane) row(flawBane, null)
    }
    renderTags()
    controls.append(button('Add selected Tag to draft', () => {
      const def = options.find(t => t.id === tag.value)
      if (!def) return
      const instance = { id: crypto.randomUUID(), label: def.label, category: def.category,
        variables: def.parameters.map(p => ({ name: p.name, value: '' })),
        reference: { packId: reference.manifest.id, contentVersion: reference.manifest.contentVersion, rulesRevision: reference.manifest.rulesRevision,
          definitionId: def.id, snapshot: tagSnapshot(def, reference.manifest.source.attribution) } }
      if (!skill && def.category === 'Bane') bane.value = JSON.stringify(instance, null, 2)
      else tags.value = JSON.stringify([...JSON.parse(tags.value), instance], null, 2)
      renderTags()
    }))
    let child
    if (entry.function === 'Independent') {
      const nested = el('details')
      nested.append(el('summary', 'Subordinate Skills and Flaws'))
      controls.append(nested)
      child = field(nested, 'Independent build (JSON)', JSON.stringify(entry.entity ?? null, null, 2), 'textarea')
    }
    controls.append(button('Save Item', async () => {
      assertCurrent(item, original)
      const edited = { ...entry, name: name.value.trim(), description: description.value, tags: JSON.parse(tags.value),
        [skill ? 'buildPoints' : 'flawPoints']: numberValue(points), [staticValue ? 'magnitude' : 'total']: numberValue(manual) }
      if (bane) edited.bane = JSON.parse(bane.value)
      if (child) {
        const entity = JSON.parse(child.value)
        if (entity === null) delete edited.entity
        else edited.entity = entity
      }
      const source = itemSource(edited, item.sort, session)
      readItem(source)
      await item.update({ name: source.name, 'system.portable': source.system.portable })
    }))
    return root
  }

  _replaceHTML(result, content) { content.replaceChildren(result) }
}

class PortableModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { portable: new foundry.data.fields.StringField({ initial: '', blank: true }) }
  }
}

Hooks.once('init', () => {
  for (const [key, types, Sheet] of [['Actor', ['character', 'enemy'], MuttsActorSheet], ['Item', ['skill', 'flaw'], MuttsItemSheet]]) {
    for (const type of types) CONFIG[key].dataModels[type] = class extends PortableModel {}
    foundry.applications.apps.DocumentSheetConfig.registerSheet(CONFIG[key].documentClass, 'mutts', Sheet, { types, makeDefault: true, label: 'MUTTS' })
  }
})

Hooks.on('preCreateActor', actor => {
  if (!actor.system.portable) actor.updateSource({ 'system.portable': newActor(actor.type, actor.name).system.portable })
})
Hooks.on('preCreateItem', item => {
  if (!item.system.portable) item.updateSource({ 'system.portable': newItem(item.type, item.name).system.portable })
  const { entry } = readItem(item)
  if (item.actor && Array.from(item.actor.items).some(i => i.id !== item.id && i.type === item.type && readItem(i).entry.id === entry.id)) {
    globalThis.ui.notifications.warn('This Actor already has an Item with that MUTTS identity.')
    return false
  }
})
Hooks.on('renderActorDirectory', (_app, element) => {
  if (!CONFIG.Actor.documentClass.canUserCreate(globalThis.game.user) || element.querySelector('[data-mutts-import]')) return
  const control = importButton()
  control.dataset.muttsImport = ''
  const parent = element.querySelector('.directory-header') ?? element
  parent.append(control)
})
