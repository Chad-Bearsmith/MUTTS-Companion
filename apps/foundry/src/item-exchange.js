import {refreshWhenNames} from '@mutts/core/library/official-rules'
import { displayEntries, buildChoices, looseChoices, savedChoices } from '@mutts/core/library/library-selection'
import { chooseLibrary } from './library-choice.js'
import { attachedEntries, copyEntries, importItems, itemFile, itemSummary, parseItems } from '@mutts/core/library/item-exchange'
import { itemAccept } from '@mutts/core/library/text-items'
import { emptyIndependentBuild } from '@mutts/core/domain/sheet'
import { emptyEntityPlay } from '@mutts/core/domain/play'
import { automaticCounters, independentPools } from '@mutts/core/library/skill-trackers'
import { availableSkills } from '@mutts/core/library/shared-skills'
import { validateBuildTags } from './build-review.js'
import { button, el, promptActions, sheetDialog, showDialog } from './controls.js'
import { fileButton, downloadBackup } from './exchange-file.js'
import { icon } from './icons.js'
import { itemSource, readItem, reference } from './exchange.ts'

const { CONFIG, foundry } = globalThis
const canCreate = () => CONFIG.Item.documentClass.canUserCreate(globalThis.game.user)
const entriesOf = items => Array.from(items, item => readItem(item).entry)
const skillsOf = entries => entries.filter(e => e.function)
const fail = error => globalThis.ui.notifications.error(error.message)

function row(dialog, entry, label, checked) {
  const line = el('div')
  line.className = 'exchange-row'
  const input = el('input')
  input.type = 'checkbox'
  input.checked = checked
  if (label) {
    input.setAttribute('aria-label', label + entry.name)
    line.append(input)
  }
  const { description, points } = itemSummary(entry)
  const details = el('div'), notes = el('small')
  notes.className = 'exchange-warning'
  details.append(el('b', entry.name), el('small', description), notes)
  const amount = el('strong', points)
  line.append(details, amount)
  dialog.append(line)
  return { input, notes, entry, details, amount }
}

async function createItems(entries, actor) {
  if (actor ? !actor.isOwner : !canCreate()) throw new Error('You cannot create these Items.')
  const skills = actor ? [...skillsOf(entriesOf(actor.items)), ...skillsOf(entries)] : []
  const start = actor ? Math.max(0, ...actor.items.map(i => i.sort)) : 0
  const sources = entries.map((entry, i) => {
    validateBuildTags(reference, null, entry, skills)
    const sort = start + i + 1
    if (!actor || entry.function !== 'Independent') return itemSource(entry, sort)
    const state = emptyEntityPlay(null)
    if (independentPools(reference, entry).own) state.ap = 0
    state.trackers = automaticCounters(availableSkills(skills, entry), [], reference)
    return itemSource(entry, sort, { order: sort, state })
  })
  const created = actor ? await actor.createEmbeddedDocuments('Item', sources) :
    await CONFIG.Item.documentClass.createDocuments(sources, { renderSheet: false })
  if (created.length !== sources.length) throw new Error('Some Items were not created. Check the destination before retrying.')
}

function exportDialog(entry, siblings, owner, save = false) {
  if(!entry.function){
    entry=globalThis.structuredClone(entry)
    refreshWhenNames(siblings,[entry])
  }
  const title = save ? 'Save to Library' : 'Export ' + (entry.function ? 'Skill' : 'Flaw')
  const dialog = sheetDialog(title, owner)
  row(dialog, entry)
  const attached = attachedEntries(entry, siblings)
  if (attached.length) dialog.append(el('b', 'Include Attached Skills'))
  const options = new Map(displayEntries(attached).map(child => [child,row(dialog, child, 'Include Attached Skill · ', true)]))
  dialog.append(el('p', save ? 'Create a separate copy in the Items directory. Future edits stay with each copy.' :
    'Only the build and Tag selections are exported. Effects, resources and Improvement marks stay on this sheet.'))
  dialog.append(promptActions(dialog, button(title, async () => {
    const chosen = [entry, ...attached.filter(child => options.get(child).input.checked)]
    if (save) {
      const { skills, flaws } = copyEntries(chosen, () => crypto.randomUUID())
      await createItems([...skills, ...flaws])
    } else downloadBackup(itemFile(chosen), entry.name)
    dialog.close()
  })))
  showDialog(dialog)
}

