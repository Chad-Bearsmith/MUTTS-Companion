import {test} from 'node:test'
import assert from 'node:assert/strict'
import {emptyPlay} from '@mutts/core/domain/play'
import {createBackup, parseBackupData} from '@mutts/core/domain/backup'
import {isEffectActive, groupMagnitude} from '@mutts/core/library/skill-totals'
import {buildTagChoice} from '@mutts/core/library/build-tag-choices'
import {permanentSources} from '@mutts/core/library/automatic-play'
import {coreReference, coreConditions, conditionPin, resolveCorePlay} from '../src/library/core.ts'
import {parseTextSheets, textSheetRecord} from '../src/library/text-sheets.ts'
import {parseTextZones} from '../src/library/text-zones.ts'
import {zonePlay, newZone, projected, environmentalEffect} from '../src/library/environment.ts'
import {storeZone} from '../src/shared/zone-commands.ts'
import type {Room} from '../src/shared/model.ts'

const heat=(n:number)=>({...newZone('Heat'),coverage:[2,3],effects:[environmentalEffect('condition.bane.fatigue',n)]})
const build=(text:string)=>textSheetRecord(parseTextSheets('Courier\n• 60 Health\n• 50 Stamina\n'+text).sheets[0],'character')

test('Environmental Zones · all four personal Tags have distinct fixed costs and matching automatic conditions',()=>{
  const {sheet,play}=build(`• Shelter [Passive] – Magnitude 5 [Reduce Environmental Bane]
• Growth [Passive] – Magnitude 8 [Amplify Environmental Boon]
• Vulnerable [Flaw] [Permanent] – Magnitude 10 [Amplify Environmental Bane]
• Drought [Flaw] [Permanent] – Magnitude 5 [Reduce Environmental Boon]`)
  assert.deepEqual(sheet.skills.map(s=>s.buildPoints),[45,60])
  assert.deepEqual(sheet.flaws.map(f=>f.flawPoints),[85,60])
  assert.equal(permanentSources(sheet,coreReference).size,2)
  for(const tag of coreReference.tags.filter(t=>t.id.includes('-environmental-'))){
    assert.deepEqual(tag.cost,{kind:'fixed',amount:10,unit:tag.category==='Bane'?'Flaw Points':'BP'})
    if(tag.category==='Bane')assert.deepEqual(tag.contexts,['Flaw'])
    else{
      assert.ok(buildTagChoice(tag,'Passive',[],false))
      assert.deepEqual(tag.functions,['Passive'])
    }
  }
  const zone=heat(15)
  zone.effects.push(environmentalEffect('condition.boon.regenerate',10))
  const result=resolveCorePlay(zonePlay(play,[zone],2),sheet)
  assert.deepEqual(result.root.effects.filter(projected).map(e=>e.current),[20,13])
  assert.deepEqual(zone.effects.map(e=>e.current),[15,10])
})

test('Environmental Fatigue · apply both modifier families per source before grouping and restore at positive Magnitude',()=>{
  const {sheet,play}=build(`• Shelter [Passive] [If Wounded] – Magnitude 5 [Reduce Environmental Bane]
• Tireless [Passive] – Magnitude 3 [Reduce Fatigue]`)
  const zones=[heat(15),heat(8)]
  const original=emptyPlay()
  original.root.effects.push(environmentalEffect('condition.bane.fatigue',4))
  original.root.damage=1
  const first=resolveCorePlay(zonePlay(original,zones,2),sheet)
  const projectedValues=()=>first.root.effects.filter(projected).map(e=>e.current)
  assert.deepEqual(projectedValues(),[7,0])
  const fatigue=first.root.effects.filter(e=>e.name==='Fatigue' && isEffectActive(e))
  assert.equal(groupMagnitude(fatigue),8)
  assert.equal(first.root.effects[0].current,4)
  assert.deepEqual(resolveCorePlay(first,sheet),first)
  assert.deepEqual(resolveCorePlay(zonePlay(first,zones,3),sheet),first)
  first.root.damage=0
  const restored=resolveCorePlay(first,sheet)
  assert.deepEqual(restored.root.effects.filter(projected).map(e=>e.current),[12,5])
  assert.deepEqual(projectedValues(),[7,0])
  assert.equal(zonePlay(restored,zones,4).root.effects.some(projected),false)
  assert.deepEqual(zonePlay(play,zones,2).root.effects.filter(projected).map(e=>e.current),[12,5])
})

test('Environmental modifiers cannot be applied by a zone through creation, TXT, exchange or a shared room',()=>{
  const personal=coreConditions.conditions.filter(c=>c.id.includes('-environmental-'))
  assert.equal(personal.length,4)
  for(const def of personal){
    assert.throws(()=>environmentalEffect(def.id,5),/Environmental Zone/)
    assert.match(parseTextZones(['Ground – Magnitude 10 ['+def.label+'] – Combat Zones: 2']).messages.join(),/Environmental Zone/)
    const zone=heat(10)
    Object.assign(zone.effects[0],{name:def.label,kind:def.kind,catalog:{...conditionPin,definitionId:def.id}})
    assert.throws(()=>parseBackupData(createBackup([],undefined,[],[zone])),/Environmental Zone/)
    assert.throws(()=>storeZone({zones:[]} as unknown as Room,zone),/Environmental Zone/)
  }
})

test('Overlapping modifiers use normal stacking and apply Fatigue-specific Amplify once',()=>{
  const {sheet,play}=build(`• Brittle [Flaw] – Magnitude 5 [Amplify Environmental Bane]
• Exposed [Flaw] – Magnitude 7 [Amplify Environmental Bane]
• Frail [Flaw] – Magnitude 5 [Amplify Fatigue]`)
  const zone=heat(2)
  zone.effects.push(environmentalEffect('condition.bane.blind',4))
  const result=resolveCorePlay(zonePlay(play,[zone],2),sheet)
  assert.deepEqual(result.root.effects.filter(projected).map(e=>e.current),[15,12])
  assert.deepEqual(zonePlay(result,[]).root.effects,play?.root.effects)
})
