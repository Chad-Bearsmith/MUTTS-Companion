import { grantAutonomous } from '../shared/autonomous'
import { preferredMode } from './reaction-mode'
import { reactionMode } from '../shared/responses'
import {complete,restoreChecks,returnHistory,type ReturnHistory,type Advance,type TaskCommand,type Review} from '../shared/turn-review'
import {joinOnce,hostedElsewhere, saveReturns} from './combat-return'
import {reconcileRecipients} from './reconcile-recipients'

import {advanceTurn,removeTurn,encounterStarted,confirmOrder,type OrderCommand} from '../shared/model'
import {cleanupPlay} from '../library/session-improvement'
import {emptyPlay} from '@mutts/core/domain/play'
import type { Character } from '@mutts/core/domain/character'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { emptySheet } from '@mutts/core/domain/sheet'
import { combatPlay } from '../library/combat-copy'
import { refreshOfficialRules } from '../library/current-rules'
import { resolveCorePlay } from '../library/core'
import { characterStore, combatStore, zoneStore, transferStore, transactStores } from './database'
import {combatProjection} from '../library/environment'
import type {EnvironmentalZone} from '../library/environment'
import { CharacterChangedError } from './characters'

export interface CombatParticipant extends Character {
  initiative?:number;surprise?:boolean;tie?:number
  pendingInitiative?:boolean
  current?:boolean
  round?: number
  position?:number
  review?:Review
  departed?: {source:string; history?:ReturnHistory; id:string; revision:number}[]
  sourceId: string
  sourcePlay?:Character["play"]
  sourceRevision?:number
  sourceUpdated?:string
  number?: number
}

export async function listCombat() {
  return (await combatSnapshot()).actors
}

// Read the roster and Zones in one transaction, including when rechecking a payment.
export function combatSnapshot(): Promise<{actors:CombatParticipant[];zones:EnvironmentalZone[]}> {
  return transactStores([combatStore,zoneStore],'readonly',(tx,done)=>{
    const rows=tx.objectStore(combatStore).getAll()
    const zones=tx.objectStore(zoneStore).getAll()
    zones.onsuccess=()=>done({
      actors:(rows.result as CombatParticipant[]).map(row=>({...refreshOfficialRules(row),play:combatProjection(row,zones.result)})),
      zones:(zones.result as EnvironmentalZone[]).sort((a,b)=>a.name.localeCompare(b.name))
    })
  })
}

export function addToCombat(source: Character, count: number) {
  return joinOnce(source.id,()=>addLocal(source,count))
}
function addLocal(source:Character,count:number){
  const enemy = isEnemy(source.sheet?.sheetType)
  if(!enemy&&hostedElsewhere(source.id))throw new Error('This Character is already in a hosted encounter.')
  if (!enemy && count !== 1) throw new Error('Add one Character at a time.')
  if (!Number.isInteger(count) || count < 1 || count > 30) throw new Error('Choose between 1 and 30 enemies.')
  return transactStores<void>([characterStore, combatStore], 'readwrite', (tx, done, abort) => {
    const store = tx.objectStore(combatStore)
    const read = tx.objectStore(characterStore).get(source.id)
    read.onsuccess = () => {
      if (!read.result || isEnemy(read.result.sheet?.sheetType) !== enemy || read.result.revision !== source.revision) {
        abort(new CharacterChangedError('The library sheet changed. Reopen it before adding it to combat.'))
        return
      }
      const template = refreshOfficialRules(read.result as Character)
      const existing = store.getAll()
      existing.onsuccess = () => {
        const matches = (existing.result as CombatParticipant[]).filter(row => row.sourceId === template.id)
        if (!enemy && matches.some(row => !isEnemy(row.sheet?.sheetType))) {
          abort(new CharacterChangedError('This Character is already in combat.'))
          return
        }
        let number = matches.reduce((max, row) => Math.max(max, row.number ?? 0), 0)
        const now = new Date().toISOString()
        const sheet = template.sheet ?? emptySheet()
        const started = encounterStarted(existing.result[0]?.round ?? 1, existing.result.some(row=>row.current), existing.result)
        const returning = !enemy && (existing.result as CombatParticipant[]).flatMap(r=>r.departed ?? []).find(d=>d.source===template.id)
        const play = restoreChecks(resolveCorePlay(combatPlay(template.play,enemy,!started),sheet),sheet,returning ? returning.history : undefined)
        if (returning) {
          const holder = (existing.result as CombatParticipant[]).find(r=>r.departed?.includes(returning))!
          store.put({...holder, departed:holder.departed!.filter(d=>d!==returning), revision:holder.revision+1})
        }
        for (let i = 0; i < count; i++) {
          number++
          const copy: CombatParticipant = { ...template, pendingInitiative:true, id: returning ? returning.id : crypto.randomUUID(), sourceId: template.id, sourcePlay:enemy?undefined:{...template.play??emptyPlay(),notes:''}, sourceRevision:template.revision, sourceUpdated:template.updatedAt, round: existing.result[0]?.round ?? 1,
            ...(enemy && { number, name: template.name + ' ' + number }), revision: returning ? returning.revision+1 : 1, createdAt: now, updatedAt: now,
            sheet, play, ...(started && {current:false}), review:{...(returning && returning.history),...(started && {arriving:true, returning:!!returning}),reactionMode:existing.result.length ? reactionMode(existing.result) : preferredMode()} }
          store.add(copy)
        }
        done()
      }
    }
  })
}

