import { availableSkills } from '@mutts/core/library/shared-skills'
import { skillTargets } from '@mutts/core/library/automatic-play'
import { paySkill,paymentOptions } from '../src/library/skill-use.ts'
import type { IndependentSkill } from '@mutts/core/domain/sheet'
import assert from 'node:assert/strict'
import { conditions as catalog, manifest, tagFiles } from '@mutts/data'
import { test } from 'node:test'
import { createBackup, parseBackup } from '@mutts/core/domain/backup'
import { boundName, effectDisplayName } from '@mutts/core/domain/bound-name'
import { emptyPlay, endScene, endSession, entityPlay } from '@mutts/core/domain/play'
import { emptyIndependentBuild, emptySheet, packLockKey } from '@mutts/core/domain/sheet'
import type { ManualTag, Skill } from '@mutts/core/domain/sheet'
import { permanentSources, syncAutomaticPlay } from '@mutts/core/library/automatic-play'
import { loadConditionReference } from '@mutts/core/library/condition-reference'
import { loadReferencePack, tagSnapshot } from '@mutts/core/library/reference'
import { parseTextSheets } from '../src/library/text-sheets.ts'
import { resolveCorePlay } from '../src/library/core.ts'
import type { Effect } from '@mutts/core/domain/play'
import { isEffectActive, modifiedTotal } from '@mutts/core/library/skill-totals'

const pack = loadReferencePack(manifest, tagFiles)
const conditions = loadConditionReference(catalog)
const pin = { packId: conditions.id, contentVersion: conditions.contentVersion, rulesRevision: conditions.rulesRevision }
const key = packLockKey(pin)

function tag(id: string, bindings: Record<string, string> = {}): ManualTag {
  const definition = pack.tags.find((tag) => tag.id === id)
  assert.ok(definition && definition.category !== 'Function')
  return {
    id: crypto.randomUUID(), label: definition.label, category: definition.category,
    variables: definition.parameters.map(({ name }) => ({ name, value: bindings[name] ?? '' })),
    reference: { packId: manifest.id, contentVersion: manifest.contentVersion, rulesRevision: manifest.rulesRevision,
      definitionId: id, snapshot: tagSnapshot(definition, 'MUTTS rules') },
  }
}

function action(name: string, tags: ManualTag[]): Skill {
  return { id: crypto.randomUUID(), name, function: 'Action', description: '', buildPoints: 50, total: null, tags }
}

test('variable names replace whole placeholders and compute the printed wound percentage', () => {
  assert.equal(boundName('Delayed N X', [{ name: 'N', value: '2' }, { name: 'X', value: '[Boost Y]' }, { name: 'Y', value: 'Stamina' }]), 'Delayed 2 Boost Y')
  assert.equal(boundName('Over (N×10)% Wounded', [{ name: 'N', value: '7' }]), 'Over 70% Wounded')
})

test('R13 counters start at N, preserve progress on edits and backup, and only Charges refill after a scene', () => {
  const sheet = emptySheet()
  const charges = tag('restriction.charges', { N: '5' })
  const uses = tag('reward.uses', { N: '3' })
  const skill = action('Strike', [charges, uses, tag('restriction.charges', { N: '11' })])
  sheet.skills.push(skill)
  const play = syncAutomaticPlay(emptyPlay(), sheet, pack, [], conditions)
  assert.deepEqual(play.root.trackers.map(({ name, count, resetTo }) => [name, count, resetTo]), [
    ['5 Charges', 5, 5], ['3 Uses', 3, 3],
  ])
  play.root.trackers[0].count = 4
  play.root.trackers[1].count = 1
  charges.variables[0].value = '2'
  const adjusted = syncAutomaticPlay(play, sheet, pack, [], conditions)
  assert.deepEqual(adjusted.root.trackers.map(({ count }) => count), [2, 1])
  adjusted.root.trackers[0].count = 0
  assert.deepEqual(endSession(adjusted.root, false).trackers.map(({ count }) => count), [2, 1])

  const saved = createBackup([{
    id: crypto.randomUUID(), name: 'Tester', revision: 1, createdAt: '2026-11-27T01:00:00.000Z',
    updatedAt: '2026-11-27T01:00:00.000Z', sheet, play: adjusted,
  }])
  assert.deepEqual(parseBackup(JSON.stringify(saved)).characters[0].play, adjusted)
})

