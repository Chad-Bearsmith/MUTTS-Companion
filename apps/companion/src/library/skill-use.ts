import {defeatLimit,resolveCorePlay} from '@mutts/core/library/official-play'
import {declareCompulsion} from '@mutts/core/library/compulsion'
import {tagDisplayName} from '@mutts/core/domain/bound-name'
import {finishFlaws} from './flaw-events.ts'
import {eventTags,linkKinds} from '@mutts/core/library/reactions'
import {evaluateRoll,recordRoll,type RollEntry} from './rolls.ts'
import { skillAvailability } from '@mutts/core/library/skill-availability'
import {isId} from '@mutts/core/domain/sheet-validation'
import {removalReceipt} from './removal.ts'
import type { CharacterSheet,IndependentSkill, Skill } from '@mutts/core/domain/sheet'
import { applyDefeatThreshold, editEntity, entityPlay } from '@mutts/core/domain/play'
import type { CombatDeclaration, Effect, EntityPlay, PaidSkillUse, PlayState } from '@mutts/core/domain/play'
import { sourceCondition,specifiedTarget,specifiesTarget } from '@mutts/core/library/automatic-play'
import { conditionPin, coreConditions, coreReference } from '@mutts/core/library/official-rules'
import {tagVariableValue} from '@mutts/core/library/reference'
import {referencedTags,selfOnly} from '@mutts/core/library/skill-totals'
import { boonPaymentText, linked, paymentPools, skillCostPlan, spendPlan } from '@mutts/core/library/skill-payment'
export { paymentPools, skillCostPlan } from '@mutts/core/library/skill-payment'

export function replaceUse(state: EntityPlay, use: PaidSkillUse) {
  state = finishFlaws(state,use,use.expertise && use.result ? (use.result.title==='Success'?'Success':'Failure') : use.result?.title==='Failed'?'Failure':undefined)
  const prior = state.skillUses ?? []
  const same = (other: PaidSkillUse) => other.id === use.id && other.useId === use.useId
  const updated = prior.some(same) ? prior.map(row => same(row) ? use : row) : [use, ...prior]
  // A delayed use can finish out of declaration order. Keep all live events through the response window.
  const latest = updated.find(row => row.id === use.id && row.result)
  const eventRound = use.eventRound ?? use.round
  return { ...state, skillUses: updated.filter(row =>
    row.id !== use.id || !row.result || row === latest || row.combat?.scheduled?.length ||
    (row.useId && eventRound && (row.eventRound ?? row.round) === eventRound) ||
    (row.triggerId && row.round === use.round)
  ) }
}

// A table declaration has no recipient sheet to change. Record the final ruling once.
export function resolveTable(state:EntityPlay,useId:string,ruling:'Success'|'Failure'|'Mixed'){
  const use=state.skillUses?.find(u=>u.useId===useId)
  if(!use?.table || use.round || use.result || use.eventRound!==undefined ||
    (use.declared && (use.declared.length || !use.removal)) || use.triggerId || use.range==='self' ||
    use.removal?.pending?.length || use.removal?.history.length || use.removalOutcomes?.length ||
    use.combat?.history.length || use.combat?.scheduled?.length || use.combat?.resolved?.length || use.combat?.delay || use.removal?.delay ||
    use.combat?.remaining.length || use.removal?.targets.length ||
    !['Success','Failure',...(use.table==='multiple'?['Mixed']:[])].includes(ruling))
    throw new Error('Review the pending table roll.')
  const next:PaidSkillUse={...use,options:[],result:{title:'Resolved at the Table',detail:ruling}}
  delete next.table
  delete next.declared
  delete next.removal
  return replaceUse(finishFlaws(state,next,ruling),next)
}

export function currentCooldown(state: EntityPlay, id: string) {
  return state.skillUses?.find(use => use.id === id)?.cooldownRound
}

export function pendingUse(state: EntityPlay, id: string, useId?: string) {
  // A legacy command with no use id must never resolve a newer payment.
  return state.skillUses?.find(use => use.id === id && !use.result && use.useId === useId)
}

