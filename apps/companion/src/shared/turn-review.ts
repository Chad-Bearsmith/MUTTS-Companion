import { isSummonSkill, withSummons } from '@mutts/core/library/summon-flaws'
import { startCompel, recordedCounts } from '@mutts/core/library/compel-turn'
import { compelHistory, compelSources, reduceCompel } from '../library/priority.ts'
import type { Character } from '@mutts/core/domain/character'
import { emptySheet } from '@mutts/core/domain/sheet'
import { formerResults, handOffDelays, formerDelays, dueFormer, formerRecipients, releaseFormer, currentFormer, type FormerChoices, type FormerDelay, type FormerSkill } from './departed-delays.ts'
import {settleRollFlaws,useFlaws} from '../library/flaw-events.ts'
import { editEntity, entityPlay, type PlayState } from '@mutts/core/domain/play'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import {reactionTotals,taskOutcome} from '@mutts/core/library/reactions'
import {reactionLinks,pendingReaction} from './targets.ts'
import {responses,requireResponses} from './responses.ts'
import {child,side,move,summon,reviveSummon,preview,position} from './movement.ts'
import { activate, activationGroups, type ActivationChoice } from '@mutts/core/library/activation'
import { permanentSources } from '@mutts/core/library/automatic-play'
import { linked } from '@mutts/core/library/skill-payment'
import { availableSkills } from '@mutts/core/library/shared-skills'
import { lostRewards } from '@mutts/core/library/rewards'
import { autonomousAmount } from '@mutts/core/library/skill-trackers'
import { grantAutonomous } from './autonomous.ts'
import { skillCost } from '@mutts/core/library/build-cost'
import { modifiedTotal, sheetUniversalTotal, skillBase, conditionId } from '@mutts/core/library/skill-totals'
import { deployment, checkPlacement, resetDeploymentAP, type Placement } from '../deployment.ts'
import { conditionCatalogKey, coreReference } from '../library/core.ts'
import { conditionGroups } from '../library/condition-groups.ts'
import { availableTarget } from '../library/combat-targets.ts'
import { applyScheduled, damageLimit, periodicResult } from '../library/fdos.ts'
import { reduceSources } from '../library/removal.ts'
import { apGain, evaluateRoll, recordRoll, type RollEntry } from '../library/rolls.ts'
import { applyPlayChange } from '../storage/characters.ts'
import type { OrderActor, Order } from './model.ts'

// Encounter-only state. Never attach turn receipts or placements to a library sheet.
export type Review = {
  former?: FormerDelay[]
  formerEvents?: FormerSkill[]
  reactionTask?:{
    id:string;round:number;key:string;keys:string[];label:string;owner?:string;origin?:string
    roll?:Pick<ReturnType<typeof evaluateRoll>,'deg'|'ok'|'crit'>
    paid?:boolean;entry?:RollEntry;adjudicated?:boolean
    magnitude?:number;from?:number;to?:number;success?:boolean
  }
  reactionMode?:'Guided'|'Assisted'|'Manual'
  reactionPasses?:string[]
  closedEvents?:string[]
  gmRoll?:{reserved?:true;trigger?:{source:string;recipients:string[]};command:Extract<import('./model.ts').Command,{type:'combat-pay'}>;name:string;options:readonly string[];degrees:number}
  arriving?: boolean
  returning?: boolean
  lastMove?: {round:number; owner?:string; revision:number}
  side?: 'Character'|'Enemy'
  children?: Placement['children']
  closing?: boolean
  passed?: string[]
  spent?: string[]
  returnedAfterTurn?: number
  round?: number
  done?: string[]
  initial?: string[]
  automatic?: string[]
  autonomousGranted?: string[]
  autonomousDue?: {id:string; name:string; ap:number; onReturn?:boolean}[]
}
export type TaskCommand = { type: 'turn-task'; id: string; revision: number; round: number } & (
  | { action:'application';event:string }
  | { action:'finish-step' }
  | { action:'adjudicate'; event:string; success:boolean }
  | { action: 'reaction-pass';key:string;others?:string[] }
  | { action: 'reaction-mode';mode:'Guided'|'Assisted'|'Manual' }
  | { action: 'move'; owner?:string; to:number }
  | { action: 'redeploy'; owner:string; to:number }
  | { action: 'summon'; owner:string; to:number|null }
  | { action: 'side'; side:'Character'|'Enemy' }
  | { action: 'deploy'; choice: ActivationChoice; placement: Placement }
  | { action: 'pass'; key: string }
  | ({action:'release-former';key:string} & FormerChoices)
  | { action: 'complete'; key: string; failed?:string[]; failedEffects?:string[]; recipients?: string[]; entry?: RollEntry; difficulty?: number }
)
export type CompulsionCounts = {owner?:string;counts:number[]}
export type Advance = { type: 'advance'; fulfilled?: string[]; compulsions?:CompulsionCounts[]; actor?:string; revision?:number }
export function allies(a: OrderActor, b: OrderActor) {
  return side(a)===side(b)
}
// Resolve late participants one at a time without replacing the current turn.
export function arrivalFor(room:Order) {
  if (!room.turn) return
  return room.actors.find(a=>!a.pendingInitiative && !a.play?.root.recoveryLocked &&
    (a.review?.arriving || (room.round>1 && !a.position && !a.review?.children)))
}
export function planFor(room: Order, a: OrderActor) {
  const occupied = room.actors
    .filter((b) => !allies(a, b))
    .flatMap((b) => [b.position, ...Object.values(b.review?.children ?? {})])
    .filter((z): z is number => !!z)
  return deployment(a.sheet!, a.play!, occupied, a.position)
}
function entities(a: Pick<OrderActor,'sheet'|'review'>) {
  return [
    undefined,
    ...(a.sheet?.skills ?? [])
      .filter((s) => s.function === 'Independent')
      .filter((s) => a.review?.children?.[s.id] !== null),
  ]
}
function save(a: OrderActor, change: (p: PlayState) => PlayState, review = a.review) {
  a.play = applyPlayChange(a.play!, a.sheet!, change, true)
  a.review = review
  a.updatedAt = new Date().toISOString()
  a.revision++
}
export function stamina(actor: Character,initiative=true) {
  const total = sheetUniversalTotal(actor.sheet ?? emptySheet(), 'stamina','display')
  return modifiedTotal(total, { id: 'stamina', universal: true }, actor.play?.root.effects ?? [], conditionCatalogKey,initiative?'initiative':'ordinary').total ?? 0
}