test('Passive and Flaw sources supply distinct Static Magnitudes and identify all Skills bearing the specified Tag', () => {
  const sheet = emptySheet()
  const attack = tag('effect.attack')
  const first = action('Strike', [attack])
  const second = action('Lunge', [tag('effect.attack')])
  const third = action('Stride', [tag('effect.move')])
  const passive: Skill = {
    id: crypto.randomUUID(), name: 'Combat training', description: '', function: 'Passive', buildPoints: 45,
    magnitude: null, remainder: null, tags: [tag('boon.boost-x-universal-or-category', { X: 'Attack' })],
  }
  const familiar = { id: crypto.randomUUID(), name: 'Familiar', function: 'Independent', description: '',
    total: 30, buildPoints: 80, tags: [], entity: emptyIndependentBuild() } satisfies Skill
  sheet.skills.push(first, second, third, passive, familiar)
  sheet.flaws.push({ id: crypto.randomUUID(), name: 'Sluggish', description: '', flawPoints: null, magnitude: 4,
    tags: [tag('flaw.inherited')], bane: tag('flaw-bane.hinder-initiative') })
  const play = syncAutomaticPlay(emptyPlay(), sheet, pack, [], conditions)
  const [boon, bane] = play.root.effects
  assert.deepEqual([effectDisplayName(boon), boon.source, boon.current, boon.active], ['Boost Attack', 'Combat training', 5, true])
  assert.deepEqual([bane.source, bane.kind, bane.current], ['Sluggish', 'Bane', 4])
  assert.deepEqual(entityPlay(play, familiar.id).effects.map(({ source }) => source), ['Sluggish'])
  for (const skill of [first, second]) assert.equal(modifiedTotal(20, skill, play.root.effects, key).total, 25)
  assert.equal(modifiedTotal(20, third, play.root.effects, key).total, 20)
  boon.current = 2
  boon.active = false
  passive.name = 'Renamed training'
  const synced = syncAutomaticPlay(play, sheet, pack, [], conditions)
  assert.deepEqual(synced.root.effects.map(({ source, current, active }) => [source, current, active]),
    [['Renamed training', 2, false], ['Sluggish', 4, true]])
  assert.equal(endScene(synced.root, false).effects[0].current, 5)
})

test('Permanent protects only the Static source supplied by that Passive or Flaw', () => {
  const sheet = emptySheet()
  const boon = tag('boon.boost')
  const bane = tag('flaw-bane.misfortune-x', { X: 'Health' })
  sheet.skills.push({ id: 'ward', name: 'Ward', function: 'Passive', buildPoints: null, magnitude: 2,
    remainder: null, description: '', tags: [boon, tag('unique.permanent')] })
  const flaw = { id: 'hindrance', name: 'Hindrance', flawPoints: null, magnitude: 2,
    description: '', tags: [tag('flaw.permanent')], bane }
  const independent: Skill = { id: 'ally', name: 'Ally', description: '', tags: [], function: 'Independent', total: null, buildPoints: 10, entity: { ...emptyIndependentBuild(), flaws: [flaw] } }
  sheet.skills.push(independent)
  assert.deepEqual([...permanentSources(sheet, pack)], [`auto:ward/${boon.id}`])
  assert.deepEqual([...permanentSources(sheet, pack, independent)], [`auto:ward/${boon.id}`, `auto:hindrance/${bane.id}`])
})

