import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { BackupCharacter } from '@mutts/core/domain/backup'
import { createBackup, parseBackup } from '@mutts/core/domain/backup'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { skillCost } from '@mutts/core/library/build-cost'
import { parseItems } from '@mutts/core/library/item-exchange'
import { refreshOfficialRules } from '../../companion/src/library/current-rules.ts'
import { editableTagCost } from '@mutts/core/library/build-cost'
import { corePin } from '@mutts/core/library/official-rules'
import { skillBase } from '@mutts/core/library/skill-totals'
import { actorRecord, duplicateLibraryRecords, actorSource, exportActor, itemSource, newActor, newItem, previewImport, previewLibrary, previewSheet, previewText, readItem, reference } from '../src/exchange.ts'

const fixture = (name: string) => readFileSync(new URL(`../../companion/tests/fixtures/backups/${name}.json`, import.meta.url), 'utf8')
const file = readFileSync(new URL('./fixtures/field-team.json', import.meta.url), 'utf8')
const original = JSON.parse(file)
const current = { ...original, characters: parseBackup(file).characters.map(refreshOfficialRules) }

test('native Actor and embedded Item sources preserve the complex Companion backup', () => {
  const { actor, warnings } = previewImport(file)
  assert.equal(actor.type, 'character')
  assert.deepEqual(warnings, [])
  assert.equal(JSON.parse(actor.system.portable).packs, undefined)
  const stored = JSON.parse(actor.system.portable)
  assert.equal(stored.sheet.skills, undefined)
  const item = actor.items[0]
  const { entry, session } = readItem(item)
  assert.equal(item.type, 'skill')
  assert.equal(entry.id, original.characters[0].sheet.skills[0].id)
  assert.deepEqual(session?.state, current.characters[0].play.independent[0].state)
  const exported = exportActor(structuredClone(actor))
  assert.deepEqual({ ...exported, exportedAt: original.exportedAt }, { ...current, schemaVersion: 19 })
})

test('single and mixed backups create linked Environmental Zones with portable IDs and local membership', () => {
  const zone = {id:crypto.randomUUID(), name:'Extreme Heat [E Rank]', art:'data:image/png;base64,YWJj', interactible:false, coverage:[1,5], effects:[]}
  const single = previewSheet(JSON.stringify(createBackup([], undefined, undefined, [zone])))
  assert.equal(single.actor.type, 'environment')
  assert.equal(single.actor.name, zone.name)
  assert.deepEqual(single.actor.prototypeToken, {actorLink:true})
  const mixed = JSON.stringify(createBackup(current.characters, undefined, [], [zone]))
  const library = previewLibrary(mixed)
  assert.equal(library.sheets.length, current.characters.length)
  const [imported] = library.zones
  assert.deepEqual(imported.record, zone)
  assert.equal(imported.actor.flags.mutts.zoneId, zone.id)
  assert.equal(imported.actor.system.art,zone.art)
  assert.deepEqual(imported.actor.system.members, {})
  assert.deepEqual(imported.actor.system.coverage, {1:true,5:true})
  assert.throws(() => previewSheet(mixed), /ask a GM/)
})

test('character and library exchange use the native prototype flags, including explicit false', () => {
  const input = structuredClone(original)
  input.schemaVersion = 19
  for (const actorLink of [false, true]) for (const appendNumber of [false, true]) {
    const settings = { actorLink, appendNumber }
    input.characters[0].sheet.foundryToken = settings
    const text = JSON.stringify(input)
    for (const { actor } of [previewImport(text), ...previewLibrary(text).sheets]) {
      assert.deepEqual(actor.prototypeToken, settings)
      actor.prototypeToken = { actorLink: !actorLink, appendNumber: !appendNumber }
      assert.deepEqual(exportActor(actor).characters[0].sheet.foundryToken, actor.prototypeToken)
    }
  }
  assert.equal(previewImport(file).actor.prototypeToken, undefined)
  input.characters[0].sheet.foundryToken = { actorLink: 'false', appendNumber: true }
  assert.throws(() => previewLibrary(JSON.stringify(input)), /invalid sheet/)
})

