import { rollProfile } from './chat-card.js'
import { characterBudget, enemyBudget } from '@mutts/core/library/build-profile'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import { skillBase, sheetFlawMagnitude, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { findLinkedTag } from '@mutts/core/library/reference'
import { actorBackup, adjusted, conditionGroups, thresholds } from './play.js'
import { readItem, reference } from './exchange.ts'
import { stat, meter } from './sheet-shell.js'

export function entryCard(entry, id, { sheet, packs, state, editable }, independentEffects = []) {
  const fn = entry.function ?? 'Flaw'
  const flaw = fn === 'Flaw', independent = fn === 'Independent'
  const cost = flaw ? flawCost(reference,entry,packs) : skillCost(reference,entry,packs)
  const fixed = flaw || fn === 'Passive'
  const base = flaw ? sheetFlawMagnitude(entry,cost,sheet) : skillBase(entry,cost,sheet)[fixed ? 'magnitude' : 'total']
  const inspect = context => ({profile:rollProfile(entry,state),base,...adjusted(base,independent ? {id:'health',universal:true,tags:entry.tags} : entry,
    independent ? independentEffects : state.effects,context)})
  const result = fixed ? null : inspect()
  const breakdown = fixed ? cost.result ?? cost.message :
    ['Base '+(base ?? '—'), ...result.modifiers.map(m => m.name+' '+m.amount+' ('+m.sources.join(', ')+')'), 'Adjusted '+(result.total ?? '—')].join(' · ')
  const mark = state.improvement.find(m => m.skillId === entry.id)
  return {id, name:entry.name, fn, value:(fixed ? base : result.total) ?? '—', independent, flaw, rollable:!fixed && !independent, inspect,
    points:(flaw ? entry.flawPoints : entry.buildPoints) ?? '—', cost:cost.total ?? '—', unit:flaw ? 'FP' : 'BP',
    description:entry.description, filter:(entry.name+' '+entry.description).toLowerCase(), breakdown,
    label:fixed ? 'Static Mag.' : independent ? 'Health' : 'Skill Total',
    spend:editable && !fixed && !independent ? (state.ap === null ? 'Spend 1 parent AP' : 'Spend 1 AP') : null,
    tags:[...(entry.bane ? [entry.bane] : []), ...entry.tags].map(tag =>
      (flaw && tag.category ? tag.category+' · ' : tag.category === 'Range' ? 'Range ' : '') + tagDisplayName(tag)),
    trackImprovement:editable && !flaw && !entry.tags.some(t => findLinkedTag(reference,t)?.id.endsWith('.no-improvement')) && mark?.status !== 'resolved',
    portableId:entry.id, marked:mark?.status === 'pending', counters:state.trackers.filter(t => t.skillId === entry.id) }
}

export function skillList(name,cards,editable) {
  const combat = name === 'Combat', flaws = name === 'Flaws'
  const groups = (combat ? ['Action','Reaction','Passive'] : [flaws ? 'Flaw' : name]).map(fn => ({
    title:combat ? fn : '', openLabel:editable ? 'Edit '+(flaws ? 'Flaw' : 'Skill') : 'View details',
    entries:cards.filter(card => card.fn === fn)
  })).filter(g => g.entries.length)
  return {name,groups,combat,flaws,roll:combat || name === 'Expertise',searchable:name === 'Independent' || name === 'Expertise'}
}

export function railView(doc,record,state,entry) {
  const limits = thresholds(doc,record,state,entry)
  const resources = [meter('damage','Damage Value',state.damage,'Defeat Threshold',limits.defeat)]
  const parentAP = Boolean(entry && state.ap === null)
  const apState = parentAP ? record.play.root : state
  if (apState.ap !== null) resources.push(meter('ap',parentAP ? doc.actor.name+'’s Action Points' : 'Action Points',apState.ap,
    parentAP ? 'Parent AP Threshold' : 'Action Point Threshold',parentAP ? thresholds(doc.actor,record,apState).ap : limits.ap,
    {parentAP,atMaximum:apState.defeated || apState.ap === Number.MAX_SAFE_INTEGER}))
  if (!entry && (doc.type !== 'enemy' || record.play.wealth != null)) resources.push(meter('wealth','Wealth',record.play.wealth ?? 0))
  const effects = conditionGroups(state.effects)
  const summary = ['Damage '+state.damage, ...(state.ap !== null ? ['AP '+state.ap] : []),
    ...effects.map(e => e.name+' '+e.current), ...(!effects.length ? ['No effects'] : [])].join(' · ')
  return {resources,effects,summary,defeated:state.defeated}
}

export function universalRoll(sheet,state,id,context) {
  const base = sheetUniversalTotal(sheet,id)
  return {profile:rollProfile({id},state),base,...adjusted(base,{id,universal:true},state.effects,context)}
}

export function actorView(actor, editable) {
  const backup = actorBackup(actor)
  const record = backup.characters[0]
  const { sheet,play } = record
  const state = play.root
  const rollInputs = new Map()
  const universals = ['health','stamina'].map(id => {
    const inspect = context => universalRoll(sheet,state,id,context)
    const {base,total} = inspect()
    rollInputs.set(id,inspect)
    return stat(id,id === 'health' ? 'Health' : 'Stamina',base,total)
  })
  const cards = [...actor.items].sort((a,b) => a.sort-b.sort).map(item => {
    const {entry,session} = readItem(item)
    const card = entryCard(entry,item.id,{sheet,packs:backup.contentPacks,state,editable},session?.state.effects)
    rollInputs.set(item.id,card.inspect)
    return card
  })
  const lists = ['Combat','Expertise','Independent','Flaws'].map(name => skillList(name,cards,editable))
  const enemy = actor.type === 'enemy'
  const budget = enemy ? enemyBudget(sheet) : characterBudget(sheet)
  const pools = budget && [
    {name:'Universal BP remaining',value:budget.universalRemaining},
    ...['expertise','defend'].filter(k => budget.caps[k]).map(k => ({name:k[0].toUpperCase()+k.slice(1)+' BP remaining',value:budget.pools.remaining[k]})),
    {name:'General BP remaining',value:budget.pools.remaining.general},{name:'Available Flaw BP',value:budget.pools.remaining.flaws},
    ...(budget.overBudget ? [{name:'Over budget',value:budget.overBudget}] : [])]
  const buildGroups = ['Skills','Flaws'].map(title => ({title,openLabel:editable ? 'Edit '+title.slice(0,-1) : 'View details',entries:cards.filter(c => c.flaw === (title === 'Flaws'))}))
  return {record,rollInputs,cards,budget,pools,buildGroups,name:actor.name,portrait:sheet.art || actor.img,kind:enemy ? 'Enemy' : 'Character',
    profile:enemy ? [sheet.enemyProfile?.tier,sheet.enemyProfile?.threat].filter(Boolean).join(' · ') : sheet.creationPackage,
    editable,universals,lists,tabs:[...lists.map(l => l.name),'Effects','Build','Details'],...railView(actor,record,state)}
}
