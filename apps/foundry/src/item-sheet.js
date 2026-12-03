import {skillInspection} from './stunting.js'
import {alphabetical,tagLabels,tagChips} from './skill-tags.js'
import { bindPlaySheet } from './play-sheet.js'
import { independentBuild, bindBuild } from './build-tab.js'
import { editBuildEntry } from './build-entry.js'
import { rollProfile } from './chat-card.js'
import { emptyIndependentBuild, skillFunctions } from '@mutts/core/domain/sheet'
import { automaticCounters, hasAutonomousTag } from '@mutts/core/library/skill-trackers'
import { skillTargets } from '@mutts/core/library/automatic-play'
import { replaceSheet, syncList } from './sheet-state.js'
import { emptyEntityPlay, entityPlay } from '@mutts/core/domain/play'
import { skillBase, sheetFlawMagnitude } from '@mutts/core/library/skill-totals'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import { entryCard, railView, skillList } from './sheet-model.js'
import { playWindow, sheetElement, stat } from './sheet-shell.js'
import { readItem, newItem, itemSource, reference } from './exchange.ts'
import { gameplayBackup, adjusted, adjustTracker, applyResource, conditionControls, recover } from './play.js'
import { rollDialog } from './roll.js'
import { button, choose, el, field, confirmPrompt } from './controls.js'
import { tagEditor } from './tag-editor.js'
import { placeAtViewCenter } from './independent-token.js'

function statistics(entry,backup) {
  const sheet = backup?.characters[0].sheet
  const cost = entry.function ? skillCost(reference,entry) : flawCost(reference,entry)
  const fixed = !entry.function || entry.function === 'Passive'
  const base = entry.function ? skillBase(entry,cost,sheet) : {}
  return { cost:cost.total, lines:cost.lines, message:cost.message, approval:cost.approvalNeeded, label:fixed ? 'Static Magnitude' : entry.function === 'Independent' ? 'Health' : 'Skill Total',
    value: !entry.function ? sheetFlawMagnitude(entry,cost,sheet) : fixed ? base.magnitude : base.total, fixed }
}

export class MuttsItemSheet extends globalThis.foundry.applications.sheets.ItemSheetV2 {
  static DEFAULT_OPTIONS = { classes:['mutts-actor','mutts-item'],tag:'div',position:{width:660,height:680},window:{resizable:true} }
  page = null
  original = null
  draft = null
  childId = null
  dirty = false
  expanded = new Set()
  queries = new Map()
  showSummary = false
  editRoot = false

  openBuilder(childId=null) {
    this.page='Build'
    this.childId=childId
    this.editRoot=!childId
    return this.render({force:true})
  }

  _initializeApplicationOptions(options) {
    const item = options.document
    const independent = item?.actor && item.type === 'skill' && item.system.portable && readItem(item).entry.function === 'Independent'
    return super._initializeApplicationOptions(independent ? playWindow(options) : options)
  }

