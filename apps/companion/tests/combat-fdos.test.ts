import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import type { Effect, PaidSkillUse } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import { conditionPin } from '../src/library/core.ts'
import { previewUse, resolveUse } from '../src/library/fdos.ts'

// Skill Rules → Adjustments to Final Degrees of Success and Magnitude & Final Degrees of Success.
function effect(kind: Effect['kind'], name: string, id: string, current: number, variable?: string): Effect {
  return {
    id: crypto.randomUUID(),
    kind,
    name,
    current,
    variable,
    source: 'Test Skill',
    active: true,
    static: false,
    baseline: null,
    catalog: { ...conditionPin, definitionId: 'condition.' + kind.toLowerCase() + '.' + id },
  }
}
test('each output uses its own active target adjustments before division and rounding', () => {
  const play = emptyPlay()
  play.root.effects = [
    effect('Boon', 'Reduce X', 'reduce-x', 7, 'Fire'),
    effect('Boon', 'Reduce X', 'reduce-x', 3, 'Fire'),
    effect('Bane', 'Amplify Bane', 'amplify-bane', 4),
    effect('Boon', 'Amplify Boon', 'amplify-boon', 5),
    { ...effect('Bane', 'Amplify X', 'amplify-x', 10, 'Fire'), active: false },
  ]
  const target = {
    key: 'target',
    name: 'Hound',
    sheet: { id: 'target', name: 'Hound', createdAt: '', updatedAt: '', revision: 1, play, sheet: emptySheet() },
  }
  const use: PaidSkillUse = {
    id: crypto.randomUUID(),
    range: 'any',
    options: [effect('Bane', 'Immobile', 'immobile', 0), effect('Boon', 'Boost', 'boost', 0)],
    combat: { tags: [], damage: 'Fire', unreducable: false, total: 50, history: [], remaining: ['target'] },
  }
  const input = { mode: 'apply' as const, target: 'target', fdos: 12, bindings: {} }
  const rows = (fdos: number) => previewUse(use, target, 'attacker', { ...input, fdos }).results.map((r) => r.row)
  assert.deepEqual(
    rows(12).map((r) => r.value),
    [4, 4, 4],
  )
  assert.deepEqual(
    rows(-4).map((r) => [r.failed, r.value]),
    [
      [true, 0],
      [false, 0],
      [false, 1],
    ],
  )
  const receipt = (fdos: number) => resolveUse(use, target, 'attacker', { ...input, fdos })
    .acknowledge(emptyPlay()).root.skillUses![0].combat!.resolved![0]
  assert.match(receipt(12).summary, /4 Damage \(4 FDoS\).*4 Magnitude \(16 FDoS\).*4 Magnitude \(17 FDoS\)/)
  play.root.recoveryLocked = true
  assert.throws(() => receipt(12), /left the encounter/)
  delete play.root.recoveryLocked
  const changed = resolveUse(use, target, 'attacker', input).apply!(play)
  assert.deepEqual(
    changed.root.effects.slice(-2).map((e) => e.current),
    [4, 4],
  )
  assert.equal(play.root.damage, 0)
  // Critical Success / Failure and [Minimal] apply after each recipient's modifiers.
  use.roll = {raw:33,die:33,choice:'',degrees:17,receipt:'',minimal:true}
  assert.equal(rows(17)[0].value,1)
  assert.equal(receipt(17).fdos, 1)
  assert.match(receipt(17).summary, /1 Damage \(1 FDoS\)/)
  use.roll = {...use.roll,minimal:undefined,choice:'No Effort'}
  assert.equal(rows(3)[0].fdos,0)
  assert.equal(rows(3)[0].failed,false)
  use.roll = {...use.roll,degrees:-17,choice:'Overextended Effort'}
  assert.equal(rows(12)[0].failed,true)
  assert.equal(rows(12)[0].value,0)
  delete use.roll
  use.combat!.unreducable = true
  assert.equal(rows(12)[0].value, 12)
})

test('Move · round up adjusted FDoS, skip intermediate Zones, consume Immobile before applying new effects',()=>{
 const play=emptyPlay()
 play.root.ap=2
 play.root.effects=[effect('Bane','Immobile','immobile',1)]
 const target={key:'t',name:'Hound',sheet:{id:'t',name:'Hound',createdAt:'',updatedAt:'',revision:1,play,sheet:emptySheet(),position:1}}
 const paid:PaidSkillUse={id:crypto.randomUUID(),range:'any',options:[],combat:{tags:[],movement:true,unreducable:false,total:50,history:[],remaining:['t']}}
 const input={mode:'apply' as const,target:'t',fdos:26,bindings:{},from:1,destination:3}
 assert.throws(()=>resolveUse(paid,target,'a',{...input,fdos:25}))
 const result=resolveUse(paid,target,'a',input)
 assert.equal(result.destination,2)
 const next=result.apply!(play)
 assert.equal(next.root.ap,2)
 assert.equal(next.root.effects.length,0)
 assert.equal(play.root.effects[0].current,1)
 assert.throws(()=>resolveUse(paid,target,'a',{...input,from:2}))
 assert.equal(resolveUse(paid,target,'a',{...input,destination:undefined}).destination,undefined)
})
