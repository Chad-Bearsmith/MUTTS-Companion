import {declareCompulsion} from '@mutts/core/library/compulsion'
import {projected} from './environment.ts'
import {conditionKey} from './condition-groups.ts'
import {incomingFlaws} from './flaw-events.ts'
import { orderedTags } from '@mutts/core/domain/tag-display'
import {linkLabel,reactionFinal,effectKeys} from '@mutts/core/library/reactions'
import {removalRule} from './removal.ts'
import {hasParticipantEffects,removalSettings,type Timing} from './removal-declaration.ts'
import {availableTarget} from './combat-targets.ts'
import { findLinkedTag, tagVariableValue } from '@mutts/core/library/reference'
import { availableSkills } from '@mutts/core/library/shared-skills'
import { bareName, effectDisplayName, tagDisplayName } from '@mutts/core/domain/bound-name'
import {
  applyIncomingModifiers,
  cumulativeSource,
  conditionId,
  groupMagnitude,
  isEffectActive,
} from '@mutts/core/library/skill-totals'
import { defeatLimit } from '@mutts/core/library/official-play'
import { frozenBoon } from '@mutts/core/library/passive-conditions'
import { conditionCatalogKey, coreReference, resolveCorePlay } from './core.ts'
import { replaceUse, skillEffectOptions } from './skill-use.ts'
import { emptyPlay, editEntity, entityPlay } from '@mutts/core/domain/play'
import type { ApplicationEvent, CombatDeclaration, Effect, EntityPlay, PaidSkillUse, PlayState } from '@mutts/core/domain/play'
import type { Character } from '@mutts/core/domain/character'
import type { IndependentSkill, Skill } from '@mutts/core/domain/sheet'
import { conditionTargetKind, resolveSkillTarget, skillTargets } from '@mutts/core/library/automatic-play'
import { conditionTargets } from './condition-targets.ts'
import { checkedDraft, effective, receipt } from './stunting.ts'
import type { StuntDraft } from './stunting.ts'

import {move,preview,position} from '../shared/movement.ts'
import {combatZones} from '@mutts/core/library/combat-zones'
type Output = Effect | { kind: 'Recover'; name:string; id:string; resuscitate:boolean; locked:boolean } | { kind: 'Damage'; name: string; id: string }
export function manualDelayNote(turns:number){
  return 'Apply manually after '+turns+(turns===1?' turn':' turns')
}

export const outputName = (e: Output) => (e.kind === 'Damage' || e.kind === 'Recover' ? e.name : effectDisplayName(e))
export interface Recipient {
  key: string
  name: string
  sheet: Character
  owner?: IndependentSkill
}
export interface ResolutionInput {
  legacyResult?:'Success'|'Failure'
  linked?:{support:number;opposing:number}
  opposing?:number;support?:number; destination?:number; from?:number
  target: string
  fdos: number
  bindings: Record<string, string>
  mode: 'apply' | 'table' | 'miss'
}
type Modifier = { label: string; value: number }

