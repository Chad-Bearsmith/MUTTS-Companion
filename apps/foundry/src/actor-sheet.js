import { bindActivation } from './activation.js'
import {transferDialog} from './reward-transfer.js'
import { previewDrop } from './item-exchange.js'
import {createRoll} from './group-ui.js'
import { IdentityEditor } from './identity.js'
import { downtimeDialog } from './downtime.js'
import { actorBuild, bindBuild } from './build-tab.js'
import { applyResource, conditionControls, recover } from './play.js'
import { positionEffectsPane, replaceSheet, syncList } from './sheet-state.js'
import { bindPlaySheet } from './play-sheet.js'
import { newItem } from './exchange.ts'
import { stepWealth } from './wealth.ts'
import { actorView } from './sheet-model.js'
import { rollDialog } from './roll.js'
import { el, button } from './controls.js'

import { independentLink, placeAtViewCenter } from './independent-token.js'

import { playWindow, sheetElement } from './sheet-shell.js'

const { foundry, CONFIG } = globalThis

export function actorSheetClass(exportFile) {
  return class MuttsActorSheet extends foundry.applications.sheets.ActorSheetV2 {
    static DEFAULT_OPTIONS = { classes:['mutts-actor'],tag:'div',window:{resizable:true} }
    page = 'Combat'
    expanded = new Set()
    effectsScroll = 0
    queries = new Map()
    showSummary = false
    identityEditor = new IdentityEditor(this)

    _initializeApplicationOptions(options) {
      return super._initializeApplicationOptions(playWindow(options))
    }

    async render(...args) {
      const uuid = independentLink(this.document)
      if (!uuid) return super.render(...args)
      const item = await globalThis.fromUuid(uuid)
      if (item?.visible) {
        if(args[0]===true || args[0]?.force)await item.sheet.openPlay()
        else await item.sheet.render(...args)
      }
      else globalThis.ui.notifications.warn('The linked Independent Skill is unavailable.')
      return this
    }
    async _onDropItem(event,item) {
      if(item.parent?.uuid===this.actor.uuid)return super._onDropItem(event,item)
      previewDrop(this,item)
      return null
    }
    async _renderHTML() {
      const actor = this.document
      const view = actorView(actor,this.isEditable)
      view.buildView = actorBuild(view,this.isEditable)
      view.showDowntime=this.isEditable && actor.type==='character'
      for(const list of view.lists)list.assist=view.showDowntime && list.roll && !actor.isToken
      const root = await sheetElement('actor',view)
      bindPlaySheet(this,root)
      bindBuild(this,root,view.buildView,{remove:id=>actor.items.get(id,{strict:true}).sheet.removeEntry(),edit:(type,id)=>{
        if(id) {
          const item=actor.items.get(id)
          if(!item) throw new Error('This Item has been removed.')
          return item.sheet.openBuilder()
        }
        if(!this.isEditable) return
        const source=newItem(type,type==='skill'?'New Skill':'New Flaw')
        const item=new CONFIG.Item.documentClass({...source,_id:foundry.utils.randomID()},{parent:actor})
        item.sheet.creating=true
        return item.sheet.openBuilder()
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
            if(this.page==='Effects')this.effectsScroll=pane.scrollTop
            this.page = data.page ?? data.jump
            if (data.jump) this.showSummary = false
            sync()
            if(this.page==='Effects')positionEffectsPane(pane,data.effectSource,this.effectsScroll)
            else pane.scrollTop=0
          }
          if (data.expand) {
            if (this.expanded.has(data.expand)) this.expanded.delete(data.expand)
            else this.expanded.add(data.expand)
            sync()
          }
          if ('summary' in data) { this.showSummary = !this.showSummary; sync() }
          if (data.downtime && this.isEditable) downtimeDialog(actor,data.downtime)
          if ('recover' in data) await recover(actor)
          if (data.place) await placeAtViewCenter(actor.items.get(data.place))
          if (data.transferSkill && this.isEditable)transferDialog(actor,data.transferSkill)
          if (data.openPlay) await actor.items.get(data.openPlay)?.sheet.openPlay()
          if (data.open) await actor.items.get(data.open)?.sheet.openBuilder()
          if (data.roll) {
            const id = data.roll, skill = [...view.universals,...view.cards].find(s => s.id === id)
            rollDialog(actor,skill.name,(...args) => {
              const inspect = actorView(actor,this.isEditable).rollInputs.get(id)
              if (!inspect) throw new Error('This Skill has changed. Reopen the roll.')
              return inspect(...args)
            })
          }
          if ('assist' in data) createRoll(actor)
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
      this.identityEditor.bind(root)
      if(this.isEditable)bindActivation(root,actor)
      if(actor.isOwner)exchange.append(button(actor.type==='enemy'?'Export Enemy':'Export Character',async()=>{
        await this.identityEditor.flush()
        if(this.identityEditor.pending.size)throw new Error(this.identityEditor.message)
        exportFile(actor)
      }))
      exchange.hidden=!exchange.childElementCount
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
    async close(options) {
      await this.identityEditor.finish()
      return super.close(options)
    }
  }
}