// Restriction Tags, Flaw Tags and Defeat Threshold (including ruling R18).
test('the imported Minotaur checks its wound boundary and propagates Rampage to every dependent source', () => {
  const { sheet } = parseTextSheets(`Minotaur [D Rank]
• 90 Health
• Blind Rage [E Rank] [Flaw] [If Rampage] – Magnitude 20 [Amplify Blind]
• Blood-Fueled Rampage [D Rank] [Passive] [Over 50% Wounded] – Magnitude 30 [Boost Attack] [Rampage Boon]
• Steady [D Rank] [Passive] [Under 50% Wounded] – Magnitude 5 [Calm Boon]`).sheets[0]
  const initial = emptyPlay()
  initial.root.damage = 224
  const names = (play: typeof initial) => play.root.effects.filter(isEffectActive).map(effectDisplayName).sort()
  const below = resolveCorePlay(initial, sheet)
  assert.deepEqual(names(below), ['Calm'])
  below.root.damage = 225
  const exact = resolveCorePlay(below, sheet)
  assert.deepEqual(names(exact), ['Amplify Blind', 'Boost Attack', 'Calm', 'Rampage'])
  const rampage = exact.root.effects.find(effect => effect.name === 'Rampage')!
  rampage.current = 8
  exact.root.damage = 226
  assert.deepEqual(names(resolveCorePlay(exact, sheet)), ['Amplify Blind', 'Boost Attack', 'Rampage'])
  exact.root.damage = 224
  const reduced = resolveCorePlay(exact, sheet)
  assert.deepEqual(names(reduced), ['Calm'])
  reduced.root.defeatThreshold = 260
  const restored = resolveCorePlay(reduced, sheet)
  assert.deepEqual(names(restored), ['Amplify Blind', 'Boost Attack', 'Rampage'])
  assert.equal(restored.root.effects.find(effect => effect.id === rampage.id)?.current, 8)
  assert.deepEqual(resolveCorePlay(restored, sheet), restored)
})

test('Muddy requires any active Mud source on its own entity and respects individual Boon toggles', () => {
  const { sheet } = parseTextSheets(`Nathan [F Rank]
• 30 Health
• Muddy [F Rank] [Passive] [If Mud] – Magnitude 10 [Hidden] [Reduce Remove Mud]`).sheets[0]
  const familiar = { id: crypto.randomUUID(), name: 'Ally', function: 'Independent', description: '',
    total: 30, buildPoints: null, tags: [], entity: emptyIndependentBuild() } satisfies Skill
  sheet.skills[0].tags.push(tag('unique.shared'))
  sheet.skills.push(familiar)
  const play = emptyPlay()
  const mud: Effect = { id: crypto.randomUUID(), kind: 'Bane', name: 'Mud', active: true, static: false, baseline: null, source: '', current: 3 }
  play.root.effects.push(mud, { ...mud, id: crypto.randomUUID(), active: false })
  const active = resolveCorePlay(play, sheet)
  const granted = (state: typeof play.root) => state.effects.filter(effect => effect.automatic && isEffectActive(effect))
  assert.equal(granted(active.root).length, 2)
  assert.equal(granted(entityPlay(active, familiar.id)).length, 0)
  active.root.effects.find(effect => effect.automatic)!.active = false
  assert.equal(granted(resolveCorePlay(active, sheet).root).length, 1)
  active.root.effects[0].current = 0
  assert.equal(granted(resolveCorePlay(active, sheet).root).length, 0)
  active.root.effects[1].active = true
  assert.equal(granted(resolveCorePlay(active, sheet).root).length, 1)
})

test('an unavailable threshold can be confirmed once and a threshold-changing Flaw cannot oscillate', () => {
  const { sheet } = parseTextSheets(`Test [F Rank]
• Ward [F Rank] [Passive] [Over 50% Wounded] – Magnitude 1 [Hidden] [Calm Boon]`).sheets[0]
  const play = resolveCorePlay(emptyPlay(), sheet)
  assert.deepEqual(play.root.effects.map(effect => effect.eligibility), ['table', 'table'])
  play.root.effects[0].conditionConfirmed = true
  assert.equal(resolveCorePlay(play, sheet).root.effects.filter(isEffectActive).length, 2)
  sheet.health.total = 30
  assert.equal(resolveCorePlay(play, sheet).root.effects.filter(isEffectActive).length, 0)

  const source = `Wanderer [F Rank]
• 30 Health
• Frail [F Rank] [Flaw] [Under 50% Wounded] – Magnitude 10 [Hinder Health]
• Clear [F Rank] [Flaw] [If Not Hinder Health] – Magnitude 3 [Blind]`
  const [choice] = parseTextSheets(source).sheets[0].choices
  const circular = parseTextSheets(source, {}, { [choice.key]: 'bane.hinder-x-universal-or-category' }).sheets[0].sheet
  const hurt = emptyPlay()
  hurt.root.damage = 60
  const resolved = resolveCorePlay(hurt, circular)
  assert.equal(resolved.root.effects[0].eligibility, 'inactive')
  assert.equal(isEffectActive(resolved.root.effects[1]), true)
  assert.deepEqual(resolveCorePlay(resolved, circular), resolved)
})