test('native edits are exported and Item removal drops its Independent state', () => {
  const { actor } = previewImport(file)
  actor.name = 'Renamed Ally'
  const originalItem = actor.items[0]
  const { entry, session } = readItem(originalItem)
  assert.ok('function' in entry && entry.function === 'Independent')
  actor.items[0] = itemSource({ ...entry, name: 'Edited partner', buildPoints: 120 }, originalItem.sort, session)
  const flaw = newItem('flaw', 'Manual Flaw')
  actor.items.push(flaw)
  const [saved] = exportActor(actor).characters
  assert.equal(saved.name, actor.name)
  assert.equal(saved.sheet.skills[0].name, 'Edited partner')
  assert.equal(saved.sheet.skills[0].buildPoints, 120)
  assert.equal(saved.sheet.flaws[0].name, flaw.name)
  assert.deepEqual(saved.play.independent, original.characters[0].play.independent)
  actor.items.shift()
  assert.deepEqual(exportActor(actor).characters[0].play.independent, [])
})

test('new native records have persistent portable IDs and use shared cost arithmetic', () => {
  const actor = newActor('enemy', 'Enemy')
  actor.items = [newItem('skill', 'Expertise', 'Expertise'), newItem('skill', 'Passive', 'Passive')]
  const [record] = exportActor(actor).characters
  assert.ok(isEnemy(record.sheet.sheetType))
  assert.equal(record.id, exportActor(actor).characters[0].id)
  const [skill] = record.sheet.skills
  skill.buildPoints = 50
  const result = skillBase(skill, skillCost(reference, skill), record.sheet)
  assert.equal(result.total, 50)
  assert.deepEqual(exportActor(actorSource(record)).characters[0], record)
})

test('ordinary sheets ignore embedded definitions and selections, as in Companion', () => {
  const legacy = JSON.parse(fixture('v18-ally'))
  const withDefinitions = structuredClone(original)
  withDefinitions.contentPacks = legacy.contentPacks
  withDefinitions.characters[0].selectedPacks = legacy.characters[0].selectedPacks
  const { actor } = previewImport(JSON.stringify(withDefinitions))
  assert.deepEqual(exportActor(actor).characters, current.characters)
  assert.equal(exportActor(actor).contentPacks, undefined)
})

test('schema 1 opens and unsupported imports fail before Actor creation', () => {
  const legacy = fixture('v1-character')
  assert.deepEqual(exportActor(previewImport(legacy).actor).characters, parseBackup(legacy).characters)
  assert.throws(() => previewImport('{'), /valid JSON/)
  assert.throws(() => previewImport(JSON.stringify({ ...original, folders: [] })), /single Companion/)
  assert.throws(() => previewImport(JSON.stringify({ ...original, characters: [] })), /single Companion/)
  assert.throws(() => previewImport(fixture('v18-ally')), /Custom sheet types/)
})

test('Build 370 Active Effects keep portable identity, ordering and independent ownership', () => {
  const { actor } = previewImport(file)
  const effects = Array.from(actor.effects ?? [])
  assert.equal(effects.length, 2)
  effects[0].disabled = true
  actor.effects = effects.reverse()
  const item = actor.items[0]
  const stored = JSON.parse(item.system.portable)
  delete stored.session
  item.system.portable = JSON.stringify(stored)
  item.effects = [effects[0]]
  const [out] = exportActor(actor).characters
  assert.deepEqual(out.play.root.effects.map(e => e.id), original.characters[0].play.root.effects.map((e: {id: string}) => e.id))
  assert.equal(out.play.root.effects[0].active, false)
  assert.equal(out.play.independent[0].state.effects[0].id, out.play.root.effects[1].id)
  assert.equal(out.play.independent[0].state.ap, null)
})

test('Phase 4 conditions export intact before conversion', () => {
  const { actor } = previewImport(file)
  const stored = JSON.parse(actor.system.portable)
  stored.play.root.effects = original.characters[0].play.root.effects
  actor.system.portable = JSON.stringify(stored)
  delete actor.effects
  assert.deepEqual(exportActor(actor).characters, current.characters)
})

test('library exchange preserves nested empty folders, sheet placement, and separate Character and Enemy trees', () => {
  const character = structuredClone(original.characters[0])
  const enemy = structuredClone(character)
  enemy.id = crypto.randomUUID()
  enemy.sheet.sheetType = 'enemy'
  const folders = [
    { id: crypto.randomUUID(), tab: 'enemy', name: 'Reserve', folderId: null, order: 2 },
    { id: crypto.randomUUID(), tab: 'character', name: 'Reserve', folderId: null, order: 4 },
  ]
  const nested = { ...folders[1], id: crypto.randomUUID(), name: 'Empty', folderId: folders[1].id, order: 7 }
  character.placement = { folderId: folders[1].id, order: 1 }
  enemy.placement = { folderId: folders[0].id, order: 3 }
  const input = { ...original, characters: [enemy, character], folders: [nested, ...folders] }
  const preview = previewLibrary(JSON.stringify(input))
  const output = createBackup(preview.sheets.map(s => actorRecord(s.actor)), undefined, preview.folders)
  assert.deepEqual(output.characters, input.characters.map((c: BackupCharacter) => refreshOfficialRules(structuredClone(c))))
  assert.deepEqual(output.folders, input.folders)
  assert.equal(exportActor(preview.sheets[0].actor).characters[0].placement, undefined)
  assert.deepEqual(previewLibrary(JSON.stringify({ ...input, characters: [] })).folders, input.folders)
  assert.throws(() => previewLibrary(JSON.stringify({ ...input, folders: [nested] })), /parent|folder/i)
  assert.throws(() => previewLibrary(JSON.stringify({ ...input, characters: [enemy, enemy] })), /duplicate/i)
})

