import {registerItemExchange} from './item-exchange.js'
import {registerGroupRolls} from './group-ui.js'
import {registerEnvironment} from './environment-sheet.js'
import {registerTransfers} from './reward-transfer.js'
import {registerRecipientRequests} from './recipient-request.js'
import {registerFlawCards} from './flaw-cards.js'
import {registerCardPrompts} from './card-prompt.js'
import { registerSrd } from './srd.js'
import { actorBar, registerTokenBars } from './token-bars.js'
import { registerFitName } from './fit-name.js'
import { newArtwork } from './import-art.js'
import { registerEnemyDefeat } from './enemy-defeat.js'
import { registerDeployment } from './deployment.js'
import {registerCardHistory} from './card-history.js'
import {registerPromptVisibility} from './prompt-message.js'
import { registerTurns } from './turns.js'
import { registerInitiative } from './initiative.js'
import { actorSheetClass } from './actor-sheet.js'
import { el, button, sheetDialog, showDialog } from './controls.js'
import { actorBackup, registerCards } from './play.js'
import { newActor, newItem, previewSheet, readItem } from './exchange.ts'
import { MuttsItemSheet } from './item-sheet.js'
import { registerIndependentDrops } from './independent-token.js'

import { libraryImport, libraryExport } from './library.js'
import { fileButton, downloadBackup } from './exchange-file.js'

const { foundry, Hooks, CONFIG } = globalThis

async function importFile(text) {
  const preview = previewSheet(text)
  const { record, warnings } = preview
  const dialog = sheetDialog('Import Companion Sheet',record.name)
  const status = el('p')
  status.setAttribute('role', 'alert')
  dialog.append(el('p',
    preview.actor.type==='environment' ? 'Environmental Zone · '+record.effects.length+' environmental sources' : `${preview.actor.type} · ${record.sheet.skills.length} Skills · ${record.sheet.flaws.length} Flaws`))
  for (const warning of warnings) dialog.append(el('p', warning))
  const create = button('Create New Actor', async () => {
    try {
      const artwork = await newArtwork(record.sheet ? record.sheet.art : record.art,preview.actor.prototypeToken)
      const created = await CONFIG.Actor.documentClass.create({...preview.actor,...artwork,
        flags:{mutts:{...preview.actor.flags?.mutts,...artwork.flags?.mutts}}})
      if (!created) throw new Error('Actor creation was cancelled.')
      dialog.close()
      await created.sheet.render({ force: true })
    } catch (error) { status.textContent = error.message }
  })
  create.className='primary'
  const actions=el('div');actions.className='actions'
  actions.append(button('Cancel',()=>dialog.close()),create)
  dialog.append(status,actions)
  showDialog(dialog)
}

function importButton() {
  return fileButton('Import Companion Sheet', importFile)
}

function exportFile(actor) {
  downloadBackup(actorBackup(actor),actor.name)
}

const MuttsActorSheet = actorSheetClass(exportFile)

class PortableModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { portable: new foundry.data.fields.StringField({ initial: '', blank: true }) }
  }
}

class ActorModel extends PortableModel {
  get damageValue() { return actorBar(this.parent, 'damageValue') }
  get actionPoints() { return actorBar(this.parent, 'actionPoints') }
}

Hooks.once('init', () => {
  registerSrd()
  Hooks.on('updateActor', MuttsItemSheet.refreshParentAP)
  registerTokenBars()
  registerEnvironment()
  registerFitName()
  registerInitiative()
  registerPromptVisibility()
  registerCardHistory()
  registerTurns()
  registerEnemyDefeat()
  registerDeployment()
  registerFlawCards()
  registerGroupRolls()
  registerCardPrompts()
  registerRecipientRequests()
  registerTransfers()
  for (const [key, types, Sheet] of [['Actor', ['character', 'enemy'], MuttsActorSheet], ['Item', ['skill', 'flaw'], MuttsItemSheet]]) {
    const Model = key === 'Actor' ? ActorModel : PortableModel
    for (const type of types) CONFIG[key].dataModels[type] = class extends Model {}
    foundry.applications.apps.DocumentSheetConfig.registerSheet(CONFIG[key].documentClass, 'mutts', Sheet, { types, makeDefault: true, label: 'MUTTS' })
  }
})

Hooks.on('preCreateActor', actor => {
  if(actor.type==='environment'){actor.updateSource({'prototypeToken.actorLink':true,'prototypeToken.bar1.attribute':null,'prototypeToken.bar2.attribute':null});return}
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
  const footer = element.querySelector('.directory-footer')
  if (!footer || footer.querySelector('[data-mutts-import]') || !CONFIG.Actor.documentClass.canUserCreate(globalThis.game.user)) return
  const control = importButton()
  control.dataset.muttsImport = ''
  footer.append(control)
  if (globalThis.game.user.isGM) footer.append(fileButton('Import Companion Library',libraryImport),button('Export Companion Library',libraryExport))
})

registerItemExchange()
registerCards()

registerIndependentDrops()
