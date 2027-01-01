import { checkRemovedAP, grantAutonomous } from './autonomous.ts'
import {skillRestriction, frozenBoon} from '@mutts/core/library/passive-conditions'
import {defeatLimit} from '@mutts/core/library/official-play'
import { permanentSources } from '@mutts/core/library/automatic-play'
import { confirmCompel, priorityChoices, compelSources, resumeCompel } from '../library/priority.ts'
import {declareCompulsion} from '@mutts/core/library/compulsion'
import { compareSlots, formerDelays, handOffDelays, dueFormer } from './departed-delays.ts'
import {decideFlaw,receiveCondition,type FlawDecision} from '../library/flaw-events.ts'
import { isReactionMode, type ReactionMode } from '@mutts/core/library/reaction-modes'
import {skillCostPlan} from '@mutts/core/library/skill-payment'

import {reactionMode,committedResponse,requireResponses} from './responses.ts'
import {place} from './movement.ts'
import {delayedInterpose,declareDelayedInterpose,interposePreview,receipts,eligibility,reactionEvents,checkReactions,interposed} from './targets.ts'
import {applications,stamina,allies,begin,arrivalFor,complete,due,finish,restoreChecks,outstanding,releaseControl,skillsFor,startTasks,waitingForDelay,returnHistory,type ReturnHistory,type Review,type Advance,type TaskCommand} from './turn-review.ts'
import {availableTarget} from '../library/combat-targets.ts'
import {resolveExpertise,settleUnavailable} from '../library/pending-resolution.ts'
import {evaluateRoll,initiativeScore,recordRoll,type RollEntry} from '../library/rolls.ts'
import { activate, activationGroups, type ActivationChoice } from '@mutts/core/library/activation'
import { combatPlay } from '../library/combat-copy.ts'
import type {EnvironmentalZone} from '../library/environment.ts'
import {combatProjection, zonePlay} from '../library/environment.ts'
import {declareRemoval,ignoredBanes,releaseRemoval,declaredTotal,type Picks,type Timing} from '../library/removal-declaration.ts'
import {resolveRemoval,storeZone,type ZoneCommand,type RemoveCommand} from './zone-commands.ts'
import {processTransfer,type Ticket,type TransferCommand} from './transfers.ts'
import { lostRewards } from '@mutts/core/library/rewards'
import { availableSkills } from '@mutts/core/library/shared-skills'
import {skillCost} from '@mutts/core/library/build-cost'
import type {StuntDraft} from '../library/stunting.ts'
import {targetLimit,prepareCombatUse,resolveUse,releaseDelayed,failDeferred} from '../library/fdos.ts'
import type {ResolutionInput} from '../library/fdos.ts'
import type { Character } from '@mutts/core/domain/character'
import { editEntity, emptyPlay, entityPlay } from '@mutts/core/domain/play'
import type { PlayState, SkillResolution } from '@mutts/core/domain/play'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { isCharacterSheet, isId } from '@mutts/core/domain/sheet-validation'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { conditionTargetKind, resolveSkillTarget, skillTargets } from '@mutts/core/library/automatic-play'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { effectiveThresholds, applyIncomingModifiers, modifiedTotal, skillBase, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { coreReference, conditionCatalogKey, resolveCorePlay } from '../library/core.ts'
import { conditionTargets } from '../library/condition-targets.ts'
import { effortAfterCosts, pendingUse, paySkill, replaceUse, skillEffectOptions } from '../library/skill-use.ts'
import { applyPlayChange } from '../storage/characters.ts'

export interface Participant extends Character {
  pendingInitiative?:boolean
  sourceRevision?:number
  sourceUpdated?:string
  review?:Review
  position?:number
  initiative: number
  surprise: boolean
  tie: number
  targets: Record<string, string[]>
}
export interface Encounter {
  reactionMode?:ReactionMode
  transfers?:Ticket[]
  revision: number
  round: number
  turn: string | null
  zones?:EnvironmentalZone[]
  actors: Participant[]
}
export interface View extends Encounter { sources?:Record<string,string>; gm: boolean; owned: string[]; hostCharacterIds?: string[] }
export interface Room extends Encounter {
  // Private to the Worker. Reuse an encounter identity only for the same seat and library Character.
  waitingDelays?: Review['former']
  departed?: {source:string; history?:ReturnHistory; owner:string; id:string; revision:number}[]
  sources?:Record<string,string>; gmKey: string; owners: Record<string, string>; numbers: Record<string, number>; hostCharacters?: Record<string, string> }
export type InitiativeEntry={id:string;initiative:number;surprise:boolean;tie:number;roll?:RollEntry;revision?:number}
export type OrderCommand={type:'order'; mode:'start'|'edit'|'arrivals'; entries:InitiativeEntry[]}
export type Command = {type:'gm-critical';id:string;useId:string;choice:string} | ZoneCommand | RemoveCommand
  | { type:'release-delay';interpose?:boolean;reactionRole?:'Initiator'|'Recipient';compulsion?:string;id:string;owner?:string;skill:string;useId?:string;targets:string[] }
  | { type:'release-removal';interpose?:boolean;reactionRole?:'Initiator'|'Recipient'; compulsion?:string; id:string;owner?:string;skill:string;useId?:string;targets:string[];picks:Picks }
  | { type: 'add'; sheet: Character; quantity: number; initiative?: number }
  | OrderCommand
  | Advance | TaskCommand | { type: 'end' }
  | { type: 'remove'; id: string }
  | TransferCommand
  | { type: 'flaw-event'; id:string; owner?:string; revision:number; decision:FlawDecision }
  | { type: 'activation'; id: string; owner?: string; revision: number; choice: ActivationChoice }
  | { type: 'play'; id: string; play: PlayState }
  | { type: 'pay'; id: string; owner?: string; skill: string; useId?:string; payment: string; pool: string; targets: string[] }
  | { type:'combat-pay'; compulsion?:string; triggerId?:string;interpose?:boolean;reactionRole?:'Initiator'|'Recipient'; entry?:import('../library/rolls.ts').RollEntry; rollMode?:string; difficulty?:number;otherTarget?:boolean;assistedRemove?:true;picks?:Picks;timing?:Timing; id:string;owner?:string;skill:string;useId?:string;payment:string;pool:string;targets:string[];stunt:StuntDraft;damageId:string }
  | { type:'combat-resolve';id:string;owner?:string;skill:string;useId?:string;input:ResolutionInput }
  | { type: 'resolve'; id: string; owner?: string; skill: string; useId?:string; mode: 'apply' | 'table' | 'miss'; target: string; option: string; amount: number; binding: string }

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
export {stamina} from './turn-review.ts'
export function initiativeChange(actor:Character,entry:InitiativeEntry){
 const {roll,initiative,tie,surprise}=entry
 check(Number.isSafeInteger(initiative)&&Number.isSafeInteger(tie)&&tie>=0&&typeof surprise==='boolean','Check each Initiative entry.')
 if(!roll)return
 check(actor.sheet&&entry.revision===actor.revision,'Review the current combatants.')
 const sheet=actor.sheet
 return (play:PlayState)=>{
  const r=evaluateRoll(roll,stamina({...actor,play}),play.root,'Stamina')
  check(!roll.choice&&r.valid&&initiativeScore(r)===initiative,'Review the Initiative roll.')
  return recordRoll(play,sheet,r,'Stamina').play
 }
}
function slot(a: Character & {initiative:number; tie:number}) {
  return {initiative:a.initiative, stamina:stamina(a), tie:a.tie}
}
export function ordered<T extends Character&{initiative:number;tie:number;pendingInitiative?:boolean}>(room: {actors:T[]}) {
  return [...room.actors].sort((a, b) => Number(!!a.pendingInitiative)-Number(!!b.pendingInitiative) || compareSlots(slot(a),slot(b)))
}
export {targetLimit} from '../library/fdos.ts'
export function targetDetails(actors: Character[]) {
  return actors.filter(a=>availableTarget(a)).flatMap(a => [{key: a.id, name: a.name}, ...(a.sheet?.skills ?? []).flatMap(s => s.function === 'Independent' && availableTarget(a,s.id)
    ? [{key: a.id + '/' + s.id, name: a.name + ' · ' + s.name}] : [])])
}
export function skillUseKey(skill: string, owner?: string, useId?:string) { return (owner ?? 'root') + '/' + skill + (useId ? '/' + useId : '') }
// Keep library IDs private to the host, including incremental roster updates.
export function membership(room: Room, key: string) {
  return {
    ...(room.sources && {sources:Object.fromEntries(Object.entries(room.sources).filter(([id])=>room.owners[id]===key))}),
    owned: room.actors.filter(a => room.owners[a.id] === key).map(a => a.id),
    ...(key === room.gmKey && { hostCharacterIds: Object.values(room.hostCharacters ?? {}) }),
  }
}
function resumeTurn(room:Room){
  const actor=room.actors.find(a=>a.id===room.turn)
  if(actor?.play&&room.round>1&&actor.review?.round===room.round)actor.play=resumeCompel(actor.play)
}
export function publicView(room: Room, key: string): View {
  resumeTurn(room)
  const { revision, round, turn, actors } = room
  return { revision, round, turn, actors,...(room.reactionMode && {reactionMode:room.reactionMode}),...(room.transfers && {transfers:room.transfers}),...(room.zones && {zones:room.zones}), gm: key === room.gmKey, ...membership(room, key) }
}
function update(actor: Character, change: (p: PlayState) => PlayState) {
  const play = applyPlayChange(actor.play ?? emptyPlay(), actor.sheet!, change, true)
  if (JSON.stringify(play) === JSON.stringify(actor.play)) return
  actor.play = play
  actor.updatedAt = new Date().toISOString()
  actor.revision++
}
// Combat · Initiative, Deployment and Surprise. Both trackers share the same
// transition. A removed combatant keeps their place until we find a successor.
export type OrderActor = Character & { review?:Review; position?:number; initiative: number; tie: number; surprise: boolean; pendingInitiative?: boolean }
export type Order = { departed?:{id:string;history?:ReturnHistory}[]; waitingDelays?: Review['former']; zones?: EnvironmentalZone[]; actors: OrderActor[]; turn: string | null; round: number }
// Removing the last eligible combatant can leave a running encounter
// between turns while the GM sets Initiative for the remaining arrivals.
export function encounterStarted(round:number, turn:boolean, actors: readonly {review?:Review}[]) {
  return turn || round > 1 || actors.some(a=>a.review?.arriving || a.review?.children)
}
function participants(room: Order) {
  return ordered(room).filter((actor) => !actor.pendingInitiative && (room.round !== 2 || actor.surprise))
}
export function successor(room: Order) {
  const list = participants(room)
  // An Initiative edit may move an undeployed participant ahead of the current turn.
  if (room.round === 1)
    return list.find(a => a.id !== room.turn && !a.play?.root.recoveryLocked && !a.review?.children)?.id ?? null
  const index = list.findIndex((actor) => actor.id === room.turn)
  return list.slice(index + 1).find(actor => canTakeTurn(room, actor))?.id ?? null
}
function canTakeTurn(room: Order, actor: OrderActor) {
  return !actor.play?.root.recoveryLocked && actor.review?.returnedAfterTurn !== room.round
}
export function eligible(room: Order) {
  return participants(room).filter(actor => canTakeTurn(room, actor))
}
function nextRound(room: Order) {
  room.round++
  if (room.round === 2 && !eligible(room).length) room.round++
  room.turn = eligible(room)[0]?.id ?? null
}
// Combat Rules · Action Point Threshold (R09). Use ordinary Stamina, with
// the projected effects and overrides shown on the tracker. Autonomous AP
// belongs to a separate pool with its own timing.
export function combatThresholds(sheet: NonNullable<Character['sheet']>, root: PlayState['root']) {
  const stat = (id: 'health' | 'stamina') =>
    modifiedTotal(sheetUniversalTotal(sheet, id), { id, universal: true }, root.effects, conditionCatalogKey)
  return effectiveThresholds(root, stat('health'), stat('stamina'), sheet, 'display')
}

export function retainedAP({ sheet, play }: Character) {
  if (!sheet || !play || play.root.ap === null) return
  const cap = combatThresholds(sheet, resolveCorePlay(play, sheet).root).ap
  if (cap !== null && play.root.ap > cap) return Math.max(0, cap)
}

export function advanceTurn(room: Order,cmd:Advance={type:'advance'}) {
  const current = room.actors.find((a) => a.id === room.turn)
  check(current, 'Confirm Initiative before starting combat.')
  check(
    !room.actors.some((a) => a.pendingInitiative && !a.play?.root.recoveryLocked),
    'Set Initiative for the new combatants.',
  )
  if(cmd.compulsions!==undefined)check(cmd.actor===current.id&&cmd.revision===current.revision&&
    Array.isArray(cmd.compulsions)&&cmd.compulsions.every(d=>d&&Array.isArray(d.counts))&&
    new Set(cmd.compulsions.map(d=>d.owner)).size===cmd.compulsions.length,'Review the current compulsions.')
  check(cmd.fulfilled===undefined||Array.isArray(cmd.fulfilled)&&cmd.fulfilled.every(s=>typeof s==='string'),'Review the Compel choices.')
  check(!arrivalFor(room),'Confirm Deployment for new combatants first.')
  const next=successor(room)
  const round = room.round
  check(!dueFormer(current).length, 'Resolve the former combatant’s delay first.')
  if(room.round===1){
    check(current.review?.children,'Confirm Deployment before ending this turn.')
    if(!next&&outstanding(room)){
      current.review={...current.review,closing:true}
      current.revision++
      return
    }
  }else if(current.play&&current.sheet&&!current.play.root.recoveryLocked){
    check(!current.review?.reactionTask||current.review.reactionTask.success!==undefined,'Resolve the pending event first.')
    const tasks=startTasks(current)
    check(!tasks.rolls.length&&!tasks.effects.length&&!tasks.delayed.length,'Finish the start of this turn first.')
    check(!due(current,room.round,'start').length,'Resolve delayed Skills first.')
  }
  if(room.round>1){
    check(!room.actors.some(a=>applications(a).some(r=>r.event.success===undefined)),'Resolve pending Damage and Recovery first.')
    requireResponses(room.actors,room.round,undefined,room.zones)
    check(!receipts(room.actors).some(({use})=>use.triggerId&&!use.result&&!use.combat?.delay&&!use.removal?.delay),'Resolve the pending Reaction first.')
    const pendingParents=new Set(receipts(room.actors).flatMap(({use})=>!use.result && use.useId ? [use.useId] : []))
    for(const a of room.actors){
      const uses=receipts([a])
      const closedEvents=uses.flatMap(({use})=>use.result&&use.useId&&(use.eventRound??use.round)===room.round?[use.useId]:[])
      if(applications(a).length||a.review?.formerEvents?.length||closedEvents.length||a.review?.closedEvents?.length||a.review?.reactionTask||a.review?.lastMove){
        // Once the window closes we need only the latest receipt per Skill,
        // scheduled applications and links that can still affect pending rolls.
        if(a.play) {
          for(const owner of [undefined,...a.play.independent.map(i=>i.id)]) {
            if(entityPlay(a.play,owner).applications)a.play=editEntity(a.play,owner,state=>{
              const copy={...state}
              delete copy.applications
              return copy
            })
            const uses=entityPlay(a.play,owner).skillUses
            if(!uses)continue
            const seen=new Set<string>()
            const kept=uses.filter(u=>{
              if(!u.result)return true
              const latest=!seen.has(u.id)
              seen.add(u.id)
              return latest || u.triggerId || u.combat?.scheduled?.length
            })
            if(kept.length!==uses.length)a.play=editEntity(a.play,owner,s=>({...s,skillUses:kept}))
          }
        }
        const retained=a.review?.formerEvents?.filter(({use})=>use.triggerId && pendingParents.has(use.triggerId))
        a.review={...a.review,closedEvents,reactionTask:undefined,lastMove:undefined,
          formerEvents:retained?.length ? retained.map(item=>({...item,closed:true})) : undefined}
        a.revision++
      }
    }
  }
  if (room.round > 1 && current.play && current.sheet) finish(current, retainedAP(current), cmd.fulfilled ?? [],cmd.compulsions)
  room.turn = next
  if (!room.turn) nextRound(room)
  const active = room.actors.find(a => a.id === room.turn)
  handOffDelays(room,current,round,active && slot(active))
  begin(room)
}

// A saved score of zero is valid. Only an explicitly supplied roll consumes
// effects or marks Improvement. Starting and saving are a single transition.
export function initiativeRows(actors: OrderActor[], mode: OrderCommand['mode']) {
  return actors.filter((a) => !a.play?.root.recoveryLocked && (mode !== 'arrivals' || a.pendingInitiative))
}

export function confirmOrder(room: Order, { mode, entries }: OrderCommand) {
  check(mode === 'start' || mode === 'edit' || mode === 'arrivals', 'Choose an Initiative action.')
  check((mode === 'start') === !room.turn, 'Review the current turn.')
  const rows = initiativeRows(room.actors, mode)
  check(rows.length && Array.isArray(entries) && entries.length === rows.length, 'Review the current Initiative order.')
  const starting=mode==='start' && !encounterStarted(room.round,!!room.turn,room.actors)
  const edits = rows.map((actor) => {
    const entry = entries.find((e) => e?.id === actor.id)
    check(entry && entry.revision === actor.revision, 'Review the current combatants.')
    const change = initiativeChange(actor, entry)
    const next = { ...actor }
    if (change) update(next, change)
    return { actor, entry, next }
  })
  for (const { actor, entry, next } of edits) {
    const { initiative, tie, surprise } = entry
    if (
      mode !== 'start' &&
      !entry.roll &&
      !actor.pendingInitiative &&
      actor.initiative === initiative &&
      actor.tie === tie &&
      actor.surprise === surprise
    )
      continue
    const revision = actor.revision
    // A position saved by an older pre-combat dropdown is not a declaration.
    if (mode === 'start' && !actor.review?.children) delete actor.position
    if(starting){
      if(actor.review)actor.review={side:actor.review.side,reactionMode:actor.review.reactionMode}
      if('targets' in actor)actor.targets={}
    }
    if (mode !== 'start' && actor.pendingInitiative) actor.review = {...actor.review, arriving:true}
    Object.assign(actor, {
      play: starting && next.play ? {...combatPlay(next.play,false),notes:next.play.notes} : next.play,
      initiative,
      tie,
      surprise,
      revision: revision + 1,
      updatedAt: new Date().toISOString(),
    })
    delete actor.pendingInitiative
  }
  if (mode === 'start') {
    const round = room.round
    room.turn = eligible(room)[0]?.id ?? null
    // An empty encounter may resume with only combatants who already acted.
    if (!room.turn && round > 1) nextRound(room)
    // Restore the queue to the incoming turn. Count its crossed slots only
    // after the returning targets have completed placement.
    handOffDelays(room, undefined, round, undefined)
    begin(room)
  }
}

export function removeTurn(room: Order, id: string) {
  const removed=room.actors.find(a=>a.id===id)
  const round=room.round
  const staging=!encounterStarted(room.round,!!room.turn,room.actors)
  const saved=removed && !staging ? formerDelays(room, removed, stamina(removed)) : []
  if(removed && !staging){
    check(!applications(removed).some(r=>r.event.success===undefined||committedResponse(room.actors,r.event.id)),'Resolve the pending application first.')
    const task=removed.review?.reactionTask
    const involves=(target:string)=>target.split('/')[0]===id
    // Follow paid and resolved ancestors. A nested GM decision can still
    // depend on a completed roll or a turn event belonging to this actor.
    const uses=receipts(room.actors)
    const parents=new Set(uses.flatMap(({use})=>!use.result&&use.useId?[use.useId]:[]))
    const linked=uses.some(({source,use})=>
      (involves(source)||use.declared?.some(involves)) &&
      (use.triggerId&&!use.combat?.delay&&!use.removal?.delay&&(!use.result||parents.has(use.triggerId)) || use.useId&&committedResponse(room.actors,use.useId)))
    const requested=room.actors.some(a=>a.review?.gmRoll?.command.targets.some(involves))
    check(!linked && !requested && !(task && committedResponse(room.actors,task.id)) && !removed.review?.gmRoll && (!task || task.success!==undefined),'Resolve the pending event before removal.')
    // Targeting and Selections · paid rolls must survive the initiator's
    // departure. Delays can carry outstanding recipients in the GM queue.
    const unresolved = receipts([removed], false).find(({source,use}) =>
      !use.result && (use.combat || use.removal) && !saved.some(item =>
        item.kind === 'skill' && item.source === source && item.use.id === use.id && item.useId === use.useId))
    check(!unresolved, 'Resolve the pending Skill before removing this combatant.')
    releaseControl(room,removed)
  }
  const current = room.turn === id
  if (current) room.turn = successor(room)
  room.actors = room.actors.filter((actor) => actor.id !== id)
  if (current && !room.turn && room.actors.length) {
    if (room.round === 1 && room.actors.some(a=>a.pendingInitiative && !a.play?.root.recoveryLocked)) {
      // Keep a placed combatant as the anchor for Set Initiative if possible.
      // Otherwise the tracker resumes in Round 1 when Initiative is confirmed.
      room.turn = eligible(room)[0]?.id ?? null
    } else if(room.round===1 && outstanding(room)){
      const anchor=room.actors.find(a=>skillsFor(a).some(s=>s.available||s.pending.length))!
      room.turn=anchor.id
      anchor.review={...anchor.review,children:anchor.review?.children??{},closing:true}
      anchor.revision++
    } else nextRound(room)
  }
  const active=room.actors.find(a=>a.id===room.turn)
  // The turn holder stores receipts for departed casters. They still belong
  // to the encounter, including closed links on unresolved parent rolls.
  const events=removed?.review?.formerEvents
  const holder=active??room.actors[0]
  if(holder && events?.length){
    holder.review={...holder.review,formerEvents:[...holder.review?.formerEvents??[],...events]}
    holder.revision++
  }
  if (current || saved.length || removed?.review?.former?.length)
    handOffDelays(room,removed,round,active && !arrivalFor(room) ? slot(active) : undefined,saved)
  if (current || active?.review?.former?.length) begin(room)
}

export function applyCommand(room: Room, key: string, cmd: Command) {
  // Reserve the original payment through GM review, including parent pools,
  // tracked uses and Boons. Stage indirect edits (transfers or incoming
  // effects) in an isolated room, then publish that exact result once.
  const entering=cmd.type==='order' && cmd.mode==='start' && !encounterStarted(room.round,!!room.turn,room.actors)
  const held=room.actors.filter(a=>!entering && a.review?.gmRoll &&
    !(cmd.type==='gm-critical' && cmd.id===a.id) &&
    // A legacy request may already lack funds. The GM can restore the
    // original resources without altering the stored die or declaration.
    !(key===room.gmKey && !a.review.gmRoll.reserved && cmd.type==='play' && cmd.id===a.id))
  if(held.length && cmd.type!=='end'){
    const trial=structuredClone(room)
    executeCommand(trial,key,structuredClone(cmd))
    for(const before of held){
      const after=trial.actors.find(a=>a.id===before.id)
      check(after && reserved(before,room.zones)===reserved(after,trial.zones),'Resources are reserved. Awaiting GM Choice.')
    }
    const actors=trial.actors.map(next=>{
      const prior=room.actors.find(a=>a.id===next.id)
      if(!prior)return next
      for(const field of Object.keys(prior))if(!(field in next))Reflect.deleteProperty(prior,field)
      return Object.assign(prior,next)
    })
    Object.assign(room,trial,{actors})
    return
  }
  executeCommand(room,key,cmd)
}
function reserved(actor:Participant,zones:Room['zones']){
  const play=combatProjection(actor,zones)
  return JSON.stringify([actor.sheet,play.root,play.independent])
}
function executeCommand(room: Room, key: string, cmd: Command) {
  resumeTurn(room)
  const projected=room.zones?.length
  const conscious=room.actors.filter(a=>!a.play?.root.defeated)
  if(projected)for(const actor of room.actors)actor.play=combatProjection(actor,room.zones)
  try{applyRoomCommand(room,key,cmd)}
  finally{if(projected)for(const actor of room.actors)actor.play=combatProjection(actor)}
  const active=room.actors.find(a=>a.id===room.turn)
  if(active)grantAutonomous(active,room.round)
  for(const a of conscious)if(a.play?.root.defeated&&room.actors.includes(a))releaseControl(room,a)
  for(const actor of room.actors){
    if(!actor.play)continue
    const next=settleUnavailable(actor.play,room.actors,room.zones??[],actor.id)
    if(next===actor.play)continue
    update(actor,()=>next)
    for(const {id,state} of [{id:undefined,state:next.root},...next.independent]){
      for(const use of state.skillUses??[]){
        const k=skillUseKey(use.id,id,use.useId)
        if(use.result)delete actor.targets[k]
        else if(use.combat||use.removal)actor.targets[k]=[...new Set([...(use.combat?.remaining??[]),...(use.removal?.targets??[])])]
      }
    }
  }
}
function applyRoomCommand(room: Room, key: string, cmd: Command, deciding=false) {
  const gm = room.gmKey === key
  if(cmd.type==='gm-critical'){
    check(gm,'Only the GM may choose this Critical outcome.')
    const actor=room.actors.find(a=>a.id===cmd.id)
    const request=actor?.review?.gmRoll
    check(actor&&request&&request.command.useId===cmd.useId,'Review the pending roll.')
    check(!!cmd.choice&&request.options.includes(cmd.choice),'Choose a Critical outcome.')
    const pay=request.command
    applyRoomCommand(room,key,{...pay,entry:{...pay.entry!,choice:cmd.choice},payment:cmd.choice==='No Effort'?'critical':pay.payment},true)
    delete actor.review!.gmRoll
    actor.revision++
    return
  }
  if(cmd.type==='transfer'||cmd.type==='answer-transfer')return processTransfer(room,key,cmd)
  if(cmd.type==='zone'){
    check(gm,'Only the GM can manage Environmental Zones.')
    storeZone(room,cmd.zone)
  }else if(cmd.type==='position'){
    throw new Error('Choose a Combat Zone during Deployment.')
  }else if (cmd.type === 'add') {
    const record = cmd.sheet
    check(isId(record?.id) && typeof record.name === 'string' && record.name.trim() && record.name.length <= 300 &&
      isCharacterSheet(record.sheet) && (!record.play || isPlayState(record.play, record.sheet)), 'Choose a valid sheet.')
    const enemy = isEnemy(record.sheet.sheetType)
    check(Number.isInteger(cmd.quantity) && cmd.quantity >= 1 && cmd.quantity <= 30, 'Check the quantity.')
    if (enemy) check(gm, 'Only the GM adds enemies.')
    else {
      check(cmd.quantity === 1, 'Add one Character at a time.')
      if (gm) check(!Object.values(room.hostCharacters ?? {}).includes(record.id), 'This Character is already in combat.')
      else check(!room.actors.some(a => room.owners[a.id] === key && !isEnemy(a.sheet?.sheetType)), 'Each player joins with one Character.')
    }
    check(room.actors.length + cmd.quantity <= 60, 'This encounter is full.')
    const started = encounterStarted(room.round, !!room.turn, room.actors)
    const initial = resolveCorePlay(combatPlay(record.play,enemy,!started),record.sheet)
    const now = new Date().toISOString()
    for (let n = 0; n < cmd.quantity; n++) {
      const returning = !enemy && room.departed?.find(d => d.source === record.id && d.owner === key)
      const id = returning ? returning.id : crypto.randomUUID()
      if (returning) room.departed = room.departed!.filter(d => d !== returning)
      const number = (room.numbers[record.id] ?? 0) + 1
      if (enemy) room.numbers[record.id] = number
      else if (gm) room.hostCharacters = { ...room.hostCharacters, [id]: record.id }
      room.actors.push({id, sourceRevision:record.revision,sourceUpdated:record.updatedAt,name: record.name + (enemy ? ' ' + number : ''), sheet: record.sheet,
        play: restoreChecks(initial,record.sheet,returning ? returning.history : undefined), createdAt: now, updatedAt: now, revision: returning ? returning.revision + 1 : 1,
        ...((room.reactionMode || started || returning || room.waitingDelays) && {review:{
          ...(returning && returning.history), reactionMode:room.reactionMode,
          ...(room.waitingDelays && {former:room.waitingDelays}),
          ...(started && {arriving:true, returning:!!returning})}}),
        initiative: 0, pendingInitiative:true, surprise: false, tie: room.actors.length, targets: {}})
      delete room.waitingDelays
      room.sources={...room.sources,[id]:record.id}
      room.owners[id] = key
    }
  } else if(cmd.type==='turn-task'){
    if(cmd.action==='reaction-mode'){
      check(gm,'Only the host can change Reaction mode.')
      check(isReactionMode(cmd.mode)&&cmd.round===room.round,'Review the Reaction mode.')
      if(room.actors.length) complete(room,cmd)
      room.reactionMode=cmd.mode
      return
    }
    check(gm||room.owners[cmd.id]===key,'Only the owner or host can complete this task.')
    if(cmd.action==='reaction-pass'&&cmd.others)check(gm||cmd.others.every(id=>room.owners[id]===key),'Only the host can pass for another player.')
    if(cmd.action==='release-former' || cmd.action==='complete' && room.actors.find(a=>a.id===cmd.id)?.review?.former?.some(f=>f.key===cmd.key))
      check(gm,'Only the GM can resolve a former combatant’s delay.')
    check(cmd.action!=='adjudicate'||gm,'Only the GM can settle a changed event.')
    check(cmd.action!=='side'||gm,'Only the host can change sides.')
    complete(room,cmd)
  } else if (cmd.type === 'advance') {
    check(gm && room.actors.length, 'Only the GM can advance a populated encounter.')
    advanceTurn(room,cmd)
  } else if (cmd.type === 'order') {
    check(gm,'Only the GM can set Initiative.')
    confirmOrder(room,cmd)
  } else if (cmd.type === 'remove') {
    check(gm || room.owners[cmd.id] === key, 'You can only remove your own combatant.')
    const removed = room.actors.find(a => a.id === cmd.id)
    const source = room.sources?.[cmd.id]
    const active=encounterStarted(room.round,!!room.turn,room.actors)
    removeTurn(room,cmd.id)
    if (removed && source && !isEnemy(removed.sheet?.sheetType))
      room.departed = [...room.departed ?? [], {source,owner:room.owners[cmd.id],id:cmd.id,revision:removed.revision,history:active?returnHistory(removed):undefined}]
    delete room.owners[cmd.id]
    if(room.sources){room.sources={...room.sources};delete room.sources[cmd.id]}
    if(room.transfers)room.transfers=room.transfers.filter(t=>t.status!=='pending'||(t.id!==cmd.id&&t.to!==cmd.id))
    if (room.hostCharacters?.[cmd.id]) {
      room.hostCharacters = { ...room.hostCharacters }
      delete room.hostCharacters[cmd.id]
    }
  } else if (cmd.type === 'end') {
    check(gm, 'Only the GM can end this encounter.')
  } else {
    const actor = room.actors.find(a => a.id === cmd.id)
    check(actor?.sheet && (gm || room.owners[actor.id] === key), 'You can change only your own combatant.')
    check(!actor.review?.arriving, 'Complete Deployment first.')
    const deployed=encounterStarted(room.round,!!room.turn,room.actors)
    const deploying = room.round===1 && deployed
    if(cmd.type==='flaw-event'){
      check(actor.revision===cmd.revision,'Review the current Flaw event.')
      check(!cmd.owner || actor.sheet.skills.some(s=>s.id===cmd.owner && s.function==='Independent'),'Independent Skill is unavailable.')
      update(actor,p=>editEntity(p,cmd.owner,s=>decideFlaw(actor.sheet!,s,cmd.owner,cmd.decision)))
    } else if (cmd.type === 'activation') {
      check(!deploying,'Declare active Boons through Deployment.')
      const owner = actor.sheet.skills.find(s => s.id === cmd.owner)
      check(!cmd.owner || owner?.function === 'Independent','Independent Skill is unavailable.')
      check(!cmd.owner || availableTarget(actor,cmd.owner),'Deploy this Independent before activating Boons.')
      check(actor.revision === cmd.revision,'Review activation on the current sheet.')
      update(actor,p=>activate(actor.sheet!,p,owner?.function === 'Independent' ? owner : undefined,cmd.choice))
    } else if (cmd.type === 'play') {
      check(isPlayState(cmd.play, actor.sheet), 'Invalid combat sheet update.')
      check((deployed && !deploying) || (!cmd.play.root.ap && !cmd.play.independent.some(i=>i.state.ap)),
        'Action Points stay at 0 during Deployment.')
      const play = resolveCorePlay(actor.play ?? emptyPlay(), actor.sheet)
      for (const entity of [undefined,...actor.sheet.skills.filter(s=>s.function==='Independent')]) {
        const effects = entityPlay(cmd.play,entity?.id).effects
        for (const group of activationGroups(actor.sheet,play,entity)) for (const source of group.boons) {
          const next = effects.find(e=>e.id===source.id)
          check(next && source.active===next.active && (source.active || next.current===source.current),'Manage these Boons through Activated.')
        }
      }
      checkRemovedAP(actor.review,play,cmd.play)
      // Generic sheet edits cannot create or rewrite a paid combat declaration.
      for(const [owner,state] of [[undefined,cmd.play.root] as const,...cmd.play.independent.map(i=>[i.id,i.state] as const)]){
        const previous=entityPlay(actor.play??emptyPlay(),owner)
        if(previous.compelTurn&&state.compelTurn===undefined&&!previous.compelTurn.length)state.compelTurn=[]
        if(JSON.stringify(previous.compelTurn)!==JSON.stringify(state.compelTurn)){
          const name=state.compelTurn?.at(-1)?.recorded.at(-1)
          const choice=priorityChoices(previous.effects).find(g=>g.id.endsWith('compel-x'))?.active.find(g=>g.name===name)
          check(choice&&actor.id===room.turn,'Review the active compulsion.')
          const entity=actor.sheet.skills.find(s=>s.id===owner)
          const expected=confirmCompel(previous,choice.key,permanentSources(actor.sheet,coreReference,entity?.function==="Independent"?entity:undefined))
          const summary=(s:typeof previous)=>JSON.stringify([s.compelTurn,compelSources(s.effects).filter(e=>!e.id.startsWith('environment/')).map(e=>[e.id,s.effects.find(x=>x.id===e.id)?.current])])
          check(summary(expected)===summary(state),'Review the recorded fulfillments.')
        }
        check(JSON.stringify(previous.stuntedFreeUses??[])===JSON.stringify(state.stuntedFreeUses??[]),'Free uses reset on your turn.')
        check(JSON.stringify(previous.skillUses??[])===JSON.stringify(state.skillUses??[]),'Pay and resolve through Use Skill.')
      }
      update(actor, () => zonePlay(cmd.play,room.zones??[],actor.position,actor.review?.children))
    } else {
      const owner = actor.sheet.skills.find(s => s.id === cmd.owner && s.function === 'Independent')
      check(!cmd.owner || owner?.function === 'Independent', 'Independent Skill is unavailable.')
      const independent = owner?.function === 'Independent' ? owner : undefined
      const printed = availableSkills(actor.sheet.skills, independent).find(s => s.id === cmd.skill)
      check(printed && (['Action','Reaction','Expertise'].includes(printed.function)), 'Choose a rollable Skill.')
      const expertise=printed.function==='Expertise'
      if(expertise && 'targets' in cmd)check(Array.isArray(cmd.targets)&&!cmd.targets.length,'Expertise Skills cannot target.')
      const key = skillUseKey(printed.id, cmd.owner, cmd.useId)
      let roll:Parameters<typeof paySkill>[10]
      let prepared
      if(cmd.type==='release-delay'||cmd.type==='release-removal'){
        const paid=pendingUse(entityPlay(actor.play??emptyPlay(),cmd.owner),cmd.skill,cmd.useId)
        const delay=cmd.type==='release-delay'?paid?.combat?.delay:paid?.removal?.delay
        check(paid&&delay&&(!deployed ? !/^start of your turn after/i.test(delay.when) : !waitingForDelay(paid,room.round,actor.surprise,room.turn===actor.id)),'Review the declared timing.')
        const source=actor.id+(cmd.owner?'/'+cmd.owner:'')
        let failed=false
        let selected=expertise && paid.roll && paid.useId ? {...paid,expertise:true as const,declared:undefined} : paid
        let redirect=cmd.interpose
        if(delay.deferred && !expertise){
          const rules=eligibility(paid.deferredTags?{...printed,tags:paid.deferredTags}:printed,room.actors,source,false,paid.reactionTrigger,room.zones,true,{removal:paid.removal})
          failed=!rules.hasEligible&&cmd.targets.length===0
          const issue=!failed&&rules.problem(cmd.targets,true)
          check(!issue,issue||'Choose eligible targets.')
          const role=rules.roleFor(cmd.targets,cmd.reactionRole)
          if(role)selected={...paid,reactionRole:role}
          if(rules.automatic)redirect=!!delayedInterpose(room.actors,selected,source,cmd.targets)
        }
        const declaration=redirect?declareDelayedInterpose(room.actors,selected,source,cmd.targets):selected
        const next=failed?failDeferred(paid,room.round):cmd.type==='release-delay'
          ? releaseDelayed(declaration,source,cmd.targets,targetDetails(room.actors),room.round,cmd.compulsion)
          : releaseRemoval({...declaration,eventRound:room.round,...(delay.deferred&&{declared:cmd.targets})},source,cmd.targets,cmd.picks,room.actors,room.zones??[],cmd.compulsion)
        update(actor,p=>editEntity(p,cmd.owner,s=>replaceUse(s,next)))
        if(next.result)delete actor.targets[key]
        else if(cmd.type==='release-delay')actor.targets[key]=next.combat!.remaining
        else if(delay.deferred)actor.targets[key]=[...cmd.targets]
        return
      }
      if(cmd.type==='resolve-removal'){
        const paid=pendingUse(entityPlay(actor.play??emptyPlay(),cmd.owner),cmd.skill,cmd.useId)
        check(paid?.removal,'This Remove use is no longer pending.')
        requireResponses(room.actors,room.round,paid.useId,room.zones)
        checkReactions(room.actors,paid,actor.id+(cmd.owner?'/'+cmd.owner:''))
        resolveRemoval(room,actor,paid,cmd,update)
        if(!pendingUse(entityPlay(actor.play!,cmd.owner),cmd.skill,cmd.useId))delete actor.targets[skillUseKey(cmd.skill,cmd.owner,paid.useId)]
        return
      }
      if (cmd.type === 'pay' || cmd.type === 'combat-pay') {
        check(availableTarget(actor,cmd.owner),cmd.owner ? 'Deploy this Independent before using a Skill.' : 'This combatant has been removed from combat.')
        check(!deploying || cmd.payment==='deployment','Wait until Deployment ends.')
        if(expertise){
          check(deciding || !room.turn || room.turn===actor.id,'Wait until your turn.')
          check(cmd.type==='combat-pay' && cmd.entry && cmd.useId && cmd.assistedRemove && !cmd.triggerId &&
            !cmd.interpose && !cmd.reactionRole && !cmd.picks?.length,'Review the Expertise roll.')
        }
        if(cmd.payment==='deployment'){
          check(room.round===1&&room.actors.find(a=>a.id===room.turn)?.review?.closing&&skillsFor(actor).some(s=>s.available&&s.skill.id===cmd.skill&&s.owner?.id===cmd.owner),'This Deployment use is unavailable.')
          check(cmd.targets.every(id=>room.actors.some(b=>b.id===id.split('/')[0]&&allies(actor,b))),'Target yourself or an ally.')
        }
        const lost = lostRewards(coreReference, availableSkills(actor.sheet.skills, independent), entityPlay(actor.play ?? emptyPlay(), cmd.owner))
        check(!lost.has(printed.id), 'This Reward is expended.')
      }
      if (cmd.type === 'combat-pay') {
        const base = skillBase(printed, skillCost(coreReference, printed), actor.sheet, 'display').total
        const state = entityPlay(resolveCorePlay(actor.play ?? emptyPlay(), actor.sheet), cmd.owner)
        const total = modifiedTotal(base, printed, state.effects, conditionCatalogKey).total
        prepared = prepareCombatUse(printed, cmd.stunt, cmd.damageId, total, cmd.targets, room.zones?.map(zone => zone.id),cmd.timing)
        if(cmd.assistedRemove){
          const self=actor.id+(cmd.owner?'/'+cmd.owner:'')
          const adjusted=declaredTotal(total,printed,prepared.skill,self,state.effects,cmd.targets,cmd.picks??[],!!cmd.timing?.deferred,cmd.difficulty,cmd.otherTarget)
          let rollBase=adjusted
          if(prepared.combat&&prepared.combat.total!==null){
            prepared.combat.total+=(adjusted??0)-(total??0)
            if (!Number.isSafeInteger(prepared.combat.total)) throw new Error('Invalid Skill Total.')
            rollBase=prepared.combat.total
          }
          if(cmd.entry)roll={sheet:actor.sheet,entry:cmd.entry,base:rollBase,
            ignored:[...ignoredBanes(prepared.skill,self,state.effects,cmd.targets,cmd.picks??[],!!cmd.timing?.deferred)]}
        }
      }
      const skill=prepared?.skill??printed
      if (cmd.type === 'pay'||cmd.type==='combat-pay') {
        const user = entityPlay(actor.play!, independent?.id)
        const reason = skillRestriction(skill, user, coreReference, () => defeatLimit(actor.sheet!, user, independent))
        if (reason) throw new Error(reason)
        check(deciding || !actor.review?.gmRoll,'Awaiting GM Choice')
        const triggerId=cmd.type==='combat-pay'?cmd.triggerId:undefined
        if(triggerId&&!deciding)check(!room.actors.some(a=>a.review?.gmRoll?.command.triggerId===triggerId),'Awaiting GM Choice')
        if(skill.function==='Reaction'&&room.turn&&!deciding&&
          (reactionMode(room.actors)!=='Manual'||skill.tags.some(t=>t.reference?.definitionId==='restriction.automatic')))
          check(triggerId,'Choose a recorded trigger.')
        let role=cmd.type==='combat-pay'?cmd.reactionRole:undefined
        let redirect=cmd.type==='combat-pay'&&cmd.interpose
        const liveTrigger=triggerId&&skill.function==='Reaction'?reactionEvents(room.actors,room.round,skill,actor.id+(cmd.owner?'/'+cmd.owner:'')).find(e=>e.id===triggerId)?.trigger:undefined
        // Existing rooms may already have lost the triggering combatant.
        // Only the GM replay of an accepted roll can use its frozen declaration.
        const trigger=liveTrigger??(deciding && triggerId ? actor.review?.gmRoll?.trigger ??
          {source:triggerId,recipients:cmd.targets} : undefined)
        check(!triggerId||trigger&&roll&&cmd.useId&&(cmd.targets.length||cmd.type==='combat-pay'&&cmd.timing?.deferred),'Review the trigger event.')
        const removal=cmd.type==='combat-pay'&&cmd.assistedRemove?declareRemoval(skill,cmd.targets,cmd.picks??[],cmd.timing,targetLimit(skill),room.actors,room.zones??[]):undefined
        const available = [...targetDetails(room.actors),...(removal?(room.zones??[]).filter(z=>z.active&&z.interactible).map(z=>({key:z.id,name:z.name})):[])]
        check(Array.isArray(cmd.targets) && cmd.targets.length <= targetLimit(skill) && new Set(cmd.targets).size === cmd.targets.length &&
          (deciding || cmd.targets.every(t => available.some(a => a.key === t))), 'Choose eligible encounter targets.')
        if(!deciding && !expertise){
          const rules=eligibility(skill,room.actors,actor.id+(cmd.owner?'/'+cmd.owner:''),cmd.payment==='deployment',trigger,room.zones)
          const issue=cmd.type==='combat-pay'&&cmd.timing?.deferred ? rules.triggerProblem : rules.problem(cmd.targets,true)
          check(!issue,issue||'Choose eligible targets.')
          role=rules.roleFor(cmd.targets,role)
          if(cmd.type==='combat-pay'){
            const legal=rules.canInterpose && !cmd.timing?.deferred &&
              !!interposePreview(room.actors,triggerId,actor.id+(cmd.owner?'/'+cmd.owner:''),cmd.targets,role)
            if(rules.automatic)redirect=legal
            else if(redirect)check(legal,'Review Interpose.')
          }
        }
        if(!gm && printed.tags.some(t=>t.reference?.definitionId==='restriction.automatic')){
          check(cmd.type==='combat-pay'&&roll&&cmd.useId&&isId(cmd.useId),'Enter the D100 result.')
          check(!actor.review?.gmRoll,'Awaiting GM Choice')
          const plan=skillCostPlan(skill,actor.play!,independent,cmd.payment,cmd.pool,false,undefined,!deployed)
          const cost=effortAfterCosts(plan,actor.sheet,actor.play!,independent)
          const rolled=evaluateRoll(roll.entry,roll.base,entityPlay(resolveCorePlay(actor.play??emptyPlay(),actor.sheet),cmd.owner),skill,roll.ignored,cost)
          if(rolled.crit){
            if(!cmd.timing?.deferred)declareCompulsion(skillEffectOptions(skill,[]),cmd.compulsion)
            check(cost.available,'Review the current resources.')
            check(!cmd.entry?.choice&&cmd.payment!=='critical','Only the GM may choose this Critical outcome.')
            actor.review={...actor.review,gmRoll:{reserved:true,command:structuredClone({...cmd,reactionRole:role,interpose:redirect}),...(trigger&&{trigger:{source:trigger.source,recipients:trigger.recipients}}),name:skill.name,options:rolled.options,degrees:rolled.deg}}
            actor.revision++
            return
          }
        }
        update(actor, p => paySkill(p, skill, independent, cmd.payment, cmd.pool,prepared?.combat,removal,cmd.useId,
          room.round,cmd.type==='combat-pay'?cmd.rollMode:undefined,roll,cmd.targets,trigger,triggerId,redirect,cmd.type==='combat-pay'?cmd.compulsion:undefined,role,!deployed))
        const pending = entityPlay(actor.play!, cmd.owner).skillUses?.find(u => u.id === skill.id && u.useId===cmd.useId)
        const self = actor.id + (cmd.owner ? '/' + cmd.owner : '')
        check(cmd.targets.every(t => pending?.range === 'self' ? t === self : pending?.range !== 'others' || t !== self), 'Check the Skill range.')
        if (pending?.result && cmd.targets.length) {
          const names = cmd.targets.map(id => available.find(target => target.key === id)?.name??'No Longer Available')
          update(actor, p => editEntity(p, cmd.owner, s => replaceUse(s, {...pending,
            result: {title: 'Cost Paid', detail: 'Target' + (names.length > 1 ? 's' : '') + ' · ' + names.join(', ') + '. Resolve at the table.'}})))
        } else if (pending && !pending.result) actor.targets[key] = [...cmd.targets]
      } else {
        const use = pendingUse(entityPlay(actor.play!, cmd.owner),skill.id,cmd.useId)
        check(use && !use.result && !use.removal, 'This Skill has already been resolved.')
        requireResponses(room.actors,room.round,use.useId,room.zones)
        checkReactions(room.actors,use,actor.id+(cmd.owner?'/'+cmd.owner:''),cmd.type==='combat-resolve'?cmd.input:undefined)
        if(use.expertise){
          check(cmd.type==='resolve'&&cmd.mode==='table'&&!cmd.target,'Review the pending Expertise roll.')
          const resolved=resolveExpertise(use,room.actors,actor.id+(cmd.owner?'/'+cmd.owner:''))
          update(actor,p=>editEntity(p,cmd.owner,s=>replaceUse(s,resolved)))
          delete actor.targets[key]
          return
        }
        let result: SkillResolution = {title: cmd.type==='resolve' && cmd.mode === 'miss' ? 'No Effect' : 'Resolved at the Table', detail: 'Cost paid.'}
        if(cmd.type==='combat-resolve'){
          check(use.combat,'This use needs the original resolution.')
          const input=cmd.input
          const effective=interposed(room.actors,use,actor.id+(cmd.owner?'/'+cmd.owner:''))
          check(input.mode!=='table'&&effective.combat!.remaining.includes(input.target),'Choose a declared target.')
          const [targetId,child]=input.target.split('/')
          const dest=room.actors.find(a=>a.id===targetId)
          const sub=dest?.sheet?.skills.find(s=>s.id===child&&s.function==='Independent')
          const recipient=dest&&availableTarget(dest,child)&&(!child||sub?.function==='Independent')?{key:input.target,name:sub?dest.name+' · '+sub.name:dest.name,sheet:dest,owner:sub?.function==='Independent'?sub:undefined}:undefined
          const {apply,acknowledge,destination}=resolveUse(effective,recipient,actor.id+(cmd.owner?'/'+cmd.owner:''),input,room.round,actor.surprise)
          if(apply&&dest&&dest!==actor)update(dest,apply)
          if(destination&&dest)place(dest,child,destination)
          update(actor,p=>acknowledge(apply&&dest===actor?apply(p):p,cmd.owner))
          actor.targets[key]=effective.combat!.remaining.filter(k=>k!==input.target)
          if(!actor.targets[key].length)delete actor.targets[key]
          return
        }
        check(cmd.type==='resolve'&&!use.combat,'Resolve this use with FDoS.')
        if (cmd.mode === 'apply') {
          const remaining = actor.targets[key] ?? []
          check(remaining.includes(cmd.target) && Number.isSafeInteger(cmd.amount) && cmd.amount > 0, 'Choose a declared target and enter the Magnitude.')
          const [id, child] = cmd.target.split('/')
          const dest = room.actors.find(a => a.id === id)
          const sub = dest?.sheet?.skills.find(s => s.id === child && s.function === 'Independent')
          check(dest?.sheet && availableTarget(dest,child) && (!child || sub?.function === 'Independent'), 'This target left the encounter.')
          const option = skillEffectOptions(skill).find(e => e.id === cmd.option)
          check(option && use.options.some(e => e.id === option.id), 'Choose an effect from this Skill.')
          const kind = conditionTargetKind(option.catalog?.definitionId)
          const required = kind || (option.automation && !option.automation.incoming && option.automation.target !== 'all')
          const independent = sub?.function === 'Independent' ? sub : undefined
          const choices = conditionTargets(skillTargets(availableSkills(dest.sheet.skills, independent), independent), option.automation, kind)
          const tag = skill.tags.find(t => t.id === option.id)
          const bound = option.variable && resolveSkillTarget(option.variable, choices, tag?.reference?.definitionId)
          const selected = choices.find(t => t.id === (bound || cmd.binding))
          check(!required || selected, 'Choose an affected Skill or Tag.')
          const variable = !required && option.name.includes(' X') && !option.variable
          check(!variable || cmd.binding.trim(), 'Enter the variable.')
          const effect = applyIncomingModifiers({...option, id: crypto.randomUUID(), current: cmd.amount,
            ...(option.automation?.basis === 'starting' && {startingMagnitude: cmd.amount}),
            ...(required && selected && {target: selected.id, variable: selected.label}), ...(variable && {variable: cmd.binding.trim()})},
            entityPlay(dest.play!, child).effects)
          if (frozenBoon(effect, entityPlay(dest.play!, child).effects)) effect.current=0
          update(dest, p => editEntity(p, child, s => receiveCondition(dest.sheet!,s,child,effect)))
          const name = targetDetails([dest]).find(t => t.key === cmd.target)!.name
          result = {title: effectDisplayName(effect) + (effect.current ? ' Applied' : ' Prevented'), recipient: name, magnitude: effect.current}
          actor.targets[key] = remaining.filter(t => t !== cmd.target)
          if (actor.targets[key].length) return
        } else check(cmd.mode === 'miss' || cmd.mode === 'table' && !use.declared?.length && !actor.targets[key]?.length, 'Choose a resolution.')
        delete actor.targets[key]
        update(actor, p => editEntity(p, cmd.owner, s => replaceUse(s, {...use, options: [], result})))
      }
    }
  }
}