export function localOrder(rows: CombatParticipant[], zones: EnvironmentalZone[] = []) {
  const sorted = [...rows].sort(
    (a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) || a.id.localeCompare(b.id),
  )
  const turn = rows.find((a) => a.current)?.id ?? null
  return {
    round: rows[0]?.round ?? 1,
    departed:rows.flatMap(a=>a.departed??[]),
    turn,
    zones,
    actors: sorted.map((a, i) => ({
      ...a,
      pendingInitiative: a.pendingInitiative ?? (!turn && a.initiative === undefined),
      play: combatProjection(a,zones),
      initiative: a.initiative ?? 0,
      tie: a.tie ?? i,
      surprise: a.surprise ?? false,
    })),
  }
}

function writeTurns(store: IDBObjectStore, rows: CombatParticipant[], order: ReturnType<typeof localOrder>) {
  for (const row of rows) {
    const current = order.turn === row.id
    const actor = order.actors.find((a) => a.id === row.id)!
    const ledgerChanged=JSON.stringify(actor.departed)!==JSON.stringify(row.departed)
    if (ledgerChanged || actor.revision !== row.revision || Boolean(row.current) !== current || row.round !== order.round) {
      const next = {
        ...row,
        ...(ledgerChanged && {departed:actor.departed}),
        current: order.turn ? current : undefined,
        round: order.round,
        revision: row.revision + 1,
        updatedAt: new Date().toISOString(),
      }
      if (actor.revision !== row.revision) {
        next.play = combatProjection(actor)
        next.review=actor.review
        if(current)grantAutonomous(next,order.round)
        next.position=actor.position
        if (!actor.pendingInitiative) {
          next.initiative = actor.initiative
          next.tie = actor.tie
          next.surprise = actor.surprise
          delete next.pendingInitiative
        }
      }
      store.put(next)
    }
  }
}

export function advanceLocal(expected: CombatParticipant[], command: OrderCommand | Advance | TaskCommand) {
  return transactStores<void>([combatStore, zoneStore], 'readwrite', (tx, done, abort) => {
    const store = tx.objectStore(combatStore)
    const request = store.getAll(),
      zones = tx.objectStore(zoneStore).getAll()
    zones.onsuccess = () => {
      const rows: CombatParticipant[] = request.result
      if (
        !rows.length ||
        rows.length !== expected.length ||
        rows.some((r) => expected.find((e) => e.id === r.id)?.revision !== r.revision)
      )
        return abort(new CharacterChangedError('The turn changed. Review the tracker.'))
      try {
        const order = localOrder(rows.map(refreshOfficialRules), zones.result)
        if (command.type === 'advance') advanceTurn(order,command)
        else if(command.type==="turn-task")complete(order,command)
        else confirmOrder(order, command)
        writeTurns(store, rows, order)
        if(command.type==='turn-task')reconcileRecipients(tx)
        done()
      } catch (error) {
        abort(error instanceof Error ? error : new Error('Review the current Initiative order.'))
      }
    }
  })
}