export function skillEffectOptions(skill: Skill,delays?:NonNullable<CombatDeclaration["delays"]>, cumulative?:string[], modifiers?:CombatDeclaration["modifiers"]): Effect[] {
  const options: Effect[] = []
  for (const { tag: outer } of linked(skill)) {
    // Keep the outer ID across payment, resolution and application. Both
    // [Delayed N X] and [Cumulative X] describe the same underlying output.
    const chain = referencedTags([outer])
    const tag = chain[chain.length - 1]
    const id = tag.reference?.definitionId
    // Older TXT imports can retain an exact catalog name as an uncategorized manual Tag.
    const matches = tag.category === null && !tag.reference
      ? coreConditions.conditions.filter(condition => condition.label.toLowerCase() === tag.label.trim().toLowerCase()) : []
    const exact = matches.length === 1 ? matches[0] : undefined
    const kind = exact?.kind ?? tag.category
    if (kind !== 'Boon' && kind !== 'Bane') continue
    const wrappers = chain.slice(0, -1)
    // Freeze each modifier on its own effect. A different result on the
    // same target cannot establish If Success or If Failure for this Tag.
    const names = wrappers.map(tagDisplayName)
    // Compel's chosen text belongs to the condition, not the triggering Tag.
    if (id === 'bane.compel') names.push(tagDisplayName(tag))
    if (names.length) modifiers?.push({id:outer.id,names})
    const delayed = wrappers.find(t => t.reference?.definitionId.endsWith('.delayed-n-x'))
    if (id?.endsWith('.delayed-n-x')) continue
    if (delayed) {
      const turns = Number(tagVariableValue(delayed, 'N'))
      if (!delays || !Number.isSafeInteger(turns) || turns < 1) continue
      delays.push({id:outer.id, turns})
    }
    if (chain.some(t => t.reference?.definitionId.endsWith('.cumulative-x'))) cumulative?.push(outer.id)
    const { name, definition, variable } = exact ? { name: exact.label, definition: exact, variable: undefined }
      : sourceCondition(tag, kind, coreReference, coreConditions)
    const target=variable&&id&&specifiesTarget(id)?specifiedTarget(coreReference,tag,id,variable):undefined
    options.push({...(target&&{target}), id: outer.id, name, kind, source: skill.name, current: 0, baseline: null, active: true, static: false,
      ...(variable && { variable }), ...(definition && { catalog: { ...conditionPin, definitionId: definition.id },
        ...(definition.automation && { automation: definition.automation }) }) })
  }
  return options
}

export function skillRange(skill: Skill) {
  const tags = linked(skill)
  const ranges = tags.filter(({ tag }) => tag.category === 'Range')
  const self = selfOnly(skill)
  const others = tags.some(({ id }) => id === 'restriction.others') || (ranges.length > 0 && ranges.every(({ id }) => id?.startsWith('range.distance-')))
  return self ? 'self' : others ? 'others' : 'any'
}

// Criticals · Overextended Effort is a loss after payment. Draining or
// spending a Health Boon can cause Defeat, clearing even unspent AP.
export function effortAfterCosts(plan:ReturnType<typeof skillCostPlan>,sheet:CharacterSheet|undefined,
  play:PlayState,owner?:IndependentSkill,paid?:PlayState){
  if(!sheet || !plan.available || (!plan.damage && !plan.boons.length))return {...plan,defeatLoss:0}
  const spent=paid??spendPlan(play,owner,plan)
  const projected=resolveCorePlay(spent,sheet)
  function balance(child?:IndependentSkill){
    const state=entityPlay(projected,child?.id)
    return applyDefeatThreshold(state,defeatLimit(sheet!,state,child))
  }
  const actor=balance(owner)
  const defeatLoss=actor.defeated ? entityPlay(spent,owner?.id).ap??0 : 0
  const lossPools=plan.lossPools.filter(id=>{
    const state=owner && id==='parent'?balance():actor
    return !state.defeated && (state.ap??0)>0
  })
  return {...plan,lossPools,canLose:lossPools.length>0,defeatLoss}
}