test('Use Skill respects Independent AP ownership, one-time payment, backup and scene cleanup', async () => {
  const { paySkill, paymentPools } = await import('../src/library/skill-use.ts')
  const sheet = emptySheet()
  const skill = action('Howl', [tag('bane.blind'), tag('restriction.charges', { N: '2' })])
  assert.ok(skill.function === 'Action')
  const wolf = { ...action('Wolf', []), total: null, function: 'Independent' as const, tags: [tag('independent.autonomous-n', { N: '2' })],
    entity: { ...emptyIndependentBuild(), autonomousOverride: false, skills: [skill] } }
  // Independent Tags → Autonomous N and Self-Directed supersede both legacy AP settings.
  const legacy = { ...wolf, tags: [], entity: { ...wolf.entity, autonomousOverride: true } }
  assert.deepEqual(paymentPools(legacy), ['parent'])
  assert.equal(entityPlay(resolveCorePlay(emptyPlay(), { ...sheet, skills: [legacy] }), legacy.id).ap, null)
  sheet.skills.push(wolf)
  const play = resolveCorePlay(emptyPlay(), sheet)
  play.root.ap = 3
  const own = entityPlay(play, wolf.id)
  assert.equal(own.ap, 0)
  own.ap = 2
  assert.deepEqual(paymentPools(wolf), ['parent', 'own'])
  const parentPaid = paySkill(play, skill, wolf, 'ap', 'parent')
  assert.equal(parentPaid.root.ap, 2)
  assert.equal(entityPlay(parentPaid, wolf.id).ap, 2)
  wolf.tags.push(tag('independent.self-directed'))
  assert.deepEqual(paymentPools(wolf), ['own'])
  assert.throws(() => paySkill(play, skill, wolf, 'ap', 'parent'))
  play.root.defeated = true
  const paid = paySkill(play, skill, wolf, 'ap', 'own')
  const state = entityPlay(paid, wolf.id)
  assert.equal(paid.root.ap, 3)
  assert.equal(state.ap, 1)
  assert.equal(state.trackers[0].count, 1)
  assert.equal(state.skillUses?.[0].options[0].name, 'Blind')
  assert.throws(() => paySkill(paid, skill, wolf, 'ap', 'own'))
  assert.equal(endScene(state, false).skillUses?.length ?? 0, 0)
  const now = new Date().toISOString()
  const backup = createBackup([{ id: crypto.randomUUID(), revision: 1, name: 'Test', sheet, play: paid, createdAt: now, updatedAt: now }])
  assert.equal(backup.schemaVersion, 20)
  assert.deepEqual(parseBackup(JSON.stringify(backup)).characters[0].play, paid)
})

test('Deployment waives AP once per scene and paid uses preserve that limit', async () => {
  const { paySkill } = await import('../src/library/skill-use.ts')
  const skill = action('Deploy', [tag('unique.deployment')])
  const play = emptyPlay()
  play.root.ap = 1
  const free = paySkill(play, skill, undefined, 'deployment', 'parent')
  assert.equal(free.root.ap, 1)
  const paid = paySkill(free, skill, undefined, 'ap', 'parent')
  assert.equal(paid.root.ap, 0)
  assert.throws(() => paySkill(paid, skill, undefined, 'deployment', 'parent'))
  assert.doesNotThrow(() => paySkill({ ...paid, root: endScene(paid.root, false) }, skill, undefined, 'deployment', 'parent'))
})