const norm = (s = '') => bareName(s).toLowerCase()
// SRD · Damage Tags. Keep the full build for pricing and choice display.
export function declaredSkill(skill: Skill, damageId?: string): Skill {
  return { ...skill, tags: skill.tags.filter(t => t.category !== 'Damage' || t.id === damageId) }
}
export function damageTags(skill: Skill) {
  if (!skill.tags.some((t) => t.reference?.definitionId === 'effect.attack' || norm(t.label) === 'attack'))
    return []
  return orderedTags(skill.tags.filter((t) => t.category === 'Damage'), ['Damage'])
}
function adjustment(source: Effect, effect: Output, self: boolean, declared?:string[]) {
  const id = conditionId(source, conditionCatalogKey)
  const kind = effect.kind
  if (id === 'condition.boon.hidden' && !self) return -1
  if (kind === 'Recover') {
    if (id === 'condition.boon.amplify-recover') return 1
    if (id === 'condition.bane.reduce-recover') return -1
    return 0
  }
  if (
    (id === 'condition.bane.amplify-bane' && kind === 'Bane') ||
    (id === 'condition.boon.amplify-boon' && kind === 'Boon')
  )
    return 1
  if (
    (id === 'condition.boon.reduce-bane' && kind === 'Bane') ||
    (id === 'condition.bane.reduce-boon' && kind === 'Boon')
  )
    return -1
  if (
    !source.variable ||
    ![outputName(effect), effect.name, ...declared??[]].some((n) =>
      [norm(n), norm(n) + ' ' + kind.toLowerCase()].includes(norm(source.variable)),
    )
  )
    return 0
  if (id === (kind === 'Boon' ? 'condition.boon.amplify-x' : 'condition.bane.amplify-x')) return 1
  if (id === (kind === 'Boon' ? 'condition.bane.reduce-x' : 'condition.boon.reduce-x')) return -1
  return 0
}
function lines(active: Effect[], direction: (source: Effect) => number) {
  const groups = new Map<string, { sign: number; items: Effect[] }>()
  for (const source of active.filter(isEffectActive)) {
    const sign = direction(source)
    if (!sign) continue
    const key = [source.catalog?.definitionId, norm(source.variable), sign].join('/')
    if (!groups.has(key)) groups.set(key, { sign, items: [] })
    groups.get(key)!.items.push(source)
  }
  return [...groups.values()].map(({ sign, items }) => ({
    label: effectDisplayName(items[0]),
    value: sign * groupMagnitude(items),
  }))
}
export function damageLimit(target: Recipient, state: EntityPlay) {
  const { sheet: actor, owner } = target,
    sheet = actor.sheet!
  return defeatLimit(sheet, state, owner)
}
function calculate(locked: boolean, effect: Output, input: number, state: EntityPlay, self: boolean, roll?:PaidSkillUse['roll'], declared?:string[]) {
  const modifiers = lines(state.effects, (s) => {
    const sign = adjustment(s, effect, self,declared)
    return sign < 0 && locked ? 0 : sign
  })
  const adjusted = modifiers.reduce((v, m) => v + m.value, input)
  const bounded=roll?.choice?roll.degrees>=0?Math.max(0,adjusted):Math.min(0,adjusted):adjusted
  const fdos=roll?.minimal?Math.min(1,bounded):bounded
  const failed = fdos < 0 || (!!roll?.choice && roll.degrees < 0)
  let value = failed ? 0 : effect.kind === 'Damage' || effect.kind === 'Recover' ? fdos : Math.ceil(fdos / 5)
  const magnitudeLines: Modifier[] = []
  if (effect.kind === 'Recover') value = effect.locked ? 0 : Math.min(state.damage, value)
  if (!failed && effect.kind !== 'Damage' && effect.kind !== 'Recover') {
    if (effect.catalog?.definitionId === 'condition.bane.fatigue') {
      magnitudeLines.push(
        ...lines(state.effects, (s) => {
          const id = conditionId(s, conditionCatalogKey)
          return id === 'condition.bane.amplify-fatigue' ? 1 : id === 'condition.boon.reduce-fatigue' ? -1 : 0
        }),
      )
      value = Math.max(0, value + magnitudeLines.reduce((n, m) => n + m.value, 0))
    }
    const final = applyIncomingModifiers({ ...effect, current: value }, state.effects).current
    if (final !== value) magnitudeLines.push({ label: 'Incoming Magnitude', value: final - value })
    value = final
  }
  return { effect, modifiers, fdos, value, failed, magnitudeLines }
}
function applyOutcomes(state: EntityPlay, rows: Pick<ReturnType<typeof calculate>,'effect'|'failed'|'value'>[], limit: number | null, cumulative:readonly string[]=[]) {
  let {damage, defeated} = state
  const effects = [...state.effects]
  for (const { effect, value, failed } of rows) {
    if (effect.kind === 'Recover') {
      damage = Math.max(0, damage - value)
      if (!failed && !effect.locked && effect.resuscitate && limit !== null && damage < limit) defeated = false
      continue
    }
    if (value <= 0) continue
    if (effect.kind === 'Damage') {
      damage = Math.min(limit ?? Number.MAX_SAFE_INTEGER, damage + value)
      continue
    }
    if (frozenBoon(effect, state.effects)) continue
    const key=conditionKey(effect)
    const adding=cumulative.includes(effect.id)
    // Compel tracks actions before and after each ordinary application,
    // even when both applications came from the same named Skill.
    const duplicate=!adding && effect.catalog?.definitionId==='condition.bane.compel-x' ? -1 : effects.findIndex(e=>!e.static && !projected(e) && e.source===effect.source &&
      conditionKey(e)===key && (!adding || isEffectActive(e)))
    const amount=adding ? cumulativeSource(effects.filter(e=>isEffectActive(e)&&conditionKey(e)===key),value,duplicate>=0) : value
    if (duplicate < 0)
      effects.push({
        ...effect,
        id: crypto.randomUUID(),
        current: amount,
        ...(effect.automation?.basis === 'starting' && { startingMagnitude: amount }),
      })
    else {
      const prior = effects[duplicate],
        current = adding || amount > prior.current ? amount : prior.current + 1
      effects[duplicate] = {
        ...prior,
        current,
        ...(effect.automation?.basis === 'starting' && { startingMagnitude: current }),
      }
    }
  }
  return { ...state, effects, damage, defeated }
}

