import { inheritedFlaw } from '@mutts/core/library/summon-flaws'
import { refreshWhenNames } from '@mutts/core/library/official-rules'
import {costDisplayOrder,displayTags} from '@mutts/core/domain/tag-display'
import {bindSkills} from './skill-controls.js'
import { bindActivation } from './activation.js'
import { builderExchange, worldBindingSkills } from './item-exchange.js'
import {attachments,lostRewards,rewardPoints} from '@mutts/core/library/rewards'
import { availableSkills, isSharedSkill } from '@mutts/core/library/shared-skills'
import { IdentityEditor } from './identity.js'
import { skillWarnings, flawWarnings } from '@mutts/core/library/build-warnings'
import {reviewBuild,buildValueLabel,validateBuildTags} from './build-review.js'
import {skillInspection} from './stunting.js'
import {alphabetical,tagLabels} from './skill-tags.js'
import { bindPlaySheet } from './play-sheet.js'
import { independentBuild, bindBuild } from './build-tab.js'
import { rollProfile } from './chat-card.js'
import { emptyIndependentBuild, skillFunctions } from '@mutts/core/domain/sheet'
import { automaticCounters, independentPools } from '@mutts/core/library/skill-trackers'
import { skillTargets } from '@mutts/core/library/automatic-play'
import { sheetScroller, positionEffectsPane, replaceSheet, syncList } from './sheet-state.js'
import { emptyEntityPlay, entityPlay } from '@mutts/core/domain/play'
import { skillBase, sheetFlawMagnitude } from '@mutts/core/library/skill-totals'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import {spentSkill} from './spent-skill.js'
import {transferDialog} from './reward-transfer.js'
import {activeEntry,hasRule} from './declarations.js'
import { buildCard, entryCard, parentAPMeter, railView, skillList } from './sheet-model.js'
import { editorWindow, independentPosition, playWindow, sheetElement, stat } from './sheet-shell.js'
import { readItem, newItem, itemSource, reference } from './exchange.ts'
import { gameplayBackup, adjusted, applyResource, conditionControls, recover } from './play.js'
import { rollDialog } from './roll.js'
import { button, choose, el, confirmPrompt, sheetDialog, showDialog } from './controls.js'
import { tagEditor } from './tag-editor.js'
import { placeAtViewCenter } from './independent-token.js'

function statistics(entry,backup) {
  const sheet = backup?.characters[0].sheet
  const cost = entry.function ? skillCost(reference,entry) : flawCost(reference,entry)
  const fixed = !entry.function || entry.function === 'Passive'
  const base = entry.function ? skillBase(entry,cost,sheet) : {}
  return { calculated:fixed ? cost.staticMagnitude : cost.skillTotal, cost:cost.total, lines:cost.lines, message:cost.message, approval:cost.approvalNeeded, label:fixed ? 'Static Magnitude' : entry.function === 'Independent' ? 'Health' : 'Skill Total',
    value: !entry.function ? sheetFlawMagnitude(entry,cost,sheet) : fixed ? base.magnitude : base.total, fixed }
}

function ownerMark(record, id) {
  return record.play.root.improvement.find(m => m.skillId === id)?.status
}

function parentEntries(record) {
  const shared = [...record.sheet.skills.filter(s => isSharedSkill(s)), ...record.sheet.flaws.filter(inheritedFlaw)]
  const marked = record.play.root.improvement.filter(m => shared.some(s => s.id === m.skillId))
  return {shared, signature: JSON.stringify([shared, marked])}
}

export class MuttsItemSheet extends globalThis.foundry.applications.sheets.ItemSheetV2 {
  // Foundry refreshes an Item for its own updates. Other Items and the Actor supply
  // shared entries, Improvement marks and the Parent AP meter on Independent sheets.
  static refreshParent(actor, changes) {
    if (!actor || (changes && !changes.system && !changes.name && !Object.hasOwn(changes, 'system.portable'))) return
    let record, meter, entries
    for (const app of globalThis.foundry.applications.instances.values()) {
      if (!(app instanceof MuttsItemSheet) || !app.rendered || app.document.actor?.uuid !== actor.uuid) continue
      if (app.dirty || app.editRoot || app.childId || app.standaloneBuild) continue
      const card = app.element.querySelector('[data-parent-ap-meter]')
      if (!card && app.parentSignature == null) continue
      record ??= gameplayBackup(actor).characters[0]
      if (card) meter ??= parentAPMeter(actor, record)
      if (app.parentSignature != null) entries ??= parentEntries(record)
      if ((card && card.dataset.parentApMeter !== meter.signature) ||
          (app.parentSignature != null && (app.parentSignature !== entries.signature ||
            app.parentMark !== ownerMark(record, app.parentSkillId)))) void app.render()
    }
  }

