import { inheritedFlaw, summonRules } from '@mutts/core/library/summon-flaws'
import { flawWarnings } from '@mutts/core/library/build-warnings'
import { readSheetBackup } from '@mutts/core/library/environment-exchange'
import type { Character } from '@mutts/core/domain/character'
import type { BackupEntry, BackupZone, CharacterBackup } from '@mutts/core/domain/backup'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { createBackup, parseBackup, parseBackupData } from '@mutts/core/domain/backup'
import type { BackupCharacter } from '@mutts/core/domain/backup'
import { emptySheet, packLockKey, skillFunctions, sheetTagUses } from '@mutts/core/domain/sheet'
import type { Flaw, Skill, CharacterSheet, SkillFunction } from '@mutts/core/domain/sheet'
import { isCharacterSheet } from '@mutts/core/domain/sheet-validation'
import { emptyEntityPlay, emptyPlay, playPackLocks } from '@mutts/core/domain/play'
import type { Effect, PlayState } from '@mutts/core/domain/play'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { corePin, coreReference as reference, coreConditions as catalog, refreshSheetRules, refreshCondition } from '@mutts/core/library/official-rules'
import { referencesChild } from '@mutts/core/library/build-cost'
import { findLinkedTag, hasTagBinding, tagVariableValue } from '@mutts/core/library/reference'
import { prepareSheetImport, refreshOfficialRules } from '@mutts/core/library/official-play'

export { reference, catalog }
const bundled = {
  rulesRevision: corePin.rulesRevision,
  availablePacks: [reference.manifest, catalog].map(p => ({
    packId: p.id, contentVersion: p.contentVersion, rulesRevision: p.rulesRevision,
  })),
}

type ItemKind = 'skill' | 'flaw'
type Entry = Skill | Flaw
type EntityState = PlayState['independent'][number]['state']
interface StoredItem {
  entry: Omit<Skill, 'name'> | Omit<Flaw, 'name'>
  session?: { order: number; state: EntityState }
}
interface StoredActor {
  character: Omit<BackupCharacter, 'name' | 'packLocks' | 'sheet' | 'play'>
  sheet: Omit<CharacterSheet, 'skills' | 'flaws'>
  play: Omit<PlayState, 'independent'>
}
interface NativeEffect {
  name: string
  disabled: boolean
  flags: { mutts?: { condition?: string; order?: number } }
}

// Each native effect owns one portable source. Unrelated Foundry effects are ignored.
export function effectSource(effect: Effect, order = 0) {
  return { name: effect.catalog?.definitionId.endsWith('.z') ? effectDisplayName(effect) : effect.name, disabled: !effect.active, transfer: false,
    flags: { mutts: { order, condition: JSON.stringify(effect) } } }
}

function storedEffects(legacy: Effect[], documents: Iterable<NativeEffect> = []): Effect[] {
  const result = [...legacy]
  for (const document of [...documents].sort((a, b) => (a.flags.mutts?.order ?? 0) - (b.flags.mutts?.order ?? 0))) {
    const data = document.flags.mutts?.condition
    if (typeof data === 'string') {
      const source: Effect = JSON.parse(data)
      if (source.catalog?.definitionId.endsWith('.z')) {
        if (document.name !== source.name && document.name !== effectDisplayName(source)) source.variable = document.name
      } else source.name = document.name
      result.push({ ...source, active: !document.disabled })
    }
  }
  return result
}
export function readEffects(legacy: Effect[], documents: Iterable<NativeEffect> = []): Effect[] {
  const effects = storedEffects(structuredClone(legacy), documents)
  for (const effect of effects) refreshCondition(effect)
  return effects
}

export interface ItemSource {
  actor?: { items: Iterable<ItemSource> }
  type: ItemKind
  name: string
  sort: number
  effects?: Iterable<NativeEffect>
  system: { portable: string }
}
export interface ActorSource {
  prototypeToken?: CharacterSheet['foundryToken']
  type: 'character' | 'enemy'
  name: string
  effects?: Iterable<NativeEffect>
  system: { portable: string }
  items: ItemSource[]
}