// Keep the paid receipt for cooldowns, but give the initiative queue sole
// ownership of its pending work, even if a Summon is redeployed.
function transferDelays(room: Order, a: OrderActor, added: FormerDelay[]) {
  if (!added.length) return
  save(a, play => {
    for (const source of new Set(added.map(d=>d.source))) {
      const owner = source.split('/')[1]
      const rows = added.filter(d=>d.source===source)
      play = editEntity(play, owner, state=>({...state, skillUses:state.skillUses?.map(use=>{
        const transferred = rows.some(d=>d.kind==='skill' && d.use.id===use.id && d.useId===use.useId)
        const scheduled = use.combat?.scheduled?.filter(s=>!rows.some(d=>d.kind==='effect' && d.key===s.id))
        return {...use,
          ...(transferred && {result:{title:'Delayed', detail:'Tracked in Initiative Order'}}),
          ...(scheduled && use.combat && {combat:{...use.combat,scheduled}})}
      })}))
    }
    return play
  })
  const current=room.actors.find(actor=>actor.id===room.turn)
  handOffDelays(room,current,room.round,undefined,added)
}

// Combat Rules · One turn per round and one free use per Deployment Skill.
// Keep decisions even for an Independent that is currently unsummoned.
type Checks = NonNullable<PlayState['root']['flawEvents']>
export type ReturnHistory = Pick<Review, 'passed' | 'spent' | 'returnedAfterTurn'> & {checks?:[string, Checks][]}

// Keep only the waiting checks with the encounter. The paid roll itself
// stays in the former-caster queue and must never be copied back twice.
export function restoreChecks(play:PlayState, sheet: NonNullable<Character['sheet']>, history?:ReturnHistory) {
  if(!history?.checks?.length)return play
  const original=play
  for (const [owner,events] of history?.checks??[]) {
    if(owner && !play.independent.some(i=>i.id===owner))continue
    play=editEntity(play,owner||undefined,s=>({...s,flawEvents:[...s.flawEvents??[],...events]}))
  }
  return applyPlayChange(original,sheet,()=>play,true)
}
const deploymentKey = (owner: string | undefined, skill: string) => JSON.stringify([owner, skill])
export function returnHistory({play, review}: Pick<OrderActor,'play'|'review'>): ReturnHistory {
  const checks:[string,Checks][]=[]
  const spent = new Set(review?.spent)
  if (play) {
    for (const owner of [undefined, ...play.independent.map(row => row.id)]) {
      const waiting=entityPlay(play,owner).flawEvents?.filter(e=>e.waitFor)
      if(waiting?.length)checks.push([owner??'',waiting])
      for (const use of entityPlay(play, owner).skillUses ?? []) {
        if (use.deploymentSpent) spent.add(deploymentKey(owner, use.id))
      }
    }
  }
  return { ...(checks.length && {checks}), returnedAfterTurn: review?.round ?? review?.returnedAfterTurn, passed: review?.passed, spent: [...spent] }
}

