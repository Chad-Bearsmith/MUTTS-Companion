import { characterBudget, enemyBudget } from '@mutts/core/library/build-profile'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import { skillBase, sheetFlawMagnitude, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { findLinkedTag } from '@mutts/core/library/reference'
import { actorBackup, adjusted, conditionGroups, thresholds } from './play.js'
import { readItem, reference } from './exchange.ts'

export function actorView(actor, editable) {
  const backup = actorBackup(actor)
  const record = backup.characters[0]
  const { sheet, play } = record
  const state = play.root
  const rollInputs = new Map()
  function total(id, base, skill, effects) {
    function inspect(context) { return { base, ...adjusted(base,skill,effects,context) } }
    rollInputs.set(id,inspect)
    return inspect()
  }
  const universals = ['health','stamina'].map(id => {
    const value = total(id,sheetUniversalTotal(sheet,id),{id,universal:true},state.effects)
    return { id, name: id === 'health' ? 'Health' : 'Stamina', base: value.base ?? '—', total: value.total ?? '—' }
  })
  const cards = [...actor.items].sort((a,b) => a.sort-b.sort).map(item => {
    const { entry, session } = readItem(item)
    const fn = entry.function ?? 'Flaw'
    const independent = fn === 'Independent'
    const cost = fn === 'Flaw' ? flawCost(reference,entry,backup.contentPacks) : skillCost(reference,entry,backup.contentPacks)
    const staticValue = fn === 'Flaw' || fn === 'Passive'
    let value, breakdown
    if (staticValue) {
      value = fn === 'Flaw' ? sheetFlawMagnitude(entry,cost,sheet) : skillBase(entry,cost,sheet).magnitude
      breakdown = cost.result ?? cost.message
    } else {
      const base = skillBase(entry,cost,sheet).total
      const result = total(item.id,base,independent ? {id:'health',universal:true,tags:entry.tags} : entry,independent ? session?.state.effects ?? [] : state.effects)
      value = result.total
      breakdown = ['Base ' + (base ?? '—'), ...result.modifiers.map(m => m.name + ' ' + m.amount + ' (' + m.sources.join(', ') + ')')].join(' · ')
    }
    return { id:item.id, name:entry.name, fn, value:value ?? '—', independent, rollable:!staticValue && !independent,
      description:entry.description, filter:(entry.name+' '+entry.description).toLowerCase(), breakdown,
      label:staticValue ? 'Static Magnitude' : independent ? 'Health' : 'Skill Total',
      spend:editable && (fn === 'Action' || fn === 'Reaction' || fn === 'Expertise'),
      tags:[...(entry.bane ? [entry.bane] : []), ...entry.tags].map(tag => (tag.category === 'Range' ? 'Range ' : '') + tagDisplayName(tag)),
      trackImprovement:editable && fn !== 'Flaw' && !entry.tags.some(t => findLinkedTag(reference,t)?.id.endsWith('.no-improvement')) && !state.improvement.some(m => m.skillId === entry.id && m.status === 'resolved'), portableId:entry.id,
      marked:state.improvement.some(i => i.skillId === entry.id && i.status === 'pending'),
      counters:state.trackers.filter(t => t.skillId === entry.id) }
  })
  const lists = ['Combat','Expertise','Independent','Flaws'].map(name => {
    const combat = name === 'Combat', flaws = name === 'Flaws'
    const groups = (combat ? ['Action','Reaction','Passive'] : [flaws ? 'Flaw' : name]).map(fn =>
      ({ title:combat ? fn : '', openLabel:editable ? 'Edit '+(flaws ? 'Flaw':'Skill') : 'View details', entries:cards.filter(c => c.fn === fn) })).filter(g => g.entries.length)
    return { name, groups, flaws, roll:combat || name === 'Expertise', searchable:name === 'Independent' || name === 'Expertise' }
  })
  const limit = thresholds(actor,record,state)
  const enemy = actor.type === 'enemy'
  return {record,rollInputs,cards,budget:enemy ? enemyBudget(sheet) : characterBudget(sheet),
    name:actor.name,portrait:sheet.art || actor.img,kind:enemy ? 'Enemy' : 'Character',profile:enemy ? [sheet.enemyProfile?.tier,sheet.enemyProfile?.threat].filter(Boolean).join(' · ') : sheet.creationPackage,
    editable,universals,lists,tabs:[...lists.map(l => l.name),'Effects','Build','Details'],
    resources:[{key:'damage',name:'Damage Value',value:state.damage,thresholdName:'Defeat Threshold',threshold:limit.defeat ?? '—'},
      ...(state.ap === null ? [] : [{key:'ap',name:'Action Points',value:state.ap,thresholdName:'Action Point Threshold',threshold:limit.ap ?? '—'}])],
    showWealth:!enemy || play.wealth != null,wealth:play.wealth ?? 0,defeated:state.defeated,
    effects:conditionGroups(state.effects) }
}