  static DEFAULT_OPTIONS = { classes:['mutts-actor','mutts-item'],tag:'div',window:{resizable:true} }
  page = null
  original = null
  draft = null
  childId = null
  dirty = false
  expanded = new Set()
  effectsScroll = 0
  queries = new Map()
  editRoot = false
  standaloneBuild = false

  identityEditor = new IdentityEditor(this)

  async close(options) {
    await this.identityEditor.finish()
    return super.close(options)
  }

  editorStates = new Map()
  creating = false

  addChild(type) {
    const child = readItem(newItem(type,type==='skill'?'New Skill':'New Flaw')).entry
    this.draft.entity ??= emptyIndependentBuild()
    this.draft.entity[type==='skill'?'skills':'flaws'].push(child)
    this.dirty = true
    return this.openBuilder(child.id)
  }

  async removeEntry(childId=null) {
    const item=this.document
    const permitted=()=>!this.creating && this.isEditable && item.canUserModify(globalThis.game.user,childId?'update':'delete')
    if(!permitted())throw new Error('You do not have permission to remove this entry.')
    const root=readItem(item).entry
    const group=childId && ['skills','flaws'].find(key=>root.entity?.[key]?.some(e=>e.id===childId))
    const entry=childId?root.entity?.[group]?.find(e=>e.id===childId):root
    if(!entry)throw new Error('This entry has already been removed.')
    const siblings=()=>childId?readItem(item).entry.entity?.skills??[]:item.actor?.items.filter(i=>i.type==='skill').map(i=>readItem(i).entry)??[]
    const attached=()=>entry.function?attachments(reference,siblings(),entry):[]
    const parts=attached()
    const removed=new Set([entry.id,...parts.map(s=>s.id)])
    const action=entry.function?'Remove Skill':'Remove Flaw'
    const message=entry.function==='Independent'
      ? 'Removing this Independent Skill also removes all of its subordinate Skills and Flaws.'
      : 'This permanently removes the selected '+(entry.function?'Skill.':'Flaw.')
    if(!await confirmPrompt(action+' · '+entry.name,childId?root.name:item.actor?.name,message+(parts.length?' Also removes '+parts.map(s=>s.name).join(', ')+'.':''),action))return
    if(!permitted())throw new Error('You do not have permission to remove this entry.')
    const latest=readItem(item).entry
    const target=childId?latest.entity?.[group]?.find(e=>e.id===childId):latest
    if(JSON.stringify(entry)!==JSON.stringify(target))throw new Error('The entry changed. Review it before removing it.')
    if(JSON.stringify(parts)!==JSON.stringify(attached()))throw new Error('Attachments changed. Review the removal.')
    if(!childId && parts.length){
      const docs=item.actor.items.filter(i=>i.type==='skill' && removed.has(readItem(i).entry.id))
      if(docs.some(i=>!i.canUserModify(globalThis.game.user,'delete')))throw new Error('You cannot remove all attached Skills.')
      return item.actor.deleteEmbeddedDocuments('Item',docs.map(i=>i.id))
    }
    if(!childId)return item.delete()

    // Children share a portable record. Preserve sibling entries and unrelated session changes.
    const stored=JSON.parse(item.system.portable)
    const omit=parent=>{
      if(parent?.entity?.[group])parent.entity[group]=parent.entity[group].filter(e=>!removed.has(e.id))
    }
    omit(stored.entry)
    const state=stored.session?.state
    if(state){
      state.improvement=state.improvement.filter(mark=>!removed.has(mark.skillId))
      state.trackers=state.trackers.filter(t=>!removed.has(t.skillId) || (!t.automatic && !removed.has(t.id)))
    }
    await item.update({'system.portable':JSON.stringify(stored)})
    if(this.dirty){
      const original=JSON.parse(this.original)
      omit(original)
      omit(this.draft)
      this.original=JSON.stringify(original)
      this.dirty=JSON.stringify(this.draft)!==this.original
    }
    this.editorStates.delete(childId)
    if(this.childId===childId){this.childId=null;this.editRoot=!item.actor || this.dirty}
    await this.render()
  }

