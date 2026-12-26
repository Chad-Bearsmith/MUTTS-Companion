import {saveReturns} from './combat-return'
import {reconcileRecipients} from './reconcile-recipients'
import {advanceTurn,nextRound,removeTurn,recheckOrder,initiativeChange,type InitiativeEntry} from '../shared/model'
import {applyPlayChange} from './characters'
import {cleanupPlay} from '../library/session-improvement'
import {emptyPlay} from '@mutts/core/domain/play'
import type { Character } from '@mutts/core/domain/character'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { emptySheet } from '@mutts/core/domain/sheet'
import { combatPlay } from '../library/combat-copy'
import { refreshOfficialRules } from '../library/current-rules'
import { resolveCorePlay } from '../library/core'
import { characterStore, combatStore, zoneStore, transferStore, transactStores } from './database'
import {zonePlay} from '../library/environment'
import type {EnvironmentalZone} from '../library/environment'
import { CharacterChangedError } from './characters'

export interface CombatParticipant extends Character {
  initiative?:number;surprise?:boolean;tie?:number
  current?:boolean
  round?: number
  position?:number
  sourceId: string
  sourceRevision?:number
  sourceUpdated?:string
  number?: number
}

export function listCombat(): Promise<CombatParticipant[]> {
  return transactStores([combatStore,zoneStore],'readonly',(tx,done)=>{
    const rows=tx.objectStore(combatStore).getAll()
    const zones=tx.objectStore(zoneStore).getAll()
    zones.onsuccess=()=>done((rows.result as CombatParticipant[]).map(row=>({...refreshOfficialRules(row),play:zonePlay(row.play,zones.result,row.position)})))
  })
}

export function addToCombat(source: Character, count: number) {
  const enemy = isEnemy(source.sheet?.sheetType)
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
        const play = resolveCorePlay(combatPlay(template.play, enemy), sheet)
        for (let i = 0; i < count; i++) {
          number++
          const copy: CombatParticipant = { ...template, id: crypto.randomUUID(), sourceId: template.id, sourceRevision:template.revision, sourceUpdated:template.updatedAt, round: existing.result[0]?.round ?? 1,
            ...(enemy && { number, name: template.name + ' ' + number }), revision: 1, createdAt: now, updatedAt: now,
            sheet, play }
          store.add(copy)
        }
        done()
      }
    }
  })
}

export function localOrder(rows:CombatParticipant[],zones:EnvironmentalZone[]=[]){
  const sorted=[...rows].sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base',numeric:true})||a.id.localeCompare(b.id))
  return {
    round:rows[0]?.round??1,
    turn:rows.find(a=>a.current)?.id??null,
    actors:sorted.map((a,i)=>({...a,play:zones.length?zonePlay(a.play,zones,a.position):a.play,
      initiative:a.initiative??0,tie:a.tie??i,surprise:a.surprise??false})),
  }
}

function writeTurns(store:IDBObjectStore,rows:CombatParticipant[],order:ReturnType<typeof localOrder>){
  for(const row of rows){
    const current=order.turn===row.id
    if(Boolean(row.current)!==current||row.round!==order.round)
      store.put({...row,current,round:order.round,revision:row.revision+1})
  }
}

export function advanceLocal(expected:CombatParticipant[],skip=false) {
  return transactStores<void>([combatStore,zoneStore], 'readwrite', (tx, done, abort) => {
    const store=tx.objectStore(combatStore)
    const request = store.getAll(), zones=tx.objectStore(zoneStore).getAll()
    zones.onsuccess = () => {
      const rows: CombatParticipant[] = request.result
      if(!rows.length||rows.length!==expected.length||rows.some(r=>expected.find(e=>e.id===r.id)?.revision!==r.revision))
        return abort(new CharacterChangedError('The turn changed. Review the tracker.'))
      const order=localOrder(rows,zones.result)
      if(skip)nextRound(order)
      else advanceTurn(order)
      writeTurns(store,rows,order)
      done()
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
      removeTurn(order,row.id)
      writeTurns(store,rows.filter(a=>a.id!==row.id),order)
      store.delete(row.id)
      reconcileRecipients(tx)
      saveReturns(tx,isEnemy(saved.sheet?.sheetType)?[]:[saved],done,abort)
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
      saveReturns(tx,characters,records=>{store.clear();done(records)},abort)
    }
  })
}

export function notifyCombat() {
  if (typeof BroadcastChannel !== 'function') return
  const channel = new BroadcastChannel('mutts-combat')
  channel.postMessage('changed')
  channel.close()
}

export function saveInitiative(rows:CombatParticipant[],entries:InitiativeEntry[]){
 return transactStores<void>([combatStore,zoneStore],'readwrite',(tx,done,abort)=>{
  const store=tx.objectStore(combatStore)
  const actors=store.getAll(),zones=tx.objectStore(zoneStore).getAll()
  zones.onsuccess=()=>{
   try{
    if(actors.result.length!==entries.length)throw new CharacterChangedError('Review the current Initiative order.')
    const revised:CombatParticipant[]=[]
   for(const saved of actors.result as CombatParticipant[]){
     const entry=entries.find(e=>e.id===saved.id)
     if(!entry||saved.revision!==rows.find(r=>r.id===saved.id)?.revision)throw new CharacterChangedError('Review the current Initiative order.')
     const actor=refreshOfficialRules(saved)
     const change=initiativeChange(actor,entry)
     const play=change?zonePlay(applyPlayChange(zonePlay(actor.play,zones.result,saved.position),actor.sheet??emptySheet(),change,true),[]):actor.play
     revised.push({...saved,play,initiative:entry.initiative,surprise:entry.surprise,tie:entry.tie,revision:saved.revision+1,updatedAt:new Date().toISOString()})
   }
   const order=localOrder(revised,zones.result)
   recheckOrder(order)
   for(const row of revised)store.put({...row,current:order.turn===row.id,round:order.round})
   done()
  }catch(e){abort(e instanceof Error?e:new Error('Could not save Initiative.'))}
  }
 })
}