export function itemSource(entry: Entry, sort: number, session?: StoredItem['session']): ItemSource {
  const { name, ...fields } = entry
  return { type: 'function' in entry ? 'skill' : 'flaw', name, sort,
    effects: session?.state.effects.map(effectSource),
    system: { portable: JSON.stringify({ entry: fields, session: session && { ...session, state: { ...session.state, effects: [] } } }) } }
}

function storedItem(item: ItemSource, refresh: boolean) {
  const stored: StoredItem = JSON.parse(item.system.portable)
  const entry = { ...stored.entry, name: item.name } as Entry
  const sheet = emptySheet()
  if (item.type === 'skill' && 'function' in entry) sheet.skills.push(entry)
  else if (item.type === 'flaw' && !('function' in entry)) sheet.flaws.push(entry)
  else throw new Error('The entry does not match the Foundry Item type.')
  if (!isCharacterSheet(sheet)) throw new Error('Check the name, points, Tags and Independent build data.')
  if (refresh) {
    // Single embedded Item reads need the same custom binding context as
    // the Actor. Avoid inspecting siblings for ordinary, current entries.
    const siblings: Skill[] = []
    if (item.actor?.items && /Source Only|If Source |flaw\.n-(when|while)-summon-x/i.test(item.system.portable)) {
      for (const sibling of item.actor.items) {
        if (sibling === item || sibling.type !== 'skill' || !sibling.system.portable) continue
        try {
          const skill = storedItem(sibling, false).entry
          if ('function' in skill) siblings.push(skill)
        } catch {
          // Invalid sibling data is reported by its own Item or Actor read.
          continue
        }
      }
    }
    refreshSheetRules(sheet,siblings)
  }
  const effects = (refresh ? readEffects : storedEffects)(stored.session?.state.effects ?? [], item.effects)
  const session = stored.session ?? (effects.length && 'function' in entry && entry.function === 'Independent'
    ? { order: item.sort, state: emptyEntityPlay(null) } : undefined)
  if (session) session.state.effects = effects
  return { entry, session }
}

export function readItem(item: ItemSource) {
  return storedItem(item, true)
}

export function newItem(type: ItemKind, name: string, fn: SkillFunction = 'Action') {
  const base = { id: crypto.randomUUID(), name, description: '', tags: [] }
  if (type === 'flaw') return itemSource({ ...base, flawPoints: null, magnitude: null, bane: null }, 0)
  if (!skillFunctions.includes(fn)) throw new Error('Choose a Skill function.')
  return itemSource(fn === 'Passive'
    ? { ...base, function: fn, buildPoints: null, magnitude: null, remainder: null }
    : { ...base, function: fn, buildPoints: null, total: null }, 0)
}

export function actorSource(record: BackupCharacter): ActorSource {
  const { name, sheet, play, packLocks: _locks, ...character } = record
  void _locks
  const { skills, flaws, foundryToken, ...sheetFields } = sheet
  const { independent, ...playFields } = play
  const sessions = new Map(independent.map(({ id, state }, order) => [id, { order, state }]))
  const stored: StoredActor = { character, sheet: sheetFields, play: { ...playFields, root: { ...playFields.root, effects: [] } } }
  return {
    ...(foundryToken && { prototypeToken: { ...foundryToken } }),
    effects: play.root.effects.map(effectSource), name, type: isEnemy(sheet.sheetType) ? 'enemy' : 'character', system: { portable: JSON.stringify(stored) },
    items: [...skills.map((skill, i) => itemSource(skill, i + 1, skill.function === 'Independent' ? sessions.get(skill.id) : undefined)),
      ...flaws.map((flaw, i) => itemSource(flaw, i + 1))],
  }
}

export function newActor(type: ActorSource['type'], name: string) {
  const now = new Date().toISOString()
  const sheet = emptySheet()
  if (type === 'enemy') sheet.sheetType = 'enemy'
  return actorSource({ id: crypto.randomUUID(), name, createdAt: now, updatedAt: now, sheet, play: emptyPlay(),
    rulesRevision: corePin.rulesRevision, packLocks: [] })
}

