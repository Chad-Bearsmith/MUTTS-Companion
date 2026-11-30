import { emptyIndependentBuild, skillFunctions } from '@mutts/core/domain/sheet'
import { automaticCounters, hasAutonomousTag } from '@mutts/core/library/skill-trackers'
import { skillTargets } from '@mutts/core/library/automatic-play'
import { captureSheetState, restoreSheetState } from './sheet-state.js'
import { emptyEntityPlay, entityPlay } from '@mutts/core/domain/play'
import { skillBase, sheetFlawMagnitude } from '@mutts/core/library/skill-totals'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { readItem, newItem, itemSource, reference } from './exchange.ts'
import { actorBackup, adjusted, adjustTracker, setImprovement, applyResource, conditionGroups, thresholds, conditionControls, recover } from './play.js'
import { rollDialog } from './roll.js'
import { button, choose, el, field } from './controls.js'
import { tagEditor } from './tag-editor.js'
import { placeAtViewCenter } from './independent-token.js'

function statistics(entry,backup) {
  const sheet = backup?.characters[0].sheet
  const packs = backup?.contentPacks ?? []
  const cost = entry.function ? skillCost(reference,entry,packs) : flawCost(reference,entry,packs)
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
    const backup = item.actor ? actorBackup(item.actor) : null
    if (backup) backup.contentPacks = JSON.parse(item.actor.system.portable).packs
    const record = backup?.characters[0]
    const state = playable && entityPlay(record.play,entry.id)
    const health = {id:'health',universal:true,tags:entry.tags}
    let play
    if (playable) {
      const base = statistics(entry,backup).value
      play = {base:base ?? '—',health:adjusted(base,health,state.effects).total ?? '—',defeated:state.defeated,
        defeat:thresholds(item,record,state,entry).defeat ?? '—',effects:conditionGroups(state.effects),
        resources:[{key:'damage',name:'Damage',value:state.damage},...(state.ap === null ? [] : [{key:'ap',name:'Action Points',value:state.ap}])]}
    }
    function roll(skill) {
      rollDialog(item.actor,skill.universal ? 'Health' : skill.name,context => {
        const current = actorBackup(item.actor)
        const currentEntry = readItem(item).entry
        const now = skill.universal ? currentEntry : currentEntry.entity?.skills.find(s => s.id === skill.id)
        if (!now) throw new Error('This Skill has changed.')
        const base = statistics(now,current).value
        const recipient = skill.universal ? {...health,tags:now.tags} : now
        return {base,...adjusted(base,recipient,entityPlay(current.characters[0].play,currentEntry.id).effects,context)}
      })
    }
    const shell = el('div')
    shell.innerHTML = await globalThis.foundry.applications.handlebars.renderTemplate('systems/mutts/templates/item.hbs',{
      name:item.name,image:entry.entity?.art ?? item.img,kind:entry.function ?? 'Flaw',owner:item.actor?.name,tabs,play,editable:this.isEditable
    })
    const root = shell.firstElementChild
    root.onclick = async event => {
      const control = event.target.closest('button')
      if (!control) return
      try {
        if (control.hasAttribute('data-health')) roll(health)
        if (control.dataset.resource) {
          control.disabled = true
          await applyResource(item,control.dataset.resource,Number(control.dataset.delta))
        }
        if (control.hasAttribute('data-recover')) await recover(item)
      } catch (error) { globalThis.ui.notifications.error(error.message) }
      finally { if (control.dataset.resource) control.disabled = false }
    }
    const body = root.querySelector('[data-body]')
    const refresh = () => this.render()
    for (const tab of root.querySelectorAll('[data-tab]')) {
      tab.setAttribute('aria-current',String(tab.dataset.tab === this.page ? 'page' : 'false'))
      tab.onclick = () => { this.page = tab.dataset.tab; this.childId = null; refresh() }
    }
    if (this.page === 'Build') {
      const controls = el('fieldset')
      controls.disabled = !this.isEditable
      body.append(controls)
      await this.builder(controls,backup)
    } else if (this.page === 'Details') {
      body.append(el('h2',entry.name),el('p',entry.description || 'No description entered.'))
      if (item.isOwner) body.append(button('Place token at view center',() => placeAtViewCenter(item)))
    } else {
      if (this.page === 'Effects') {
        const controls = el('fieldset')
        controls.dataset.effects = ''
        controls.disabled = !this.isEditable
        body.append(controls)
        conditionControls(controls,item,entry.entity?.skills ?? [],entry)
      }
      else {
        const skills = this.page === 'Flaws' ? entry.entity?.flaws : entry.entity?.skills.filter(s => (s.function === 'Expertise') === (this.page === 'Expertise'))
        body.append(el('h2',this.page === 'Flaws' ? 'Flaws' : this.page+' Skills'))
        if (this.page !== 'Flaws') body.append(button('Untrained Skill Roll',() => rollDialog(item.actor,'Untrained Skill Roll',() => ({base:25,total:25,modifiers:[]}),true)))
        for (const child of skills ?? []) {
          const stats = statistics(child,backup)
          const card = el('article')
          card.className = 'mutts-card'
          const value = stats.fixed ? stats.value : adjusted(stats.value,child,state.effects).total
          card.append(el('b',child.name),el('small',(child.function ?? 'Flaw')+' · '+stats.label+' '+(value ?? '—')),el('p',child.description),el('p',child.tags.map(tagDisplayName).join(' · ')))
          if (item.isOwner && child.function) {
            const mark = state.improvement.find(m => m.skillId === child.id)
            if (mark?.status !== 'resolved') card.append(button(mark ? 'Clear Improvement mark' : 'Mark for Improvement',() => setImprovement(item,child,mark ? null : 'pending')))
            for (const t of state.trackers.filter(t => t.skillId === child.id)) card.append(el('span',t.name+' · '+t.count),
              button('Spend charge',() => adjustTracker(item,t.id,-1)),button('Restore charge',() => adjustTracker(item,t.id,1)))
            if (!stats.fixed) card.append(button(state.ap === null ? 'Spend 1 parent AP' : 'Spend 1 AP',() => applyResource(state.ap === null ? item.actor : item,'ap',-1)))
          }
          if (!stats.fixed) card.append(button('Roll',() => roll(child)))
          card.append(button('Open builder',() => { this.childId = child.id; this.page = 'Build'; refresh() }))
          body.append(card)
        }
        if (!skills?.length) body.append(el('p','No entries in this section.'))
      }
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
      entry,kind:entry.function ?? 'Flaw',heading:entry === root ? 'Build' : entry.name,subordinate:entry !== root,
      functions:entry.function && skillFunctions.filter(fn => entry === root || fn !== 'Independent'),
      pointsLabel:entry.function ? 'Build Points' : 'Flaw Points',pointsKey,points:entry[pointsKey],
      manualLabel:fixed ? 'Manual Static Magnitude' : 'Manual Skill Total',manualKey,manual:entry[manualKey]
    })
    const summary = parent.querySelector('.mutts-build-summary')
    const show = () => {
      const {cost,label,value,lines,message,approval} = statistics(entry,backup)
      summary.textContent = 'Tag cost '+(cost ?? '—')+' · '+label+' '+(value ?? '—')+(this.dirty ? ' · Unsaved changes' : '')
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
    tagEditor(parent.querySelector('[data-tags]'),entry,backup?.contentPacks ?? [],touched,bindings.map(b => b.label))
    if (entry.function === 'Independent') {
      const sub = parent.querySelector('[data-independent-build]')
      entry.entity ??= emptyIndependentBuild()
      sub.append(el('h3','Subordinate Skills and Flaws'))
      const autonomous = choose(sub,'Autonomous AP',[['auto','Use the Autonomous Tag'],['yes','Enable separate AP'],['no','Use parent AP']])
      autonomous.value = entry.entity.autonomousOverride === undefined ? 'auto' : entry.entity.autonomousOverride ? 'yes' : 'no'
      autonomous.onchange = () => {
        if (autonomous.value === 'auto') delete entry.entity.autonomousOverride
        else entry.entity.autonomousOverride = autonomous.value === 'yes'
        touched()
      }
      const allowance = field(sub,'Flaw allowance',entry.entity.flawAllowance,'number')
      allowance.oninput = () => { entry.entity.flawAllowance = allowance.value === '' ? null : allowance.valueAsNumber; touched() }
      for (const list of ['skills','flaws']) for (const child of entry.entity[list]) {
        const line = el('div')
        line.append(button(child.name,() => { this.childId = child.id; this.render() }),button('Remove from draft',() => {
          entry.entity[list] = entry.entity[list].filter(s => s !== child); rebuild()
        }))
        sub.append(line)
      }
      for (const type of ['skill','flaw']) sub.append(button('Add subordinate '+type,() => {
        const child = readItem(newItem(type,'New '+type)).entry
        entry.entity[type === 'skill' ? 'skills' : 'flaws'].push(child)
        this.childId = child.id
        rebuild()
      }))
    }
    show()
    const save = parent.querySelector('[data-save]')
    save.replaceWith(button('Save build',async () => {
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
    const state = captureSheetState(content.querySelector('.mutts-desk'))
    content.replaceChildren(root)
    restoreSheetState(root,state)
    root.querySelector('.mutts-pane').scrollTop = scroll
  }
}