function bindEffect(row: ReturnType<typeof calculate>, recipient: Recipient, fields: Record<string, string>) {
  const effect = row.effect
  if (effect.kind === 'Damage' || effect.kind === 'Recover'||effect.target) return { row }
  const auto = effect.automation
  const kind =
    conditionTargetKind(effect.catalog?.definitionId) ||
    (auto && !auto.incoming && auto.target !== 'all' ? auto.target : '')
  const value = fields[effect.id] ?? ''
  const choices = kind
    ? conditionTargets(
        skillTargets(availableSkills(recipient.sheet.sheet!.skills, recipient.owner), recipient.owner),
        auto,
        conditionTargetKind(effect.catalog?.definitionId),
      )
    : []
  const definition = effect.catalog?.definitionId?.replace(/^condition\./, '')
  const bound = effect.variable && resolveSkillTarget(effect.variable, choices, definition)
  const selected = choices.find((c) => c.id === (bound || value))
  const newVariable = !kind && effect.name.includes(' X') && !effect.variable
  const needed = row.value > 0 && ((kind && !selected) || (newVariable && !value.trim()))
  return {
    row: {
      ...row,
      effect: {
        ...effect,
        ...(selected && { target: selected.id, variable: selected.label }),
        ...(newVariable && { variable: value.trim() }),
      },
    },
    choices,
    field: row.value > 0 && (kind && !bound ? 'Affected Skill or Tag' : newVariable ? 'Variable X' : ''),
    needed,
  }
}

// All effects read the same pre-application state (Skill Rules, Order of Operations).
// Use identical Trigger Tag keys for live resolution and former Initiative slots.
export function outputKeys(combat: CombatDeclaration, effect: Output, tags?: string[]) {
  const names = combat.modifiers?.find(m => m.id === effect.id)?.names ?? []
  const name = outputName(effect)
  // Older paid rolls did not pin the unbound Tag on the effect itself.
  const compel = effect.kind === 'Bane' && effect.catalog?.definitionId === 'condition.bane.compel-x' &&
    (names.includes('Compel') || (tags?.includes('x:compel') && !tags.includes('x:' + norm(name))))
  return effectKeys(effect.kind, compel ? 'Compel' : name, names.filter(n => n !== 'Compel'))
}

// A missing recipient fails each declared output without applying anything.
// Keep the keys that normal resolution would have used for If Failure.
export function absentEffects(use: PaidSkillUse) {
  const { combat, eventTags } = use
  if (!combat) return []
  const keys = use.options.map(effect => outputKeys(combat, effect, eventTags))
  if (combat.damage) keys.push(effectKeys('damage', combat.damage))
  if (combat.recovery) keys.push(['recover'])
  if (combat.movement) keys.push(['move'])
  for(const key of eventTags??[])if(['defend','oppose','support'].includes(key))keys.push([key])
  return keys.map(keys => ({keys, failed: true}))
}