test('Shared Skills use one build and separate counters, bindings, and AP payments for each Independent', () => {
  const sheet = emptySheet()
  const shared = action('Signal', [tag('unique.shared'), tag('restriction.charges', {N:'1'}), tag('restriction.exhausting-n', {N:'3'})])
  const privateSkill = action('Veil', [tag('unique.shared-only'), tag('unique.n-free', {N:'2'})])
  function partner(name: string): IndependentSkill {
    return {id:crypto.randomUUID(), name, function:'Independent', description:'', total:30, buildPoints:80,
      tags:[tag('independent.autonomous-n',{N:'1'})], entity:emptyIndependentBuild()}
  }
  const first = partner('Scout'), second = partner('Sentry')
  sheet.skills.push(shared, privateSkill, first, second)
  assert.equal(availableSkills(sheet.skills).includes(privateSkill), false)
  for (const owner of [first, second]) {
    const roster = availableSkills(sheet.skills, owner)
    assert.deepEqual(roster, [shared, privateSkill])
    assert.equal(roster[0], shared)
    assert.ok(skillTargets(roster, owner).some(t => t.id === 'skill:' + privateSkill.id))
    assert.equal(owner.entity?.skills.length, 0)
  }
  const initial = resolveCorePlay(emptyPlay(), sheet)
  initial.root.ap = 2
  entityPlay(initial, first.id).ap = 1
  const forced=paymentOptions(shared,initial,first,'ap','parent',true)
  assert.equal(forced.pool,'split/1')
  assert.deepEqual(forced.pools,['split/1'])
  assert.equal(forced.plan.available,true)
  assert.throws(() => paySkill(initial, shared, first, 'ap', 'split/2'))
  // No Effort waives only AP. Both pools still have to cover the original cost.
  assert.throws(() => paySkill(initial, shared, first, 'critical', 'split/2'))
  const waived = paySkill(initial, shared, first, 'critical', 'split/1')
  assert.equal(waived.root.ap, 2)
  assert.equal(entityPlay(waived, first.id).ap, 1)
  assert.equal(entityPlay(waived, first.id).trackers.find(t => t.skillId === shared.id)?.count, 0)
  const used = resolveCorePlay(paySkill(initial, shared, first, 'ap', 'split/1'), sheet)
  assert.equal(used.root.ap, 0)
  assert.equal(entityPlay(used, first.id).ap, 0)
  assert.deepEqual([used.root, entityPlay(used, first.id), entityPlay(used, second.id)].map(
    state => state.trackers.find(t => t.skillId === shared.id)?.count), [1, 0, 1])
  assert.equal(used.root.trackers.some(t => t.skillId === privateSkill.id), false)
  assert.equal(entityPlay(used, second.id).trackers.find(t => t.skillId === privateSkill.id)?.count, 2)
})

test('Skill costs · Use N X is paid once, including on failed rolls, preserving inactive and Static sources', () => {
  const skill = action('Spend', [tag('restriction.use-n-x', { N:'5', X:'Sustenance' })])
  const play = emptyPlay()
  play.root.ap = 1
  const boon: Effect = { id:'b', kind:'Boon', name:'Sustenance', source:'Stores', active:true, current:5, static:true, baseline:5 }
  play.root.effects = [{...boon, active:false, current:100, id:'inactive'}]
  assert.throws(() => paySkill(play, skill, undefined, 'ap', 'parent'), /cannot be paid/)
  play.root.effects.push(boon)
  const paid = paySkill(play, skill, undefined, 'ap', 'parent')
  assert.deepEqual(paid.root.effects.map(e => [e.current,e.baseline]), [[100,5],[0,5]])
  assert.equal(paid.root.ap, 0)
  assert.equal(boon.current, 5)
})

test('Use N X · payment previews recalculate the group after each source loses Magnitude', () => {
  const skill = action('Spend', [tag('restriction.use-n-x', { N:'1', X:'Regenerate' })])
  for (const [first,second,expected] of [[3,1,2],[3,2,3],[1,1,0]]) {
    const play = emptyPlay()
    play.root.ap = 1
    play.root.effects = [
      {id:'a',kind:'Boon',name:'Regenerate',source:'A',active:true,current:first,static:false,baseline:null},
      {id:'b',kind:'Boon',name:'Regenerate',source:'B',active:true,current:second,static:true,baseline:second},
    ]
    const preview = (state:typeof play) => paymentOptions(skill,state,undefined,'ap','parent',true).plan.boons[0]
    const {magnitude,after} = preview(play)
    assert.deepEqual([magnitude,after],[first+1,expected])
    assert.deepEqual(play.root.effects.map(e=>e.current),[first,second])
    const paid = paySkill(play,skill,undefined,'ap','parent')
    assert.equal(preview(paid).magnitude,after)
    assert.equal(paid.root.skillUses?.[0].paymentReceipt,'1 AP paid · Regenerate '+magnitude+' → '+after)
    assert.equal(paid.root.effects.find(e=>e.static)?.current,second-1)
  }
})

