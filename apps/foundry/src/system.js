import {registerDeploymentQuery} from './activation.js'
import {registerZones} from "./zone-controls.js"
import { libraryChoices } from '@mutts/core/library/library-selection'
import { chooseLibrary } from './library-choice.js'
import {validateBuildTags} from './build-review.js'
import {importLooseItems,registerItemExchange,worldEntries} from './item-exchange.js'
import {registerGroupRolls} from './group-ui.js'
import {registerEnvironment} from './environment-sheet.js'
import {registerTransfers} from './reward-transfer.js'
import {registerRecipientRequests} from './recipient-request.js'
import {registerFlawCards} from './flaw-cards.js'
import {registerSkillControls} from './skill-controls.js'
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
import { actorBackup, registerCards, currentScope, applyRollEffect } from './play.js'
import { newActor, newItem, previewSheet, previewText, readItem, reference } from './exchange.ts'
import { MuttsItemSheet } from './item-sheet.js'
import { registerIndependentDrops } from './independent-token.js'

import { libraryImport, libraryExport } from './library.js'
import { fileButton, downloadBackup } from './exchange-file.js'

const { foundry, Hooks, CONFIG } = globalThis

async function importFile(text,filename) {
  const preview = previewSheet(text)
  const { record, warnings, actor } = preview
  const nodes=libraryChoices([{id:record.id,name:record.name,tab:actor.type,order:0,folderId:null,warnings,description:'Create New Actor'}])
  return chooseLibrary('Import Sheets & Library','Actors Directory',{filename,nodes,commit:async()=>{
    if (!canCreate('Actor')) throw new Error('You cannot create Actors.')
    const artwork = await newArtwork(record.sheet ? record.sheet.art : record.art,actor.prototypeToken)
    const created = await CONFIG.Actor.documentClass.create({...actor,...artwork,
      flags:{mutts:{...actor.flags?.mutts,...artwork.flags?.mutts}}})
    if (!created) throw new Error('Actor creation was cancelled.')
    await created.sheet.render({ force: true })
  }})
}

function canCreate(kind) {
  return CONFIG[kind].documentClass.canUserCreate(globalThis.game.user)
}

async function importJSON(text, name) {
  let data
  try { data=JSON.parse(text) } catch { throw new Error('Choose a valid JSON file.') }
  if (data?.format==='mutts-items') return importLooseItems(text,name)
  if (globalThis.game.user.isGM) return libraryImport(text,name)
  if (!canCreate('Actor')) throw new Error('You cannot create Actors.')
  return importFile(text,name)
}

async function importText(records) {
  const {actors,items}=previewText(records,{actors:canCreate('Actor'),items:canCreate('Item')})
  for (const record of records) if ('entry' in record) validateBuildTags(reference,null,record.entry)
  const ops=[]
  if(actors.length)ops.push({action:'create',documentName:'Actor',data:actors})
  if(items.length)ops.push({action:'create',documentName:'Item',data:items})
  await foundry.documents.modifyBatch(ops)
}

async function openTextImport() {
  const url = foundry.utils.getRoute('systems/mutts/reader/importer.js')
  const {mountImporter}=await import(/* @vite-ignore */ new URL(url,document.baseURI).href)
  const dialog=sheetDialog('Import TXT Sheets')
  dialog.classList.add('mutts-txt','library-choice')
  const root=el('div')
  root.className='choice-host'
  dialog.append(root)
  showDialog(dialog)
  const unmount=mountImporter(root,importText,worldEntries())
  dialog.addEventListener('close',unmount,{once:true})
}

function addExchangeControls(_app, element) {
  const footer=element.querySelector('.directory-footer')
  if (!footer || footer.querySelector('.mutts-exchange')) return
  const gm=globalThis.game.user.isGM
  if (!gm && !canCreate('Actor') && !canCreate('Item')) return
  const controls=el('div')
  controls.className='mutts-exchange'
  if (gm) controls.append(button('Export Library',libraryExport))
  controls.append(fileButton('Import Sheets & Library',importJSON),button('Import TXT Sheets',openTextImport))
  footer.append(controls)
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
  // A single Summon can update the Actor and several Items together.
  // Native document sheets already render their own changes.
  const parents=new Set()
  function queueParent(actor, changes) {
    if (!actor || (changes && !changes.system && !changes.name && !Object.hasOwn(changes, 'system.portable'))) return
    if (!parents.size) globalThis.requestAnimationFrame(()=>{
      const pending=[...parents]
      parents.clear()
      for(const parent of pending)MuttsItemSheet.refreshParent(parent)
    })
    parents.add(actor)
  }
  Hooks.on('updateActor', queueParent)
  for (const hook of ['createItem','updateItem','deleteItem']) {
    Hooks.on(hook, item => {
      if (item.actor && (item.type === 'skill' || item.type === 'flaw')) queueParent(item.actor)
    })
  }
  registerTokenBars()
  registerEnvironment()
  registerFitName()
  registerInitiative()
  registerPromptVisibility()
  registerCardHistory()
  registerTurns()
  registerEnemyDefeat()
  registerDeploymentQuery()
  registerDeployment()
  registerZones()
  registerFlawCards()
  registerGroupRolls()
  registerCardPrompts()
  registerSkillControls()
  registerRecipientRequests(currentScope,applyRollEffect)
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
for (const directory of ['Actor','Item']) Hooks.on('render'+directory+'Directory', addExchangeControls)

registerItemExchange()
registerCards()

registerIndependentDrops()