test('a legacy world, standalone Item and restored Companion library use the same official Charges price', () => {
  const record = parseBackup(file).characters[0]
  const owner = record.sheet.skills[0]
  assert.ok(owner.function === 'Independent' && owner.entity)
  const skill = owner.entity.skills[0]
  const old = skill.tags[0]
  old.category = 'Restriction'
  old.reference!.definitionId = 'restriction.charges'
  old.variables = [{name:'N',value:'5'}]
  const tracker = {id:'auto:'+skill.id+'/'+old.id,skillId:skill.id,skillName:skill.name,
    name:'5 Charges',automatic:true as const,scope:'Combat or scene' as const,count:1,resetTo:5}
  record.play.independent[0].state.trackers.push(tracker)
  const native = actorSource(record)
  const unchanged = structuredClone(native)
  const entry = readItem(native.items[0]).entry
  assert.ok('function' in entry && entry.function === 'Independent' && entry.entity)
  const tag = entry.entity.skills[0].tags[0]
  assert.equal(tag.reference?.rulesRevision, corePin.rulesRevision)
  const charges = reference.tags.find(t => t.id === 'restriction.charges')!
  assert.equal(tag.reference?.snapshot.label, charges.label)
  // The author can publish a different price; both apps must use the same released definition.
  const companion = refreshOfficialRules(structuredClone(record))
  const independent = companion.sheet.skills[0]
  assert.ok(independent.function === 'Independent' && independent.entity)
  assert.deepEqual(tag,independent.entity.skills[0].tags[0])
  assert.equal(editableTagCost(reference,tag),editableTagCost(reference,independent.entity.skills[0].tags[0]))
  const first = exportActor(native)
  assert.equal(first.characters[0].play.independent[0].state.trackers.find(t=>t.id===tracker.id)?.count,1)
  assert.deepEqual(first.characters,[companion])
  assert.deepEqual(previewLibrary(JSON.stringify(first)).sheets[0].warnings,[])
  const updated = structuredClone(first.characters)
  const independentCopy = updated[0].sheet.skills[0]
  assert.ok(independentCopy.function === 'Independent' && independentCopy.entity)
  const child = independentCopy.entity.skills[0]
  child.tags[0].creditConfirmed = true
  if (skillCost(reference,child).approvalNeeded) child.gmApprovedNegativeCost = true
  for (const {actor} of [previewImport(JSON.stringify(first)), ...previewLibrary(JSON.stringify(first)).sheets])
    assert.deepEqual(exportActor(actor).characters,updated)
  child.tags[0].creditConfirmed = false
  child.gmApprovedNegativeCost = false
  assert.deepEqual(previewImport(JSON.stringify({...first,characters:updated})).record.sheet,updated[0].sheet)
  assert.deepEqual(native,unchanged)
})

