import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseTextZones } from '../src/library/text-zones.ts'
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