  openPlay() {
    const leavingEditor=this.editRoot || Boolean(this.childId)
    if(leavingEditor)this.page='Combat'
    this.childId=null
    this.editRoot=false
    return this.render({force:true,...(leavingEditor && {position:this.playSize??playWindow({}).position})})
  }

  openBuilder(childId=null) {
    if(!childId)this.standaloneBuild=false
    this.page='Build'
    this.childId=childId
    this.editRoot=!childId
    return this.render({force:true})
  }

  async openIndependentBuild() {
    // An editor launched from Build is a pop-out. Return to the original sheet.
    if(this.buildSheet?.rendered) {
      const sheet=this.buildSheet
      await this.close()
      if(!sheet.dirty)await sheet.openIndependentBuild()
      sheet.bringToFront()
      return
    }
    this.standaloneBuild=!this.document.actor
    this.page='Build'
    this.editRoot=false
    this.childId=null
    return this.render({force:true})
  }

  _initializeApplicationOptions(options) {
    const item = options.document
    const playable = item?.actor && item.type === 'skill' && item.system.portable && readItem(item).entry.function === 'Independent'
    return super._initializeApplicationOptions(playable ? playWindow(options) : editorWindow(options))
  }

  async _renderHTML() {
    const item = this.document
    const {entry} = readItem(item)
    if (!this.dirty) {
      this.draft = globalThis.structuredClone(entry)
      this.original = JSON.stringify(entry)
      if(this.childId && ![...(entry.entity?.skills??[]),...(entry.entity?.flaws??[])].some(e=>e.id===this.childId)){
        this.childId=null
        this.editRoot=false
      }
    }
    const independent = entry.function === 'Independent'
    if(!independent)this.standaloneBuild=false
    if(this.standaloneBuild && !this.childId)return this.libraryBuild(entry)
    const playable = independent && item.actor
    const tabs = playable ? ['Combat','Expertise','Flaws','Effects','Build'] : ['Build']
    if (!tabs.includes(this.page)) this.page = tabs[0]
    const backup = item.actor ? gameplayBackup(item.actor) : null
    if (!playable || this.page==='Build' && (this.editRoot || this.childId)) {
      const root = await this.builder(backup)
      const previous = this.element?.querySelector('.item-builder')
      return {root,scroll:previous?.dataset.entry===root.dataset.entry ? sheetScroller(previous.querySelector('.mutts-pane')).scrollTop : 0}
    }
    const record = backup?.characters[0]
    const state = playable && entityPlay(record.play,entry.id)
    const health = {id:'health',universal:true,tags:entry.tags}
    // Parent entries use the Independent's play state but open the original editor.
    const {shared, signature} = parentEntries(record)
    this.parentSignature = signature
    this.parentSkillId = entry.id
    this.parentMark = ownerMark(record, entry.id)
    const children = alphabetical([...(entry.entity?.skills ?? []),...(entry.entity?.flaws ?? []),...shared])
    const lost=playable && lostRewards(reference,children.filter(child=>child.function),state)
    const cards = playable ? children.map(child => entryCard(child,child.id,{sheet:record.sheet,lost,state:shared.some(s=>s.id===child.id)?{...state,improvement:record.play.root.improvement}:state,editable:this.isEditable})) : []
    const list = playable && ['Combat','Expertise','Flaws'].includes(this.page) ? skillList(this.page,cards,this.isEditable) : null
    const buildOverview = playable && this.page === 'Build' && !this.editRoot && !this.childId
    const base = playable ? statistics(entry,backup).value : null
    function roll(skill) {
      const parentMark=skill.universal || shared.some(s=>s.id===skill.id)
      rollDialog(item.actor,skill.universal ? 'Health' : skill.name,(context,extra,damageId,omitted,ignored) => {
        const current = gameplayBackup(item.actor)
        const currentEntry = readItem(item).entry
        const now = skill.universal ? currentEntry : availableSkills(current.characters[0].sheet.skills,currentEntry).find(s=>s.id===skill.id)
        if (!now) throw new Error('This Skill has changed.')
        const base = statistics(now,current).value
        const declared=activeEntry(now,omitted,extra)
        const effective=skillInspection(declared,extra,damageId)
        const recipient = skill.universal ? {...health,tags:now.tags} : effective
        const state = entityPlay(current.characters[0].play,currentEntry.id)
        if(!skill.universal && spentSkill(now,state))throw new Error('This Skill is expended.')
        return {entry:declared,base,profile:rollProfile(effective,parentMark?{...state,improvement:current.characters[0].play.root.improvement}:state,current.characters[0].sheet.sheetType),...adjusted(base,recipient,state.effects,context,ignored)}
      },false,parentMark?item.actor:item,undefined,item)
    }
    const independentHealth=playable && stat('health','Health',base,adjusted(base,health,state.effects).total)
    const buildView=playable && independentBuild(entry,independentHealth,
      entryCard(entry,item.id,{sheet:record.sheet,state:record.play.root,editable:this.isEditable},state.effects),
      cards.filter(c=>!shared.some(s=>s.id===c.id)),state,this.isEditable)
    const root = await sheetElement('item',{
      name:item.name,portrait:playable ? entry.entity?.art||item.img : item.img,kind:independent ? 'Independent Skill' : null,
      parentName:playable && item.actor.name,profile:!playable && item.actor?.name,tabs,playable:Boolean(playable),editable:this.isEditable,
      independentHeaderTags:playable ? {
  functionTag:'Independent',
  tags:tagLabels(entry)
} : null,
      ...(playable ? railView(item,record,state,entry) : {}),list,buildOverview,buildView
    })
    if(playable) bindPlaySheet(this,root)
    if(list)bindSkills(root,item,cards,this.isEditable,{record,state,independent:entry})
    bindBuild(this,root,buildView,{
      sharedCards:cards.filter(c=>shared.some(s=>s.id===c.id)),
      markOwner:id=>id===entry.id ? item.actor : item,
      remove:id=>this.removeEntry(id),
      edit:(type,id)=>id ? this.openBuilder(id) : this.isEditable && this.addChild(type)})
    const sync = () => {
      for (const tab of root.querySelectorAll('[data-page]')) tab.setAttribute('aria-current',tab.dataset.page === this.page ? 'page' : 'false')
      if (list) syncList(root,this.expanded,this.queries.get(this.page) ?? '')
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
        if('editRoot' in data){
          const id=this.id+'-builder'
          const open=globalThis.foundry.applications.instances.get(id)
          if(open){open.bringToFront();return}
          const editor=new MuttsItemSheet({document:item,id})
          editor.buildSheet=this
          return editor.openBuilder()
        }
        if(data.transferSkill && this.isEditable)return transferDialog(shared.some(s=>s.id===data.transferSkill)?item.actor:item,data.transferSkill)
        if(data.open && shared.some(s=>s.id===data.open))return item.actor.items.find(i=>readItem(i).entry.id===data.open)?.sheet.openBuilder()
        if (data.page || data.jump || data.open) {
          if(this.page==='Effects')this.effectsScroll=sheetScroller(root.querySelector('.mutts-pane')).scrollTop
          this.page = data.page ?? data.jump ?? 'Build'
          this.childId = data.open ?? null
          this.editRoot = false
          await this.render()
          if(this.page==='Effects')positionEffectsPane(this.element.querySelector('.mutts-pane'),data.effectSource,this.effectsScroll)
        }
        if ('owner' in data) await item.actor.sheet.render({force:true})
        if (data.expand) { if (this.expanded.has(data.expand)) this.expanded.delete(data.expand); else this.expanded.add(data.expand); sync() }
        if(data.roll){
          const start=()=>roll(data.roll==='health'?health:children.find(s=>s.id===data.roll))
          if(control.chooseRoll)await control.chooseRoll(start);else start()
        }
        if ('untrained' in data) rollDialog(item.actor,'Untrained Skill Roll',() => ({base:25,total:25,modifiers:[]}),true,item)
        if ('place' in data) await placeAtViewCenter(item,data.placementAction)
        if (data.resource) {
          control.disabled = true
          const parent = 'parentAp' in data
          await applyResource(parent ? item.actor : item,data.resource,Number(data.delta))
        }
        if ('recover' in data) await recover(item)
      } catch (error) { globalThis.ui.notifications.error(error.message) }
      finally { if (control.dataset.resource) control.disabled = false }
    }
    const body = root.querySelector('[data-body]')
    this.identityEditor.bind(root)
    if(this.isEditable)bindActivation(root,item,cards.some(c=>c.activation))
    if (this.page === 'Effects') {
      const controls = el('fieldset')
      controls.dataset.effects = ''
      controls.disabled = !this.isEditable
      body.append(controls)
      conditionControls(controls,item,entry)
    }
    return {root,scroll:sheetScroller(this.element?.querySelector('.mutts-pane'))?.scrollTop ?? 0}
  }

  async libraryBuild(entry) {
    const item=this.document
    const entity=entry.entity ?? emptyIndependentBuild()
    const cards=alphabetical([...entity.skills,...entity.flaws]).map(child=>buildCard(child,child.id,entity.skills))
    const base=statistics(entry,null).value
    const buildView=independentBuild(entry,stat('health','Health',base,base),{},cards,emptyEntityPlay(null),this.isEditable)
    const root=await sheetElement('independent-build',{
      name:item.name,kind:'Independent Skill',editable:this.isEditable,buildView,
      portrait:entity.art || (item.img===item.constructor.DEFAULT_ICON ? null : item.img),
      independentHeaderTags:{functionTag:'Independent',tags:tagLabels(entry)}
    })
    this.identityEditor.bind(root)
    bindPlaySheet(this,root)
    const edit=async(type,id)=>{
      await this.identityEditor.finish()
      if(this.identityEditor.pending.size)return
      if(id || !type)return this.openBuilder(id)
      if(this.isEditable)return this.addChild(type)
    }
    bindBuild(this,root,buildView,{edit,remove:id=>this.removeEntry(id)})
    root.querySelector('[data-edit-root]').onclick=()=>edit()
    return {root,scroll:this.element?.querySelector('[data-independent-build] .mutts-pane')?.scrollTop ?? 0}
  }

  async builder(backup) {
    const root = this.draft
    const entry = [...(root.entity?.skills ?? []),...(root.entity?.flaws ?? [])].find(s => s.id === this.childId) ?? root
    const parentSkill=root.function === 'Independent' ? root : undefined
    const parentSkills=backup?.characters[0].sheet.skills ?? worldBindingSkills(this.document)
    const available=!backup && !parentSkill ? parentSkills : availableSkills(parentSkills,parentSkill)
    // Keep the stored snapshot untouched for conflict detection.
    if (!backup && !entry.function) refreshWhenNames(available,[entry])
    const pointsKey = entry.function ? 'buildPoints' : 'flawPoints'
    const fixed = statistics(entry,backup).fixed
    const child = entry !== root
    const unit = entry.function ? 'BP' : 'FP'
    const editable = this.isEditable
    const ui = this.editorStates.get(entry.id) ?? {info:this.creating || !entry.name || entry.name==='New Skill' || entry.name==='New Flaw',cost:false}
    this.editorStates.set(entry.id,ui)
    const savedChild=child && JSON.parse(this.original).entity?.[entry.function?'skills':'flaws']?.some(s=>s.id===entry.id)
    const removable=editable && !this.creating && (!child || savedChild) &&
      this.document.canUserModify(globalThis.game.user,child?'update':'delete')
    if (entry.function === 'Independent') entry.entity ??= emptyIndependentBuild()
    const independent = entry.function === 'Independent' && !child
    const outdated=this.dirty && JSON.stringify(readItem(this.document).entry)!==this.original
    const parent = await sheetElement('builder',{
      independent,outdated,
      entry,editable,removable,kind:entry.function?'Skill':'Flaw',owner:this.document.actor?.name,
      parentName:child ? root.name : '',
      functionLabel:entry.function ?? 'Flaw',resultLabel:statistics(entry,backup).label,
      functions:entry.function && skillFunctions.filter(fn => !child || fn !== 'Independent'),
      pointsLabel:entry.function ? 'Build Points' : 'Flaw Points',pointsKey,pointsId:this.id + '-points',points:entry[pointsKey],
      fixed,manual:entry.magnitude
    })
    builderExchange(this,parent,entry,child)
    parent.dataset.entry=entry.id
    const find=selector=>parent.querySelector(selector)
    function disclosure(button,panel,open) {
      panel.hidden=!open
      button?.setAttribute('aria-expanded',String(open))
    }
    const info=find('.builder-info'), editInfo=find('[data-edit-info]')
    const toggleInfo=()=>{
      disclosure(editInfo,info,editable && ui.info)
      find('[data-description-text]').hidden=!info.hidden
    }
    toggleInfo()
    if(editInfo)editInfo.onclick=()=>{
      ui.info=!ui.info;toggleInfo()
      if(ui.info)find('[data-key="name"]').focus()
    }
    const breakdown=find('[data-cost]'), costButton=find('[data-cost-toggle]')
    disclosure(costButton,breakdown,ui.cost)
    costButton.onclick=()=>{ui.cost=!ui.cost;disclosure(costButton,breakdown,ui.cost)}
    const pointsInput = find('.builder-points input')
    const decrease = find('[data-points-down]')
    if (editable) {
      const stepPoints = direction => {
        if (direction > 0) pointsInput.stepUp()
        else pointsInput.stepDown()
        pointsInput.dispatchEvent(new globalThis.Event('input', {bubbles: true}))
      }
      decrease.onclick = () => stepPoints(-1)
      find('[data-points-up]').onclick = () => stepPoints(1)
    }
    ui.rewarded??=new Set(entry.tags.map(t=>t.id))
    let updateTagRows
    const show = () => {
      const {cost,value,lines,message,approval,calculated} = statistics(entry,backup)
      if (decrease) decrease.disabled = !(pointsInput.valueAsNumber > 0)
      find('[data-title]').textContent=entry.name || 'Untitled'
      find('[data-description-text]').textContent=entry.description
      find('[data-total-cost]').textContent=(cost ?? '—')+' '+unit
      find('[data-result]').textContent=value ?? '—'
      if(fixed){
        find('.builder-fallback').hidden=calculated!=null && entry.magnitude==null
        find('[data-reason]').textContent=message ?? (calculated!=null?'Using Calculated Value':'Manual Fallback')
      }
      for(const control of parent.querySelectorAll('[data-save],[data-cancel]'))control.disabled=!(this.dirty || this.creating)
      breakdown.replaceChildren()
      const ranks=new Map(costDisplayOrder(displayTags(entry)).map((id,i)=>[id,i]))
      for(const line of [...lines].sort((a,b)=>(ranks.get(a.id)??ranks.size)-(ranks.get(b.id)??ranks.size))) {
        const row=el('div');row.append(el('span',line.label+(line.note?' · '+line.note:'')),el('b',(line.amount??'—')+' '+unit));breakdown.append(row)
        if(editable && entry.function && entry.buildPoints!=null && line.amount && entry.tags.some(t=>t.id===line.id) && !ui.rewarded.has(line.id)){
          row.append(button('Reward +'+Math.abs(line.amount)+' BP',()=>{
            pointsInput.value=rewardPoints(entry.buildPoints,line.amount)
            ui.rewarded.add(line.id)
            pointsInput.dispatchEvent(new globalThis.Event('input',{bubbles:true}))
          }))
        }
      }
      if(message)breakdown.append(el('p',message))
      const review=find('[data-build-warnings]')
      const warnings=entry.function?skillWarnings(reference,entry,child):flawWarnings(reference,entry,available,child)
      review.hidden=!warnings.length
      review.replaceChildren(el('summary','Build Review · '+warnings.length),...warnings.map(note=>el('p',note)))
      find('[data-approval]').hidden=!approval && !entry.gmApprovedNegativeCost
      updateTagRows?.(lines)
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
    if(find('[data-back]'))find('[data-back]').onclick=async()=>{
      if(this.standaloneBuild && this.dirty){
        if(!await confirmPrompt('Discard Changes',entry.name,'Return to the Independent without saving these changes?','Discard Changes'))return
        this.dirty=false
      }
      this.childId=null
      this.editRoot=child && !this.standaloneBuild
      await this.render()
    }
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
        Object.assign(ui,{filter:'',view:'tags',open:null,custom:undefined})
        rebuild()
      }
    }
    const bindings = skillTargets(available,parentSkill)
    updateTagRows=tagEditor(find('[data-tags]'),entry,touched,bindings.map(b => b.label),ui,editable,child,available,!parentSkill,parentSkills)
    if(independent)find('[data-edit-independent]').onclick=async()=>{
      parent.inert=true
      try {
        if(this.dirty || this.creating)await this.saveBuild({openIndependent:true})
        else await this.openIndependentBuild()
      } catch(error){globalThis.ui.notifications.error(error.message)}
      finally {parent.inert=false}
    }
    if(this.document.actor && editable && !this.creating && hasRule(entry,'reward-unique.transferable')){
      find('[data-transfer]').append(button('Transfer Skill',()=>transferDialog(entry===root?this.document.actor:this.document,entry.id)))
    }
    const remove=find('[data-remove-entry]')
    if(remove)remove.onclick=async()=>{
      remove.disabled=true
      try {await this.removeEntry(child?entry.id:null)} catch(error){globalThis.ui.notifications.error(error.message)}
      finally {remove.disabled=false}
    }
    if(!editable)for(const control of parent.querySelectorAll('input,textarea,select'))control.disabled=true
    const cancel=find('[data-cancel]')
    if(cancel)cancel.onclick=async()=>{
      this.dirty=false
      this.editorStates.clear()
      if(this.standaloneBuild)this.childId=null
      if(this.creating)return this.close()
      const current=readItem(this.document).entry
      if(this.childId && ![...(current.entity?.skills??[]),...(current.entity?.flaws??[])].some(child=>child.id===this.childId)){
        this.childId=null
        this.editRoot=true
      }
      await this.render()
    }
    const save=find('[data-save]')
    if(save && outdated)save.textContent='Review Changes'
    if(save)save.onclick=async()=>{
      if(save.disabled)return
      save.disabled=true
      parent.inert=true
      try {await this.saveBuild()} catch(error){globalThis.ui.notifications.error(error.message)}
      finally {parent.inert=false;show()}
    }
    show()
    return parent
  }

  reviewChanges(current) {
    const baseline=JSON.parse(this.original), reviewed=JSON.stringify(current)
    const {changes}=reviewBuild(baseline,this.draft,current)
    const dialog=sheetDialog('Review Build Changes',this.document.name)
    dialog.append(el('p','Review the current document values. Your draft stays open until you save it.'))
    const keepDraft=new Set()
    for(const change of changes){
      const row=el('div');row.className='builder-change'
      row.append(el('strong',change.label),el('p','Current: '+buildValueLabel(change.current)))
      if(change.conflict){
        const select=choose(row,'Use Value',[['current','Current Value'],['draft','My Draft · '+buildValueLabel(change.draft)]])
        select.onchange=()=>{if(select.value==='draft')keepDraft.add(change.key);else keepDraft.delete(change.key)}
      }
      dialog.append(row)
    }
    if(!changes.length)dialog.append(el('p','Your draft already includes the current changes.'))
    const actions=el('div');actions.className='actions'
    const apply=button('Update Draft',async()=>{
      const latest=readItem(this.document).entry
      if(reviewed!==JSON.stringify(latest)){
        dialog.close();this.reviewChanges(latest);return
      }
      const merged=reviewBuild(baseline,this.draft,current,keepDraft).entry
      readItem(itemSource(merged,this.document.sort))
      this.draft=merged;this.original=reviewed;this.dirty=JSON.stringify(merged)!==reviewed
      dialog.close();await this.render()
    })
    apply.className='primary'
    actions.append(button('Cancel',()=>dialog.close()),apply)
    dialog.append(actions);showDialog(dialog)
  }

  async saveBuild({openIndependent=false}={}) {
    const root=this.draft
    if (!this.document.isOwner || this.document.actor && !this.document.actor.isOwner) throw new Error('This Item is read-only.')
    if (!root.name.trim() || [...(root.entity?.skills??[]),...(root.entity?.flaws??[])].some(e=>!e.name.trim())) throw new Error('Enter a name for every Skill and Flaw.')
    const currentEntry=readItem(this.document).entry
    if (JSON.stringify(currentEntry)!==this.original)return this.reviewChanges(currentEntry)
    const skills = !this.document.actor ? worldBindingSkills(this.document) :
      !root.function ? gameplayBackup(this.document.actor).characters[0].sheet.skills : []
    validateBuildTags(reference,currentEntry,root,skills)
    const source = itemSource(root,this.document.sort)
    readItem(source)
    const current = JSON.parse(this.document.system.portable)
    current.entry = JSON.parse(source.system.portable).entry
    if (root.function === 'Independent' && this.document.actor) {
      const automatic = independentPools(reference,root).own
      const trackers = automaticCounters(availableSkills(gameplayBackup(this.document.actor).characters[0].sheet.skills,root),current.session?.state.trackers ?? [],reference)
      if (current.session || automatic || trackers.length) {
        current.session ??= {order:this.document.sort,state:emptyEntityPlay(null)}
        current.session.state.trackers = trackers
        if (automatic) current.session.state.ap ??= 0
      }
    }
    if(this.creating){
      const actor=this.document.actor
      const [item]=await actor.createEmbeddedDocuments('Item',[{...source,sort:Math.max(0,...actor.items.map(i=>i.sort))+1,system:{portable:JSON.stringify(current)}}])
      if(!item)throw new Error('Item creation was cancelled.')
      await this.close()
      return openIndependent ? item.sheet.openIndependentBuild() : item.sheet.openBuilder(this.childId)
    }
    const change={name:source.name,'system.portable':JSON.stringify(current)}
    const actor=this.document.actor
    if(actor && root.function && root.name!==currentEntry.name){
      // Bind unique legacy names before renaming. Save the new printed X and its ID
      // with the Skill, so exporting the Flaw alone retains the new name too.
      const updates=[{_id:this.document.id,...change}]
      for(const item of actor.items){
        if (item.id === this.document.id || !/flaw\.n-(?:when-x|(?:when|while)-summon-x)/.test(item.system.portable)) continue
        const sibling = readItem(item).entry
        const flaws = sibling.function ? sibling.entity?.flaws : [sibling]
        if (!flaws?.some(f => f.tags.some(t => t.whenTarget?.id === root.id))) continue
        refreshWhenNames([root], flaws)
        const saved = JSON.parse(item.system.portable)
        // Persist only the changed bindings, leaving session data and native Item names alone.
        if (sibling.function) saved.entry.entity.flaws = flaws
        else saved.entry.tags = sibling.tags
        updates.push({_id:item.id, 'system.portable':JSON.stringify(saved)})
      }
      await actor.updateEmbeddedDocuments('Item',updates)
    }else await this.document.update(change)
    this.dirty = false
    if(openIndependent)return this.openIndependentBuild()
    if(this.standaloneBuild)this.childId=null
    await this.render()
  }

  _replaceHTML({root,scroll},content,options) {
    // Remember separately resized play and editor windows for an Independent.
    if(readItem(this.document).entry.function==='Independent') {
      const editing=root.classList.contains('item-builder')
      const previous=content.querySelector('.mutts-desk')
      const wasEditing=previous ? previous.classList.contains('item-builder') : !this.document.actor
      if(editing!==wasEditing){
        const {width,height}=this.position
        if(editing)this.playSize={width,height}
        else this.editorSize={width,height}
        const saved=editing ? this.editorSize : this.playSize
        options.position={...options.position,...independentPosition(previous && this.position,editing,saved)}
      }
    }
    replaceSheet(content,root,scroll)
  }
}