export function previewUse(use: PaidSkillUse, recipient: Recipient, self: string, input: ResolutionInput) {
  const combat = use.combat!
  const play = resolveCorePlay(recipient.sheet.play ?? emptyPlay(), recipient.sheet.sheet!)
  const state = entityPlay(play, recipient.owner?.id)
  const outputs: Output[] = [
    ...(combat.damage ? [{ kind: 'Damage' as const, id: 'damage', name: combat.damage }] : []),
    ...(combat.recovery ? [{ kind: 'Recover' as const, id: 'recover', name: 'Recover',
      locked: !!state.recoveryLocked||!recipient.owner && !!play.enemyDamageLocked, resuscitate: combat.recovery === 'resuscitate' }] : []),
    ...use.options,
  ]
  const results = outputs.map((effect) => {
    const result = bindEffect(
      calculate(combat.unreducable, effect, input.fdos, state, self === recipient.key,use.roll,combat.modifiers?.find(m=>m.id===effect.id)?.names),
      recipient,
      input.bindings,
    )
    const row = result.row
    // Delayed Boons check Inactivate at application, not when scheduled.
    if (row.effect.kind === 'Boon' && row.value > 0 && !combat.delays?.some(d=>d.id===effect.id) &&
        frozenBoon(row.effect,state.effects)) {
      row.magnitudeLines.push({label:'Inactivated',value:-row.value})
      row.value=0
    }
    return result
  })
  // Move has its own FDoS modifiers, independent of the other outputs.
  const from=position(recipient.sheet,recipient.owner?.id)
  const final=combat.movement?calculate(combat.unreducable,{kind:'Damage',id:'move',name:'Move'},input.fdos,state,self===recipient.key,use.roll):undefined
  const allowance=final&&!final.failed?Math.max(0,final.fdos):0
  const destinations=from&&allowance?combatZones.flatMap(to=>{
    if(to===from)return []
    try{return [{to,...preview(recipient.sheet,recipient.owner?.id,to,allowance)}]}catch{return []}
  }):[]
  const hidden=self===recipient.key || combat.unreducable ? 0 :
    lines(state.effects,e=>conditionId(e,conditionCatalogKey)==='condition.boon.hidden'?-1:0).reduce((v,l)=>v+l.value,0)
  const link=reactionFinal(input.fdos+hidden,use.roll)
  return { from,allowance,final,destinations,state,link, cap: damageLimit(recipient, state), results }
}

// Old receipts may have a paid roll and a recipient but no saved output.
// Never reconstruct a missing effect from the current (editable) Skill.
export function missingOutput(use: PaidSkillUse) {
  const c=use.combat
  return !!(use.roll && !use.result && !use.table && !use.removal && c?.remaining.length &&
    !c.delay && !c.delays?.length && !c.scheduled?.length && !c.damage && !c.recovery &&
    !c.movement && !use.options.length && !linkLabel(use.eventTags))
}

