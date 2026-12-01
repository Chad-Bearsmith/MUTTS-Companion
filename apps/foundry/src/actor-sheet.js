import { actorBuild, bindBuild } from './build-tab.js'
import { adjustTracker, applyResource, conditionControls, recover } from './play.js'
import { replaceSheet, syncList } from './sheet-state.js'
import { customFields, applyCustomDraft } from './custom-fields.js'
import { bindPlaySheet } from './play-sheet.js'
import { editBuildEntry } from './build-entry.js'
import { itemSource, readItem } from './exchange.ts'
import { stepWealth } from './wealth.ts'
import { actorView } from './sheet-model.js'
import { rollDialog } from './roll.js'
import { el, field, button } from './controls.js'

import { independentLink, placeAtViewCenter } from './independent-token.js'

import { playWindow, sheetElement } from './sheet-shell.js'

const { foundry, CONFIG } = globalThis

function valueAt(source,path) { return path.split('.').reduce((v,key) => v?.[key],source) }
function writeAt(source,path,value) {
  const keys = path.split('.')
  const leaf = keys.pop()
  const target = keys.reduce((v,key) => v[key] ??= {},source)
  target[leaf] = value
}

export function actorSheetClass(importButton,exportFile) {
  return class MuttsActorSheet extends foundry.applications.sheets.ActorSheetV2 {
    static DEFAULT_OPTIONS = { classes:['mutts-actor'],tag:'div',window:{resizable:true} }
    page = 'Combat'
    expanded = new Set()
    queries = new Map()
    showSummary = false
    drafts = new Map()

    _initializeApplicationOptions(options) {
      return super._initializeApplicationOptions(playWindow(options))
    }

    async render(...args) {
      const uuid = independentLink(this.document)
      if (!uuid) return super.render(...args)
      const item = await globalThis.fromUuid(uuid)
      if (item?.visible) await item.sheet.render(...args)
      else globalThis.ui.notifications.warn('The linked Independent Skill is unavailable.')
      return this
    }
    async _renderHTML() {
      const actor = this.document
      const view = actorView(actor,this.isEditable)
      const model = JSON.parse(actor.system.portable)
      view.buildView = actorBuild(view,this.isEditable)
      view.canEditArt=this.isEditable
      const root = await sheetElement('actor',view)
      bindPlaySheet(this,root)
      bindBuild(this,root,view.buildView,{edit:(type,id)=>{
        const item=id && actor.items.get(id)
        if(id && !item) throw new Error('This Item has been removed.')
        const entry=item && readItem(item).entry
        const open=item && (()=>item.sheet.openBuilder())
        if(!this.isEditable) return open?.()
        editBuildEntry({type,entry,packs:model.packs,open,save:async next=>{
          if(!actor.isOwner) throw new Error('This Actor is read-only.')
          const source=itemSource(next,item?.sort ?? Math.max(0,...actor.items.map(i=>i.sort))+1)
          readItem(source)
          if(!item) return actor.createEmbeddedDocuments('Item',[source])
          if(!actor.items.has(id) || JSON.stringify(readItem(item).entry)!==JSON.stringify(entry)) throw new Error('This Item changed. Reopen the editor to reconcile.')
          const stored=JSON.parse(item.system.portable)
          stored.entry=JSON.parse(source.system.portable).entry
          await item.update({name:source.name,'system.portable':JSON.stringify(stored)})
        }})
      }})
      const find = selector => root.querySelector(selector)
      const pane = find('.mutts-pane')
      const scroll = this.element?.querySelector('.mutts-pane')?.scrollTop ?? 0
      const sync = () => {
        root.querySelector('aside').classList.toggle('open',this.showSummary)
        root.querySelector('[data-summary]').setAttribute('aria-expanded',String(this.showSummary))
        for (const panel of pane.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== this.page
        for (const tab of root.querySelectorAll('[data-page]')) tab.setAttribute('aria-current',tab.dataset.page === this.page ? 'page' : 'false')
        for (const panel of pane.querySelectorAll('[data-panel]')) syncList(panel,this.expanded,this.queries.get(panel.dataset.panel) ?? '')
      }
      root.addEventListener('dragstart', event => {
        const card = event.target.closest('[data-independent]')
        if (card) event.dataTransfer.setData('text/plain',JSON.stringify({type:'mutts-independent',uuid:actor.items.get(card.dataset.independent).uuid}))
      })
      root.addEventListener('input',e => {
        if (e.target.dataset.search) { this.queries.set(e.target.dataset.search,e.target.value); sync() }
      })
      root.addEventListener('click',async e => {
        const control = e.target.closest('button')
        if (!control) return
        const data = control.dataset
        try {
          if (data.page || data.jump) {
            this.page = data.page ?? data.jump
            if (data.jump) this.showSummary = false
            sync()
            pane.scrollTop = 0
          }
          if (data.expand) {
            if (this.expanded.has(data.expand)) this.expanded.delete(data.expand)
            else this.expanded.add(data.expand)
            sync()
          }
          if ('summary' in data) { this.showSummary = !this.showSummary; sync() }
          if (data.spend) await applyResource(actor,'ap',-1)
          if (data.counter) await adjustTracker(actor,data.counter,Number(data.delta))
          if ('recover' in data) await recover(actor)
          if (data.place) await placeAtViewCenter(actor.items.get(data.place))
          if (data.open) await actor.items.get(data.open)?.sheet.render({force:true})
          if (data.roll) {
            const id = data.roll, skill = [...view.universals,...view.cards].find(s => s.id === id)
            rollDialog(actor,skill.name,context => {
              const inspect = actorView(actor,this.isEditable).rollInputs.get(id)
              if (!inspect) throw new Error('This Skill has changed. Reopen the roll.')
              return inspect(context)
            })
          }
          if ('untrained' in data) rollDialog(actor,'Untrained Skill Roll',() => ({base:25,total:25,modifiers:[]}),true)
          if (data.resource && this.isEditable) {
            control.disabled = true
            if (data.resource === 'wealth') await stepWealth(actor, Number(data.delta))
            else await applyResource(actor,data.resource,Number(data.delta))
          }
        } catch (error) { globalThis.ui.notifications.error(error.message) }
        finally { if (data.resource) control.disabled = false }
      })
      const exchange = find('[data-exchange]')
      const edit = (parent,label,path,type='text') => {
        const original = path === 'name' ? actor.name : valueAt(model,path)
        const input = field(parent,label,original,type)
        input.value = this.drafts.get(path)?.text ?? original ?? ''
        input.disabled = !this.isEditable
        input.oninput = () => {
          const draft = this.drafts.get(path)
          this.drafts.set(path,{text:input.value,original:draft ? draft.original : original,type})
        }
      }
      edit(find('[data-name]'),'Name','name')
      const nameSlot=find('[data-name]')
      nameSlot.replaceWith(nameSlot.firstElementChild)
      edit(find('[data-description]'),'Description','sheet.description','textarea')
      edit(find('[data-notes]'),'Session Notes','play.notes','textarea')
      const notes=find('[data-notes] textarea')
      notes.setAttribute('aria-label','Session Notes')
      find('[data-notes]').replaceChildren(notes)
      customFields(find('[data-custom]'),view.record,this.drafts,this.isEditable)
      find('[data-custom-section]').hidden=!find('[data-custom]').childElementCount
      const status=find('[data-save] [role=status]')
      status.textContent=this.drafts.size?'Unsaved changes':''
      find('.details-form').addEventListener('input',()=>{status.textContent='Unsaved changes'})
      if(this.isEditable)find('[data-save]').append(button('Save Changes',async()=>{
        await this.saveDrafts()
        await this.render()
        this.element.querySelector('[data-save] [role=status]').textContent=this.drafts.size?'Unsaved changes':'Saved'
      }))
      find('[data-save] button')?.classList.add('primary')
      if(actor.isOwner)exchange.append(button('Export Character',()=>exportFile(actor)))
      if(CONFIG.Actor.documentClass.canUserCreate(globalThis.game.user)){const load=importButton();load.textContent='Import Character';exchange.append(load)}
      exchange.parentElement.hidden=!exchange.childElementCount
      const effects = el('fieldset')
      effects.disabled = !this.isEditable
      conditionControls(effects,actor)
      find('[data-effects]').append(effects)
      sync()
      return { root, scroll }
    }
    _replaceHTML({root,scroll},content) {
      replaceSheet(content,root,scroll)
    }
    async saveDrafts(only) {
      if (!this.isEditable || !this.document.isOwner) throw new Error('This Actor is read-only.')
      const actor = this.document, latest = JSON.parse(actor.system.portable)
      const changes = {}
      const edits = [...this.drafts].filter(([path]) => !only || only === path)
      for (const [path,draft] of edits) {
        if (draft.layout) { applyCustomDraft(latest.sheet,draft); continue }
        const current = path === 'name' ? actor.name : valueAt(latest,path)
        if (current !== draft.original) throw new Error('Another edit changed ' + path + '. Copy your draft and reopen the sheet to reconcile.')
        const value = draft.text
        if (path === 'name') {
          if (!value.trim()) throw new Error('Enter an Actor name.')
          changes.name = value.trim()
        } else writeAt(latest,path,value)
      }
      if (!edits.length) return
      latest.character.updatedAt = new Date().toISOString()
      await actor.update({...changes,'system.portable':JSON.stringify(latest)})
      for (const [path,draft] of edits) if (this.drafts.get(path) === draft) this.drafts.delete(path)
    }
  }
}