export function worldEntries() {
  const entries = []
  for (const item of globalThis.game.items) {
    if (!item.isOwner || !['skill','flaw'].includes(item.type)) continue
    try { entries.push(readItem(item).entry) } catch { /* An unreadable Item cannot supply a binding suggestion. */ }
  }
  return entries
}

// World Items can supply choices without becoming part of the edited build.
// A duplicated portable ID cannot identify a particular sibling.
export function worldBindingSkills(item) {
  if (item.pack || item.actor) return []
  const byId = new Map()
  for (const sibling of globalThis.game?.items?.values() ?? []) {
    if (sibling === item || sibling.type !== 'skill' || !readable(sibling)) continue
    try {
      const {entry} = readItem(sibling)
      byId.set(entry.id, byId.has(entry.id) ? null : entry)
    } catch { /* Ignore unavailable or malformed builds. */ }
  }
  return [...byId.values()].filter(Boolean)
}

function destination(app) {
  if (!app) return worldEntries()
  if (app.document.items) return entriesOf(app.document.items)
  const independent = readItem(app.document).entry
  const parent = app.document.actor ? skillsOf(entriesOf(app.document.actor.items)) : worldBindingSkills(app.document)
  return [...availableSkills(parent, independent), ...(independent.entity?.flaws ?? [])]
}

async function accept(app, selected) {
  const child = !!app && !app.document.items
  const file = copyEntries(selected, () => crypto.randomUUID(), child)
  const entries = [...file.skills, ...file.flaws]
  if (!app) return createItems(entries)
  const doc = app.document
  if (!app.rendered || !doc.isOwner || !app.isEditable) throw new Error('Reopen an editable sheet before importing.')
  const entry = entries[0]
  if (entries.length === 1) validateBuildTags(reference, null, entry, skillsOf(destination(app)))
  app.buildState = { list: entry.function ? 'Skills' : 'Flaws', search: '' }
  if (child) {
    if (app.dirty || JSON.stringify(readItem(doc).entry) !== app.original)
      throw new Error('Review the Independent’s current build before importing.')
    app.draft.entity ??= emptyIndependentBuild()
    app.draft.entity.skills.push(...file.skills)
    app.draft.entity.flaws.push(...file.flaws)
    app.dirty = true
    return app.openBuilder(entry.id)
  }
  if (entries.length > 1) return createItems(entries, doc)
  // Use the normal unsaved Item editor. Cancel discards the entire draft.
  const item = new CONFIG.Item.documentClass({ ...itemSource(entry, 0), _id: foundry.utils.randomID() }, { parent: doc })
  item.sheet.creating = true
  item.sheet.editorStates.set(entry.id, { info: false, cost: false })
  return item.sheet.openBuilder()
}

const readable = item => ['skill','flaw'].includes(item.type) &&
  item.testUserPermission(globalThis.game.user, 'OBSERVER')

async function addFromLibrary(app) {
  const folders = new Map(), saved = [], sources = new Map()
  const accessible = globalThis.game.items.filter(readable)
  // Deep Companion paths can span several native folder roots.
  const linked = new Map()
  for (const folder of globalThis.game.folders) {
    if (folder.type!=='Item') continue
    const meta = folder.getFlag('mutts','library')
    if (meta?.id) linked.set(meta.tab+'/'+meta.id,folder)
  }
  // A mixed native Item folder appears under each type with accessible entries.
  for (const item of accessible) {
    const tab = item.type+'s'
    const key = folder => folder ? tab+'/'+folder.id : null
    let folder=item.folder
    while (folder && !folders.has(key(folder))) {
      const meta=folder.getFlag('mutts','library')
      const parent=folder.folder ?? (meta?.tab===tab && meta.overflowParent ? linked.get(tab+'/'+meta.overflowParent) : null)
      folders.set(key(folder),{tab,id:key(folder),name:folder.name,order:folder.sort,folderId:key(parent)})
      folder=parent
    }
    let entry
    try {entry=readItem(item).entry}
    catch {
      globalThis.ui.notifications.warn('An unreadable World Item was skipped.')
      continue
    }
    // Native duplicates can have the same portable ID.
    if (sources.has(entry.id)) entry.id=crypto.randomUUID()
    sources.set(entry.id,{item,portable:item.system.portable,name:item.name})
    saved.push({entry,placement:{folderId:key(item.folder),order:item.sort}})
  }
  if (!saved.length) throw new Error('There are no accessible Skills or Flaws in the Items directory.')
  const subordinate=!app.document.items
  return chooseLibrary('Add from Library','World Items',{
    nodes:savedChoices(saved,[...folders.values()],subordinate),build:true,fromLibrary:true,
    existing:destination(app),subordinate,
    commit:(_ids,entries)=>{
      for (const entry of entries) {
        const {item,portable,name}=sources.get(entry.id)
        if (globalThis.game.items.get(item.id)!==item || !readable(item) || name!==item.name || portable!==item.system.portable)
          throw new Error('The library changed. Reopen Add from Library.')
      }
      return accept(app,entries)
    },
  })
}