test('Rewards · lose attached Skills with a depleted source, never infer an ambiguous name', async () => {
  const { attachments, lostRewards, rewardPoints } = await import('@mutts/core/library/rewards')
  const uses = tag('reward.uses',{N:'1'})
  const root = action('Charm',[tag('reward-unique.transferable'),uses])
  const other = action('Charm',[tag('reward-unique.transferable')])
  const attached = action('Gift',[tag('reward-unique.attached-to-x',{X:'Charm'})])
  assert.deepEqual(attachments(pack,[root,other,attached],root),[])
  const sheet = emptySheet()
  sheet.skills.push(root,attached)
  const state = syncAutomaticPlay(emptyPlay(),sheet,pack,[],conditions).root
  assert.equal(lostRewards(pack,sheet.skills,state).size,0)
  state.trackers[0].count=0
  assert.deepEqual([...lostRewards(pack,sheet.skills,state)],[root.id,attached.id])
  assert.equal(rewardPoints(70,-20),90)
})

test('Transferable · outside combat costs no AP. In combat either entity can spend 1 AP in the same zone', async()=>{
  const {transferReward}=await import('../src/library/transfer.ts')
  const make=()=>({id:crypto.randomUUID(),name:'Test',play:emptyPlay(),sheet:emptySheet(),revision:1,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),position:2})
  const a=make(),b=make()
  const root=action('Flask',[tag('reward-restriction.no-improvement'),tag('reward-unique.transferable'),tag('reward.uses',{N:'3'})])
  const extra=action('Sip',[tag('reward-restriction.no-improvement'),tag('reward-unique.attached-to-x',{X:'Flask'})])
  a.sheet.skills.push(root,extra)
  a.play=resolveCorePlay(a.play,a.sheet)
  a.play.root.trackers[0].count=1
  const [source,recipient]=transferReward(a,b,root.id,false,false)
  assert.equal(source.sheet.skills.length,0)
  assert.deepEqual(recipient.sheet.skills.map(s=>s.id),[root.id,extra.id])
  assert.ok(recipient.sheet.skills.every(s=>s.tags.every(t=>t.creditConfirmed)))
  assert.equal(recipient.sheet.skills[0].gmApprovedNegativeCost,true)
  assert.ok(root.tags.every(t=>!t.creditConfirmed))
  assert.equal(recipient.play.root.trackers[0].count,1)
  assert.equal(a.sheet.skills.length,2)
  assert.throws(()=>transferReward(a,b,root.id,true,true),/1 AP/)
  b.play.root.ap=3
  assert.throws(()=>transferReward(a,{...b,position:1},root.id,true,true),/Combat Zone/)
  assert.equal(transferReward(a,b,root.id,true,true)[1].play.root.ap,2)
  a.play.root.ap=1
  assert.equal(transferReward(a,b,root.id,true,false)[0].play.root.ap,0)
})

test('Transferable · bind each ambiguous attachment once, preserve existing namesakes and stop unresolved uses',async()=>{
  const {transferReward}=await import('../src/library/transfer.ts')
  const {attachments}=await import('@mutts/core/library/rewards')
  const make=()=>({id:crypto.randomUUID(),name:'Test',play:emptyPlay(),sheet:emptySheet(),revision:1,createdAt:'',updatedAt:''})
  const a=make(),b=make()
  const reward=()=>action('Flask',[tag('reward-unique.transferable'),tag('reward-restriction.no-improvement')])
  const extra=()=>action('Sip',[tag('reward-unique.attached-to-x',{X:'Flask'}),tag('reward-restriction.no-improvement')])
  const root=reward(),other=reward(),sip=extra(),stay=extra(),existing=reward(),current=extra()
  a.sheet.skills.push(root,other,sip,stay);b.sheet.skills.push(existing,current)
  assert.throws(()=>transferReward(a,b,root.id,false,false),/parent/)
  const links={[sip.id]:root.id,[stay.id]:other.id}
  a.play.root.skillUses=[{id:sip.id,range:'any',options:[]}]
  assert.throws(()=>transferReward(a,b,root.id,false,false,{links}),/pending/)
  delete a.play.root.skillUses
  const [left,right]=transferReward(a,b,root.id,false,false,{links})
  assert.ok(right.sheet.skills.find(s=>s.id===existing.id)!.tags.every(t=>!t.creditConfirmed))
  assert.ok(left.sheet.skills.find(s=>s.id===stay.id)!.tags.every(t=>!t.creditConfirmed))
  for(const [row,parent,child] of [[left,other,stay],[right,existing,current],[right,root,sip]] as const)
    assert.deepEqual(attachments(pack,row.sheet.skills,parent).map(s=>s.id),[child.id])
})