test('edition 14 retires official Stunt on existing and imported Skills while preserving BP, custom Tags and Independent ownership', () => {
  const backup = parseBackup(file)
  const record = backup.characters[0]
  const partner = record.sheet.skills[0]
  assert.ok(partner.function === 'Independent' && partner.entity)
  const pin = record.packLocks[0]
  const legacy = { id: crypto.randomUUID(), label: 'Stunt', category: 'Unique' as const, variables: [],
    reference: { ...pin, definitionId: 'unique.stunt', snapshot: { label: 'Stunt', section: 'Unique Tags',
      printedCost: '15 BP', description: 'Reduces the Stunting penalty by 25.', attribution: 'MUTTS' } } }
  const custom = { id: crypto.randomUUID(), label: 'Stunt', category: 'Unique' as const, variables: [], cost: 5 }
  const strike = { id: crypto.randomUUID(), name: 'Strike', function: 'Action' as const, buildPoints: 90, total: null,
    description: '', tags: [legacy, custom] }
  record.sheet.skills.push(strike)
  partner.entity.skills.push({ ...structuredClone(strike), id: crypto.randomUUID() })
  const rawActor = actorSource(record)
  const imported = previewImport(JSON.stringify(backup))
  assert.deepEqual(imported.warnings, [])
  for (const actor of [rawActor, imported.actor]) {
    const exported = exportActor(actor).characters[0]
    const owner = exported.sheet.skills[0]
    assert.ok(owner.function === 'Independent' && owner.entity)
    assert.equal(owner.id, partner.id)
    for (const s of [exported.sheet.skills.at(-1)!, owner.entity.skills.at(-1)!]) {
      assert.equal(s.buildPoints, 90)
      assert.deepEqual(s.tags, [custom])
      assert.equal(skillCost(reference, s).skillTotal, 75)
    }
    assert.deepEqual(readItem(actor.items.find(i => i.name === 'Strike')!).entry.tags, [custom])
    assert.deepEqual(previewImport(JSON.stringify(exportActor(actor))).record.sheet, exported.sheet)
  }

  const trigger = { ...structuredClone(legacy), id: crypto.randomUUID(), label: 'On X', category: 'Trigger' as const,
    reference: { ...legacy.reference, definitionId: 'trigger.on-x' }, variables: [{ name: 'X', value: 'Stunt' }],
    nestedTag: structuredClone(legacy) }
  const reaction = { ...strike, function: 'Reaction' as const, tags: [trigger] }
  const { entry } = readItem(itemSource(reaction, 0))
  assert.equal(entry.tags[0].id, trigger.id)
  assert.equal(entry.tags[0].nestedTag, undefined)
  assert.deepEqual(entry.tags[0].variables, [{ name: 'X', value: '' }])
})

test('creation completion round-trips with the selected package and current investments', () => {
  const input = structuredClone(original)
  input.characters[0].sheet.creationComplete = true
  input.characters[0].sheet.creationPackage = 'Well-Rounded Basic Package'
  input.characters[0].sheet.health.buildPoints = 57
  for (const { actor } of [previewImport(JSON.stringify(input)), ...previewLibrary(JSON.stringify(input)).sheets]) {
    const sheet = parseBackup(JSON.stringify(exportActor(actor))).characters[0].sheet
    assert.equal(sheet.creationComplete, true)
    assert.equal(sheet.creationPackage, 'Well-Rounded Basic Package')
    assert.equal(sheet.health.buildPoints, 57)
  }
  assert.equal(exportActor(previewImport(file).actor).characters[0].sheet.creationComplete, undefined)
  input.characters[0].sheet.creationComplete = 'true'
  assert.throws(() => previewImport(JSON.stringify(input)), /invalid sheet/)
})

test('Item exchange creates an independent copy with no session, effects, Foundry identity or Improvement marks', async () => {
  const { itemFile, parseItems, copyEntries } = await import('@mutts/core/library/item-exchange')
  const item = previewImport(file).actor.items[0]
  const { entry, session } = readItem(item)
  assert.ok(session?.state.improvement.length)
  const source = itemFile([entry])
  assert.deepEqual(Object.keys(source), ['format', 'schemaVersion', 'skills', 'flaws'])
  const parsed = parseItems(JSON.stringify(source))
  const copy = copyEntries(parsed, () => crypto.randomUUID()).skills[0]
  assert.notEqual(copy.id, entry.id)
  const worldItem = itemSource(copy, 1)
  assert.equal(readItem(worldItem).session, undefined)
  assert.equal(worldItem.effects, undefined)
  const destination = newActor('enemy', 'Enemy')
  destination.items.push(worldItem)
  const restored = exportActor(destination).characters[0]
  assert.equal(restored.play.independent.length, 0)
  assert.deepEqual(restored.sheet.skills, [copy])
  assert.equal(restored.sheet.flaws.length, 0)
})

