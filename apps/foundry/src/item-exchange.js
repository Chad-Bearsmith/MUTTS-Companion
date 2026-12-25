import { attachedEntries, copyEntries, importItems, itemFile, itemSummary, itemWarnings, parseItems } from '@mutts/core/library/item-exchange'
import { itemAccept, parseTextItems, textDetails } from '@mutts/core/library/text-items'
import { emptyIndependentBuild } from '@mutts/core/domain/sheet'
import { emptyEntityPlay } from '@mutts/core/domain/play'
import { automaticCounters, independentPools } from '@mutts/core/library/skill-trackers'
import { availableSkills } from '@mutts/core/library/shared-skills'
import { validateBuildTags } from './build-review.js'
import { button, choose, field, el, promptActions, sheetDialog, showDialog } from './controls.js'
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
    validateBuildTags(reference, null, entry)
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
  const title = save ? 'Save as Item' : 'Export ' + (entry.function ? 'Skill' : 'Flaw')
  const dialog = sheetDialog(title, owner)
  row(dialog, entry)
  const attached = attachedEntries(entry, siblings)
  if (attached.length) dialog.append(el('b', 'Include Attached Skills'))
  const options = attached.map(child => row(dialog, child, 'Include Attached Skill · ', true))
  dialog.append(el('p', save ? 'Create a separate copy in the Items directory. Future edits stay with each copy.' :
    'Only the build and Tag selections are exported. Effects, resources and Improvement marks stay on this sheet.'))
  dialog.append(promptActions(dialog, button(title, async () => {
    const chosen = [entry, ...options.filter(o => o.input.checked).map(o => o.entry)]
    if (save) {
      const { skills, flaws } = copyEntries(chosen, () => crypto.randomUUID())
      await createItems([...skills, ...flaws])
    } else downloadBackup(itemFile(chosen), entry.name, '.mutts.json')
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

function destination(app) {
  if (!app) return worldEntries()
  if (app.document.items) return entriesOf(app.document.items)
  const { entity } = readItem(app.document).entry
  return entity ? [...entity.skills, ...entity.flaws] : []
}

async function accept(app, selected) {
  const child = !!app && !app.document.items
  const file = copyEntries(selected, () => crypto.randomUUID(), child)
  const entries = [...file.skills, ...file.flaws]
  if (!app) return createItems(entries)
  const doc = app.document
  if (!app.rendered || !doc.isOwner || !app.isEditable) throw new Error('Reopen an editable sheet before importing.')
  const entry = entries[0]
  if (entries.length === 1) validateBuildTags(reference, null, entry)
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

function importButton(label, app, kind) {
  return fileButton(label, (source, name) => {
    if (/\.txt$/i.test(name)) preview(app, [], name, { source, kind })
    else preview(app, parseItems(source, kind), name)
  }, itemAccept)
}

export function importLooseItems(source, filename) {
  if (!canCreate()) throw new Error('You cannot create Items.')
  preview(null, parseItems(source), filename)
}

function preview(app, entries, filename, text) {
  const child = !!app && !app.document.items
  const existing = destination(app)
  const kind = (text ? text.kind === 'skills' : entries[0].function) ? 'Skill' : 'Flaw'
  const dialog = sheetDialog(app ? 'Import ' + kind + 's' : 'Import Sheets & Library', app?.document.name ?? 'Items Directory')
  dialog.append(el('p', filename))
  const list = el('div')
  let options = [], definitions = {}, source = text?.source, editor, invalid = false
  if (text) {
    const edit = el('details')
    edit.className = 'exchange-source'
    edit.append(el('summary', 'Edit Text'))
    editor = field(edit, 'Source Text', source, 'textarea')
    const refresh = button('Update Preview', () => {
      source = editor.value
      definitions = {}
      render()
      edit.open = invalid
    })
    editor.oninput = sync
    edit.append(refresh)
    dialog.append(edit)
  }
  dialog.append(list)
  function render(preserve = false) {
    const excluded = new Set(preserve ? options.filter(o => !o.input.checked).map(o => o.line) : [])
    const parsed = text && parseTextItems(source, () => crypto.randomUUID(), text.kind, definitions)
    list.replaceChildren()
    if (parsed) {
      invalid = !!parsed.errors.length
      if (invalid) editor.closest('details').open = true
      if (parsed.notice) list.append(el('small', parsed.notice))
      for (const message of parsed.errors) {
        const warning = el('p', message)
        warning.className = 'exchange-warning'
        list.append(warning)
      }
    }
    const rows = parsed?.rows ?? entries.map(entry => ({ entry }))
    options = rows.map(({ entry, line, choices, notes }) => {
      const blocked = child && entry.function === 'Independent'
      const option = row(list, entry, 'Import ', !blocked && !excluded.has(line))
      option.input.disabled = blocked
      if (blocked) option.notes.textContent = 'Only Characters and Enemies can add an Independent.'
      const pending = choices?.some(c => !c.selected)
      if (pending) option.amount.textContent = '—'
      if (text) {
        for (const detail of [...textDetails(entry), ...notes]) option.details.append(el('small', detail))
      }
      const selectors = (choices ?? []).map(c => {
        const select = choose(list, c.label, [['', 'Choose a Definition'], ...c.options.map(o => [o.id, o.label])])
        select.value = c.selected
        select.onchange = () => {
          definitions[c.key] = select.value
          render(true)
        }
        return select.parentElement
      })
      return { ...option, pending, selectors, line }
    })
    sync()
  }
  const duplicate = el('p', 'Matching names will create new copies. Nothing will be replaced.')
  duplicate.className = 'exchange-warning'
  const selected = () => options.filter(o => o.input.checked).map(o => o.entry)
  const primary = button('', async () => {
    if (!selected().length) return
    await accept(app, selected())
    dialog.close()
  })
  function sync() {
    const chosen = selected()
    const skills = skillsOf([...existing, ...chosen])
    for (const { input, entry, notes, selectors, pending } of options) {
      for (const wrapper of selectors) wrapper.hidden = !input.checked
      if (!input.disabled) notes.textContent = input.checked && !pending ? itemWarnings(entry, skills, child).join(' ') : ''
    }
    duplicate.hidden = !chosen.some(e => existing.some(other => other.name === e.name))
    primary.disabled = !chosen.length || invalid || editor?.value !== source || options.some(o => o.input.checked && o.pending)
    primary.textContent = !app ? 'Create ' + chosen.length + (chosen.length === 1 ? ' Item' : ' Items') :
      child || chosen.length === 1 ? 'Review ' + kind + (chosen.length > 1 ? 's' : '') : 'Import ' + chosen.length + ' ' + kind + 's'
  }
  dialog.append(duplicate, el('p', 'Totals use the current SRD.' + (app && kind === 'Flaw' ? '' : ' Skill cost approvals start checked.')), promptActions(dialog, primary))
  dialog.onchange = sync
  render()
  showDialog(dialog)
}

export function previewDrop(app, item) {
  if (!app.isEditable || !item?.testUserPermission(globalThis.game.user, 'OBSERVER') || !['skill','flaw'].includes(item.type)) return
  try {
    const file = importItems([readItem(item).entry])
    preview(app, [...file.skills, ...file.flaws], 'From ' + (item.actor?.name ?? 'Items'))
  } catch (error) { fail(error) }
}

export function bindItemExchange(app, root, state) {
  if (!app.isEditable) return
  const doc = app.document
  const upload = root.querySelector('[data-build-import]')
  if (upload) {
    upload.onclick = () => {
      const kind = state.list.toLowerCase()
      importButton('', app, kind).click()
    }
    for (const control of root.querySelectorAll('[data-build-export]')) control.onclick = () => {
      try {
        const entries = destination(app)
        const id = control.dataset.buildExport
        const entry = doc.items ? readItem(doc.items.get(id, {strict:true})).entry : entries.find(e => e.id === id)
        if (!entry) throw new Error('This entry has been removed.')
        exportDialog(entry, skillsOf(entries), doc.name)
      } catch (error) { fail(error) }
    }
  }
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
    const siblings = child ? app.draft.entity.skills : skillsOf(entriesOf(item.actor?.items ?? globalThis.game.items.filter(i => i.isOwner)))
    exportDialog(entry, siblings, item.actor?.name ?? 'Items Directory', save)
  }
  if (item.actor && canCreate()) {
    const save = button('Save as Item', () => open(true))
    save.insertAdjacentHTML('afterbegin', icon('package'))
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