test('Independent transfer within a single sheet retains Uses and honors both AP pools and Self-Directed',async()=>{
  const {transferReward}=await import('../src/library/transfer.ts')
  const flask=action('Flask',[tag('reward-unique.transferable'),tag('reward-restriction.no-improvement'),tag('reward.uses',{N:'4'})])
  const owner:IndependentSkill={...action('Pet',[]),function:'Independent',total:null,entity:emptyIndependentBuild()}
  const a={id:crypto.randomUUID(),name:'A',play:emptyPlay(),sheet:emptySheet(),revision:1,createdAt:'',updatedAt:'',position:2}
  a.sheet.skills.push(flask,owner)
  a.play=resolveCorePlay(a.play,a.sheet)
  a.play.root.ap=2;a.play.root.trackers[0].count=1
  const [first]=transferReward(a,a,flask.id,true,true,{target:owner.id,parent:true})
  assert.equal(first.play.root.ap,1)
  assert.equal(entityPlay(first.play,owner.id).trackers[0].count,1)
  assert.equal(first.revision,2)
  first.sheet.skills[0].tags.push(tag('independent.autonomous-n',{N:'2'}))
  entityPlay(first.play,owner.id).ap=2
  const back=(parent:boolean)=>transferReward(first,first,flask.id,true,false,{owner:owner.id,parent})[0]
  assert.equal(back(true).play.root.ap,0)
  assert.equal(entityPlay(back(false).play,owner.id).ap,1)
  first.sheet.skills[0].tags.push(tag('independent.self-directed'))
  assert.throws(()=>back(true),/1 AP/)
  assert.equal(back(false).play.root.trackers[0].count,1)
})

test('Hosted transfer · recipient consent, stale and replay protection, and private source mappings',async()=>{
  const {applyCommand,publicView}=await import('../src/shared/model.ts')
  const room:import('../src/shared/model.ts').Room={gmKey:'gm',owners:{},numbers:{},actors:[],turn:null,round:1,revision:1}
  const root=action('Flask',[tag('reward-unique.transferable'),tag('reward-restriction.no-improvement')])
  for(const key of ['a','b']){
    const sheet=emptySheet(),play=emptyPlay()
    play.root.ap=3
    if(key==='a')sheet.skills.push(root)
    applyCommand(room,key,{type:'add',sheet:{id:crypto.randomUUID(),name:key,sheet,play,revision:1,createdAt:'',updatedAt:''},quantity:1,initiative:1})
  }
  const [a,b]=room.actors
  room.round=2
  for(const row of room.actors){row.position=2;row.play!.root.ap=3}
  assert.deepEqual(Object.keys(publicView(room,'b').sources!),[b.id])
  const request={type:'transfer' as const,id:a.id,to:b.id,skill:root.id,recipientPays:true,keep:true}
  applyCommand(room,'a',request)
  assert.equal(b.play?.root.ap,3)
  assert.equal(a.sheet?.skills.length,1)
  const accept={type:'answer-transfer' as const,ticket:room.transfers![0].ticket,answer:'accept' as const}
  assert.throws(()=>applyCommand(room,'a',accept),/appropriate owner/)
  b.position=4;b.revision++
  assert.throws(()=>applyCommand(room,'b',accept),/changed/)
  applyCommand(room,'a',{...accept,answer:'withdraw'})
  b.position=2;b.revision++
  applyCommand(room,'a',request)
  accept.ticket=room.transfers!.at(-1)!.ticket
  applyCommand(room,'b',accept)
  assert.equal(room.transfers!.at(-1)!.keep,false)
  assert.equal(b.play?.root.ap,2)
  assert.equal(a.sheet?.skills.length,0)
  assert.equal(b.sheet?.skills[0].id,root.id)
  assert.throws(()=>applyCommand(room,'b',accept),/closed/)
})