export function removeFromCombat(row: CombatParticipant) {
  return transactStores<Character[]>([combatStore, characterStore, transferStore,zoneStore], 'readwrite', (tx, done, abort) => {
    const store=tx.objectStore(combatStore)
    const read = store.getAll(), zones=tx.objectStore(zoneStore).getAll()
    zones.onsuccess = () => {
      const rows=read.result as CombatParticipant[]
      const saved=rows.find(a=>a.id===row.id)
      if (!saved || saved.revision !== row.revision) {
        abort(new CharacterChangedError(row.name + ' changed. Review its combat sheet before removing it.'))
        return
      }
      const order=localOrder(rows,zones.result)
      const active=encounterStarted(order.round,!!order.turn,rows)
      try { removeTurn(order,row.id) } catch (error) {
        abort(error instanceof Error ? error : new Error(String(error)))
        return
      }
      // Keep the identity ledger with a surviving local roster row, never with a library sheet.
      const survivors=rows.filter(a=>a.id!==row.id)
      const holder=survivors[0]
      if(holder && (saved.departed || !isEnemy(saved.sheet?.sheetType))){
        holder.departed=[...holder.departed??[],...saved.departed??[]].filter(d=>d.id!==saved.id)
        if(!isEnemy(saved.sheet?.sheetType))holder.departed.push({id:saved.id,source:saved.sourceId,revision:saved.revision,history:active?returnHistory(saved):undefined})
        const anchor=order.actors.find(a=>a.id===holder.id)!
        anchor.departed=holder.departed
        anchor.revision++
      }
      writeTurns(store,survivors,order)
      store.delete(row.id)
      reconcileRecipients(tx)
      const returns:Parameters<typeof saveReturns>[1]=isEnemy(saved.sheet?.sheetType)?[]:[
        {...saved,departure:!active?'staging':holder?'active':undefined}]
      if(!holder && active)returns.push(...(saved.departed??[]).map(cleanupDeparture))
      saveReturns(tx,returns,done,abort)
    }
  })
}

// Read the stored copies so projected Environmental effects never get persisted.
export function cleanupParticipants(expected:CombatParticipant[]){
  return transactStores<void>([combatStore,zoneStore],'readwrite',(tx,done,abort)=>{
    const store=tx.objectStore(combatStore)
    const read=store.getAll()
    read.onsuccess=()=>{
      const stored=read.result as CombatParticipant[]
      for(const selection of expected){
        const row=stored.find(r=>r.id===selection.id)
        if(!row?.sheet || row.revision!==selection.revision){
          abort(new CharacterChangedError('A participant changed. Review cleanup again.'))
          return
        }
        const state=resolveCorePlay(row.play??emptyPlay(),row.sheet)
        store.put({...row,revision:row.revision+1,play:cleanupPlay(state,row.sheet,false)})
      }
      reconcileRecipients(tx)
      done()
    }
  })
}

function cleanupDeparture(d:{id:string;source:string}){
  return {cleanupOnly:true as const,combatId:d.id,sourceId:d.source,id:crypto.randomUUID()}
}

export function endCombat(expected: CombatParticipant[], zones:EnvironmentalZone[]=[]) {
  return transactStores<Character[]>([combatStore,zoneStore,characterStore,transferStore], 'readwrite', (tx, done, abort) => {
    const store=tx.objectStore(combatStore), saved=tx.objectStore(zoneStore)
    const all=saved.getAll()
    all.onsuccess=()=>{
      const active=(all.result as EnvironmentalZone[]).filter(z=>z.active)
      if(active.length!==zones.length || active.some(z=>!zones.some(old=>old.id===z.id && old.revision===z.revision)))return abort(new Error('Environmental Zones changed. Review the encounter again.'))
      for(const z of active)saved.put({...z,active:false,revision:z.revision+1})
    }
    const read = store.getAll()
    read.onsuccess = () => {
      const revisions = new Map(expected.map(row => [row.id, row.revision]))
      if (read.result.length !== revisions.size || read.result.some(row => revisions.get(row.id) !== row.revision)) {
        abort(new CharacterChangedError('The encounter changed. Review the current participants before ending combat.'))
        return
      }
      const characters=(read.result as CombatParticipant[]).filter(row=>!isEnemy(row.sheet?.sheetType))
      const departed=(read.result as CombatParticipant[]).flatMap(r=>r.departed??[]).map(cleanupDeparture)
      saveReturns(tx,[...characters,...departed],records=>{store.clear();done(records)},abort)
    }
  })
}

export function notifyCombat() {
  if (typeof BroadcastChannel !== 'function') return
  const channel = new BroadcastChannel('mutts-combat')
  channel.postMessage('changed')
  channel.close()
}
