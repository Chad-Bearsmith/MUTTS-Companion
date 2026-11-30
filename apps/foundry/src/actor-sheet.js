import { skillFunctions } from '@mutts/core/domain/sheet'
import { creationPackages, enemyTiers, enemyThreats } from '@mutts/core/domain/sheet-type'
import { adjustTracker, applyResource, setImprovement, cardControls, conditionControls, recover } from './play.js'
import { captureSheetState, restoreSheetState } from './sheet-state.js'
import { customFields, applyCustomDraft } from './custom-fields.js'
import { isCharacterArt } from '@mutts/core/domain/sheet-validation'
import { newItem } from './exchange.ts'
import { actorView } from './sheet-model.js'
import { rollDialog } from './roll.js'
import { el, field, choose, button } from './controls.js'

import { independentLink, placeAtViewCenter } from './independent-token.js'

const { foundry, CONFIG } = globalThis
const template = 'systems/mutts/templates/actor.hbs'
function valueAt(source,path) { return path.split('.').reduce((v,key) => v?.[key],source) }
function writeAt(source,path,value) {
  const keys = path.split('.')
  const leaf = keys.pop()
  const target = keys.reduce((v,key) => v[key] ??= {},source)
  target[leaf] = value
}

export function actorSheetClass(importButton,exportFile) {
  return class MuttsActorSheet extends foundry.applications.sheets.ActorSheetV2 {
    static DEFAULT_OPTIONS = { classes:['mutts-actor'],tag:'div',position:{width:930,height:720},window:{resizable:true} }
    page = 'Combat'
    expanded = new Set()
    queries = new Map()
    showSummary = false
    drafts = new Map()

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
      const holder = el('div')
      holder.innerHTML = await foundry.applications.handlebars.renderTemplate(template,view)
      const root = holder.firstElementChild
      const find = selector => root.querySelector(selector)
      if (this.drafts.has('sheet.art')) find('.mutts-identity img').src = this.drafts.get('sheet.art').text
      const pane = find('.mutts-pane')
      const scroll = this.element?.querySelector('.mutts-pane')?.scrollTop ?? 0
      const sync = () => {
        root.querySelector('aside').classList.toggle('expanded',this.showSummary)
        root.querySelector('[data-summary]').setAttribute('aria-expanded',String(this.showSummary))
        for (const panel of pane.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== this.page
        for (const tab of root.querySelectorAll('[data-page]')) tab.setAttribute('aria-current',tab.dataset.page === this.page ? 'page' : 'false')
        for (const detail of pane.querySelectorAll('[data-detail]')) detail.hidden = !this.expanded.has(detail.dataset.detail)
        for (const toggle of pane.querySelectorAll('[data-expand]')) toggle.setAttribute('aria-expanded',String(this.expanded.has(toggle.dataset.expand)))
        for (const panel of pane.querySelectorAll('[data-panel]')) {
          const search = panel.querySelector('[data-search]')
          const term = this.queries.get(panel.dataset.panel) ?? ''
          if (search) search.value = term
          const cards = [...panel.querySelectorAll('[data-filter]')]
          for (const card of cards) card.hidden = !card.dataset.filter.includes(term.toLowerCase())
          const empty = panel.querySelector('[data-empty]')
          if (empty) empty.hidden = cards.some(c => !c.hidden)
        }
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
          if (data.page || data.jump) { this.page = data.page ?? data.jump; sync(); pane.scrollTop = 0 }
          if (data.expand) {
            if (this.expanded.has(data.expand)) this.expanded.delete(data.expand)
            else this.expanded.add(data.expand)
            sync()
          }
          if ('summary' in data) { this.showSummary = !this.showSummary; sync() }
          if (data.spend) await applyResource(actor,'ap',-1)
          if (data.counter) await adjustTracker(actor,data.counter,Number(data.delta))
          if (data.mark && this.isEditable) {
            const skill = view.cards.find(s => s.id === data.mark)
            await setImprovement(actor,{id:skill.portableId,name:skill.name},skill.marked ? null : 'pending')
          }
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
            await applyResource(actor,data.resource,Number(data.delta))
          }
          if ('wealth' in data && this.isEditable) this.adjustWealth()
        } catch (error) { globalThis.ui.notifications.error(error.message) }
        finally { if (data.resource) control.disabled = false }
      })
      const build = find('[data-build]'), details = find('[data-details]')
      const edit = (parent,label,path,type='text',options=null) => {
        const original = path === 'name' ? actor.name : valueAt(model,path)
        const input = options ? choose(parent,label,options.map(x => [x,x || 'No package selected'])) : field(parent,label,original,type)
        input.value = this.drafts.get(path)?.text ?? original ?? ''
        input.disabled = !this.isEditable
        input.oninput = () => {
          const draft = this.drafts.get(path)
          this.drafts.set(path,{text:input.value,original:draft ? draft.original : original,type})
        }
      }
      edit(details,'Name','name')
      edit(details,'Description','sheet.description','textarea')
      edit(details,'Session notes','play.notes','textarea')
      customFields(details,view.record,this.drafts,this.isEditable)
      if (this.isEditable) {
        const portrait = field(details,'Portrait image','','file')
        portrait.accept = 'image/png,image/jpeg,image/webp,image/gif'
        portrait.onchange = async () => {
          const file = portrait.files[0]
          if (!file) return
          if (file.size > 1049900) return globalThis.ui.notifications.error('Choose a portrait smaller than 1 MiB.')
          const reader = new globalThis.FileReader()
          reader.onload = () => {
            if (!isCharacterArt(reader.result)) return globalThis.ui.notifications.error('Choose a PNG, JPEG, WebP or GIF image.')
            this.drafts.set('sheet.art',{text:reader.result,original:model.sheet.art,type:'art'})
            find('.mutts-identity img').src = reader.result
          }
          reader.readAsDataURL(file)
        }
      }
      edit(build,'Health BP','sheet.health.buildPoints','number')
      edit(build,'Stamina BP','sheet.stamina.buildPoints','number')
      edit(build,'Manual Health Skill Total','sheet.health.total','number')
      edit(build,'Manual Stamina Skill Total','sheet.stamina.total','number')
      if (this.isEditable) for (const universal of view.universals) {
        const mark = view.record.play.root.improvement.find(m => m.skillId === universal.id)
        if (!mark) build.append(button('Mark '+universal.name+' for Improvement',() => setImprovement(actor,universal,'pending')))
      }
      if (actor.type === 'enemy') {
        edit(build,'Enemy tier','sheet.enemyProfile.tier','text',['',...enemyTiers])
        edit(build,'Threat','sheet.enemyProfile.threat','text',['',...enemyThreats])
      } else edit(build,'Creation package','sheet.creationPackage','text',['',...creationPackages])
      if (this.isEditable) {
        for (const mark of view.record.play.root.improvement) {
          build.append(el('p',mark.name+' · Improvement '+mark.status))
          if (mark.status === 'pending') build.append(button('Record '+mark.name+' Improvement as resolved',() => setImprovement(actor,{id:mark.skillId,name:mark.name},'resolved')))
        }
      }
      if (view.budget) {
        const remaining = Object.entries(view.budget.pools.remaining).map(([name,n]) => name+' '+n)
        build.prepend(el('p','BP remaining · Universal '+view.budget.universalRemaining+' · '+remaining.join(' · ')+' · Over budget '+view.budget.overBudget))
      }
      if (this.isEditable) {
        for (const parent of [details,build]) parent.append(button('Save changes',() => this.saveDrafts()))
        const fn = choose(build,'New Skill function',skillFunctions.map(x => [x,x]))
        const add = async type => {
          const source = newItem(type,type === 'flaw' ? 'New Flaw' : 'New Skill',fn.value)
          source.sort = Math.max(0,...actor.items.map(i => i.sort))+1
          const [item] = await actor.createEmbeddedDocuments('Item',[source])
          await item?.sheet.render({force:true})
        }
        build.append(button('Add Skill',() => add('skill')),button('Add Flaw',() => add('flaw')))
      }
      for (const item of actor.items) {
        const row = el('div')
        row.className = 'mutts-entry'
        row.append(button(item.name,() => item.sheet.render({force:true})))
        if (this.isEditable) row.append(button('Remove',async () => {
          if (await foundry.applications.api.DialogV2.confirm({window:{title:'Remove Item'},content:'<p>Remove this Item and its subordinate data?</p>'}) && item.isOwner) await item.delete()
        }))
        build.append(row)
      }
      if (actor.isOwner) details.append(button('Export Companion character',() => exportFile(actor)))
      if (CONFIG.Actor.documentClass.canUserCreate(globalThis.game.user)) details.append(importButton())
      const effects = el('fieldset')
      effects.disabled = !this.isEditable
      conditionControls(effects,actor,view.record.sheet.skills)
      find('[data-effects]').append(effects)
      if (view.defeated && this.isEditable) find('[data-recover]').append(button('Record recovery',() => recover(actor)))
      cardControls(find('[data-chat]'))
      sync()
      return { root, scroll }
    }
    _replaceHTML({root,scroll},content) {
      const state = captureSheetState(content.querySelector('.mutts-desk'))
      content.replaceChildren(root)
      restoreSheetState(root,state)
      root.querySelector('.mutts-pane').scrollTop = scroll
    }
    async saveDrafts() {
      if (!this.isEditable || !this.document.isOwner) throw new Error('This Actor is read-only.')
      const actor = this.document, latest = JSON.parse(actor.system.portable)
      const changes = {}
      for (const [path,draft] of this.drafts) {
        if (draft.layout) { applyCustomDraft(latest.sheet,draft); continue }
        const current = path === 'name' ? actor.name : valueAt(latest,path)
        if (current !== draft.original) throw new Error('Another edit changed ' + path + '. Copy your draft and reopen the sheet to reconcile.')
        let value = draft.text
        if (draft.type === 'number') {
          value = value === '' ? null : Number(value)
          if (value !== null && (!Number.isSafeInteger(value) || value < 0)) throw new Error('Enter non-negative whole Build Points.')
        }
        if (path === 'name') {
          if (!value.trim()) throw new Error('Enter an Actor name.')
          changes.name = value.trim()
        } else if (path === 'sheet.creationPackage' && !value) delete latest.sheet.creationPackage
        else if (path.startsWith('sheet.enemyProfile.')) {
          latest.sheet.enemyProfile ??= {tier:'Basic',threat:'Foe'}
          writeAt(latest,path,value || (path.endsWith('tier') ? 'Basic' : 'Foe'))
        } else writeAt(latest,path,value)
      }
      if (!this.drafts.size) return
      latest.character.updatedAt = new Date().toISOString()
      await actor.update({...changes,'system.portable':JSON.stringify(latest)})
      this.drafts.clear()
    }
    adjustWealth() {
      const actor = this.document, dialog = el('dialog')
      dialog.className = 'mutts-prompt'
      dialog.append(el('h2','Adjust Wealth'))
      const amount = field(dialog,'Signed change',1,'number')
      amount.removeAttribute('min')
      dialog.append(button('Apply',async () => {
        if (!actor.isOwner) throw new Error('This Actor is read-only.')
        const latest = JSON.parse(actor.system.portable)
        const next = (latest.play.wealth ?? 0) + amount.valueAsNumber
        if (!Number.isSafeInteger(next) || next < 0) throw new Error('Enter a whole change that leaves a non-negative balance.')
        latest.play.wealth = next
        await actor.update({'system.portable':JSON.stringify(latest)})
        dialog.close()
      }),button('Cancel',() => dialog.close()))
      document.body.append(dialog)
      dialog.onclose = () => dialog.remove()
      dialog.showModal()
    }
  }
}
