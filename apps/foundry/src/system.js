import { registerInitiative } from './initiative.js'
import { actorSheetClass } from './actor-sheet.js'
import { el, button } from './controls.js'
import { actorBackup, registerCards } from './play.js'
import { newActor, newItem, previewImport, readItem } from './exchange.ts'
import { MuttsItemSheet } from './item-sheet.js'
import { registerIndependentDrops } from './independent-token.js'

const { foundry, Hooks, CONFIG } = globalThis
const limit = 32 * 1024 * 1024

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
  const backup = actorBackup(actor)
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  if (blob.size > limit) throw new Error('This export exceeds the Companion file limit of 32 MiB.')
  const link = el('a')
  link.href = URL.createObjectURL(blob)
  link.download = `${actor.name.replace(/[^\p{L}\p{N}_-]+/gu, '-') || 'character'}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

const MuttsActorSheet = actorSheetClass(importButton, exportFile)

class PortableModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { portable: new foundry.data.fields.StringField({ initial: '', blank: true }) }
  }
}

Hooks.once('init', () => {
  registerInitiative()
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

registerCards()

registerIndependentDrops()