export function paySkill(play: PlayState, skill: Skill, owner: IndependentSkill | undefined, payment: string, pool: string, combat?:CombatDeclaration, removal?:PaidSkillUse['removal'], useId?:string, round?:number, rollMode='Ordinary',roll?:{sheet:CharacterSheet;entry:RollEntry;base:number|null;ignored:string[]},declared?:string[],reactionTrigger?:PaidSkillUse['reactionTrigger'], triggerId?: string,interpose=false, compulsion?:string,reactionRole?:PaidSkillUse['reactionRole'], outsideCombat=skill.function==='Expertise' && !round) {
  const state = entityPlay(play, owner?.id)
  // Both immediate and delayed table tasks pay non-AP costs at use.
  const outside=skill.function==='Expertise' && !round
  const plan = skillCostPlan(skill, play, owner, payment, pool, false, roll && (() => defeatLimit(roll.sheet, state, owner)), outsideCombat)
  if (plan.restriction) throw new Error(plan.restriction)
  const prior = state.skillUses?.find(use => use.id === skill.id)
  const status = skillAvailability(skill,state,round,currentCooldown(state, skill.id))
  if (useId !== undefined && (!isId(useId) || state.skillUses?.some(u => (u.useId ?? u.id) === useId)))
    throw new Error('This Skill use is already recorded.')
  if (status.locked) throw new Error('This Skill is on Cooldown until Round ' + status.ready + '.')
  if (!plan.available || (!useId && state.skillUses?.some(u => u.id === skill.id && !u.result))) throw new Error('This use cannot be paid. Review the current resources.')
  const delays:NonNullable<CombatDeclaration['delays']>=[]
  const cumulative:string[]=[]
  const modifiers:NonNullable<CombatDeclaration['modifiers']>=[]
  const effects = skillEffectOptions(skill,combat?delays:undefined,cumulative,modifiers)
  const options = combat?.delay?.deferred || removal?.delay?.deferred ? effects : declareCompulsion(effects,compulsion)
  if(combat){
    combat={...combat,...(modifiers.length&&{modifiers}),...(delays.length&&{delays}),...(cumulative.length&&{cumulative})}
  }
  const cooldownRound = status.cooldown && round ? round : prior?.cooldownRound
  if(!['Ordinary','Advantage','Disadvantage'].includes(rollMode)) throw new Error('Choose a valid Roll Mode.')
  const paymentReceipt=[plan.points+' AP paid',...plan.counters.map(c=>c.label+' '+c.count+' → '+(c.count-1)),
    ...plan.boons.map(boonPaymentText),plan.damage?'Damage +'+plan.damage:''].filter(Boolean).join(' · ')
  const dueWhen=removal?.delay?.when??combat?.delay?.when
  const turns = round && dueWhen?.match(/^start of your turn after (\d+) turn/i)
  // Keep claims on the newest receipt even after another use resolves.
  const reactedTo = new Set(state.skillUses?.flatMap(u =>
    u.id === skill.id && u.round === round ? u.reactedTo ?? [] : []))
  if (triggerId) {
    if (!reactionTrigger || reactedTo.has(triggerId)) throw new Error('Review the trigger event.')
    reactedTo.add(triggerId)
  }
  const keys=eventTags(skill,combat?.damage)
  if(interpose){
    if(!triggerId||!keys.includes('x:interpose')||!keys.some(k=>k==='defend'||k==='oppose'))throw new Error('Review Interpose.')
    keys.push('interposing')
  }
  let use: PaidSkillUse = { id: skill.id,
    ...(triggerId && {triggerId}),
    ...(reactionRole && {reactionRole}),
    ...(reactedTo.size && {reactedTo:[...reactedTo]}),
    ...((round && useId || outside && combat?.delay || combat && linkKinds(keys).length || removal?.delay?.deferred || combat?.delay?.deferred) && {eventTags:keys}),
    ...(round && declared?.length && {declared:[...declared]}),
    ...(reactionTrigger && (combat?.delay?.deferred||removal?.delay?.deferred) && {reactionTrigger:{
      source:reactionTrigger.source,recipients:reactionTrigger.recipients,
      ...(reactionTrigger.targetlessFailure&&{targetlessFailure:true}),
      ...(reactionTrigger.outcomes&&{outcomes:reactionTrigger.outcomes}),
    }}),
    ...((combat?.delay?.deferred||removal?.delay?.deferred)&&{deferredTags:skill.tags.filter(t=>['Range','Restriction','Unique','Effect'].includes(t.category??'')).map(t=>{const tag={...t};Reflect.deleteProperty(tag,'stuntPrice');return tag})}),...(dueWhen&&{dueWhen}), ...(turns && {turnsLeft:Number(turns[1])}), rollMode, paymentReceipt, ...(useId && {useId,sequence:(prior?.sequence ?? (prior ? 1 : 0))+1}),
    ...(round && {round}), ...(cooldownRound && {cooldownRound}), range: skillRange(skill), options,...(removal&&{removal}),
    ...((payment === 'deployment' || prior?.deploymentSpent) && { deploymentSpent: true }),
    ...(combat && {combat}),
    ...(!removal && !combat?.delay && !combat?.remaining.length && (combat || !options.length) && { result: { title: 'Cost Paid', detail: 'Resolve this Skill at the table.' } }) }
  if(!round && roll && useId && declared?.length===0 && (combat || removal) &&
    !combat?.remaining.length && !removal?.targets.length && use.range!=='self'){
    const outputs=options.length+Number(!!removal)+Number(!!combat?.damage)+Number(!!combat?.movement)+
      Number(!!combat?.recovery)+Number(keys.some(k=>['support','oppose','defend'].includes(k)))
    if(outputs){
      delete use.result
      const multiple=linked(skill).some(({id,tag})=>id==='restriction.automatic'||id==='unique.multitarget-n'||id==='unique.explosive-n'||
        id==='unique.multiremoval'||(id==='unique.n-targets' && Number(tagVariableValue(tag,'N'))>1))
      use.table=outputs>1 || multiple?'multiple':'single'
    }
  }
  if(!use.table && removal?.pending?.length===0 && !removal.delay)use=removalReceipt(use,'',true,removal.targets.length?'No conditions selected':'Handled at Table')
  let spent=spendPlan(play,owner,plan)
  if(roll){
    const r=evaluateRoll(roll.entry,roll.base,state,skill,roll.ignored,effortAfterCosts(plan,roll.sheet,play,owner,spent))
    const {raw,die,degrees,choice}=r
    if((r.crit&&!choice)||(payment==='critical')!==(choice==='No Effort'&&payment!=='deployment'))throw new Error('Review the Critical outcome and payment.')
    if(r.lossPool){
      const source=r.lossPool==='own'?owner?.id:undefined
      const balance=entityPlay(spent,source).ap??0
      if(outsideCombat || balance<1)throw new Error('Review the Critical outcome and payment.')
      spent=editEntity(spent,source,s=>({...s,ap:balance-1}))
      use.paymentReceipt+=' · Overextended Effort −1 AP'+(owner ? ' · '+(source?owner.name:'Owner') : '')
    }
    const nextMode=choice==='Flair'?'Advantage':choice==='Fail Miserably'?'Disadvantage':undefined
    // No pending use, trigger or delayed outcome Flaw for an immediate table task.
    if(outside && !combat?.delay)return recordRoll(spent,roll.sheet,r,skill,owner,nextMode).play
    if(skill.function==='Expertise' && useId){
      if(declared?.length || removal || combat?.remaining.length)throw new Error('Expertise Skills cannot target.')
      use.expertise=true
      delete use.result
    }
    const saved=recordRoll(spent,roll.sheet,r,skill,owner,nextMode,use.result?undefined:useId)
    spent=saved.play
    const ids=linked(skill).map(t=>t.id)
    use={...use,rollMode:r.mode,roll:{raw,die,degrees,choice,receipt:saved.receipt,
      ...(ids.includes('restriction.weak')&&{weak:true}),...(ids.includes('restriction.minimal')&&{minimal:true})}}
  }
  return editEntity(spent, owner?.id, state => replaceUse(state, use))
}