export function skillsFor(a: Pick<OrderActor,'sheet'|'play'|'review'>, reactions=false) {
  if (!a.sheet || !a.play || a.play.root.recoveryLocked || a.review?.arriving) return []
  return entities(a).flatMap((owner) => {
    const state = entityPlay(a.play!, owner?.id)
    if (state.recoveryLocked) return []
    const skills = availableSkills(a.sheet!.skills, owner)
    const lost = lostRewards(coreReference, skills, state)
    return skills.flatMap((skill) => {
      const uses = state.skillUses?.filter((u) => u.id === skill.id) ?? []
      const key = deploymentKey(owner?.id, skill.id)
      const deploy =
        skill.function === 'Action' &&
        linked(skill).some((t) => t.id === 'unique.deployment') &&
        !lost.has(skill.id) &&
        !state.defeated
      const passed = a.review?.passed?.includes(key)
      const spent = uses.some((u) => u.deploymentSpent) || !!a.review?.spent?.includes(key)
      const pending = uses.filter((u) => !u.result)
      if (!deploy && !pending.length && !(reactions && skill.function==='Reaction' && !lost.has(skill.id) && (!state.defeated || ['unique.innate','restriction.automatic'].every(id=>linked(skill).some(t=>t.id===id))))) return []
      const base = skillBase(skill, skillCost(coreReference, skill), a.sheet!, 'display').total
      const total = modifiedTotal(base, skill, state.effects, conditionCatalogKey).total
      return [{ key, skill, owner, total, deploy, passed, spent, available: deploy && !passed && !spent, pending }]
    })
  })
}
export type SkillRow = ReturnType<typeof skillsFor>[number]
export function pendingDeployment(s: SkillRow) {
  return s.available || (s.spent && s.pending.some((u) => u.deploymentSpent && !u.dueWhen))
}
export function outstanding(room: Order) {
  return room.actors.some((a) => skillsFor(a).some(pendingDeployment))
}
export function waitingForDelay(use: import('@mutts/core/domain/play').PaidSkillUse, round?: number, surprise = false, casterTurn = true) {
  const turns = (use.dueWhen ?? use.removal?.delay?.when ?? use.combat?.delay?.when)?.match(
    /^start of your turn after (\d+) turn/i,
  )
  // SRD · Delayed N. Round rollover may precede this caster's turn.
  if(!turns || !round)return false
  if(!use.round)return use.turnsLeft!==undefined && (!casterTurn || use.turnsLeft>0)
  // Older receipts only recorded the estimated due round.
  return !casterTurn || (use.turnsLeft === undefined
    ? round < Math.max(use.round, surprise ? 1 : 2) + Number(turns[1])
    : use.turnsLeft > 0)
}
export function due(a: OrderActor, round: number, when: 'start' | 'end') {
  if (when !== 'start') return []
  return skillsFor(a).map(s => ({
    ...s, pending:s.pending.filter(use => {
      const delay = use.dueWhen ?? use.removal?.delay?.when ?? use.combat?.delay?.when
      return delay && /^start of your turn after \d+ turn/i.test(delay) && !waitingForDelay(use, round, a.surprise)
    }),
  })).filter(s => s.pending.length)
}
function groups(a: OrderActor) {
  return entities(a).flatMap((owner) => {
    const state = entityPlay(a.play!, owner?.id)
    if (state.recoveryLocked) return []
    return conditionGroups(state.effects)
      .filter((g) => g.magnitude)
      .map((g) => ({
        ...g,
        owner,
        kind: conditionId(g.entries[0], conditionCatalogKey)?.split('.').pop(),
        task: JSON.stringify([owner?.id, g.key]),
        label: (owner ? owner.name + ' · ' : '') + g.name,
      }))
  })
}
export function endTasks(a: OrderActor) {
  const active = groups(a)
  const compel = active
    .filter((g) => g.kind === 'compel-x')
    .filter(
      (g) => !active.some((other) => other.owner === g.owner && other.kind === g.kind && other.magnitude > g.magnitude),
    )
  const disable = active
    .filter((g) => g.kind === 'disable-x')
    .flatMap((g) => {
      const effects = entityPlay(a.play!, g.owner?.id).effects
      const next = reduceSources(effects, g.key, 1, permanentSources(a.sheet!, coreReference, g.owner))
      const after = conditionGroups(next).find((x) => x.key === g.key)?.magnitude ?? 0
      const reduced = g.entries.filter(e => !next.includes(e))
      return reduced.length ? [{ ...g, after, reduced }] : []
    })
  // Edition 55 · the owner's turn caps even an unsummoned Independent's AP.
  const excess=(a.sheet?.skills??[]).flatMap(owner=>{
    if(owner.function!=='Independent' || !a.play)return []
    const cap=autonomousAmount(coreReference,owner)
    const ap=entityPlay(a.play,owner.id).ap??0
    return cap && ap>cap ? [{id:owner.id,name:owner.name,ap,cap}] : []
  })
  return { compel, disable, excess }
}
export function finish(a: OrderActor, ap: number | undefined, fulfilled: string[], drafts:CompulsionCounts[] = []) {
  const { compel, disable, excess } = endTasks(a)
  const participants=entities(a)
  if(drafts.some(d=>!compel.some(g=>g.owner?.id===d.owner))) throw new Error('Review the active compulsions.')
  if(!excess.length&&ap===undefined&&!disable.length&&!compel.length&&!a.play?.root.compelTurn&&!a.play?.independent.some(i=>i.state.compelTurn))return
  // Keep the history when dismissed and recalled within one turn, but
  // retire it at the boundary even if the Independent is still absent.
  save(a, p=>[undefined,...a.sheet!.skills.filter(s=>s.function==='Independent')].reduce((play,owner)=>{
    const limit=owner && excess.find(row=>row.id===owner.id)
    if(owner && !participants.includes(owner)){
      if (!limit && !entityPlay(play,owner.id).compelTurn) return play
      return editEntity(play,owner.id,state=>{
        const next={...state,...(limit && {ap:limit.cap})}
        delete next.compelTurn
        return next
      })
    }
    return editEntity(play,owner?.id,state=>{
      const protectedIds=permanentSources(a.sheet!,coreReference,owner)
      const counts=drafts.find(d=>d.owner===owner?.id)?.counts??recordedCounts(compelHistory(state))
      // Older clients submitted one task for a fulfilled priority.
      if(counts.length&&!drafts.length&&compel.some(g=>g.owner===owner&&fulfilled.includes(g.task))) counts[counts.length-1]++
      let effects=reduceCompel(state,counts,protectedIds)
      for(const g of disable)if(g.owner===owner)effects=reduceSources(effects,g.key,1,protectedIds)
      const next={...state,effects,...(limit && {ap:limit.cap})}
      delete next.compelTurn
      return next
    })
  },ap===undefined?p:{...p,root:{...p.root,ap}}))
}
export function releaseControl(room: Pick<Order, 'actors'>, controller: OrderActor) {
  const notes: string[] = []
  for (const a of room.actors) {
    if (!a.play || !a.sheet) continue
    for (const g of groups(a)) {
      if (g.kind !== 'controlled-by-x') continue
      const source = g.entries[0]
      const match = source.target
        ? source.target.split('/')[0] === controller.id
        : source.variable?.toLowerCase() === controller.name.toLowerCase() &&
          room.actors.filter((b) => b.name.toLowerCase() === controller.name.toLowerCase()).length === 1
      if (!match) continue
      save(a, (p) =>
        editEntity(p, g.owner?.id, (s) => ({
          ...s,
          effects: reduceSources(
            s.effects,
            g.key,
            Number.MAX_SAFE_INTEGER,
            permanentSources(a.sheet!, coreReference, g.owner),
          ),
        })),
      )
      notes.push(a.name + ' · ' + g.name + ' ended')
    }
  }
  return notes
}
export function begin(room: Order) {
  const a = room.actors.find((b) => b.id === room.turn)
  if (!a?.sheet || !a.play || room.round < 2 || a.review?.arriving || a.review?.round === room.round) return
  // Former slots precede this granted turn. Defer the entire refresh and
  // snapshot until the GM has applied the last effect, including after reload.
  if (a.review?.former?.length) {
    if (arrivalFor(room)) return
    handOffDelays(room, a, room.round, {initiative:a.initiative, stamina:stamina(a), tie:a.tie})
    if (dueFormer(a).length) return
  }
  const automatic = releaseControl(room, a)
  const autonomousDue=a.sheet.skills.flatMap(skill=>{
    const ap=autonomousAmount(coreReference,skill)
    return ap ? [{id:skill.id,name:skill.name,ap}] : []
  })
  save(
    a,
    (p) =>
      entities(a).reduce(
        (play, owner) =>
          editEntity(play, owner?.id, (state) => {
            const trackers = state.trackers.map((t) => {
              if (!t.automatic || t.resetTo === undefined || t.scope !== 'Turn' || t.count === t.resetTo) return t
              automatic.push(t.skillName + ' · ' + t.resetTo + ' Free refreshed')
              return { ...t, count: t.resetTo }
            })
            // Delayed N counts granted caster turns. begin is guarded against
            // repeat visits to this actor in the same round, including Surprise.
            const skillUses = state.skillUses?.map(use => {
              const next = {...use}
              if (!use.result && use.turnsLeft) next.turnsLeft = use.turnsLeft - 1
              if (use.combat?.scheduled?.length) next.combat = {...use.combat,
                scheduled:use.combat.scheduled.map(s => s.turnsLeft ? {...s,turnsLeft:s.turnsLeft - 1} : s)}
              return next
            })
            const updated = { ...state, compelTurn:startCompel(compelSources(state.effects)), ...(skillUses && {skillUses}), trackers }
            delete updated.stuntedFreeUses
            return updated
          }),
        autonomousDue.reduce((play,{id})=>entityPlay(play,id).defeated
          ? editEntity(play,id,s=>({...s,ap:0})) : play,p),
      ),
    { ...a.review, round: room.round, done: [], automatic, autonomousDue, autonomousGranted: [], initial: undefined },
  )
  grantAutonomous(a,room.round)
  // Conditions applied during the turn wait for the next start boundary.
  const tasks = startTasks(a)
  // Sheets without a start roll or other opening task still get the reminder.
  if(!tasks.rolls.length&&!tasks.effects.length&&!tasks.delayed.length&&!due(a,room.round,'start').length){
    for(const owner of entities(a)){
      const first=entityPlay(a.play,owner?.id).compelTurn?.[0]
      if(first)first.notice=crypto.randomUUID()
    }
  }
  a.review = { ...a.review, initial: [...tasks.effects.map((g) => g.task), ...tasks.rolls.map((r) => r.key)] }
}
export function startTasks(a: OrderActor) {
  const done = a.review?.done ?? []
  const rolls = entities(a).flatMap((owner) => {
    const state = entityPlay(a.play!, owner?.id)
    const recovery = state.defeated,
      stat = recovery ? ('Health' as const) : ('Stamina' as const)
    const key = JSON.stringify([owner?.id, stat])
    if (
      done.includes(key) ||
      (recovery && a.review?.initial && !a.review.initial.includes(key)) ||
      state.recoveryLocked ||
      (owner && !recovery) ||
      (recovery && !owner && isEnemy(a.sheet!.sheetType))
    )
      return []
    const id = recovery ? 'health' : 'stamina'
    const base = owner
      ? skillBase(owner, skillCost(coreReference, owner), a.sheet!).total
      : sheetUniversalTotal(a.sheet!, id)
    const total = modifiedTotal(
      base,
      { id, universal: true, tags: owner?.tags },
      state.effects,
      conditionCatalogKey,
    ).total
    return total === null ? [] : [{ key, stat, recovery, owner, total, state }]
  })
  const effects = groups(a).filter(
    (g) =>
      (!a.review?.initial || a.review.initial.includes(g.task)) &&
      !done.includes(g.task) &&
      (g.kind === 'recurring-x' || g.kind === 'regenerate'),
  )
  const delayed = entities(a).flatMap((owner) =>
    (entityPlay(a.play!, owner?.id).skillUses ?? []).flatMap((use) =>
      (use.combat?.scheduled ?? [])
        .filter((s) => s.turnsLeft === undefined ? s.round <= (a.review?.round ?? 0) : !s.turnsLeft)
        .map((s) => ({ ...s, cumulative:use.combat?.cumulative?.includes(s.effect.id), owner, uid: use.useId, skill: use.id })),
    ),
  )
  return { rolls, effects, delayed }
}
export function openingTasks(a:OrderActor,round:number){
  if(!a.sheet || !a.play || round<2)return false
  const {rolls,effects,delayed}=startTasks(a)
  return !!(dueFormer(a).length||rolls.length||effects.length||delayed.length||due(a,round,'start').length)
}
// SRD 42 · Movement and turn effects. Reactions can remove the source
// after the roll or move is committed. Keep that event for a GM ruling.
export function changedEvent(a: OrderActor) {
  const event = a.review?.reactionTask
  if (!event || event.success !== undefined) return
  if (event.to) {
    const now = position(a,event.owner)
    if (now !== event.from) return now ? 'The mover is now in Zone ' + now + '.' : 'The mover is unavailable.'
    try { preview(a,event.owner,event.to,undefined,event.paid) }
    catch (error) { return (error as Error).message }
  } else {
    const {rolls,effects} = startTasks(a)
    if (!rolls.some(r=>r.key===event.key) && !effects.some(g=>g.task===event.key))
      return 'The original turn task no longer applies.'
  }
}