  async _renderHTML() {
    const item = this.document
    const {entry} = readItem(item)
    if (!this.dirty) {
      this.draft = globalThis.structuredClone(entry)
      this.original = JSON.stringify(entry)
    }
    const independent = entry.function === 'Independent'
    const playable = independent && item.actor
    const tabs = playable ? ['Combat','Expertise','Flaws','Effects','Build','Details'] : ['Build']
    if (!tabs.includes(this.page)) this.page = tabs[0]
    const backup = item.actor ? gameplayBackup(item.actor) : null
    const record = backup?.characters[0]
    const state = playable && entityPlay(record.play,entry.id)
    const health = {id:'health',universal:true,tags:entry.tags}
    const children = alphabetical([...(entry.entity?.skills ?? []),...(entry.entity?.flaws ?? [])])
    const cards = playable ? children.map(child => entryCard(child,child.id,{sheet:record.sheet,state,editable:this.isEditable})) : []
    const list = playable && ['Combat','Expertise','Flaws'].includes(this.page) ? skillList(this.page,cards,this.isEditable) : null
    const buildOverview = playable && this.page === 'Build' && !this.editRoot && !this.childId
    const base = playable ? statistics(entry,backup).value : null
    function roll(skill) {
      rollDialog(item.actor,skill.universal ? 'Health' : skill.name,(context,extra,damageId) => {
        const current = gameplayBackup(item.actor)
        const currentEntry = readItem(item).entry
        const now = skill.universal ? currentEntry : currentEntry.entity?.skills.find(s => s.id === skill.id)
        if (!now) throw new Error('This Skill has changed.')
        const base = statistics(now,current).value
        const effective=skillInspection(now,extra,damageId)
        const recipient = skill.universal ? {...health,tags:now.tags} : effective
        const state = entityPlay(current.characters[0].play,currentEntry.id)
        return {entry:now,base,profile:rollProfile(effective,skill.universal?current.characters[0].play.root:state,current.characters[0].sheet.sheetType),...adjusted(base,recipient,state.effects,context)}
      },false,skill.universal?item.actor:item,undefined,item)
    }
    const independentHealth=playable && stat('health','Health',base,adjusted(base,health,state.effects).total)
    const buildView=playable && independentBuild(entry,independentHealth,
      entryCard(entry,item.id,{sheet:record.sheet,state:record.play.root,editable:this.isEditable},state.effects),
      cards,state,this.isEditable)
    const root = await sheetElement('item',{
      independentDetails:playable && this.page==='Details',canEditArt:playable&&this.isEditable,name:item.name,portrait:playable ? entry.entity?.art||item.img : item.img,kind:independent ? 'Independent Skill' : null,
      parentName:playable && item.actor.name,profile:!playable && item.actor?.name,tabs,playable:Boolean(playable),editable:this.isEditable,
      ...(playable ? railView(item,record,state,entry) : {}),list,buildOverview,buildView
    })
    if(playable) bindPlaySheet(this,root)
    if(playable) bindBuild(this,root,buildView,{markOwner:id=>id===entry.id ? item.actor : item,edit:(type,id)=>{
      const key=type==='skill'?'skills':'flaws'
      const child=entry.entity?.[key].find(s=>s.id===id)
      const open=()=>this.openBuilder(id)
      if(!this.isEditable) return open()
      editBuildEntry({type,entry:child,subordinate:true,open:child && open,save:async next=>{
        if(!item.isOwner) throw new Error('This Item is read-only.')
        const stored=JSON.parse(item.system.portable)
        stored.entry.entity ??= emptyIndependentBuild()
        const list=stored.entry.entity[key]
        const index=list.findIndex(s=>s.id===next.id)
        if(child && (index<0 || JSON.stringify(list[index])!==JSON.stringify(child))) throw new Error('This entry changed. Reopen the editor to reconcile.')
        if(child) list[index]=next
        else list.push(next)
        const portable=JSON.stringify(stored)
        readItem({type:item.type,name:item.name,sort:item.sort,system:{portable}})
        await item.update({'system.portable':portable})
      }})
    }})
    const sync = () => {
      for (const tab of root.querySelectorAll('[data-page]')) tab.setAttribute('aria-current',tab.dataset.page === this.page ? 'page' : 'false')
      if (list) syncList(root,this.expanded,this.queries.get(this.page) ?? '')
      root.querySelector('aside')?.classList.toggle('open',this.showSummary)
      root.querySelector('[data-summary]')?.setAttribute('aria-expanded',String(this.showSummary))
    }
    sync()
    root.oninput = event => {
      if (event.target.dataset.search) { this.queries.set(this.page,event.target.value); sync() }
    }
    root.onclick = async event => {
      const control = event.target.closest('button')
      if (!control) return
      const data = control.dataset
      try {
        if (data.page || data.jump || data.open || 'editRoot' in data) {
          this.page = data.page ?? data.jump ?? 'Build'
          if (data.jump) this.showSummary = false
          this.childId = data.open ?? null
          this.editRoot = 'editRoot' in data
          await this.render()
        }
        if ('owner' in data) await item.actor.sheet.render({force:true})
        if ('summary' in data) { this.showSummary = !this.showSummary; sync() }
        if (data.expand) { if (this.expanded.has(data.expand)) this.expanded.delete(data.expand); else this.expanded.add(data.expand); sync() }
        if (data.roll) roll(data.roll === 'health' ? health : children.find(s => s.id === data.roll))
        if ('untrained' in data) rollDialog(item.actor,'Untrained Skill Roll',() => ({base:25,total:25,modifiers:[]}),true,item)
        if ('place' in data) await placeAtViewCenter(item)
        if (data.counter) await adjustTracker(item,data.counter,Number(data.delta))
        if (data.spend) {
          await applyResource(state.ap === null ? item.actor : item,'ap',-1)
          if (state.ap === null) await this.render()
        }
        if (data.resource) {
          control.disabled = true
          const parent = 'parentAp' in data
          await applyResource(parent ? item.actor : item,data.resource,Number(data.delta))
          if (parent) await this.render()
        }
        if ('recover' in data) await recover(item)
      } catch (error) { globalThis.ui.notifications.error(error.message) }
      finally { if (control.dataset.resource) control.disabled = false }
    }
    const body = root.querySelector('[data-body]')
    if (this.page === 'Build' && !buildOverview) {
      const controls = el('fieldset')
      controls.disabled = !this.isEditable
      body.append(controls)
      await this.builder(controls,backup)
    } else if (this.page === 'Details') {
      const name=field(body.querySelector('[data-name]'),'Name',this.draft.name)
      name.parentElement.parentElement.replaceWith(name.parentElement)
      const description=field(body.querySelector('[data-description]'),'Description',this.draft.description,'textarea')
      name.disabled=description.disabled=!this.isEditable
      const actions=body.querySelector('[data-save]'),status=actions.querySelector('[role=status]')
      status.textContent=this.dirty?'Unsaved changes':''
      const edited=()=>{this.dirty=true;status.textContent='Unsaved changes'}
      name.oninput=()=>{this.draft.name=name.value;edited()}
      description.oninput=()=>{this.draft.description=description.value;edited()}
      if(this.isEditable){
        const save=button('Save Changes',async()=>{
          const baseline=JSON.parse(this.original),latest=readItem(item).entry
          if(!item.isOwner||latest.name!==baseline.name||latest.description!==baseline.description)throw new Error('The Independent changed. Review your edits before saving.')
          const stored=JSON.parse(item.system.portable)
          if(!name.value.trim())throw new Error('Enter a name.')
          stored.entry.description=description.value
          await item.update({name:name.value.trim(),'system.portable':JSON.stringify(stored)})
          this.original=JSON.stringify({...baseline,name:name.value.trim(),description:description.value})
          this.draft.name=name.value.trim()
          this.dirty=JSON.stringify(this.draft)!==this.original
          await this.render()
          const saved=this.element.querySelector('[data-save] [role=status]');if(saved)saved.textContent='Saved'
        })
        save.className='primary';actions.append(save)
      }
    } else if (this.page === 'Effects') {
      const controls = el('fieldset')
      controls.dataset.effects = ''
      controls.disabled = !this.isEditable
      body.append(controls)
      conditionControls(controls,item,entry)
    }
    return {root,scroll:this.element?.querySelector('.mutts-pane')?.scrollTop ?? 0}
  }