function importButton(app) {
  return fileButton('', (source, filename) => {
    const subordinate = !app.document.items
    const choices = /\.txt$/i.test(filename) ? {nodes:[],source} : buildChoices(source,subordinate,()=>crypto.randomUUID())
    return chooseLibrary('Import Skills & Flaws',app.document.name+' · Build',{
      ...choices, build:true, filename, existing:destination(app), subordinate,
      commit:(_ids,entries)=>accept(app,entries),
    })
  }, itemAccept)
}

export function importLooseItems(source, filename) {
  if (!canCreate()) throw new Error('You cannot create Items.')
  return chooseLibrary('Import Sheets & Library','Items Directory',{
    nodes:looseChoices(parseItems(source)),filename,existing:worldEntries(),
    commit:(_ids,entries)=>accept(null,entries),
  })
}

export function previewDrop(app, item) {
  if (!app.isEditable || !item?.testUserPermission(globalThis.game.user, 'OBSERVER') || !['skill','flaw'].includes(item.type)) return
  try {
    const file = importItems([readItem(item).entry])
    const subordinate = !app.document.items
    void chooseLibrary('Import Skills & Flaws',app.document.name+' · Build',{
      nodes:looseChoices([...file.skills,...file.flaws],subordinate), build:true, preselect:true,
      filename:item.actor?.name ?? 'Items',existing:destination(app),subordinate,
      commit:(_ids,entries)=>accept(app,entries),
    }).catch(fail)
  } catch (error) { fail(error) }
}

export function bindItemExchange(app, root) {
  if (!app.isEditable) return
  const doc = app.document
  const library = root.querySelector('[data-build-library]')
  if (library) {
    library.hidden = !globalThis.game.items.some(readable)
    library.onclick = () => addFromLibrary(app).catch(fail)
  }
  const upload = root.querySelector('[data-build-import]')
  if (upload) upload.onclick = () => importButton(app).click()
  if (doc.items) return
  root.addEventListener('dragover', event => event.preventDefault())
  root.addEventListener('drop', async event => {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event)
    if (data.type !== 'Item') return
    event.preventDefault()
    try { previewDrop(app, await CONFIG.Item.documentClass.fromDropData(data)) }
    catch (error) { fail(error) }
  })
}

export function builderExchange(app, parent, entry, child) {
  if (!app.isEditable) return
  const item = app.document
  const tools = el('div')
  tools.className = 'item-tools'
  const open = save => {
    const skills = item.actor ? skillsOf(entriesOf(item.actor.items)) : worldBindingSkills(item)
    const siblings = child ? availableSkills(skills, app.draft) : skills
    exportDialog(entry, siblings, item.actor?.name ?? 'Items Directory', save)
  }
  if (item.actor && canCreate()) {
    const save = button('', () => open(true))
    save.title = 'Save to Library'
    save.setAttribute('aria-label', save.title)
    save.innerHTML = icon('library')
    tools.append(save)
  }
  const download = button('', () => open(false))
  download.innerHTML = icon('download')
  download.title = 'Export ' + (entry.function ? 'Skill' : 'Flaw')
  download.setAttribute('aria-label', download.title)
  tools.append(download)
  parent.querySelector('.builder-head').prepend(tools)
}

export function registerItemExchange() {
  globalThis.Hooks.on('getItemContextOptions', (directory, options) => {
    const itemFor = li => directory.collection.get(li.closest('[data-entry-id]').dataset.entryId)
    const index = options.findIndex(o => o.label === 'SIDEBAR.Export')
    options.splice(index < 0 ? options.length : index, 0, {
      label:'Export MUTTS Item', icon:'fa-solid fa-download',
      visible:li => itemFor(li)?.isOwner,
      onClick:(_event, li) => {
        try {
          const item = itemFor(li)
          if (item?.isOwner) exportDialog(readItem(item).entry, skillsOf(destination(null)), 'Items Directory')
        } catch (error) { fail(error) }
      },
    })
  })
}