test('Full libraries separate standalone Skills and Flaws from Actors and validate folder ownership', () => {
  const skill = {id:crypto.randomUUID(), name:'Ember', function:'Action' as const, description:'', tags:[], total:null, buildPoints:50}
  const flaw = {id:crypto.randomUUID(), name:'Pride', description:'', tags:[], flawPoints:null, magnitude:null, bane:null}
  const folder = {id:crypto.randomUUID(), name:'Magic', tab:'skills', order:0, folderId:null}
  const saved = {entry:skill,placement:{folderId:folder.id,order:0}}
  const backup = createBackup([],undefined,[folder],[],[saved,{entry:flaw}])
  const text = JSON.stringify(backup)
  assert.equal(backup.schemaVersion,23)
  const preview=previewLibrary(text)
  assert.deepEqual(preview.folders,[folder])
  assert.deepEqual(preview.sheets,[])
  assert.deepEqual(preview.zones,[])
  assert.deepEqual(preview.items.map(p=>readItem(p.item).entry),[skill,flaw])
  assert.deepEqual(preview.items[0].record.placement,saved.placement)
  assert.equal(preview.items[1].record.placement,undefined)
  assert.deepEqual(parseItems(text).map(e=>e.name),['Ember','Pride'])
  assert.deepEqual(parseItems(text,'flaws').map(e=>e.name),['Pride'])
  assert.throws(()=>parseItems(JSON.stringify({...backup,folders:[{...folder,tab:'flaws'}]})),/folder/)
  assert.throws(()=>previewLibrary(JSON.stringify({...backup,savedEntries:[saved,saved]})),/duplicate IDs/)
  assert.throws(()=>previewLibrary(JSON.stringify({...backup,savedEntries:[{entry:{...skill,buildPoints:'invalid'}}]})),/invalid saved/)
})

test('Library restore keeps standalone identities, folder order, empty branches and unchecked approvals',()=>{
  const outer={id:crypto.randomUUID(),name:'Gear',tab:'skills',folderId:null,order:4}
  const inner={...outer,id:crypto.randomUUID(),name:'Tools',folderId:outer.id,order:7}
  const empty={...outer,id:crypto.randomUUID(),name:'Empty',tab:'flaws'}
  const entry={id:crypto.randomUUID(),name:'Repair',function:'Action' as const,description:'',tags:[],total:null,buildPoints:60,gmApprovedNegativeCost:false}
  const saved={entry,placement:{folderId:inner.id,order:25}}
  const data=createBackup(current.characters,undefined,[inner,outer,empty],[],[saved])
  const preview=previewLibrary(JSON.stringify(data))
  assert.deepEqual(preview.folders,[inner,outer,empty])
  assert.equal(preview.sheets.length,current.characters.length)
  assert.equal(preview.items.length,1)
  const [{record,item}]=preview.items
  assert.equal(record.id,entry.id)
  assert.equal(item.sort,25)
  assert.deepEqual({entry:readItem(item).entry,placement:record.placement},saved)
})

test('TXT selection routes embedded and standalone builds separately and preflights both permissions',()=>{
  const zone={id:crypto.randomUUID(),name:'Mist',interactible:false,coverage:[1],effects:[]}
  const entry=readItem(newItem('flaw','Pride')).entry
  const character=parseBackup(file).characters[0]
  const batch=[character,{entry},zone]
  assert.throws(()=>previewText(batch,{actors:false,items:true}),/cannot create Actors/)
  assert.throws(()=>previewText(batch,{actors:true,items:false}),/cannot create Items/)
  const {actors,items}=previewText(batch,{actors:true,items:true})
  assert.deepEqual(actors.map(d=>d.type),['character','environment'])
  assert.deepEqual(items.map(d=>d.name),['Pride'])
  assert.equal(previewText([{entry}],{actors:false,items:true}).items.length,1)
  assert.equal(previewText([zone],{actors:true,items:false}).actors.length,1)
})

test('Library copies carry fresh portable IDs and preserve embedded builds and session state',()=>{
  const zone={id:crypto.randomUUID(),name:'Drought',interactible:true,coverage:[1],effects:[]}
  const skill={id:crypto.randomUUID(),name:'Climb',function:'Action' as const,description:'',tags:[],total:null,buildPoints:30}
  const flaw={id:crypto.randomUUID(),name:'Pride',description:'',tags:[],flawPoints:null,magnitude:null,bane:null}
  const library=previewLibrary(JSON.stringify(createBackup(current.characters,undefined,[],[zone],[{entry:skill},{entry:flaw}])))
  const before=structuredClone(library)
  const originals=[...library.sheets,...library.zones,...library.items]
  const names=new Map(originals.map(({record})=>[record.id,record.name+' (Copy)']))
  const copies=duplicateLibraryRecords(library,names)
  for(const [index,row] of copies.entries()){
    const previous=originals[index].record
    assert.notEqual(row.record.id,previous.id)
    assert.equal(row.record.name,names.get(previous.id))
    if ('item' in row) assert.equal(readItem(row.item).entry.id,row.record.id)
    else if ('flags' in row.actor) assert.equal(row.actor.flags.mutts.zoneId,row.record.id)
    else {
      assert.equal(JSON.parse(row.actor.system.portable).character.id,row.record.id)
      assert.deepEqual(row.actor.items,library.sheets[index].actor.items)
      assert.deepEqual(row.actor.effects,library.sheets[index].actor.effects)
    }
  }
  assert.deepEqual(library,before)
})