  async builder(parent,backup) {
    const root = this.draft
    const entry = [...(root.entity?.skills ?? []),...(root.entity?.flaws ?? [])].find(s => s.id === this.childId) ?? root
    const pointsKey = entry.function ? 'buildPoints' : 'flawPoints'
    const fixed = statistics(entry,backup).fixed
    const manualKey = fixed ? 'magnitude' : 'total'
    parent.innerHTML = await globalThis.foundry.applications.handlebars.renderTemplate('systems/mutts/templates/builder.hbs',{
      entry,heading:entry === root ? 'Build' : entry.name,subordinate:entry !== root,
      functions:entry.function && skillFunctions.filter(fn => entry === root || fn !== 'Independent'),
      pointsLabel:entry.function ? 'Build Points' : 'Flaw Points',pointsKey,points:entry[pointsKey],
      manualLabel:fixed ? 'Manual Static Magnitude' : 'Manual Skill Total',manualKey,manual:entry[manualKey]
    })
    const summary = parent.querySelector('.mutts-build-summary')
    const show = () => {
      parent.querySelector('[data-tag-preview]').replaceChildren(tagChips(entry.function ?? 'Flaw',tagLabels(entry)))
      const {cost,label,value,lines,message,approval} = statistics(entry,backup)
      summary.textContent = 'Tag Cost '+(cost ?? '—')+' · '+label+' '+(value ?? '—')+(this.dirty ? ' · Unsaved changes' : '')
      const breakdown = parent.querySelector('[data-cost]')
      breakdown.replaceChildren()
      for (const line of lines) breakdown.append(el('p',line.label+' · '+(line.amount ?? '—')+(line.note ? ' · '+line.note : '')))
      if (message) breakdown.append(el('p',message))
      parent.querySelector('[data-approval]').hidden = !approval && !entry.gmApprovedNegativeCost
    }
    const approval = parent.querySelector('[data-approval] input')
    approval.checked = Boolean(entry.gmApprovedNegativeCost)
    approval.oninput = () => { entry.gmApprovedNegativeCost = approval.checked; touched() }
    const touched = () => { this.dirty = true; show() }
    const rebuild = () => { touched(); this.render() }
    for (const control of parent.querySelectorAll('[data-key]')) {
      control.oninput = () => {
        entry[control.dataset.key] = control.type === 'number' ? control.value === '' ? null : control.valueAsNumber : control.value
        touched()
      }
    }
    if (entry !== root) parent.querySelector('[data-back]').onclick = () => { this.childId = null; this.render() }
    if (entry.function) {
      const fn = parent.querySelector('[data-function]')
      fn.value = entry.function
      fn.onchange = () => {
        if (entry.function === 'Independent' && (entry.entity?.skills.length || entry.entity?.flaws.length || readItem(this.document).entry.entity || readItem(this.document).session)) {
          fn.value = entry.function
          return globalThis.ui.notifications.warn('This Independent contains build or session data. Create a separate Skill to use another Function.')
        }
        if (entry.function === 'Independent') delete entry.entity
        if (fn.value === 'Passive') { delete entry.total; entry.magnitude = null; entry.remainder = null }
        else if (entry.function === 'Passive') { delete entry.magnitude; delete entry.remainder; entry.total = null }
        entry.function = fn.value
        rebuild()
      }
    }
    const bindings = skillTargets(root.entity?.skills ?? backup?.characters[0].sheet.skills ?? [],root.function === 'Independent' ? root : undefined)
    tagEditor(parent.querySelector('[data-tags]'),entry,touched,bindings.map(b => b.label))
    if (entry.function === 'Independent') {
      const sub = parent.querySelector('[data-independent-build]')
      entry.entity ??= emptyIndependentBuild()
      sub.append(el('h3','Subordinate Skills and Flaws'))
      const autonomous = choose(sub,'Autonomous AP',[['auto','Use the Autonomous Tag'],['yes','Enable Separate AP'],['no','Use Parent AP']])
      autonomous.value = entry.entity.autonomousOverride === undefined ? 'auto' : entry.entity.autonomousOverride ? 'yes' : 'no'
      autonomous.onchange = () => {
        if (autonomous.value === 'auto') delete entry.entity.autonomousOverride
        else entry.entity.autonomousOverride = autonomous.value === 'yes'
        touched()
      }
      const allowance = field(sub,'Flaw Allowance',entry.entity.flawAllowance,'number')
      allowance.oninput = () => { entry.entity.flawAllowance = allowance.value === '' ? null : allowance.valueAsNumber; touched() }
      for (const list of ['skills','flaws']) for (const child of alphabetical(entry.entity[list])) {
        const line = el('div')
        line.append(button(child.name,() => { this.childId = child.id; this.render() }),tagChips(child.function ?? 'Flaw',tagLabels(child)),button('Remove From Draft',() => {
          entry.entity[list] = entry.entity[list].filter(s => s !== child); rebuild()
        }))
        sub.append(line)
      }
      for (const type of ['skill','flaw']) sub.append(button('Add Subordinate '+(type==='skill'?'Skill':'Flaw'),() => {
        const child = readItem(newItem(type,'New '+type)).entry
        entry.entity[type === 'skill' ? 'skills' : 'flaws'].push(child)
        this.childId = child.id
        rebuild()
      }))
    }
    if (entry === root && this.document.actor && this.isEditable) parent.append(button('Remove Item',async()=>{
      if (await confirmPrompt('Remove '+this.document.name+'?',this.document.actor?.name,'This removes the Item and any subordinate Skills and Flaws.','Remove Item')) await this.document.delete()
    }))
    show()
    const save = parent.querySelector('[data-save]')
    save.replaceWith(button('Save Build',async () => {
      if (!this.document.isOwner) throw new Error('This Item is read-only.')
      if (JSON.stringify(readItem(this.document).entry) !== this.original) throw new Error('Another user changed this build. Copy your edits before reloading.')
      const source = itemSource(root,this.document.sort)
      readItem(source)
      const current = JSON.parse(this.document.system.portable)
      current.entry = JSON.parse(source.system.portable).entry
      if (root.function === 'Independent' && this.document.actor) {
        const automatic = root.entity?.autonomousOverride ?? hasAutonomousTag(reference,root)
        const trackers = automaticCounters(root.entity?.skills ?? [],current.session?.state.trackers ?? [],reference)
        if (current.session || automatic || trackers.length) {
          current.session ??= {order:this.document.sort,state:emptyEntityPlay(null)}
          current.session.state.trackers = trackers
          if (automatic) current.session.state.ap ??= 0
        }
      }
      await this.document.update({name:source.name,'system.portable':JSON.stringify(current)})
      this.dirty = false
      await this.render()
    }))
  }

  _replaceHTML({root,scroll},content) {
    replaceSheet(content,root,scroll)
  }
}