export function resolveUse(
  use: PaidSkillUse,
  recipient: Recipient | undefined,
  self: string,
  input: ResolutionInput,
  round=use.round,surprise=false,
) {
  const combat = use.combat
  if (use.result || combat?.delay || !combat?.remaining.includes(input.target)) throw new Error('This target is no longer pending.')
  const { mode,legacyResult } = input
  if(legacyResult!==undefined && (mode!=='apply' || !missingOutput(use) || !['Success','Failure'].includes(legacyResult)))
    throw new Error('Review the saved Skill output.')
  // Keep the primary final value for single-output consumers. Freeze the
  // individual results in the receipt before any recipient state changes.
  const scheduled=[...combat.scheduled??[]]
  let destination:number|undefined
  let primaryFinal = 0
  let outcome = {}

  let summary = mode === 'miss' ? 'No Effect' : 'Resolved at the Table'
  let apply: ((p: PlayState) => PlayState) | undefined
  if (mode === 'apply') {
    if (!recipient || !Number.isSafeInteger(input.fdos)) throw new Error('Choose a target and enter whole FDoS.')
    if(!availableTarget(recipient.sheet,recipient.owner?.id))throw new Error('This target left the encounter.')
    const { results, state, cap,from,allowance,final,destinations,link } = previewUse(use, recipient, self, input)
    if (results.some((r) => r.needed || !Number.isSafeInteger(r.row.fdos) || !Number.isSafeInteger(r.row.value)))
      throw new Error('Check the FDoS and effect selections.')
    const rows = results.map((r) => r.row)
    primaryFinal=rows[0]?.fdos??final?.fdos??link
    const effects=rows.map(row=>({keys:outputKeys(combat,row.effect,use.eventTags),failed:row.failed}))
    if(final)effects.push({keys:['move'],failed:final.failed})
    for(const key of use.eventTags??[])if(['defend','oppose','support'].includes(key))
      effects.push({keys:[key],failed:link<0||!!use.roll?.choice&&use.roll.degrees<0})
    outcome={effects,success:effects.some(e=>!e.failed),failure:effects.some(e=>e.failed),...(linkLabel(use.eventTags)&&{link})}
    // Delayed N X resolves now. Without a turn clock the receipt preserves the later application.
    const manualDelay=(id:string)=>{
      const delay=!round && combat.delays?.find(d=>d.id===id)
      return delay?' · '+manualDelayNote(delay.turns):''
    }
    summary = rows
      .map(
        (r) =>
          outputName(r.effect) +
          ' · ' +
          (r.failed ? 'Failed' : r.value + (r.effect.kind === 'Damage' ? ' Damage' : r.effect.kind === 'Recover' ? ' Damage restored' : ' Magnitude')) + ' (' + r.fdos + ' FDoS)' +
          (!r.failed && r.value>0 ? manualDelay(r.effect.id) : ''),
      )
      .join(', ')
    if(missingOutput(use)){
      if(!legacyResult)throw new Error('Record the original result.')
      const failed=legacyResult==='Failure'
      summary='Manual result · '+legacyResult+' · '+link+' FDoS'
      outcome={effects:[{keys:[],failed}],success:!failed,failure:failed}
    } else if (linkLabel(use.eventTags)) {
      const label = linkLabel(use.eventTags)
      summary = [label+' · '+link+' FDoS', summary].filter(Boolean).join(', ')
    }
    const immediate=rows.filter(({effect,value})=>{
      const delay=combat.delays?.find(d=>d.id===effect.id)
      if(!delay||effect.kind==='Damage'||effect.kind==='Recover')return true
      if(round && value>0)scheduled.push({id:crypto.randomUUID(),target:recipient.key,name:recipient.name,turnsLeft:delay.turns,round:Math.max(round,surprise?1:2)+delay.turns,effect:{...effect,current:value}})
      return false
    })
    if(immediate.some(r=>r.effect.kind==='Damage'||r.effect.kind==='Recover')){
      const after=applyOutcomes(state,immediate.filter(r=>r.effect.kind==='Damage'||r.effect.kind==='Recover'),cap)
      summary+=' · Damage Value '+state.damage+' → '+after.damage
    }
    const to=input.destination
    const moving=destinations.find(d=>d.to===to)
    if(to!==undefined&&(!moving||from!==input.from))throw new Error('Review the movement destination.')
    if(final)summary=[summary,final.failed?'Move failed ('+final.fdos+' FDoS)':moving?'Zone '+from+' → '+moving.end+' · Immobile −'+moving.prevented:'No movement'].filter(Boolean).join(', ')
    destination=moving?.end
    // Check the incoming Flaw at resolution, even when Magnitude is due later.
    const incoming=rows.filter(r=>!r.failed && r.effect.kind!=='Recover')
    if(immediate.length||moving||incoming.length)apply = (p) => {
      const moved=moving?move({...recipient.sheet,play:p},recipient.owner?.id,moving.to,allowance):p
      return editEntity(moved, recipient.owner?.id, (state) => {
        for (const {effect} of incoming) {
          if (effect.kind!=='Recover') state=incomingFlaws(recipient.sheet.sheet!,state,recipient.owner?.id,effect)
        }
        const next=applyOutcomes(state, immediate, cap,combat.cumulative)
        return immediate.reduce((s,row)=>application(s,row.effect,row.value,recipient,(round??0)>1),next)
      })
    }
  } else if (mode !== 'miss' && mode !== 'table') throw new Error('Choose a resolution.')
  const {opposing=0,support=0}=input
  if(![opposing,support].every(n=>Number.isSafeInteger(n)&&n>=0))throw new Error('Invalid recipient adjustments.')
  const resolved=[...(combat.resolved??[]),{id:input.target,name:recipient?.name??'At the Table',summary,opposing,support,fdos:primaryFinal,mode,...outcome}]
  const history = [...combat.history, (recipient ? recipient.name + ' · ' : '') + summary]
  const remaining = combat.remaining.filter((t) => t !== input.target)
  const next = {
    ...use,
    combat: { ...combat,...(scheduled.length&&{scheduled}), recipientOrder:combat.recipientOrder??combat.remaining,resolved,remaining, history, ...(mode === 'apply' && { lastFdos: input.fdos }) },
    ...(!remaining.length && { options: [], result: { title: 'Resolved', detail: history.join(' / ') } }),
  }
  return {
    apply,destination,
    acknowledge: (p: PlayState, owner?: string) => editEntity(p, owner, (state) => replaceUse(state, next)),
  }
}