export function actorRecord(actor: ActorSource) {
  const stored: StoredActor = JSON.parse(actor.system.portable)
  const sheet: CharacterSheet = { ...stored.sheet, skills: [], flaws: [] }
  if (actor.prototypeToken) {
    const { actorLink, appendNumber } = actor.prototypeToken
    sheet.foundryToken = { actorLink, appendNumber }
  }
  const independent: { id: string; order: number; state: EntityState }[] = []
  for (const item of [...actor.items].sort((a, b) => a.sort - b.sort)) {
    const { entry, session } = storedItem(item, false)
    if ('function' in entry) sheet.skills.push(entry)
    else sheet.flaws.push(entry)
    if (session) independent.push({ id: entry.id, ...session })
  }
  const root = { ...stored.play.root, effects: storedEffects(stored.play.root.effects, actor.effects) }
  const play = { ...stored.play, root, independent: independent.sort((a, b) => a.order - b.order).map(({ id, state }) => ({ id, state })) }
  const record = { ...stored.character, revision: 1, name: actor.name, sheet, play }
  delete record.selectedPacks
  refreshOfficialRules(record)
  return record
}

export function exportActor(actor: ActorSource) {
  const backup = createBackup([actorRecord(actor)])
  // Re-run the portable structural checks on native edits before exporting.
  return parseBackup(JSON.stringify(backup))
}

export function previewImport(text: string) {
  const backup = parseBackup(text)
  return previewCharacterBackup(backup)
}

function previewCharacterBackup(backup: ReturnType<typeof parseBackup>) {
  if (backup.characters.length !== 1 || backup.folders || backup.characters[0].placement)
    throw new Error('Use Export on a single Companion character or enemy sheet to import it here.')
  return previewRecord(backup.characters[0])
}

function previewZone(record: BackupZone) {
  const actor = {name:record.name, type:'environment', prototypeToken:{actorLink:true},
    flags:{mutts:{zoneId:record.id}}, system:{
      art:record.art ?? null,
      interactible:record.interactible, coverage:Object.fromEntries(record.coverage.map(n => [n,true])),
      conditions:Object.fromEntries(record.effects.map(e => [e.id,e])), members:{},
    }}
  return {record, actor, warnings:[]}
}

export function previewSheet(text: string) {
  const backup = readSheetBackup(text, () => crypto.randomUUID())
  const zones = backup.environmentalZones ?? []
  if (backup.savedEntries?.length) throw new Error('A GM must import a library with saved Skills and Flaws.')
  if (zones.length === 1 && !backup.characters.length && !backup.folders?.length && !zones[0].placement)
    return previewZone(zones[0])
  if (zones.length) throw new Error('Choose a single sheet or ask a GM to import the library.')
  return previewCharacterBackup(backup)
}

export function previewLibrary(text: string) {
  return librarySources(readSheetBackup(text, () => crypto.randomUUID()))
}

// Work on a fresh preview so a failed import can be retried. Only the portable
// root IDs change. Embedded IDs still connect the copied Actor to its play state.
export function duplicateLibraryRecords(library:ReturnType<typeof previewLibrary>, names:ReadonlyMap<string,string>) {
  const ids = new Map<string,string>()
  for (const id of names.keys()) ids.set(id,crypto.randomUUID())
  function rename<T extends {id:string;name:string}>(record:T) {
    const id = ids.get(record.id)
    return id ? {...record,id,name:names.get(record.id)!} : record
  }
  const sheets = library.sheets.map(row=>{
    const record = rename(row.record)
    return record===row.record ? row : {...row,record,actor:actorSource(record)}
  })
  const zones = library.zones.map(row=>previewZone(rename(row.record)))
  const items = library.items.map(row=>{
    const record = rename(row.record)
    const stored: StoredItem = JSON.parse(row.item.system.portable)
    stored.entry.id = record.id
    for (const tag of stored.entry.tags) {
      if (tag.reference?.definitionId!=='reward-unique.attached-to-x') continue
      const binding = tag.variables.find(v=>v.name==='X')
      if (binding) binding.value = ids.get(binding.value) ?? binding.value
    }
    return {record,item:{...row.item,name:record.name,system:{portable:JSON.stringify(stored)}}}
  })
  return [...sheets,...zones,...items]
}