test('Transferable · Detached participants use their own Zone on either side before any payment',async()=>{
  const {exchange,transferZone}=await import('../src/library/transfer.ts')
  const flask=action('Flask',[tag('reward-unique.transferable'),tag('reward-restriction.no-improvement')])
  const pet:IndependentSkill={...action('Pet',[tag('independent.summon'),tag('independent.detached')]),function:'Independent',total:null,entity:emptyIndependentBuild()}
  const a={id:crypto.randomUUID(),name:'A',play:emptyPlay(),sheet:emptySheet(),revision:1,createdAt:'',updatedAt:'',position:2}
  const b={...a,id:crypto.randomUUID(),play:emptyPlay(),sheet:emptySheet(),review:{children:{[pet.id]:3 as number|null}}}
  a.sheet.skills.push(flask)
  b.sheet.skills.push(pet)
  a.play.root.ap=2
  const give=()=>exchange(a,b,flask.id,true,false,{target:pet.id})
  assert.equal(transferZone(b,pet.id),3)
  assert.throws(give,/Combat Zone/)
  b.review.children[pet.id]=null
  assert.throws(give,/Combat Zone/)
  assert.equal(a.play.root.ap,2)
  a.position=3
  b.review.children[pet.id]=3
  const {left,right}=give()
  assert.equal(left.play.root.ap,1)
  const back=()=>exchange(right,left,flask.id,true,true,{owner:pet.id})
  assert.equal(back().right.play.root.ap,0)
  b.review.children[pet.id]=null
  assert.throws(back,/Combat Zone/)
  assert.equal(left.play.root.ap,1)
})

test('Transferable · an Independent keeps its own deployment and temporary Flaw bonuses on transfer',async()=>{
  const {exchange,transferZone}=await import('../src/library/transfer.ts')
  const {availableTarget}=await import('../src/library/combat-targets.ts')
  const {temporaryMagnitude,withSummons}=await import('@mutts/core/library/summon-flaws')
  const {processTransfer}=await import('../src/shared/transfers.ts')
  const {tag:publishedTag}=await import('./activation-fixture.ts')
  for(const zone of [null,3]){
    const pet:IndependentSkill={...action('Pet',[tag('independent.summon'),tag('independent.detached'),
      tag('reward-unique.transferable'),tag('reward-independent.no-improvement')]),function:'Independent',total:50,entity:emptyIndependentBuild()}
    const row=(name:string)=>({id:crypto.randomUUID(),name,play:emptyPlay(),sheet:emptySheet(),revision:1,createdAt:'',updatedAt:'',
      position:2,review:{children:{} as Record<string,number|null>},targets:{},initiative:0,pendingInitiative:false,surprise:false,tie:0})
    const a=row('A'),b=row('B')
    a.sheet.skills.push(pet)
    a.review.children[pet.id]=zone
    for(const owner of [a,b]){
      owner.sheet.flaws=[{id:crypto.randomUUID(),name:'Bond',description:'',flawPoints:null,magnitude:5,
        tags:[publishedTag('flaw.n-per-summon',{N:'5'})],bane:tag('flaw-bane.hinder-x',{X:'Health'})}]
      owner.play=withSummons(resolveCorePlay(owner.play,owner.sheet),owner.sheet,owner.review.children)
    }
    a.play.root.ap=2
    const {left,right}=exchange(a,b,pet.id,true,false)
    assert.equal(a.review.children[pet.id],zone)
    assert.equal(left.review?.children?.[pet.id],undefined)
    assert.equal(right.review?.children?.[pet.id],zone)
    assert.equal(availableTarget(right,pet.id),zone!==null)
    assert.equal(transferZone(right,pet.id),zone??undefined)
    const room={actors:[a,b],gmKey:'gm',owners:{[a.id]:'sender',[b.id]:'receiver'},round:2,turn:a.id,numbers:{},revision:1}
    const ticket=crypto.randomUUID()
    processTransfer(room,'sender',{type:'transfer',ticket,id:a.id,to:b.id,skill:pet.id,recipientPays:false})
    assert.equal(a.review.children[pet.id],zone)
    assert.equal(a.play.root.ap,2)
    processTransfer(room,'receiver',{type:'answer-transfer',ticket,answer:'accept'})
    assert.equal(a.play.root.ap,1)
    assert.equal(a.play.root.summons,undefined)
    assert.equal(a.review.children[pet.id],undefined)
    assert.equal(b.review.children[pet.id],zone)
    assert.equal(temporaryMagnitude(b.sheet.flaws[0],b.sheet.skills,b.play.root.summons),zone===null?0:5)
  }
})