export function applications(a:OrderActor){
  if(!a.play||!a.sheet)return []
  const states=[{id:undefined,state:a.play.root},...a.play.independent]
  return states.flatMap(({id,state})=>(state.applications??[]).map(event=>({
    event,state,owner:id?child(a,id):undefined,key:a.id+(id?'/'+id:'')
  })))
}
export function applicationPreview(actors:OrderActor[],a:OrderActor,row:ReturnType<typeof applications>[number]){
  const {event,state,owner,key}=row
  const links=reactionLinks(actors,{useId:event.id},'effect/'+event.id)
  const totals=reactionTotals(links,key)
  return periodicResult(state,event,{sheet:a,owner,key,name:a.name},totals.support-totals.opposing)
}

export function complete(room: Order, cmd: TaskCommand) {
  const a = room.actors.find((b) => b.id === cmd.id)
  const current = room.actors.find((b) => b.id === room.turn)
  if(cmd.action==='reaction-mode'||cmd.action==='reaction-pass'){
    if(!a?.play||!a.sheet||a.revision!==cmd.revision||cmd.round!==room.round)throw new Error('Review the combatant.')
    if(cmd.action==='reaction-mode'){
      if(!['Assisted','Guided','Manual'].includes(cmd.mode))throw new Error('Choose a Reaction mode.')
      for(const other of room.actors) if(other.sheet&&other.play)save(other,p=>p,{...other.review,reactionMode:cmd.mode})
      return
    }
    if(typeof cmd.key!=='string'||!cmd.key.startsWith(room.round+':')||cmd.key.length>256)throw new Error('Review the event.')
    const live=responses(room.actors,room.round,undefined,room.zones).filter(row=>row.key===cmd.key)
    const actors=[...new Set([a.id,...(cmd.others??[])])].map(id=>{
      if(room.actors.find(actor=>actor.id===id)?.review?.gmRoll)throw new Error('Awaiting GM Choice')
      const options=live.filter(row=>row.actor.id===id)
      if(!options.some(row=>!row.automatic)||options.some(row=>row.automatic&&!row.blocked))throw new Error('Review the pending Reactions.')
      return room.actors.find(other=>other.id===id)!
    })
    for(const other of actors)save(other,p=>p,{...other.review,reactionPasses:[
      ...(other.review?.reactionPasses??[]).filter(k=>k.startsWith(room.round+':')),cmd.key,
    ]})
    return
  }
  if(cmd.action==='side'){
    if(!a?.sheet||!a.play||a.revision!==cmd.revision||!['Character','Enemy'].includes(cmd.side))throw new Error('Review the combatant.')
    return save(a,p=>p,{...a.review,side:cmd.side})
  }
  if (!current || !a?.sheet || !a.play || a.revision !== cmd.revision || cmd.round !== room.round)
    throw new Error('Review the current turn.')
  if(cmd.action==='application'){
    const row=applications(a).find(r=>r.event.id===cmd.event && r.event.success===undefined)
    if(!row || pendingReaction(room.actors,cmd.event))throw new Error('Review the pending application.')
    requireResponses(room.actors,room.round,cmd.event,room.zones)
    const result=applicationPreview(room.actors,a,row)
    save(a,p=>editEntity(p,row.owner?.id,()=>({...result.state,
      applications:row.state.applications!.map(e=>e.id===cmd.event?{...e,success:!result.failed}:e)})))
    if(a.play.root.defeated)releaseControl(room,a)
    return
  }
  if (cmd.action === 'pass') {
    if (room.round !== 1 || !current.review?.closing || !skillsFor(a).some((s) => s.key === cmd.key && s.available))
      throw new Error('This Skill is no longer pending.')
    return save(a, (p) => p, { ...a.review, passed: [...(a.review?.passed ?? []), cmd.key] })
  }
  const arrival=arrivalFor(room)
  const expected = cmd.action === 'deploy' ? arrival ?? current : current
  if (a !== expected) throw new Error('Review the active combatant.')
  if(cmd.action==='release-former'){
    const queue=a.review?.former??[]
    const item=queue.find(d=>d.key===cmd.key)
    const due=dueFormer(a)[0]
    if(room.round<2 || item?.kind!=='skill' || item.left || (!item.indefinite && due!==item))
      throw new Error('Review the delayed Skill.')
    const released=releaseFormer(room,item,cmd)
    if(released.use.result?.title==='Failed'){
      const event={...released,outcomes:{success:[],failure:[]}}
      save(a,p=>p,{...a.review,former:queue.filter(d=>d!==item),formerEvents:[...a.review?.formerEvents??[],event]})
      return begin(room)
    }
    return save(a,p=>p,{...a.review,former:[released,...queue.filter(d=>d!==item)]})
  }
  const task=a.review?.reactionTask
  const pending=task&&task.success===undefined?task:undefined
  if(task?.success!==undefined && (cmd.action==='move'||cmd.action==='summon'||cmd.action==='redeploy'||cmd.action==='complete')){
    if(pendingReaction(room.actors,task.id))throw new Error('Resolve the pending Reaction first.')
    requireResponses(room.actors,room.round,task.id,room.zones)
  }
  let occurrence:Review['reactionTask']
  const openWindow=(event:NonNullable<Review['reactionTask']>,play=a.play!)=>{
    occurrence=event
    const copy={...a,play,review:{...a.review,reactionTask:event}}
    if(!responses(room.actors.map(actor=>actor===a?copy:actor),room.round,event.id,room.zones).some(r=>!r.blocked))return false
    save(a,()=>play,copy.review)
    return true
  }
  if(pending){
    if(pendingReaction(room.actors,pending.id))throw new Error('Resolve the pending Reaction first.')
    requireResponses(room.actors,room.round,pending.id,room.zones)
    const changed=changedEvent(a)
    if(cmd.action==='adjudicate'){
      if(!changed||cmd.event!==pending.id||typeof cmd.success!=='boolean')throw new Error('Review the current event.')
      return save(a,p=>editEntity(p,pending.owner,s=>settleRollFlaws(s,pending.id,cmd.success?'success':'failure')),{...a.review,done:[...(a.review?.done??[]),pending.key],
        reactionTask:{...pending,success:cmd.success,adjudicated:true}})
    }
    if(changed)throw new Error(changed+' Awaiting GM Choice.')
    if(cmd.action==='finish-step'&&pending.to){
      if('cancel' in cmd && cmd.cancel)throw new Error('A committed Move cannot be cancelled.')
      const next=move(a,pending.owner,pending.to,undefined,pending.paid)
      return save(a,()=>next,{...a.review,reactionTask:{...pending,success:position(a,pending.owner)===pending.to}})
    }
    if(cmd.action!=='complete'||pending.key!==cmd.key||cmd.entry)throw new Error('Resolve the pending event first.')
  }
  if(cmd.action==='finish-step'||cmd.action==='adjudicate')throw new Error('That event has already finished.')
  if(cmd.action==='move'||cmd.action==='summon'||cmd.action==='redeploy'){
    if(room.round===1||a.play.root.recoveryLocked)throw new Error('Wait for the combatant’s turn.')
    if(cmd.action==='move'){
      if(openingTasks(a,room.round))throw new Error('Finish Start of Turn before moving.')
      const {from,pool,points}=preview(a,cmd.owner,cmd.to)
      const paid=editEntity(a.play,pool==='own'?cmd.owner:undefined,s=>({...s,ap:points-1}))
      if(openWindow({id:a.id+'/step/'+a.revision,round:room.round,key:'step',label:'Move · Zone '+from+' → '+cmd.to,
        keys:['move','other'],owner:cmd.owner,from,to:cmd.to,paid:true},paid))return
    }
    if(cmd.action==='redeploy' && openingTasks(a,room.round))throw new Error('Finish Start of Turn before redeploying.')
    const added=cmd.action==='redeploy'||(cmd.action==='summon'&&cmd.to===null)?formerDelays(room,a,stamina(a),cmd.owner):[]
    let next=cmd.action==='move'?move(a,cmd.owner,cmd.to):summon(a,cmd.owner,cmd.to,cmd.action==='redeploy')
    if(cmd.action!=='move' && cmd.to!==null && a.id===room.turn && a.review?.round===room.round){
      next=editEntity(next,cmd.owner,s=>s.compelTurn?s:{...s,compelTurn:[]})
    }
    if(occurrence)a.review={...a.review,lastMove:undefined,reactionTask:{...occurrence,success:position(a,cmd.owner)===cmd.to}}
    save(a,()=>next)
    if(cmd.action!=='move' && cmd.to!==null && room.turn===a.id)grantAutonomous(a,room.round,cmd.owner)
    return transferDelays(room,a,added)
  }
  if (cmd.action === 'deploy') {
    if ((room.round !== 1 && arrival!==a) || a.review?.children) throw new Error('Deployment is already complete.')
    const plan = planFor(room, a),
      children = checkPlacement(plan, cmd.placement)
    save(
      a,
      (p) => {
        let next = activationGroups(a.sheet!, p).length
          ? activate(a.sheet!, p, undefined, { ...cmd.choice, skill: undefined })
          : p
        for (const c of plan.children) {
          const skill=a.sheet!.skills.find(s=>s.id===c.id)
          if(c.summon && children[c.id] && skill)
            next=editEntity(next,undefined,s=>useFlaws(a.sheet!,s,undefined,skill,'summon'))
          if (c.revive && children[c.id]) next = editEntity(next, c.id, reviveSummon)
        }
        next=withSummons(next,a.sheet!,children)
        return room.round === 1 || !a.review?.returning ? resetDeploymentAP(next) : next
      },
      { ...a.review,arriving:undefined,returning:undefined,children },
    )
    a.position = cmd.placement.zone
    // Removal can hand the turn to an arrival before they deploy. Only now
    // are the deployed entities known and the initial AP reset complete.
    if (a === current || current.review?.former?.length) begin(room)
    return
  }
  if (room.round < 2) throw new Error('Wait for a granted turn.')
  const { rolls, effects, delayed } = startTasks(a)
  const former = dueFormer(a)
  if (former.length) {
    const item = former[0].kind==='skill' ? currentFormer(room,former[0]) : former[0]
    if (cmd.key !== item.key || cmd.entry) throw new Error('Resolve the former combatant’s delay first.')
    if (item.kind === 'skill' && cmd.recipients &&
        JSON.stringify(formerRecipients(room,item).ids) !== JSON.stringify(cmd.recipients))
      throw new Error('The recipients changed. Review the remaining targets.')
    let formerEvents=a.review?.formerEvents
    if(item.kind==='skill'){
      if(item.use.removal?.delay?.deferred || item.use.combat?.delay?.deferred)
        throw new Error('Choose targets and selections before releasing this Skill.')
      if(item.use.useId){
        if(pendingReaction(room.actors,item.use.useId))throw new Error('Resolve the pending Reaction first.')
        requireResponses(room.actors,room.round,item.use.useId,room.zones)
        const {ids,unavailableIds}=formerRecipients(room,item)
        const rows=formerResults(room,item)
        const {failed,failedEffects}=cmd
        if(failed!==undefined && (!Array.isArray(failed)||failed.some(id=>!ids.includes(id))) ||
          failedEffects!==undefined && (!Array.isArray(failedEffects)||failedEffects.some(key=>!rows.some(r=>r.key===key))))
          throw new Error('Review the outcomes.')
        const effects=rows.map(row=>({target:row.id,keys:row.keys,
          failed:!!row.missing || (failedEffects?.includes(row.key) ?? failed?.includes(row.id) ?? !row.success)}))
        for(const target of unavailableIds)effects.push({target,keys:item.use.eventTags??[],failed:true})
        const outcomes={
          success:ids.filter(id=>effects.some(e=>e.target===id&&!e.failed)),
          failure:[...new Set(effects.filter(e=>e.failed).map(e=>e.target))],
        }
        const use={...item.use,result:{title:'Resolved',detail:'Recorded by GM'}}
        if(use.expertise && use.roll){
          const result=taskOutcome(use.roll,reactionLinks(room.actors,use,item.source),item.source)
          outcomes[result.success?'success':'failure']=[item.source]
          use.result={title:result.success?'Success':'Failure',detail:result.degrees+' Final DoS'}
        }
        // Use the same numeric receipts as a live Reaction. A GM failure
        // cannot contribute Support or Opposition to the original Skill.
        if(use.combat && use.triggerId){
          const links=rows.flatMap((row,index)=>row.link===undefined || effects[index].failed ? [] : [{
            id:row.id,name:row.name,summary:row.label,mode:'apply',opposing:0,support:0,
            fdos:row.final,link:row.link,
          }])
          if(links.length)use.combat={...use.combat,resolved:[...use.combat.resolved??[],...links]}
        }
        const [id,owner]=item.source.split('/')
        const caster=room.actors.find(actor=>actor.id===id)
        const outcome=outcomes.success.length ? outcomes.failure.length?'mixed':'success':'failure'
        if(caster?.play && entityPlay(caster.play,owner).flawEvents?.some(e=>e.waitFor===use.useId)){
          save(caster,p=>editEntity(p,owner,s=>settleRollFlaws(s,use.useId!,outcome)))
        }
        // If the GM resolves before the caster returns, keep only the
        // matching occurrence. Rejoining applies it once on the live sheet.
        const history=room.departed?.find(row=>row.id===id)?.history
        if(history?.checks)history.checks=history.checks.map(([child,events])=>[child,
          events.flatMap(e=>{
            if(e.waitFor!==use.useId)return [e]
            if(e.outcome!==outcome)return []
            const next={...e}
            delete next.waitFor
            delete next.outcome
            return [next]
          })])
        formerEvents=[...formerEvents??[],{...item,use,outcomes,effects}]
      }
    }
    if (item.kind === 'effect') {
      const [id, child] = item.scheduled.target.split('/')
      const target = room.actors.find(b => b.id === id)
      if (target && availableTarget(target,child))
        save(target, p => editEntity(p,child,s => applyScheduled(s,item.scheduled.effect,item.cumulative)))
    }
    save(a,p=>p,{...a.review,formerEvents,former:a.review!.former!.filter(d => d.key !== item.key)})
    return begin(room)
  }
  const scheduled = delayed.find((s) => s.id === cmd.key)
  if (scheduled) {
    const [id, child] = scheduled.target.split('/')
    const target = room.actors.find((b) => b.id === id)
    if (target && availableTarget(target, child))
      save(target, (p) => editEntity(p, child, (s) => applyScheduled(s,scheduled.effect,scheduled.cumulative)))
    save(a, (p) =>
      editEntity(p, scheduled.owner?.id, (s) => ({
        ...s,
        skillUses: s.skillUses?.map((u) =>
          u.id === scheduled.skill && u.useId === scheduled.uid && u.combat
            ? { ...u, combat: { ...u.combat, scheduled: u.combat.scheduled?.filter((row) => row.id !== cmd.key) } }
            : u,
        ),
      })),
    )
    return
  }
  const r = rolls.find((x) => x.key === cmd.key),
    g = effects.find((x) => x.task === cmd.key)
  const mod=cmd.difficulty??0
  const rolled=r&&cmd.entry&&!cmd.entry.choice&&Number.isSafeInteger(mod)?evaluateRoll(cmd.entry,Math.max(0,r.total+mod),r.state,r.stat):undefined
  const owner=(r??g)?.owner?.id
  const self=a.id+(owner?'/'+owner:'')
  if(!pending&&(rolled?.valid||g)){
    const keys=r?[r.stat.toLowerCase(),'other']:g?.kind==='regenerate'?['recover','other']:
      ['damage','attack','other','x:'+(g?.entries[0].variable??'').toLowerCase()]
    // The turn's Damage, never the projection of the Environmental Bane, is the event.
    const id=crypto.randomUUID()
    if(openWindow({id,key:cmd.key,round:room.round,owner,keys,label:r?.stat??g!.label,
      origin:g?'effect/'+id:undefined,magnitude:g?.magnitude,
      entry:cmd.entry,roll:rolled&&{deg:rolled.deg,crit:rolled.crit,ok:rolled.ok}})){
      if(rolled&&r){
        const bad=rolled.crit&&!rolled.ok
        save(a,p=>recordRoll(p,a.sheet!,rolled,r.stat,r.owner,!r.recovery&&bad?'Disadvantage':undefined,id).play)
      }
      return
    }
  }
  const totals=reactionTotals(reactionLinks(room.actors,{useId:pending?.id},pending?.origin??self),self)
  const adjusted=(pending?.roll?.deg??pending?.magnitude??0)+totals.support-totals.opposing
  const amount=pending?.roll?.crit?(pending.roll.ok?Math.max(0,adjusted):Math.min(0,adjusted)):adjusted
  const periodic=g&&periodicResult(entityPlay(a.play,owner),{
    magnitude:pending?.magnitude??g.magnitude,damage:g.kind==='regenerate'?undefined:g.entries[0].variable||'Recurring'
  },{sheet:a,name:a.name,key:self,owner:g.owner},totals.support-totals.opposing)
  const success=periodic?!periodic.failed:amount>=0&&!(pending?.roll?.crit&&!pending.roll.ok)
  const done = [...(a.review?.done ?? []), cmd.key]
  save(
    a,
    (p) => {
      if(periodic)return editEntity(p,owner,()=>periodic.state)
      const roll=pending?.roll?{...pending.roll,ok:success,deg:amount}:rolled
      if(!r||!roll||(!pending&&!rolled?.valid))throw new Error('Review the current roll.')
      const bad=roll.crit&&!roll.ok
      const paid=pending?p:recordRoll(p,a.sheet!,rolled!,r.stat,r.owner,!r.recovery&&bad?'Disadvantage':undefined).play
      return editEntity(paid, r.owner?.id, (initial) => {
        const s=pending?settleRollFlaws(initial,pending.id,success?'success':'failure'):initial
        if (!r.recovery) return { ...s, ap: (s.ap ?? 0) + apGain(roll) }
        const damage = roll.crit && roll.ok ? Math.max(0, s.damage - roll.deg) : s.damage
        const limit = damageLimit({ sheet: a, name: a.name, key: a.id, owner: r.owner }, s)
        return {
          ...s,
          damage,
          defeated: !(roll.crit && roll.ok && limit !== null && damage < limit),
          ...(bad && { recoveryLocked: true as const }),
        }
      })
    },
    { ...a.review, done, ...((pending||occurrence)&&{reactionTask:pending?{...pending,success}:{...occurrence!,success:rolled?.ok??success}}) },
  )
  if (r?.recovery && entityPlay(a.play,r.owner?.id).recoveryLocked) {
    // Capture delayed effects at their original position before withdrawing the Summon.
    const added = formerDelays(room,a,stamina(a),r.owner?.id)
    if (!r.owner || isSummonSkill(r.owner)) {
      const children = { ...a.review?.children }
      for (const skill of a.sheet.skills)
        if (isSummonSkill(skill) && (!r.owner || skill.id === r.owner.id)) children[skill.id] = null
      save(a, play => withSummons(play, a.sheet!, children), { ...a.review, children })
    }
    transferDelays(room,a,added)
  }
  if (a.play.root.defeated) releaseControl(room, a)
}