// The shared TXT review supplies fresh records with no folder placement.
// Validate the whole selection before constructing a single Foundry batch.
export function previewText(records: (BackupCharacter | BackupEntry | BackupZone)[], permissions: {actors:boolean; items:boolean}) {
  const characters: Character[] = [], zones: BackupZone[] = [], entries: BackupEntry[] = []
  for (const record of records) {
    if ('entry' in record) entries.push({entry:record.entry})
    else if ('coverage' in record) zones.push(record)
    else characters.push({...record,revision:1})
  }
  if ((characters.length || zones.length) && !permissions.actors) throw new Error('You cannot create Actors. Deselect the Actor sheets.')
  if (entries.length && !permissions.items) throw new Error('You cannot create Items. Deselect the standalone Skills and Flaws.')
  const library = librarySources(parseBackupData(createBackup(characters,undefined,[],zones,entries)))
  return { actors:[...library.sheets,...library.zones].map(row=>row.actor), items:library.items.map(row=>row.item) }
}

function librarySources(backup: CharacterBackup) {
  if (backup.folders?.some(folder => folder.type)) throw new Error('Custom sheet types are not supported.')
  // Restores keep portable identities and explicit approvals. Only a loose
  // mutts-items file makes independent copies with fresh IDs and credits.
  const items = (backup.savedEntries ?? []).map(({entry,placement}) => {
    const sheet = emptySheet()
    if ('function' in entry) sheet.skills.push(entry)
    else sheet.flaws.push(entry)
    refreshSheetRules(sheet)
    return { record: { id:entry.id, name:entry.name, placement }, item:itemSource(entry, placement?.order ?? 0) }
  })
  return { sheets: backup.characters.map(previewRecord), zones:(backup.environmentalZones ?? []).map(previewZone),
    items, folders:backup.folders ?? [] }
}

function previewRecord(record: BackupCharacter) {
  if (typeof record.sheet.sheetType === 'object') throw new Error('Custom sheet types are not supported. Import a Character or Enemy sheet.')
  delete record.selectedPacks
  prepareSheetImport(record)
  const official = new Set(bundled.availablePacks.map(packLockKey))
  const warnings: string[] = []
  for (const flaw of record.sheet.flaws) {
    if (inheritedFlaw(flaw) || flaw.tags.some(t=>summonRules.includes(t.reference?.definitionId??''))) {
      for (const warning of flawWarnings(reference,flaw,record.sheet.skills)) warnings.push(flaw.name+' · '+warning)
    }
  }
  for (const skill of record.sheet.skills) {
    if (skill.function !== 'Independent' || !skill.entity) continue
    for (const flaw of skill.entity.flaws.filter(inheritedFlaw)) {
      for (const warning of flawWarnings(reference,flaw,skill.entity.skills,true)) warnings.push(skill.name+' · '+flaw.name+' · '+warning)
    }
  }
  for (const { tag, owner } of sheetTagUses(record.sheet)) {
    const referenced = referencesChild(findLinkedTag(reference,tag)?.id)
    for (let entry: typeof tag | undefined = tag; entry; entry = entry.nestedTag) {
      if (entry.reference?.packId !== corePin.packId) continue
      const def = findLinkedTag(reference,entry)
      if (!def) warnings.push(owner.name + ' · ' + entry.label + ': official definition unavailable.')
      else for (const parameter of def.parameters) {
        const value = tagVariableValue(entry,parameter.name)
        if (entry !== tag && referenced && parameter.name === 'N' && (!value || value === 'N')) continue
        if (!hasTagBinding(value,parameter)) {
          warnings.push(owner.name + ' · ' + entry.label + ': review ' + parameter.name + ' under the current rule.')
        }
      }
    }
  }
  for (const state of [record.play.root, ...record.play.independent.map(s => s.state)]) {
    for (const effect of state.effects) {
      if (effect.catalog?.packId === catalog.id && !catalog.conditions.some(d => d.id === effect.catalog?.definitionId && d.kind === effect.kind)) {
        warnings.push(effect.source + ' · ' + effect.name + ': official condition unavailable.')
      }
    }
  }
  for (const pin of [...record.packLocks, ...playPackLocks(record.play)]) {
    if (pin.packId.startsWith('mutts.') && !official.has(packLockKey(pin)))
      warnings.push(`Unavailable official revision: ${packLockKey(pin)}`)
  }
  if (record.rulesRevision && record.rulesRevision !== bundled.rulesRevision) warnings.push('The saved rules revision differs from the bundled rules.')
  return { actor: actorSource(record), record, warnings: [...new Set(warnings)] }
}
