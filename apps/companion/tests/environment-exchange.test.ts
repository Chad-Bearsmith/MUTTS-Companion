import assert from 'node:assert/strict'
import { test } from 'node:test'
import { looksLikeZone, parseTextZones } from '../src/library/text-zones.ts'
import { backupFile, readBackup } from '../src/storage/backup-file.ts'
import { createBackup } from '@mutts/core/domain/backup'
import { nativeZoneRecord, readSheetBackup } from '@mutts/core/library/environment-exchange'

const short = 'Extreme Heat – Magnitude 10 [Fatigue] – Combat Zones: 12345'
const ranked = 'Extreme Heat [E Rank]\n• Combat Zones: 12345\n• Magnitude 10 [Fatigue]'

test('TXT zone layouts preserve the title and distinguish coverage from condition bindings', () => {
  const { zones, messages } = parseTextZones([short, '', ...ranked.split('\n')])
  assert.deepEqual(messages, [])
  assert.deepEqual(zones.map(z=>z.name), ['Extreme Heat', 'Extreme Heat [E Rank]'])
  for (const zone of zones) {
    assert.deepEqual(zone.coverage,[1,2,3,4,5])
    assert.deepEqual(zone.effects.map(e=>[e.catalog?.definitionId,e.current]),[['condition.bane.fatigue',10]])
  }
  assert.ok(parseTextZones(['Ground','Combat Zones: 26','Magnitude 10 [not a condition]']).messages.length === 2)
  assert.ok(parseTextZones(['Ground','Magnitude 10 [Boost X]']).messages.length)
  const edited = parseTextZones([short.replace('10', '5'), '', ...ranked.split('\n')], zones)
  assert.deepEqual(edited.zones.map(z => z.id), zones.map(z => z.id))
})

test('Interactable accepts both TXT spellings and reports invalid values on the original zone', () => {
  for (const label of ['Interactable', 'Interactible']) {
    const { zones, messages } = parseTextZones(['Cursed Ground', label + ': Yes', 'Combat Zones: 45'])
    assert.deepEqual(messages, [])
    assert.equal(zones[0].interactible, true)
    const invalid = parseTextZones(['Cursed Ground', label + ': Maybe', 'Combat Zones: 45'])
    assert.equal(invalid.zones.length, 1)
    assert.deepEqual(invalid.messages, ['Line 2: Unrecognized zone field: ' + label + ': Maybe'])
  }
})

test('bulleted zones preserve ranks, Interactable markers and distinct bound conditions', () => {
  const lines = [
    '• Trap [E Rank] [Interactable] – Magnitude 5 [Recurring Acid] – Magnitude 5 [Hinder] – Combat Zones: 15',
    '• Roots [Interactible] – Magnitude 1 [Immobile] Combat Zones: 24',
    '• Vines – Magnitude 10 [Hinder Action] – Magnitude 10 [Hinder Reaction] – Combat Zones: 1245',
    '• Maze – Magnitude 5 [Compel Lost] – Combat Zones: 1',
    '• Ground – Magnitude 10 [Boost Attack] – Combat Zones: 12345',
  ]
  assert.equal(looksLikeZone([lines[1]]), true)
  const { zones, messages } = parseTextZones(lines)
  assert.deepEqual(messages, [])
  assert.deepEqual(zones.map(z => [z.name, z.interactible, z.coverage.join('')]), [
    ['Trap [E Rank]', true, '15'], ['Roots', true, '24'], ['Vines', false, '1245'],
    ['Maze', false, '1'], ['Ground', false, '12345'],
  ])
  assert.deepEqual(zones[0].effects.map(e => [e.catalog?.definitionId, e.variable]), [
    ['condition.bane.recurring-x', 'Acid'], ['condition.bane.hinder', undefined],
  ])
  assert.equal(zones[1].effects[0].name, 'Immobile')
  assert.deepEqual(zones[2].effects.map(e => e.target), ['function:Action', 'function:Reaction'])
  assert.equal(zones[3].effects[0].variable, 'Lost')
  assert.match(zones[4].effects[0].target ?? '', /\/effect\.attack$/)
})

test('Banes & Boons · Amplify and Reduce follow the bound Tag category without guessing custom Z', () => {
  const { zones, messages } = parseTextZones([
    '• Canopy', '• Magnitude 10 [Blind]', '• Magnitude 10 [Amplify Hidden]', '• Combat Zones: 135',
    '• Fog – Magnitude 5 [Amplify Acid] – Magnitude 5 [Reduce Hidden] – Combat Zones: 23',
    '• Mist – Boon: Magnitude 5 [Silver Mist] – Combat Zones: 4',
  ])
  assert.deepEqual(messages, [])
  assert.deepEqual(zones.flatMap(z => z.effects.map(e => e.catalog?.definitionId)), [
    'condition.bane.blind', 'condition.boon.amplify-x', 'condition.bane.amplify-x',
    'condition.bane.reduce-x', 'condition.boon.z',
  ])
  assert.equal(zones[2].effects[0].variable, 'Silver Mist')
  for (const label of ['Amplify Unlisted', 'Misspelled']) {
    const invalid = parseTextZones(['• Test – Magnitude 3 [' + label + '] – Combat Zones: 1'])
    assert.match(invalid.messages[0], /Unknown or ambiguous/)
  }
})

test('single zone exports strip encounter state and folder placement and retain source IDs', async () => {
  const {zones:[zone]} = parseTextZones([short])
  const file = backupFile([],undefined,[{...zone,placement:{folderId:crypto.randomUUID(),order:2},revision:5,active:true}])
  const restored = await readBackup(file)
  assert.equal(restored.schemaVersion,21)
  assert.deepEqual(restored.environmentalZones,[zone])
  const native = {type:'environment',name:zone.name,system:{coverage:{1:true,2:true,3:true,4:true,5:true},interactible:false,
    members:{x:'Actor.x'}, conditions:Object.fromEntries(zone.effects.map(e=>[e.id,e]))}}
  assert.deepEqual(nativeZoneRecord(native,zone.id,()=>crypto.randomUUID()),zone)
  const legacy = readSheetBackup(JSON.stringify(native),()=>crypto.randomUUID())
  assert.deepEqual(legacy.environmentalZones?.[0].effects,zone.effects)
  assert.deepEqual(createBackup([],undefined,[],[zone]).environmentalZones,[zone])
})

test('zone portraits round-trip alone and in libraries with validation and no encounter state', async () => {
  const {zones:[zone]} = parseTextZones([short])
  const art = 'data:image/png;base64,YWJj'
  for (const folders of [undefined, []]) {
    const file = backupFile([],folders,[{...zone,art,active:true,revision:1}])
    const restored = await readBackup(file)
    assert.equal(restored.schemaVersion,22)
    assert.deepEqual(restored.environmentalZones,[{...zone,art}])
    for (const bad of ['worlds/local.png','data:image/svg+xml;base64,YWJj',art+'a'.repeat(1400000)]) {
      assert.throws(()=>readSheetBackup(JSON.stringify({...restored,environmentalZones:[{...zone,art:bad}]}),()=>crypto.randomUUID()))
    }
  }
})
