import {canHoldAP} from './combat-phases.js'
import { ownerFlaw } from '@mutts/core/library/summon-flaws'
import { recoveryBlock } from '@mutts/core/domain/play'
import { locked } from './effect-actions.js'
import {independentPools} from '@mutts/core/library/skill-trackers'
import {attachmentLabel,lostRewards} from '@mutts/core/library/rewards'
import {spentSkill} from './spent-skill.js'
import {activeEntry,hasRule} from './declarations.js'
import {skillInspection} from './stunting.js'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import {alphabetical,entryTags} from './skill-tags.js'
import { actionPointTerms } from './payment.js'
import { matchesBinding } from './conditions.js'
import { rollProfile } from './chat-card.js'
import { characterBudget, enemyBudget } from '@mutts/core/library/build-profile'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import { skillBase, sheetFlawMagnitude, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { findLinkedTag } from '@mutts/core/library/reference'
import { gameplayBackup, adjusted, conditionGroups, thresholds } from './play.js'
import { readItem, reference } from './exchange.ts'
import { stat, meter } from './sheet-shell.js'

function rangeSummary(tags){
  const ranges=tags.filter(t=>t.category==='Range').map(tagDisplayName)
  const distances=ranges.filter(name=>/^[1-9]\d*$/.test(name))
  const names=ranges.filter(name=>!distances.includes(name)).map(name=>name==='0'?'Same Zone':name)
  if(distances.length)names.push(distances.join(' or ')+(distances.length===1 && distances[0]==='1'?' Zone':' Zones')+' Away')
  return names.join(' or ')
}

function skillFacts(entry,profile,state){
  const facts=[],shown=new Set()
  function add(label,value){if(value)facts.push({label,value})}
  const tags=entryTags(entry)
  const payment=actionPointTerms(profile)
  if(payment){
    const amount=payment.innate?'0 AP · Innate':payment.amount===null?'Review Cost':payment.amount+' AP'
    add('Cost',profile.fn==='Expertise'?amount+' in Combat':amount)
    if(profile.fn==='Action' && profile.deployment)add('Deployment','0 AP at End of Deployment Round')
  }
  for(const cost of profile.costs){
    if(cost.kind==='ap')continue
    if(cost.kind==='counter'){
      const tracker=state.trackers.find(t=>t.id===cost.counter)
      if(!tracker?.automatic)add(cost.freeUse?'Free Uses':cost.counterLabel,cost.manual?'Review Binding':(tracker?.count??0)+' Remaining')
      shown.add(cost.counter)
    }else if(cost.kind==='boon'){
      add('On Use',cost.label)
      if(!cost.manual){
        const groups=conditionGroups(state.effects.filter(e=>!e.environment && matchesBinding(e,cost.binding)))
        add('Available',groups.length>1?'Review Binding':(groups[0]?.current??0)+' '+cost.binding.name)
      }
    }else add('On Use',cost.label)
  }
  for(const tracker of state.trackers.filter(t=>t.skillId===entry.id && !t.automatic && !shown.has(t.id)))add(tracker.name,String(tracker.count))
  add('Range',rangeSummary(tags))
  add('Damage',tags.filter(t=>t.category==='Damage').map(tagDisplayName).join(' or '))
  return facts
}

export function buildCard(entry,id,skills) {
  const fn=entry.function ?? 'Flaw', flaw=fn==='Flaw'
  const tags=entryTags(entry).map(tag=>tagDisplayName(attachmentLabel(tag,skills)))
  return {id,name:entry.name,flaw,functionTag:fn,subtitle:flaw ? entry.bane?.label ?? fn : fn,
    tags,filter:[entry.name,entry.description,fn,...tags].join(' ').toLowerCase(),
    points:(flaw ? entry.flawPoints : entry.buildPoints) ?? '—',unit:flaw ? 'FP' : 'BP'}
}

export function entryCard(entry, id, { sheet, state, editable, lost }, independentEffects = []) {
  const fn = entry.function ?? 'Flaw'
  const flaw = fn === 'Flaw', independent = fn === 'Independent'
  const cost = flaw ? flawCost(reference,entry) : skillCost(reference,entry)
  const fixed = flaw || fn === 'Passive'
  const purchased = flaw ? sheetFlawMagnitude(entry,cost,sheet) : skillBase(entry,cost,sheet)[fixed ? 'magnitude' : 'total']
  const source=flaw && state.effects.find(e=>e.automatic && e.id==='auto:'+entry.id+'/'+entry.bane?.id)
  const base=source ? source.baseline : purchased
  const inspect = (context,extra,damageId,omitted,ignored) => {
    const declared=activeEntry(entry,omitted,extra)
    const effective=skillInspection(declared,extra,damageId)
    return {entry:declared,profile:rollProfile(effective,state,sheet.sheetType),base,...adjusted(base,
      independent?{id:'health',universal:true,tags:entry.tags}:effective,independent?independentEffects:state.effects,context,ignored)}
  }
  const result = fixed ? null : inspect()
  const spent=spentSkill(entry,state) || lost?.has(entry.id)
  const facts=flaw?[]:skillFacts(entry,result?.profile??rollProfile(entry,state,sheet.sheetType),state)
  if(source && source.current!==base)facts.push({label:'Current Magnitude',value:source.current})
  if(spent)facts.unshift({label:'Status',value:'Expended'})
  if(fn==='Passive' && cost.remainder)facts.push({label:'Remainder',value:cost.remainder+' BP'})
  const modifiers=result?.modifiers.map(m=>({label:m.name,value:(m.amount>0?'+':'')+m.amount,source:m.sources.join(', ')}))??[]
  if(source){
    const growth=state.trackers.find(t=>t.id===entry.id && t.skillId===entry.id)?.count??0
    if(growth)modifiers.push({label:'Accumulated',value:'+'+growth})
    if(source.summonBonus)modifiers.push({label:'Deployed Summons',value:'+'+source.summonBonus})
  }
  const showImprovement = !isEnemy(sheet.sheetType) && fn!=='Passive'
  const mark = state.improvement.find(m => m.skillId === entry.id)
  const boons=editable && fn==='Passive' && hasRule(entry,'unique.activated')
    ? state.effects.filter(e=>e.automatic && e.kind==='Boon' && e.id.startsWith('auto:'+entry.id+'/')):[]
  const activation=boons.length?{id:entry.id,count:boons.filter(e=>e.active).length,total:boons.length,names:boons.filter(e=>e.active).map(e=>e.name).join(" · ")}:null
  const counters=state.trackers.filter(t=>t.automatic&&t.skillId===entry.id).map(t=>({...t,
    minus:editable&&t.count>0,plus:editable&&t.count<t.resetTo,editable}))
  return {...buildCard(entry,id,sheet.skills), entry, playState:state, spent, counters, activation, checked:Boolean(mark),resolved:mark?.status === 'resolved', fn, value:(fixed ? base : result.total) ?? '—', independent, rollable:!fixed && !independent, inspect,
    cost:cost.total ?? '—',
    description:entry.description, facts, modifiers, buildNote:base==null?cost.message:null, base:purchased??'—',
    label:fixed ? 'Static Mag.' : independent ? 'Health' : 'Skill Total',
    transfer:editable&&!flaw&&!spent&&hasRule(entry,'reward-unique.transferable'),
    passive:fn==='Passive',
remainder:fn==='Passive' ? (skillBase(entry,cost,sheet).remainder ?? '—') : null,
    showImprovement, trackImprovement:showImprovement && editable && !flaw && !entry.tags.some(t => findLinkedTag(reference,t)?.id.endsWith('.no-improvement')) && mark?.status !== 'resolved',
    portableId:entry.id, marked:mark?.status === 'pending' }
}

export function skillList(name,cards,editable) {
  const combat = name === 'Combat', flaws = name === 'Flaws'
  const groups = (combat ? ['Action','Reaction','Passive'] : [flaws ? 'Flaw' : name]).map(fn => ({
    title:combat ? fn : '', openLabel:editable ? 'Edit '+(flaws ? 'Flaw' : 'Skill') : 'View Details',
    entries:cards.filter(card => card.fn === fn)
  })).filter(g => g.entries.length)
  return {name,groups,combat,flaws,roll:combat || name === 'Expertise'}
}

export function parentAPMeter(actor, record) {
  const parent = record.play.root
  const lockedAP = parent.defeated || !canHoldAP(actor)
  const card = meter('ap', actor.name + '’s Action Points', lockedAP?0:parent.ap, 'Parent AP Threshold',
    thresholds(actor,record,parent).ap, {parentAP:true, apLocked:lockedAP, atMaximum:lockedAP || parent.ap === Number.MAX_SAFE_INTEGER})
  return {...card, signature:JSON.stringify([card.name, card.value, card.threshold, card.atMaximum, card.apLocked])}
}

export function railView(doc,record,state,entry) {
  const limits = thresholds(doc,record,state,entry)
  const damageLocked = state.defeated && locked(doc, {record,state,limits})
  const block = recoveryBlock(state.damage,limits.defeat,damageLocked)
  const resources = [meter('damage','Damage Value',state.damage,'Defeat Threshold',limits.defeat,{
    defeated:state.defeated, atMinimum:damageLocked || state.damage <= 0,
    recoveryReason:block==='locked' ? 'Locked until combat ends.' : block==='threshold' ? 'Reduce Damage below threshold.' : null
  })]
  const pools=entry?independentPools(reference,entry):{own:true,parent:false}
  const lockedAP = state.defeated || !canHoldAP(doc)
  if(pools.own && state.ap!==null)resources.push(meter('ap',entry?'Autonomous AP':'Action Points',lockedAP?0:state.ap,
    'Action Point Threshold',limits.ap,{apLocked:lockedAP,atMaximum:lockedAP || state.ap===Number.MAX_SAFE_INTEGER}))
  if (pools.parent && record.play.root.ap !== null) resources.push(parentAPMeter(doc.actor,record))
  if (!entry && (doc.type !== 'enemy' || record.play.wealth != null)) resources.push(meter('wealth','Wealth',record.play.wealth ?? 0))
  const effects = conditionGroups(state.effects)
  const summary = ['Damage '+state.damage, ...resources.filter(r=>r.key==='ap').map(r=>(r.parentAP?'Parent AP ':entry?'Autonomous AP ':'AP ')+r.value),
    ...effects.map(e => e.name+' '+e.current), ...(!effects.length ? ['No effects'] : [])].join(' · ')
  return {resources,effects,summary,defeated:state.defeated}
}

export function universalRoll(sheet,state,id,context) {
  const base = sheetUniversalTotal(sheet,id)
  return {profile:rollProfile({id},state,sheet.sheetType),base,...adjusted(base,{id,universal:true},state.effects,context)}
}

// Roll previews need only the selected entry, not the budget, layout or other cards.
export function actorInspection(actor, id) {
  const {sheet,play}=gameplayBackup(actor).characters[0]
  const state=play.root
  if(id==='health'||id==='stamina')return context=>universalRoll(sheet,state,id,context)
  const item=actor.items.get(id)
  if(!item || item.type!=='skill')return
  const {entry}=readItem(item)
  if(hasRule(entry,'unique.shared-only'))return
  return entryCard(entry,id,{sheet,state}).inspect
}

export function actorView(actor, editable) {
  const backup = gameplayBackup(actor)
  const record = backup.characters[0]
  const { sheet,play } = record
  const state = play.root
  const universals = ['health','stamina'].map(id => {
    const inspect = context => universalRoll(sheet,state,id,context)
    const {base,total} = inspect()
    return stat(id,id === 'health' ? 'Health' : 'Stamina',base,total)
  })
  const lost=lostRewards(reference,sheet.skills,state)
  const cards = alphabetical(actor.items).map(item => {
    const {entry} = readItem(item)
    const card = entryCard(entry,item.id,{sheet,state,editable,lost},play.independent.find(s=>s.id===entry.id)?.state.effects)
    if(card.independent)card.canPlace=editable && item.isOwner
    if(hasRule(entry,'unique.shared-only'))card.rollable=false
    return card
  })
  const visible = cards.filter(({entry,flaw}) => flaw ? ownerFlaw(entry) : !hasRule(entry,'unique.shared-only'))
  const lists = ['Combat','Expertise','Independent','Flaws'].map(name => skillList(name,visible,editable))
  const enemy = actor.type === 'enemy'
  const budget = enemy ? enemyBudget(sheet) : characterBudget(sheet)
  return {record,cards,budget,name:actor.name,portrait:actor.getFlag?.('mutts','importedPortrait')!==undefined ? actor.img : sheet.art || actor.img,kind:enemy ? 'Enemy' : 'Character',
    profile:enemy ? [sheet.enemyProfile?.tier,sheet.enemyProfile?.threat].filter(Boolean).join(' · ') : sheet.creationPackage,
    editable,universals,lists,tabs:[...lists.map(l => l.name),'Effects','Build'],...railView(actor,record,state)}
}