export function targetLimit(skill: Skill) {
  let limit = 1
  for (const tag of skill.tags) {
    const id = findLinkedTag(coreReference, tag)?.id
    if (id === 'unique.explosive-n' || id === 'unique.multitarget-n' || id === 'restriction.automatic') return Infinity
    if (id === 'unique.n-targets') limit = Math.max(limit, Number(tagVariableValue(tag, 'N')) || 1)
  }
  return limit
}

export function prepareCombatUse(
  printed: Skill,
  draft: StuntDraft,
  damageId: string,
  base: number | null,
  targets: string[],
  zoneIds: readonly string[] = [],
  timing?:Timing,limit?:number,
) {
  if(printed.function==='Expertise' && (targets.length || timing?.deferred))throw new Error('Expertise Skills cannot target.')
  const checked = checkedDraft(printed, draft)
  const skill = effective(printed, checked)
  const options = damageTags(skill)
  const selected = options.find((t) => t.id === damageId)
  if (options.length && !selected) throw new Error('Declare one Damage Tag.')
  if (base !== null && !Number.isSafeInteger(base)) throw new Error('Invalid Skill Total.')
  const info = receipt(printed, checked, base ?? 0)
  const linked = skill.tags.map(t => findLinkedTag(coreReference,t)?.id)
  const recovery = linked.includes('effect.recover')
  const movement=linked.includes('effect.move')
  const hasOutputs = Boolean(linked.some(id=>id?.startsWith("opposition.")||id==="effect.support") || movement || recovery || selected || skillEffectOptions(skill,[]).length)
  let combat: CombatDeclaration | undefined
  const {mandatory,flexible}=removalSettings(skill)
  const delayed=!removalRule(skill)&&(mandatory||timing)
  if(delayed&&(!mandatory&&!flexible||!timing||typeof timing.when!=='string'||!timing.when.trim()||typeof timing.deferred!=='boolean'||timing.deferred&&targets.length))throw new Error('Review the delay and selection timing.')
  if (delayed || hasOutputs || info.names.length || info.omissions.length) {
    if (!Number.isSafeInteger(info.total)) throw new Error('Skill Total outside the supported range.')
    combat = {
      ...(delayed&&timing&&{delay:{when:mandatory||'Indefinitely',deferred:timing.deferred,limit:Math.min(limit ?? targetLimit(skill),Number.MAX_SAFE_INTEGER)}}),
      remaining: hasOutputs ? targets.filter(id => !zoneIds.includes(id)) : [],
      ...(movement && {movement:true as const}),
      ...(recovery && { recovery: linked.includes('unique.resuscitate') ? 'resuscitate' : 'recover' }),
      ...(selected && { damage: tagDisplayName(selected) }),
      total: base === null ? null : info.total,
      tags: info.names,
      unreducable: linked.includes('unique.unreducable'),
      history: [],
    }
  }
  return { skill: declaredSkill(skill, selected?.id), combat }
}

