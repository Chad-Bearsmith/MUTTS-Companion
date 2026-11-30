import { belongsToList, listKindOf, listPlacement, sectionVisibility, setLayoutValue, visibleIn } from '@mutts/core/domain/sheet-layout'
import type { LayoutEntry, LayoutValue, ListKind } from '@mutts/core/domain/sheet-layout'
import { normalizeCharacterName } from '@mutts/core/domain/character'
import type { Character } from '@mutts/core/domain/character'
import { isEnemy, sheetTypeKey, sheetTypeOptionKey } from '@mutts/core/domain/sheet-type'
import type { SheetType } from '@mutts/core/domain/sheet-type'
import { applyDefeatThreshold, emptyPlay, playPackLocks } from '@mutts/core/domain/play'
import type { PlayState } from '@mutts/core/domain/play'

import { emptySheet, packLockKey, sheetPackLocks } from '@mutts/core/domain/sheet'
import type { CharacterSheet, PackLock } from '@mutts/core/domain/sheet'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { isLayoutValue, isSelectedPackList } from '@mutts/core/domain/sheet-validation'
import { CharacterPackError, reviewCharacterPacks } from '@mutts/core/library/character-packs'
import { bundledPackEnvironment, conditionCatalogKey, coreReference, resolveCorePlay } from '../library/core'
import { skillCost } from '@mutts/core/library/build-cost'
import { sameReferenceData } from '@mutts/core/library/content-pack'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { effectiveThresholds, modifiedTotal, sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'
import { preparePackMigration } from '../library/pack-migration'
import type { PackMigrationRequest } from '../library/pack-migration'
import { characterStore, contentPackStore, transact, transactStores } from './database'

export class CharacterChangedError extends Error {}

export function listCharacters(): Promise<Character[]> {
  return transact<Character[]>(characterStore, 'readonly', (store, done) => {
    const request = store.getAll()
    request.onsuccess = () => done(request.result)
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
    sheet: { ...emptySheet(), ...(sheetType && { sheetType }) },
  }

  return transactStores([characterStore, contentPackStore], 'readwrite', (transaction, done, abort) => {
    const store = transaction.objectStore(characterStore)
    const write = () => { store.add(character); done(character) }
    if (typeof sheetType !== 'object') {
      write()
      return
    }
    const packs = transaction.objectStore(contentPackStore).getAll()
    packs.onsuccess = () => {
      try {
        validateInstalledSheetType(sheetType, packs.result as ContentPack[])
        write()
      } catch (failure) {
        abort(failure as Error)
      }
    }
  })
}

function changeCharacter<T>(
  record: Character,
  change: (current: Character, store: IDBObjectStore, installed: readonly ContentPack[]) => T,
  usePacks = false,
): Promise<T> {
  const stores = usePacks ? [characterStore, contentPackStore] : [characterStore]
  return transactStores(stores, 'readwrite', (transaction, done, abort) => {
    const store = transaction.objectStore(characterStore)
    const request = store.get(record.id)
    const packs = usePacks ? transaction.objectStore(contentPackStore).getAll() : undefined
    function write() {
      const saved: Character | undefined = request.result
      if (!saved || saved.revision !== record.revision) {
        abort(new CharacterChangedError('This character changed in another tab. Reopen it to review the latest version.'))
        return
      }
      try {
        done(change(saved, store, packs?.result ?? []))
      } catch (error) {
        abort(error instanceof Error ? error : new Error('Could not save the character.'))
      }
    }
    if (packs) packs.onsuccess = write
    else request.onsuccess = write
  })
}

function validateInstalledSheetType(type: Extract<SheetType, object>, installed: readonly ContentPack[]) {
  const pack = installed.find(({ manifest }) => packLockKey(manifest) === packLockKey(type))
  const definition = pack?.sheetTypes?.find(({ id }) => id === type.definition.id)
  if (!definition || !sameReferenceData(definition, type.definition)) throw new CharacterPackError('Choose an installed sheet type.')
}

function validateNewConditions(play: PlayState, previous: PlayState | undefined, installed: readonly ContentPack[]) {
  const key = (pin: ReturnType<typeof playPackLocks>[number]) => packLockKey(pin) + '/' + pin.definitionId
  const known = new Set(playPackLocks(previous).map(key))
  const local = new Set(installed.flatMap(({ manifest, conditions }) => conditions.map(({ id }) =>
    key({ ...manifest, definitionId: id }))))
  if (playPackLocks(play).some((pin) => !pin.packId.startsWith('mutts.') && !known.has(key(pin)) && !local.has(key(pin)))) {
    throw new CharacterPackError('A selected Bane or Boon is unavailable. Reopen the sheet and review its Content Packs.')
  }
}

function reconcileThresholds(play: PlayState, sheet: CharacterSheet, installed: readonly ContentPack[]) {
  const health = modifiedTotal(sheetUniversalTotal(sheet, 'health'), { id: 'health', universal: true }, play.root.effects, conditionCatalogKey)
  const root = applyDefeatThreshold(play.root, effectiveThresholds(play.root, health, undefined, sheet).defeat)
  const independent = play.independent.map(({ id, state }) => {
    const skill = sheet.skills.find((item) => item.id === id && item.function === 'Independent')
    if (!skill) return { id, state }
    const total = skillBase(skill, skillCost(coreReference, skill, installed), sheet).total
    const health = modifiedTotal(total, { id: 'health', universal: true, tags: skill.tags }, state.effects, conditionCatalogKey)
    return { id, state: applyDefeatThreshold(state, effectiveThresholds(state, health).defeat) }
  })
  return { ...play, root, independent }
}

// Enemy Rules → Enemy Defeat Threshold and Enemy Alternate Defeat Conditions.
function reconcilePlay(play: PlayState, previous: PlayState, sheet: CharacterSheet, installed: readonly ContentPack[], wasEnemy = isEnemy(sheet.sheetType)) {
  const enemy = isEnemy(sheet.sheetType)
  const root = enemy && previous.enemyDamageLocked && play.enemyDamageLocked !== false
    ? { ...play.root, defeated: true, ap: 0, damage: Math.max(previous.root.damage, play.root.damage) }
    : play.root
  const next = reconcileThresholds({ ...play, root }, sheet, installed)
  if (!enemy) delete next.enemyDamageLocked
  else if (next.root.defeated && (!previous.root.defeated || !wasEnemy)) next.enemyDamageLocked = true
  return next
}

export async function saveCharacter(record: Character, name: string, sheet: CharacterSheet, selectedPacks: PackLock[], draftPlay?: PlayState): Promise<Character> {
  const normalized = normalizeCharacterName(name)
  if (!isSelectedPackList(selectedPacks)) throw new CharacterPackError('Choose one installed version per content pack.')
  const packLocks = sheetPackLocks(sheet)
  const hasLocalPacks = selectedPacks.length > 0 || [...packLocks, ...playPackLocks(draftPlay)].some(({ packId }) => !packId.startsWith('mutts.'))
  return changeCharacter(record, (saved, store, installed) => {
    if (typeof sheet.sheetType === 'object' && !sameReferenceData(sheet.sheetType, saved.sheet?.sheetType)) {
      validateInstalledSheetType(sheet.sheetType, installed)
    }
    if (hasLocalPacks) {
      const previous = reviewCharacterPacks(saved.selectedPacks ?? [], sheetPackLocks(saved.sheet ?? emptySheet()),
        installed, bundledPackEnvironment)
      const next = reviewCharacterPacks(selectedPacks, packLocks, installed, bundledPackEnvironment)
      const newIssue = next.issues.find((issue) => !previous.issues.includes(issue))
      if (newIssue) throw new CharacterPackError(newIssue)
    }
    const ids = new Set(sheet.skills.filter((skill) => skill.function === 'Independent').map(({ id }) => id))
    const settings = draftPlay ?? saved.play
    const play = settings && {
      ...settings,
      independent: settings.independent.filter(({ id }) => ids.has(id)),
    }
    if (play && !isPlayState(play, sheet)) throw new CharacterPackError('Check the names and values of your counters and overrides.')
    if (play) validateNewConditions(play, saved.play, installed)
    const computed = resolveCorePlay(play ?? emptyPlay(), sheet, installed)
    const reconciled = reconcilePlay(computed, saved.play ?? emptyPlay(), sheet, installed, isEnemy(saved.sheet?.sheetType))
    const keepPlay = play || reconciled.root.defeated || reconciled.root.effects.length || reconciled.root.trackers.length || reconciled.independent.length
    const character = { ...saved, name: normalized, sheet, play: keepPlay ? reconciled : undefined, packLocks, selectedPacks,
      revision: saved.revision + 1, updatedAt: new Date().toISOString() }
    if (sheetTypeKey(saved.sheet?.sheetType) !== sheetTypeKey(sheet.sheetType)) delete character.placement
    store.put(character)
    return character
  }, hasLocalPacks || typeof sheet.sheetType === 'object')
}

export async function migrateCharacterPack(record: Character, request: PackMigrationRequest): Promise<Character> {
  return changeCharacter(record, (saved, store, installed) => {
    const result = preparePackMigration(saved.sheet ?? emptySheet(), saved.selectedPacks ?? [],
      request, installed, bundledPackEnvironment)
    if (!result.sheet) throw new CharacterPackError(result.issues[0] ?? 'Review the migration before saving.')
    const migrated = {
      ...saved,
      sheet: result.sheet,
      selectedPacks: result.selectedPacks,
      packLocks: sheetPackLocks(result.sheet),
      revision: saved.revision + 1,
      updatedAt: new Date().toISOString(),
    }
    store.put(migrated)
    return migrated
  }, true)
}

export function savePlay(
  id: string,
  owner: string | undefined,
  change: (play: PlayState) => PlayState,
  expectedRevision?: number,
): Promise<Character> {
  return transactStores([characterStore, contentPackStore], 'readwrite', (transaction, done, abort) => {
    const store = transaction.objectStore(characterStore)
    const request = store.get(id)
    request.onsuccess = () => {
      const saved = request.result as Character | undefined
      if (!saved || (owner && !saved.sheet?.skills.some((skill) => skill.id === owner && skill.function === 'Independent'))) {
        abort(new CharacterChangedError('This sheet changed in another tab. Reopen it to continue.'))
        return
      }
      if (expectedRevision !== undefined && saved.revision !== expectedRevision) {
        abort(new CharacterChangedError('This sheet changed in another tab. Review the updated sheet before confirming cleanup.'))
        return
      }
      const record = saved
      const { revision, sheet = emptySheet() } = record
      function write(installed: readonly ContentPack[]) {
        try {
          const play = change(resolveCorePlay(record.play ?? emptyPlay(), sheet, installed))
          validateNewConditions(play, record.play, installed)
          const computed = resolveCorePlay(play, sheet, installed)
          const reconciled = reconcilePlay(computed, record.play ?? emptyPlay(), sheet, installed)
          const character = { ...record, play: resolveCorePlay(reconciled, sheet, installed),
            revision: revision + 1, updatedAt: new Date().toISOString() }
          store.put(character)
          done(character)
        } catch (error) {
          abort(error instanceof Error ? error : new Error('Could not update play state.'))
        }
      }
      const packs = transaction.objectStore(contentPackStore).getAll()
      packs.onsuccess = () => write(packs.result as ContentPack[])
    }
  })
}

function layoutEntries(kind: ListKind, sheet: CharacterSheet, play?: PlayState): readonly LayoutEntry[] {
  switch (kind) {
    case 'skills': return sheet.skills
    case 'flaws': return sheet.flaws
    case 'banes': return play?.root.effects.filter(({ kind }) => kind === 'Bane') ?? []
    case 'boons': return play?.root.effects.filter(({ kind }) => kind === 'Boon') ?? []
    case 'counters': return play?.root.trackers.filter(({ skillId }) =>
      skillId !== 'health' && skillId !== 'stamina' && !sheet.skills.some(({ id }) => id === skillId)) ?? []
  }
}

export function saveCustomField(id: string, typeKey: string, field: string, value: LayoutValue, entryId?: string): Promise<Character> {
  return transactStores([characterStore, contentPackStore], 'readwrite', (transaction, done, abort) => {
    const store = transaction.objectStore(characterStore)
    const request = store.get(id)
    request.onsuccess = () => {
      const saved = request.result as Character | undefined
      const sheet = saved?.sheet
      const type = sheet?.sheetType
      const stale = new CharacterChangedError('This field changed. Reopen the sheet before editing it.')
      if (!saved || !sheet || typeof type !== 'object' || typeKey !== sheetTypeOptionKey(type) || !isLayoutValue(value)) {
        abort(stale)
        return
      }
      const layout = type.definition.layout
      const scope = sheetTypeKey(type)
      const section = layout?.sections.find((item) => {
        if (!visibleIn(sectionVisibility(item), 'play')) return false
        if (item.kind === 'standard' && (item.id === 'identity' || item.id === 'settings')) return false
        const fields = entryId && item.kind !== 'custom' ? item.entryFields : entryId ? undefined : item.fields
        return fields?.some((definition) => definition.id === field && visibleIn(definition.visibility, 'play'))
      })
      const definition = (entryId && section?.kind !== 'custom' ? section?.entryFields : section?.fields)?.find(({ id }) => id === field)
      if (!section || !definition || definition.kind === 'calculated' || definition.kind === 'conditional' || definition.kind === 'divider' ||
        (definition.kind === 'checkbox' ? typeof value !== 'boolean' :
          definition.kind === 'number' ? typeof value !== 'number' && value !== '' : typeof value !== 'string') ||
        (definition.kind === 'select' && value !== '' && !definition.options.includes(String(value)))) {
        abort(stale)
        return
      }

      const packs = transaction.objectStore(contentPackStore).getAll()
      packs.onsuccess = () => {
        const installed = packs.result as ContentPack[]
        const current = resolveCorePlay(saved.play ?? emptyPlay(), sheet, installed)
        if (entryId) {
          const kind = listKindOf(section)
          const list = section.kind === 'list' ? listPlacement(scope, section) : undefined
          const entry = kind && layoutEntries(kind, sheet, current).find(({ id }) => id === entryId)
          if (!kind || !entry || !belongsToList(layout, scope, kind, entry, list)) {
            abort(stale)
            return
          }
        }
        const nextSheet = { ...sheet, layoutValues: setLayoutValue(sheet.layoutValues, scope, field, value, entryId) }
        const computed = resolveCorePlay(current, nextSheet, installed)
        const reconciled = reconcilePlay(computed, current, nextSheet, installed)
        const record = { ...saved, revision: saved.revision + 1, updatedAt: new Date().toISOString(),
          sheet: nextSheet, play: resolveCorePlay(reconciled, nextSheet, installed) }
        store.put(record)
        done(record)
      }
    }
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
