import { staminaActionPoints } from './dice.ts'
import { effectsPage } from './effect-panel.js'
import { effectOperations, documentUpdate } from './cleanup.js'
import { resolutionView, resourceView, rollView } from './chat-card.js'
import { applyDefeatThreshold, emptyEntityPlay } from '@mutts/core/domain/play'
import { packLockKey } from '@mutts/core/domain/sheet'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { effectiveThresholds, groupMagnitude, isEffectActive, modifiedTotal, sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'
import { skillCost } from '@mutts/core/library/build-cost'
import { skillTargets } from '@mutts/core/library/automatic-play'
import { sameCondition, receipt } from './magnitude.ts'
import { catalog, effectSource, exportActor, readEffects, readItem, reference } from './exchange.ts'
import { button, choose, el, field, sheetDialog, showDialog, normalizeNumbers } from './controls.js'

const { Hooks } = globalThis
const pin = { packId: catalog.id, contentVersion: catalog.contentVersion, rulesRevision: catalog.rulesRevision }
const catalogKey = packLockKey(pin)
export function adjusted(base, skill, effects, context = 'ordinary') {
  return modifiedTotal(base, skill, effects, catalogKey, context)
}

export function actorBackup(actor) {
  return exportActor({ name: actor.name, type: actor.type, system: actor.system, items: [...actor.items], effects: actor.effects })
}

function requireOwner(doc) {
  if (!doc?.isOwner) throw new Error('An owner of the recipient or a GM must apply this change.')
}

function scope(record, independent) {
  if (!independent) return record.play.root
  return record.play.independent.find(s => s.id === independent.id)?.state ?? emptyEntityPlay(null)
}

export function thresholds(doc, record, state, independent) {
  const { sheet } = record
  const base = independent ? skillBase(independent, skillCost(reference, independent, JSON.parse(doc.actor.system.portable).packs), sheet).total
    : sheetUniversalTotal(sheet, 'health')
  return effectiveThresholds(state, adjusted(base, { id: 'health', universal: true, tags: independent?.tags }, state.effects),
    independent ? undefined : adjusted(sheetUniversalTotal(sheet, 'stamina'), { id: 'stamina', universal: true }, state.effects),
    independent ? undefined : sheet)
}

function currentScope(doc) {
  const item = doc.documentName === 'Item'
  const record = actorBackup(item ? doc.actor : doc).characters[0]
  const independent = item ? readItem(doc).entry : undefined
  const state = scope(record, independent)
  return { record, state, limits: thresholds(doc, record, state, independent) }
}

function storedState(doc, stored) {
  if (doc.documentName === 'Actor') return stored.play.root
  if (!stored.session) {
    const orders = [...doc.actor.items].map(i => JSON.parse(i.system.portable).session?.order ?? -1)
    stored.session = { order: Math.max(-1, ...orders) + 1, state: emptyEntityPlay(null) }
  }
  return stored.session.state
}

const resourceNames = { damage: 'Damage', ap: 'Action Points' }

export async function applyResource(doc, resource, delta, cardId, receiptValue=true) {
  requireOwner(doc)
  if (!Object.hasOwn(resourceNames, resource) || !Number.isSafeInteger(delta) || !delta) throw new Error('Choose a non-zero whole number.')
  if (cardId && doc.getFlag('mutts', 'appliedCards')?.[cardId]) throw new Error('This card was already applied.')
  const { state, record, limits } = currentScope(doc)
  if (state[resource] === null || (resource === 'ap' && state.defeated && delta > 0)) throw new Error('AP is unavailable for this recipient.')
  if (doc.type === 'enemy' && resource === 'damage' && delta < 0 && record.play.enemyDamageLocked) throw new Error('Damage Recovery is locked.')
  const next = Math.max(0, state[resource] + delta)
  if (!Number.isSafeInteger(next)) throw new Error('Amount out of range.')
  const result = applyDefeatThreshold({ ...state, [resource]: next }, limits.defeat)
  const stored = JSON.parse(doc.system.portable)
  const target = storedState(doc, stored)
  Object.assign(target, { ap: result.ap, damage: result.damage, defeated: result.defeated })
  const update = { 'system.portable': JSON.stringify(stored) }
  if (cardId) update[`flags.mutts.appliedCards.${cardId}`] = receiptValue
  await doc.update(update)
}

export function conditionGroups(effects) {
  const groups = []
  for (const effect of effects.filter(isEffectActive)) {
    let group = groups.find(g => sameCondition(g[0],effect))
    if (!group) { group = []; groups.push(group) }
    group.push(effect)
  }
  return groups.map(group => ({
    kind:group[0].kind,tone:group[0].kind.toLowerCase(),sourceCount:group.length+' source'+(group.length === 1 ? '' : 's'),name:effectDisplayName(group[0]),source:group.map(e => e.source).join(' · '),
    current:group[0].automation?.stacking === 'sum' ? group.reduce((n,e) => n+e.current,0) : groupMagnitude(group)
  }))
}

export async function adjustTracker(doc,id,delta) {
  requireOwner(doc)
  const stored = JSON.parse(doc.system.portable)
  const tracker = storedState(doc,stored).trackers.find(t => t.id === id)
  if (!tracker) throw new Error('This counter is no longer available.')
  tracker.count = Math.min(tracker.automatic ? tracker.resetTo ?? Infinity : Infinity,Math.max(0,tracker.count + delta))
  if (!Number.isSafeInteger(tracker.count)) throw new Error('Counter out of range.')
  await doc.update({'system.portable':JSON.stringify(stored)})
}

export async function setImprovement(doc,skill,status) {
  requireOwner(doc)
  const stored = JSON.parse(doc.system.portable)
  const state = storedState(doc,stored)
  if(status==='pending' && state.improvement.some(m=>m.skillId===skill.id))return
  state.improvement = state.improvement.filter(m => m.skillId !== skill.id)
  if (status) state.improvement.push({skillId:skill.id,name:skill.name,status})
  await doc.update({'system.portable':JSON.stringify(stored)})
}

function resolveFromRoll(name, proposal, estimate, cardKey, row) {
  const dialog = sheetDialog('Resolve '+name)
  const choices = []
  for (const actor of globalThis.game.actors.filter(a => a.visible)) {
    choices.push([actor.uuid,actor.name])
    for (const item of actor.items) {
      if (item.type === 'skill' && JSON.parse(item.system.portable).entry.function === 'Independent' && item.visible)
        choices.push([item.uuid,actor.name+' / '+item.name])
    }
  }
  const target = choose(dialog,'Recipient',[['','Choose a Recipient'],...choices])
  const action = choose(dialog,'Apply',[
    ['damage','Damage'],['heal','Reduce Damage'],['ap','Action Points'],['recover','Record Recovery'],
    ...catalog.conditions.map(c => [c.id,c.kind+' · '+c.label])
  ])
  if (proposal) { action.value = proposal.action; action.disabled = true }
  const amount = field(dialog,proposal ? 'Amount to Apply (editable)' : 'Amount',estimate ?? 1,'number')
  amount.removeAttribute('min')
  const source = field(dialog,'Effect Source',name)
  const duration = choose(dialog,'Duration',[['temporary','Temporary'],['static','Static']])
  const binding = choose(dialog,'Condition Binding',[])
  const variable = field(dialog,'Condition Variable','')
  function receiptKey() {
    if (!cardKey) return undefined
    return proposal ? cardKey : cardKey+'_'+action.value.replaceAll('.','_')
  }
  async function update() {
    const receiptId = receiptKey()
    const type = catalog.conditions.find(c => c.id === action.value)
    const targeted = type && /(?:boost|hinder)-x$/.test(type.id)
    duration.parentElement.hidden = source.parentElement.hidden = !type
    binding.parentElement.hidden = !targeted
    variable.parentElement.hidden = !type || targeted
    amount.parentElement.hidden = action.value === 'recover'
    if (receiptId) {
      const recipient = target.value ? await globalThis.fromUuid(target.value) : null
      const applied = recipient?.getFlag('mutts','appliedCards')?.[receiptId]
      submit.disabled = Boolean(applied)
      submit.textContent = applied ? 'Already applied to '+recipient.name : 'Apply to Recipient'
    }
    if (!targeted) return
    const doc = target.value && await globalThis.fromUuid(target.value)
    binding.replaceChildren(new Option('Choose a Binding',''))
    if (!doc) return
    const entry = doc.documentName === 'Item' ? readItem(doc).entry : undefined
    const skills = entry ? entry.entity?.skills ?? [] : actorBackup(doc).characters[0].sheet.skills
    for (const t of skillTargets(skills,entry)) binding.add(new Option(t.label,t.id))
  }
  action.onchange = target.onchange = update
  const submit = button('Apply to Recipient',async () => {
    const receiptId = receiptKey()
    const doc = target.value && await globalThis.fromUuid(target.value)
    requireOwner(doc)
    if (receiptId && doc.getFlag('mutts','appliedCards')?.[receiptId]) throw new Error('Already applied to this recipient.')
    const n = amount.valueAsNumber
    if (action.value === 'recover') await recover(doc,receiptId)
    else if (['damage','heal','ap'].includes(action.value)) {
      if (action.value !== 'ap' && n < 1) throw new Error('Enter a positive whole Damage amount.')
      await applyResource(doc,action.value === 'ap' ? 'ap' : 'damage',action.value === 'heal' ? -n : n,receiptId)
    } else {
      if (!binding.parentElement.hidden && !binding.value) throw new Error('Choose a Binding.')
      await applyCondition(doc,{definitionId:action.value,source:source.value.trim(),magnitude:n,fixed:duration.value==='static',
        target:binding.parentElement.hidden ? '' : binding.value,variable:binding.parentElement.hidden ? variable.value.trim() : binding.selectedOptions[0].text})
      if (receiptId) await doc.setFlag('mutts','appliedCards.'+receiptId,true)
      await enforceThreshold(doc)
    }
    if (row) row.append(el('small',(proposal ? 'Applied' : action.selectedOptions[0].text+' applied')+' to '+doc.name))
    globalThis.ui.notifications.info('Applied to '+doc.name+'.')
    dialog.close()
  })
  update()
  dialog.append(submit,button('Cancel',() => dialog.close()))
  document.body.append(dialog)
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
}

export function registerCards() {
  Hooks.on('renderChatMessageHTML', (message, element) => {
    const content = element.querySelector('.message-content')
    if (!content || message.isContentVisible === false) return
    const rolled = message.getFlag('mutts','rolledSkill')
    const r = message.getFlag('mutts','rollCard')
    if (r && typeof rolled === 'string') {
      const card = rollView(r)
      if(r.apRecipient && r.initiative===undefined){
        const actor=globalThis.fromUuidSync(r.apRecipient)
        const effect=el('section');effect.className='ap-effect'
        const heading=el('div');heading.className='source-title'
        const amount=el('strong');heading.append(el('b','Action Points'),amount);effect.append(heading)
        if(actor?.visible)effect.append(el('small',actor.name))
        const success=r.degrees>=0, degrees=success?field(effect,'Final Degrees of Success',r.degrees,'number'):null
        const key=message.id+'_stamina',saved=actor?.getFlag('mutts','appliedCards')?.[key]
        if(degrees && saved?.degrees!=null)degrees.value=saved.degrees
        const gain=()=>staminaActionPoints(success,r.critical,Number(degrees?.value??0))
        const update=()=>{amount.textContent='+'+gain()+' AP'}
        update();effect.oninput=update
        if(!success&&r.critical)effect.append(el('p','Disadvantage on your next Skill Roll.'))
        if(actor?.isOwner && !saved){
          const apply=button('Apply Action Points',async()=>{
            if(degrees&&!degrees.reportValidity())return
            await applyResource(actor,'ap',gain(),key,{degrees:degrees?Number(degrees.value):null,gain:gain()})
            if(degrees)degrees.disabled=true
            apply.replaceWith(el('small','Applied to '+actor.name))
          })
          apply.className='primary';effect.append(apply)
        }else{
          if(degrees)degrees.disabled=true
          if(saved)effect.append(el('small','Applied to '+actor.name))
        }
        card.append(effect)
      }else if (r.initiative === undefined && (r.fn !== 'Expertise' || r.effects.length)) {
        const pane = resolutionView(r,(effect,amount,index,row) =>
          resolveFromRoll(rolled,effect,amount,effect ? message.id+'_'+index : message.id+'_manual',row ?? pane))
        pane.addEventListener('toggle',() => {
          if (!pane.open) return
          const rows = pane.querySelectorAll('.mc-effect')
          for (const actor of globalThis.game.actors.filter(a => a.visible)) {
            for (const doc of [actor,...actor.items.filter(item => item.visible)]) {
              const receipts = doc.getFlag('mutts','appliedCards')
              if (!receipts) continue
              for (const key of Object.keys(receipts)) {
                const prefix = message.id+'_manual_'
                if (!key.startsWith(prefix)) continue
                const action = key.slice(prefix.length).replaceAll('_','.')
                const label = catalog.conditions.find(c => c.id === action)?.label ??
                  ({heal:'Reduce Damage',recover:'Recovery',...resourceNames})[action]
                if (label) pane.append(el('small',label+' applied to '+doc.name))
              }
              rows.forEach((row,i) => {
                if (receipts[message.id+'_'+i]) row.append(el('small','Applied to '+doc.name))
              })
            }
          }
        },{once:true})
        card.append(pane)
      }
      normalizeNumbers(card)
      content.replaceChildren(card)
    } else if (typeof rolled === 'string') content.append(button('Resolve an Effect',() => resolveFromRoll(rolled)))
    const data = message.getFlag('mutts','resourceCard')
    if (!data || !Object.hasOwn(resourceNames,data.resource) || !Number.isSafeInteger(data.delta)) return
    const actor = globalThis.game.actors.get(data.actorId)
    if (!actor?.visible) return
    const card = resourceView(resourceNames[data.resource],actor.name,data.delta)
    content.replaceChildren(card)
    const applied = actor.getFlag('mutts','appliedCards')?.[message.id]
    if (applied) card.append(el('small','Applied to '+actor.name))
    else if (actor.isOwner) {
      const control = button('Apply '+resourceNames[data.resource],async () => {
        await applyResource(actor,data.resource,data.delta,message.id)
        control.replaceWith(el('small','Applied to '+actor.name))
      })
      card.append(control)
    }
  })
}

async function enforceThreshold(doc) {
  const { state, limits } = currentScope(doc)
  const result = applyDefeatThreshold(state, limits.defeat)
  if (result.damage === state.damage && result.defeated === state.defeated && result.ap === state.ap) return
  const stored = JSON.parse(doc.system.portable)
  Object.assign(storedState(doc, stored), { damage: result.damage, ap: result.ap, defeated: result.defeated })
  await doc.update({ 'system.portable': JSON.stringify(stored) })
}

function nextEffectOrder(doc) {
  return 1 + Math.max(-1, ...doc.effects.map(e => e.flags.mutts?.order ?? -1))
}

export function conditionControls(parent, doc, independent) {
  const {record,state}=currentScope(doc)
  const original=JSON.stringify(state.effects)
  const initial=JSON.parse(doc.system.portable)
  const legacy=storedState(doc,initial).effects
  async function save(effects){
    requireOwner(doc)
    if(original!==JSON.stringify(currentScope(doc).state.effects))throw new Error('Effect sources changed. Reopen the adjustment.')
    const operations=effectOperations(doc,effects)
    if(legacy.length){
      const stored=JSON.parse(doc.system.portable)
      storedState(doc,stored).effects=[]
      operations.push(documentUpdate(doc,{'system.portable':JSON.stringify(stored)}))
    }
    if(operations.length)await globalThis.foundry.documents.modifyBatch(operations)
    await enforceThreshold(doc)
  }
  let dialog
  effectsPage(parent,{sheet:record.sheet,state,owner:independent,opened:new Set([state.effects[0]?.id]),
    modal:(label,html)=>{dialog=sheetDialog(label);dialog.insertAdjacentHTML('beforeend',html);showDialog(dialog)},
    getDialog:()=>dialog,onError:error=>globalThis.ui.notifications.error(error.message),refresh:()=>doc.sheet.render(),
    save
  })
  if(legacy.length)parent.append(button('Convert Saved Conditions to Active Effects',()=>save(state.effects)))
}

async function applyCondition(doc,{definitionId,source,magnitude,fixed,variable,target}) {
  requireOwner(doc)
  const d = catalog.conditions.find(c => c.id === definitionId)
  if (!d || !Number.isSafeInteger(magnitude) || magnitude < 1 || !source) throw new Error('Choose a condition, source and positive whole Magnitude.')
  const value = receipt({ id: crypto.randomUUID(), name: d.label, kind: d.kind, active: true,
    source, current: magnitude, baseline: fixed ? magnitude : null, static: fixed,
    catalog: { ...pin, definitionId: d.id }, ...(variable && {variable}), ...(target && {target}) },
    currentScope(doc).state.effects, catalogKey)
  if (!fixed && value.current > 0) {
    for (const native of doc.effects) {
      const [old] = readEffects([], [native])
      if (!old || old.static || !old.active || old.source !== value.source || !sameCondition(old, value)) continue
      // Banes & Boons: replace a lower temporary Magnitude, otherwise add one.
      const current = value.current > old.current ? value.current : old.current + 1
      if (!Number.isSafeInteger(current)) throw new Error('Magnitude out of range.')
      await native.update({ 'flags.mutts.condition': JSON.stringify({ ...old, current }) })
      return
    }
  }
  if (value.current || fixed) await doc.createEmbeddedDocuments('ActiveEffect', [effectSource(value, nextEffectOrder(doc))])
}

export async function recover(doc,receiptId) {
  requireOwner(doc)
  const { record, state, limits } = currentScope(doc)
  if (doc.type === 'enemy' && record.play.enemyDamageLocked) throw new Error('Recovery is locked.')
  if (limits.defeat !== null && state.damage >= limits.defeat) throw new Error('Reduce Damage below the Defeat Threshold first.')
  const stored = JSON.parse(doc.system.portable)
  storedState(doc, stored).defeated = false
  const changes = { 'system.portable': JSON.stringify(stored) }
  if (receiptId) changes['flags.mutts.appliedCards.'+receiptId] = true
  await doc.update(changes)
}