// Recurring X and Regenerate use the incoming Magnitude once, then the
// active group total on later turns. A Zone projection is never an application.
function application(state:EntityPlay,effect:Output,magnitude:number,target?:Recipient,tracked=true):EntityPlay {
  if(!magnitude||effect.kind==='Damage'||effect.kind==='Recover'||projected(effect))return state
  const rule=conditionId(effect,conditionCatalogKey)
  if(rule!=='condition.bane.recurring-x' && rule!=='condition.boon.regenerate')return state
  const event:ApplicationEvent={id:crypto.randomUUID(),magnitude}
  if(rule==='condition.bane.recurring-x')event.damage=effect.variable||'Recurring'
  if(tracked)return {...state,applications:[...state.applications??[],event]}
  return target?periodicResult(state,event,target).state:state
}
export function applyScheduled(state:EntityPlay,effect:Effect,cumulative=false){
  if(frozenBoon(effect,state.effects))return state
  return application(applyOutcomes(state,[{effect,value:effect.current,failed:false}],null,cumulative?[effect.id]:[]),effect,effect.current)
}
export function periodicResult(state:EntityPlay,event:Pick<ApplicationEvent,'magnitude'|'damage'>,target:Recipient,adjustment=0){
  const effect:Output=event.damage?{kind:'Damage',id:'damage',name:event.damage}:
    {kind:'Recover',name:'Regenerate',id:'heal',resuscitate:false,locked:!!state.recoveryLocked||!target.owner&&!!target.sheet.play?.enemyDamageLocked}
  const row=calculate(false,effect,event.magnitude+adjustment,state,true)
  const next=!row.failed && effect.kind==='Damage'?incomingFlaws(target.sheet.sheet!,state,target.owner?.id,effect):state
  return {...row,state:applyOutcomes(next,[row],damageLimit(target,state))}
}

// Delay and Delayed N · release the paid roll without rerolling or paying again.
// Only after rechecking a tracked, deferred declaration against the live roster.
export function failDeferred(use:PaidSkillUse,round?:number):PaidSkillUse {
  if(use.result || !(use.removal?.delay ?? use.combat?.delay)?.deferred) throw new Error('Review the delayed Skill.')
  const next={...use,eventRound:round,declared:[],result:{title:'Failed',detail:'No eligible targets.'}}
  delete next.removal
  delete next.table
  if(next.combat){
    next.combat={...next.combat,remaining:[]}
    delete next.combat.delay
  }
  return next
}

export function releaseDelayed(use:PaidSkillUse,self:string,targets:string[],available:{key:string}[],round=use.round,compulsion?:string):PaidSkillUse{
 const delay=use.combat?.delay
 if(!delay||!use.combat||use.result)throw new Error('This delay has ended.')
 const combat={...use.combat}
 delete combat.delay
 if(use.expertise){
  if(targets.length)throw new Error('Expertise Skills cannot target.')
  return {...use,eventRound:round,combat:{...combat,remaining:[]}}
 }
 if(delay.deferred){
  use = {...use,options:declareCompulsion(use.options,compulsion)}
  if(!Array.isArray(targets)||targets.length>delay.limit||new Set(targets).size!==targets.length||
   targets.some(t=>!available.some(c=>c.key===t)||(use.range==='self'?t!==self:use.range==='others'&&t===self)))throw new Error('Review the targets and range.')
  if(hasParticipantEffects(use))combat.remaining=targets
 }
 if(use.table && !combat.remaining.length)return {...use,combat}
 const released={...use,eventRound:round,...(delay.deferred&&{declared:targets}),combat}
 delete released.table
 if(!combat.remaining.length)released.result={title:'Resolved',detail:'Handled at Table'}
 return released
}