// Only ask about meaningful choices. Derive the payment again when a stunt,
// Critical, or live AP change affects available funding.
export function paymentOptions(skill:Skill,play:PlayState,owner:IndependentSkill|undefined,method:string,preferred:string,tracked:boolean,inCombat=tracked || skill.function!=='Expertise',sheet?:CharacterSheet) {
  const pools=paymentPools(owner)
  if(!inCombat){
    const payment='ap'
    const pool=pools.includes(preferred)?preferred:pools[0]??''
    return {methods:[payment],payment,pool,plan:{...skillCostPlan(skill,play,owner,payment,pool,false,undefined,true),defeatLoss:0},pools:[]}
  }
  const plans=(kind:string)=>{
    const direct=pools.map(pool=>({pool,plan:skillCostPlan(skill,play,owner,kind,pool)}))
    const range=direct[0]?.plan.split
    if(range){
      const n=Number(preferred.split('/')[1])
      const pool='split/'+(Number.isSafeInteger(n)&&n>=range.min&&n<=range.max?n:range.min)
      direct.push({pool,plan:skillCostPlan(skill,play,owner,kind,pool)})
    }
    return direct.filter(p=>p.plan.available)
  }
  const ordinary=plans('ap')
  const base=ordinary[0]?.plan??skillCostPlan(skill,play,owner,'ap',preferred)
  const methods=[
    ...(ordinary.length?['ap']:[]),
    ...(base.free&&plans('free').length?['free']:[]),
    ...(!tracked&&base.deployment&&plans('deployment').length?['deployment']:[]),
  ]
  const fixed=method==='critical'||tracked&&method==='deployment'
  const payment=fixed||methods.includes(method)?method:methods[0]??'ap'
  const available=payment==='ap'?ordinary:plans(payment)
  const choice=available.find(p=>p.pool===preferred)??available[0]
  return {methods,payment,pool:choice?.pool??preferred,
    plan:effortAfterCosts(choice?.plan??skillCostPlan(skill,play,owner,payment,preferred),sheet,play,owner),
    pools:payment==='ap'&&base.points>0?available.map(p=>p.pool):[]}
}
