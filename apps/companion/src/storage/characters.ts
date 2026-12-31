import {resetDeploymentAP} from '../deployment.ts'
import { grantAutonomous } from '../shared/autonomous.ts'
import { trackCompel, resumeCompel } from '../library/priority.ts'
import {place,type Positioned} from '../shared/movement.ts'
import {reconcileRecipients} from './reconcile-recipients.ts'
import { refreshOfficialRules } from '../library/current-rules.ts'
import { normalizeCharacterName } from '@mutts/core/domain/character'
import type { Character } from '@mutts/core/domain/character'
import { isEnemy, sheetTypeKey } from '@mutts/core/domain/sheet-type'
import type { SheetType } from '@mutts/core/domain/sheet-type'
import { applyDefeatThreshold, emptyPlay } from '@mutts/core/domain/play'
import type { PlayState } from '@mutts/core/domain/play'

import { emptyIndependentBuild, emptySheet, sheetPackLocks } from '@mutts/core/domain/sheet'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { conditionCatalogKey, coreReference, resolveCorePlay } from '../library/core.ts'
import { skillCost } from '@mutts/core/library/build-cost'
import { effectiveThresholds, modifiedTotal, sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'
import type {EnvironmentalZone} from '../library/environment.ts'
import {combatProjection} from '../library/environment.ts'
import { characterStore, combatStore, zoneStore, transferStore, transact, transactStores } from './database.ts'

export class SheetValidationError extends Error {}
export class CharacterChangedError extends Error {}

function libraryRecord(record:Character) {
  const current=refreshOfficialRules(record)
  return current.play && !current.play.manualCombat ? {...current,play:resetDeploymentAP(current.play)} : current
}
export function getCharacter(id: string): Promise<Character | undefined> {
  return transact<Character | undefined>(characterStore, 'readonly', (store, done) => {
    const request = store.get(id)
    request.onsuccess = () => done(request.result && libraryRecord(request.result))
  })
}

export function listCharacters(): Promise<Character[]> {
  return transact<Character[]>(characterStore, 'readonly', (store, done) => {
    const request = store.getAll()
    request.onsuccess = () => done((request.result as Character[]).map(libraryRecord))
  })
}

export async function createCharacter(input: string, sheetType?: SheetType): Promise<Character> {
  const now = new Date().toISOString()
  const character: Character = {
    id: crypto.randomUUID(),
    name: normalizeCharacterName(input),
    revision: 1,
    createdAt: now,
    updatedAt: now,
    sheet: {
      ...emptySheet(),
      ...(sheetType && { sheetType }),
      ...(isEnemy(sheetType) && {
        enemyProfile: { tier: 'Basic', threat: 'Foe' }
      }),
    },
  }

  if (typeof sheetType === 'object') throw new SheetValidationError('New sheets use Character or Enemy rules.')
  return transact(characterStore, 'readwrite', (store, done) => { store.add(character); done(character) })
}

function changeCharacter<T>(
  record: Pick<Character, 'id'> & { revision?: number },
  change: (current: Character, store: IDBObjectStore) => T,
): Promise<T> {
  return transact(characterStore, 'readwrite', (store, done, abort) => {
    const request = store.get(record.id)
    request.onsuccess = () => {
      const saved: Character | undefined = request.result
      if (!saved || (record.revision !== undefined && saved.revision !== record.revision)) {
        abort(new CharacterChangedError(saved ? 'This character changed in another tab. Reopen it to review the latest version.'
          : 'This character was removed in another tab. You can copy your draft before leaving.'))
        return
      }
      try {
        done(change(refreshOfficialRules(saved), store))
      } catch (error) {
        abort(error instanceof Error ? error : new Error('Could not save the character.'))
      }
    }
  })
}

function reconcileThresholds(play: PlayState, sheet: CharacterSheet, locked: boolean) {
  const health = modifiedTotal(sheetUniversalTotal(sheet, 'health'), { id: 'health', universal: true }, play.root.effects, conditionCatalogKey)
  const root = applyDefeatThreshold(play.root, effectiveThresholds(play.root, health, undefined, sheet).defeat, locked)
  const independent = play.independent.map(({ id, state }) => {
    const skill = sheet.skills.find((item) => item.id === id && item.function === 'Independent')
    if (!skill) return { id, state }
    const total = skillBase(skill, skillCost(coreReference, skill), sheet).total
    const health = modifiedTotal(total, { id: 'health', universal: true, tags: skill.tags }, state.effects, conditionCatalogKey)
    return { id, state: applyDefeatThreshold(state, effectiveThresholds(state, health).defeat) }
  })
  return { ...play, root, independent }
}

// Enemy Rules → Enemy Defeat Threshold and Enemy Alternate Defeat Conditions.
function reconcilePlay(play: PlayState, previous: PlayState, sheet: CharacterSheet, wasEnemy = isEnemy(sheet.sheetType), temporary = false) {
  const enemy = isEnemy(sheet.sheetType)
  const protect=(before:PlayState['root'],after:PlayState['root'])=>before.recoveryLocked&&after.recoveryLocked?{...after,damage:Math.max(before.damage,after.damage)}:after
  play={...play,root:protect(previous.root,play.root),independent:play.independent.map(item=>{
    const old=previous.independent.find(row=>row.id===item.id)
    return old?{...item,state:protect(old.state,item.state)}:item
  })}
  const root = enemy && !temporary && previous.enemyDamageLocked && play.enemyDamageLocked !== false
    ? { ...play.root, defeated: true, ap: 0, damage: Math.max(previous.root.damage, play.root.damage) }
    : play.root
  const next = reconcileThresholds({ ...play, root }, sheet, enemy && !temporary && play.enemyDamageLocked !== false)
  if (!enemy || temporary) delete next.enemyDamageLocked
  else if (next.root.defeated && (!previous.root.defeated || !wasEnemy)) next.enemyDamageLocked = true
  return next
}

export async function saveCharacter(record: Character, name: string, sheet: CharacterSheet, draftPlay?: PlayState): Promise<Character> {
  const normalized = normalizeCharacterName(name)
  const packLocks = sheetPackLocks(sheet)
  return changeCharacter(record, (saved, store) => {
    if (typeof sheet.sheetType === 'object') {
      throw new SheetValidationError('Companion sheets use Character or Enemy rules.')
    }
    const ids = new Set(sheet.skills.filter((skill) => skill.function === 'Independent').map(({ id }) => id))
    const settings = draftPlay ?? saved.play
    const play = settings && {
      ...settings,
      independent: settings.independent.filter(({ id }) => ids.has(id)),
    }
    if (play && !isPlayState(play, sheet)) throw new SheetValidationError('Check the names and values of your counters and overrides.')
    const computed = resolveCorePlay(play ?? emptyPlay(), sheet)
    const reconciled = reconcilePlay(computed, saved.play ?? emptyPlay(), sheet, isEnemy(saved.sheet?.sheetType))
    const keepPlay = play || reconciled.root.defeated || reconciled.root.effects.length || reconciled.root.trackers.length || reconciled.independent.length
    const character = { ...saved, name: normalized, sheet, play: keepPlay ? resolveCorePlay(reconciled, sheet) : undefined, packLocks,
      revision: saved.revision + 1, updatedAt: new Date().toISOString() }
    delete character.selectedPacks
    if (sheetTypeKey(saved.sheet?.sheetType) !== sheetTypeKey(sheet.sheetType)) delete character.placement
    store.put(character)
    return character
  })
}

export interface SheetIdentity {
  name: string
  description: string
  art?: string
}

export function sheetIdentity(record: Character, owner?: string): SheetIdentity | undefined {
  const sheet = record.sheet ?? emptySheet()
  if (!owner) return { name: record.name, description: sheet.description, art: sheet.art }
  const skill = sheet.skills.find(skill => skill.id === owner)
  if (skill?.function === 'Independent') return { name: skill.name, description: skill.description, art: skill.entity?.art }
}

// Merge only identity fields edited here. Notes, play state, and other sheet edits can save independently.
export function saveIdentity(id: string, owner: string | undefined, original: SheetIdentity, draft: SheetIdentity, revision?: number) {
  return changeCharacter({ id, revision }, (record, store) => {
    const saved = sheetIdentity(record, owner)
    if (!saved) throw new CharacterChangedError('This Independent Skill has been removed from the sheet.')
    const next = { ...saved }
    for (const key of ['name', 'description', 'art'] as const) {
      if (original[key] === draft[key]) continue
      if (saved[key] !== original[key] && saved[key] !== draft[key]) {
        throw new CharacterChangedError('The identity changed in another tab. Your draft is still here. Discard it to load the saved identity.')
      }
      if (key === 'name') next.name = normalizeCharacterName(draft.name)
      else if (key === 'description') next.description = draft.description
      else next.art = draft.art
    }
    const updatedSheet = withIdentity(record.sheet ?? emptySheet(), owner, next)
    const updated = { ...record, name: owner ? record.name : next.name, sheet: updatedSheet,
      revision: record.revision + 1, updatedAt: new Date().toISOString() }
    store.put(updated)
    return updated
  })
}

export function withIdentity(sheet: CharacterSheet, owner: string | undefined, next: SheetIdentity): CharacterSheet {
  function setArt<T extends { art?: string }>(source: T): T {
    const updated = { ...source }
    if (next.art) updated.art = next.art
    else delete updated.art
    return updated
  }
  return owner ? { ...sheet, skills: sheet.skills.map(skill => {
    if (skill.id !== owner || skill.function !== 'Independent') return skill
    const updated = { ...skill, name: next.name, description: next.description }
    if (skill.entity || next.art) updated.entity = setArt(skill.entity ?? emptyIndependentBuild())
    return updated
  }) } : setArt({ ...sheet, description: next.description })
}

export function applyPlayChange(previous: PlayState, sheet: CharacterSheet, change: (play: PlayState) => PlayState, temporary = false) {
  const changed = change(resolveCorePlay(previous, sheet))
  const computed = resolveCorePlay(changed, sheet)
  const result=resolveCorePlay(reconcilePlay(computed, previous, sheet, isEnemy(sheet.sheetType), temporary), sheet)
  if(!temporary)return result
  return {...result,root:trackCompel(result.root),independent:result.independent.map(i=>({...i,state:trackCompel(i.state)}))}
}

export type CombatPlayChange = { id:string; relocateOnly:true;destination:number;owner?:string } | { id:string; revision:number; zoneReduction:{source:string; amount:number} } | {
  id: string
  owner?: string
  revision: number
  destination?:number
  change: (play: PlayState) => PlayState
}

export type ChangePlay = (change: (play: PlayState) => PlayState, revision?: number, recipient?: CombatPlayChange, sceneEnded?: boolean) => Promise<void>

export function savePlay(
  id: string,
  owner: string | undefined,
  change: (play: PlayState) => PlayState,
  expectedRevision?: number,
  storeName: typeof characterStore | typeof combatStore = characterStore,
  recipient?: CombatPlayChange,
  sceneEnded=false,
): Promise<Character> {
  if(recipient && storeName!==combatStore)throw new Error('Open the combat sheet to affect encounter participants.')
  const stores:string[] = storeName===characterStore?[characterStore,combatStore]:[storeName]
  if(sceneEnded&&storeName===characterStore)stores.push(transferStore)
  const withZones=storeName===combatStore||!!recipient
  if(withZones)stores.push(zoneStore)
  return transactStores(stores, 'readwrite', (tx, done, abort) => {
    if(storeName===characterStore){
      const roster=tx.objectStore(combatStore).getAll()
      roster.onsuccess=()=>{
        if(roster.result.some(row=>row.sourceId===id && !isEnemy(row.sheet?.sheetType)))
          abort(new CharacterChangedError('Use this Character from the Combat Tracker.'))
      }
    }
    const zones=withZones?tx.objectStore(zoneStore).getAll():null
    function write(store: IDBObjectStore, key: string, entity: string | undefined, revision: number | undefined,
      update: (play: PlayState) => PlayState, next: (saved: Character) => void) {
      const read = store.get(key)
      read.onsuccess = () => {
        const saved: Character | undefined = read.result
        if (!saved || (revision !== undefined && saved.revision !== revision) ||
            (entity && !saved.sheet?.skills.some(skill => skill.id === entity && skill.function === 'Independent'))) {
          abort(new CharacterChangedError('This sheet changed in another tab. Review the updated sheet before confirming.'))
          return
        }
        try {
          const record = refreshOfficialRules(saved)
          const temporary=store.name===combatStore
          const original=temporary?combatProjection(saved as Positioned,zones!.result):record.play?.manualCombat?record.play:resetDeploymentAP(record.play??emptyPlay())
          const combat=saved as import('./combat.ts').CombatParticipant
          const active=temporary&&combat.current&&combat.round&&combat.round>1&&combat.review?.round===combat.round
          const changed=applyPlayChange(active?resumeCompel(original):original,record.sheet??emptySheet(),update,temporary)
          if((temporary?combat.current===undefined:!changed.manualCombat) && (changed.root.ap || changed.independent.some(i=>i.state.ap)))
            throw new Error('Action Points are available only in combat.')
          if (temporary && combat.review?.arriving) throw new Error('Complete Deployment first.')
          if(temporary && combat.round===1 && combat.current!==undefined){
            for(const [owner,state] of [[undefined,changed.root] as const,...changed.independent.map(i=>[i.id,i.state] as const)]){
              if(state.ap)throw new Error('Action Points stay at 0 during Deployment.')
              const prior=owner ? original.independent.find(i=>i.id===owner)?.state : original.root
              if(state.skillUses?.some(u=>!u.deploymentSpent && !prior?.skillUses?.some(p=>(p.useId??p.id)===(u.useId??u.id))))
                throw new Error('Wait until Deployment ends.')
            }
          }
          const play=temporary?combatProjection({...record,play:changed}):changed
          const updated = { ...record, play, revision: record.revision + 1, updatedAt: new Date().toISOString() }
          if(active)grantAutonomous(updated,combat.round!)
          if(temporary&&recipient?.id===saved.id&&'destination' in recipient&&recipient.destination)place(updated,recipient.owner,recipient.destination)
          if(sceneEnded && !temporary)tx.objectStore(transferStore).delete('departed/'+id)
          store.put(updated)
          next(updated)
        } catch (error) {
          abort(error instanceof Error ? error : new Error('Could not update play state.'))
        }
      }
    }
    function finish(saved:Character){
      if(storeName===combatStore)reconcileRecipients(tx)
      done(saved)
    }
    // The recipient effect and the sender receipt must commit together.
    write(tx.objectStore(storeName), id, owner, expectedRevision, change, saved => {
      if (!recipient||'relocateOnly' in recipient) return finish(saved)
      if ('zoneReduction' in recipient) {
        const zone=(zones!.result as EnvironmentalZone[]).find(z=>z.id===recipient.id)
        const {source,amount}=recipient.zoneReduction
        if(!zone?.active||!zone.interactible||zone.revision!==recipient.revision||!zone.effects.some(e=>e.id===source)||!Number.isSafeInteger(amount)||amount<0)return abort(new Error('Zone changed. Review the current Magnitude.'))
        if(amount)tx.objectStore(zoneStore).put({...zone,revision:zone.revision+1,effects:zone.effects.map(e=>e.id===source?{...e,current:e.current-amount}:e).filter(e=>e.current>0)})
        return finish(saved)
      }
      if (storeName === combatStore && id === recipient.id) return abort(new Error('Apply same-sheet effects in one update.'))
      write(tx.objectStore(combatStore), recipient.id, recipient.owner, recipient.revision, recipient.change, () => finish(saved))
    })
  })
}

export function duplicateCharacter(record: Character): Promise<Character> {
  return changeCharacter(record, (saved, store) => {
    const now = new Date().toISOString()
    const copy = { ...saved, id: crypto.randomUUID(), name: `${saved.name} (copy)`, revision: 1, createdAt: now, updatedAt: now }
    store.add(copy)
    return copy
  })
}

export function deleteCharacter(record: Character): Promise<string> {
  return changeCharacter(record, (saved, store) => {
    store.delete(saved.id)
    return saved.id
  })
}
