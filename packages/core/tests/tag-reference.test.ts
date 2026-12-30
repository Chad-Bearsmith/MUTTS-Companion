import { coreReference } from '@mutts/core/library/official-rules'
import { manifest, tagFiles as files } from '@mutts/data'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { findTags, loadReferencePack, referenceCost } from '@mutts/core/library/reference'
import { editableTagCost, flawCost, flawStaticMagnitude, skillCost } from '@mutts/core/library/build-cost'
import { flawWarnings, skillWarnings } from '@mutts/core/library/build-warnings'
import { incompatibleTags, requiredTags } from '@mutts/core/library/core-build-rules'
import type { ManualTag, Skill } from '@mutts/core/domain/sheet'

const data = new URL('../../data/', import.meta.url)
const fileIndex = readdirSync(new URL('tags/', data)).map((name) => `tags/${name}`)
const rules = readFileSync(new URL('../../../docs/RULES.md', import.meta.url), 'utf8')
const pack = loadReferencePack(manifest, files)
const { tags } = pack

test('the bundled Tag index covers every manifest entry and category file', () => {
  assert.deepEqual(Object.keys(files).sort(), [...manifest.files].sort())
  assert.deepEqual(fileIndex.sort(), [...manifest.files].sort())
})

function linkedTag(id: string, bindings: Record<string, string> = {}): ManualTag {
  const definition = tags.find((tag) => tag.id === id)
  assert.ok(definition?.category && definition.category !== 'Function')
  return {
    id, label: definition.label, category: definition.category,
    variables: definition.parameters.map(({ name }) => ({ name, value: bindings[name] ?? '' })),
    reference: {
      packId: pack.manifest.id, contentVersion: pack.manifest.contentVersion, rulesRevision: pack.manifest.rulesRevision,
      definitionId: id,
      snapshot: {
        label: definition.label, description: definition.ruleText ?? '',
        section: definition.section, printedCost: referenceCost(definition), attribution: 'MUTTS',
      },
    },
  }
}

const action = { id: 'skill', name: 'Strike', description: '', buildPoints: 100, function: 'Action', total: 70, tags: [] } satisfies Skill

test('Build checks Function categories and the published Strike example', () => {
  // Skill Tags → Function, Trigger, Opposition, Effect, Damage, Boon, Range, and Expertise Tags.
  assert.deepEqual(skillWarnings(pack, action), ['[Action] requires Effect.', '[Action] requires Range.'])
  const attack = linkedTag('effect.attack')
  const range = linkedTag('range.same-zone')
  assert.deepEqual(skillWarnings(pack, { ...action, tags: [attack, range] }), ['[Attack] requires a Damage or Bane Tag.'])
  assert.deepEqual(skillWarnings(pack, { ...action, tags: [attack, linkedTag('damage.bludgeoning'), range] }), [])
  const reaction = { ...action, function: 'Reaction' as const, tags: [range] }
  assert.deepEqual(skillWarnings(pack, reaction), ['[Reaction] requires Trigger.', '[Reaction] requires Opposition or Effect.'])
  assert.deepEqual(skillWarnings(pack, { ...reaction, tags: [range, linkedTag('trigger.on-attack'), linkedTag('opposition.defend')] }), [])
  assert.deepEqual(skillWarnings(pack, { ...reaction, tags: [range, linkedTag('trigger.on-attack'), attack, linkedTag('damage.bludgeoning')] }), [])
  assert.deepEqual(skillWarnings(pack, { ...action, function: 'Passive', magnitude: 1, remainder: 0 }), ['[Passive] requires Boon.'])
  const expertise = skillWarnings(pack, { ...action, function: 'Expertise', tags: [
    linkedTag('expertise.broad'), linkedTag('expertise.limited'), linkedTag('unique.lucky'),
  ] })
  assert.ok(expertise.includes('[Expertise] allows only one Expertise Tag.'))
  assert.ok(expertise.includes('[Expertise] requires GM approval for Unique or Restriction Tags.'))
})

test('explicit Tag conflicts, prerequisites, and Reward approval use the exact bundled IDs', () => {
  // Skill Tags → Restriction, Range, Independent, and Unique Tags; Wealth & Rewards → Unique Tags.
  const reaction = { ...action, function: 'Reaction' as const, tags: [
    { ...linkedTag('restriction.automatic'), label: 'Instant' }, linkedTag('unique.delay'),
    linkedTag('range.self-only'), linkedTag('range.self'), linkedTag('trigger.on-attack'),
    linkedTag('effect.attack'), linkedTag('damage.fire'), linkedTag('damage.cold'),
  ] }
  assert.deepEqual(skillWarnings(pack, reaction), [
    '[Automatic] allows at most one Damage Tag.',
    '[Self Only] cannot be combined with another Range Tag.',
    '[Automatic] is incompatible with [Delay].',
  ])
  const independent = { ...action, function: 'Independent' as const, tags: [
    linkedTag('independent.revive'), linkedTag('independent.summon'), linkedTag('independent.anchored'), linkedTag('independent.detached'),
  ] }
  assert.deepEqual(skillWarnings(pack, independent), [
    'Confirm [Revive] has [Reset] on the same Skill.', '[Anchored] is incompatible with [Detached].',
  ])
  const reward = { ...action, tags: [linkedTag('effect.recover'), linkedTag('range.self'), linkedTag('reward-unique.transferable')] }
  assert.deepEqual(skillWarnings(pack, reward), [
    'Reward Tags require an approved Reward build or explicit GM approval.',
    'Confirm [Transferable] has [No Improvement] on the same Skill.',
  ])
  assert.deepEqual(skillWarnings(pack, { ...reward, tags: [...reward.tags, linkedTag('reward-restriction.no-improvement')] }), [
    'Reward Tags require an approved Reward build or explicit GM approval.',
  ])
  for (const [subject, ...alternatives] of requiredTags) {
    assert.ok([subject, ...alternatives.flat()].every((id) => tags.some((tag) => tag.id === id)))
  }
  for (const ids of incompatibleTags) assert.ok(ids.every((id) => coreReference.tags.some((tag) => tag.id === id)))
})

test('Build checks top-level bindings and leaves manual Tags and unavailable pins for table review', () => {
  // Skill Tags → Tag Variables and R13. Tag Library → Versioning, offline storage and migration.
  const baseTags = [linkedTag('effect.recover'), linkedTag('range.self')]
  for (const [value, isValid] of [['', false], ['1.5', false], ['0', false], ['11', false], ['1', true], ['10', true]] as const) {
    const warnings = skillWarnings(pack, { ...action, tags: [...baseTags, linkedTag('restriction.charges', { N: value })] })
    assert.deepEqual(warnings, isValid ? [] : ['[N Charges]: Enter a whole number from 1 to 10 for N.'])
  }
  const old = linkedTag('restriction.charges', { N: '0' })
  if (old.reference) old.reference.rulesRevision = `sha256:${'0'.repeat(64)}`
  const manual = { ...linkedTag('effect.attack'), reference: undefined }
  assert.deepEqual(skillWarnings(pack, { ...action, tags: [manual, linkedTag('range.self'), old] }), [
    'Review custom Tag rules at the table.',
    'Review Tags linked to unavailable definitions or versions at the table.',
  ])
  const shared = { ...action, tags: [...baseTags, linkedTag('unique.shared-only')] }
  assert.deepEqual(skillWarnings(pack, shared), [])
  assert.deepEqual(skillWarnings(pack, shared, true), ['[Shared] and [Shared Only] cannot be built as subordinate Skills.'])
})

test('Flaw warnings use the Flaw context and the exact 100% wound condition', () => {
  // Creating Flaws; Flaw Tags → Flaw Tags and Bane Tags.
  const flaw = { id: 'flaw', name: 'Slow to Act', description: '', flawPoints: 55, magnitude: 10, tags: [], bane: null }
  const bane = linkedTag('flaw-bane.hinder-initiative')
  assert.deepEqual(flawWarnings(pack, flaw), ['A Flaw requires one Bane Tag.'])
  assert.deepEqual(flawWarnings(pack, { ...flaw, bane }), [])
  assert.deepEqual(flawWarnings(pack, { ...flaw, bane, tags: [linkedTag('flaw.permanent')] }), [
    '[Permanent] is incompatible with [Hinder Initiative].',
  ])
  for (const n of ['9', '10']) {
    const warnings = flawWarnings(pack, { ...flaw, bane, tags: [
      linkedTag('flaw.if-defeated'), linkedTag('flaw.over-n-10-wounded', { N: n }),
    ] })
    assert.deepEqual(warnings, n === '10' ? ['[If Defeated] is incompatible with [Over 100% Wounded].'] : [])
  }
})

test('Strike matches the published 100 BP example; additional Damage Tags cost 5 BP', () => {
  const attack = linkedTag('effect.attack')
  const bludgeoning = linkedTag('damage.bludgeoning')
  const range = linkedTag('range.same-zone')
  const strike = skillCost(pack, { ...action, tags: [attack, bludgeoning, range] })
  assert.equal(strike.total, 30)
  assert.equal(strike.result, 'Calculated Skill Total 70')
  const piercing = linkedTag('damage.piercing')
  assert.equal(skillCost(pack, { ...action, tags: [attack, bludgeoning, piercing, range] }).total, 35)
  const partial = skillCost(pack, { ...action, tags: [attack, bludgeoning, { ...piercing, reference: undefined }, range] })
  assert.equal(partial.total, null)
  assert.equal(partial.subtotal, 20)
})

test('Reaction caps the combined Trigger cost and preserves signed Range prices', () => {
  const result = skillCost(pack, {
    ...action, function: 'Reaction',
    tags: ['trigger.on-action', 'trigger.on-reaction', 'opposition.defend', 'range.self-only'].map((id) => linkedTag(id)),
  })
  assert.equal(result.lines.find(({ id }) => id === 'trigger-cap')?.amount, -20)
  assert.equal(result.lines.find(({ id }) => id === 'range.self-only')?.amount, -20)
  assert.equal(result.total, 70)

  const pending = skillCost(pack, {
    ...action, function: 'Reaction',
    tags: [linkedTag('range.self-only'), linkedTag('restriction.self-active')],
  })
  assert.equal(pending.lines[1].note, 'Review overlap with Self-Active')
  assert.equal(pending.subtotal, 10)

  const approval = skillCost(pack, { ...action, function: 'Reaction', tags: [linkedTag('range.self-only')] })
  assert.equal(approval.subtotal, -10)
  assert.equal(approval.total, null)
  assert.match(approval.message ?? '', /requires GM approval/)
})

test('Charges and Uses have nominal signed costs, with credit held for table review', () => {
  for (const [id, factor] of [['restriction.charges', 5], ['reward.uses', 25]] as const) {
    for (const n of ['1', '3', '10', '0', '11', '1.5', '']) {
      const cost = skillCost(pack, { ...action, tags: [linkedTag(id, { N: n })] })
      assert.equal(cost.lines[1].amount, Number(n) >= 1 && Number(n) <= 10 && !n.includes('.') ? -(11 - Number(n)) * factor : null)
      assert.ok(cost.lines[1].note)
      assert.equal(cost.subtotal, 10)
      assert.equal(cost.total, null)
    }
  }
  const draining = skillCost(pack, { ...action, tags: [linkedTag('restriction.draining-n', { N: '5' })] })
  assert.equal(draining.lines[1].amount, -5)
  assert.equal(draining.lines[1].note, 'Confirm the credit at the table')
  const old = linkedTag('effect.attack')
  if (old.reference) old.reference.contentVersion = '0.9.0'
  const unavailable = skillCost(pack, { ...action, tags: [old] })
  assert.equal(unavailable.lines[1].note, 'Cost unavailable for this linked version')
  assert.equal(unavailable.total, null)
})

test('Passive Magnitude buys whole increments and the published Slow to Act example uses Flaw Points', () => {
  // Creating [Passive] Skills, Improving & Upgrading a Passive Skill, and Example Flaws.
  const passive = skillCost(pack, {
    ...action, function: 'Passive', buildPoints: 102, magnitude: null, remainder: null, tags: [linkedTag('boon.regenerate')],
  })
  assert.equal(passive.total, 50)
  assert.equal(passive.result, 'Calculated Static Magnitude 10 · 2 remainder BP')
  const flaw = flawCost(pack, {
    id: 'flaw', name: 'Slow to Act', description: '', flawPoints: 55, magnitude: null, tags: [],
    bane: linkedTag('flaw-bane.hinder-initiative'),
  })
  assert.equal(flaw.unit, 'Flaw Points')
  assert.equal(flaw.total, 5)
  assert.equal(flaw.result, 'Calculated Static Magnitude 10')
})

test('Flaw Magnitudes derive from points and include explicit growth and Permanent exceptions', () => {
  const flaw = { id: 'flaw', name: 'Compulsion', description: '', flawPoints: 145, magnitude: 7,
    tags: [linkedTag('flaw.permanent')], bane: linkedTag('bane.compel-x', { X: 'Ensure order' }) }
  assert.equal(flawStaticMagnitude(flaw, flawCost(pack, flaw)), 20)
  assert.match(flawCost(pack, { ...flaw, flawPoints: 95 }).message ?? '', /requires Static Magnitude 20/)
  assert.equal(flawCost(pack, { ...flaw, flawPoints: 95, bane: linkedTag('bane.blind') }).staticMagnitude, 10)
  const growing = { ...flaw, flawPoints: 225, tags: [linkedTag('flaw.n-on-bane', { N: '5' })],
    bane: linkedTag('flaw-bane.amplify-fatigue') }
  assert.equal(flawCost(pack, growing).staticMagnitude, 0)
  assert.equal(flawCost(pack, { ...growing, flawPoints: 226 }).staticMagnitude, undefined)
})

test('every published Skill, Flaw and Reward Tag definition matches its source text and reference cost', () => {
  assert.equal(manifest.rulesRevision, `sha256:${createHash('sha256').update(rules).digest('hex')}`)
  const sections = [
    ['Skill Tags', ['Function', 'Trigger', 'Opposition', 'Effect', 'Damage', 'Bane', 'Boon', 'Unique', 'Restriction', 'Range', 'Independent', 'Expertise']],
    ['Flaw Tags', ['Flaw Function', 'Flaw', 'Bane']],
    ['Wealth & Rewards', ['Unique', 'Restriction', 'Independent']],
  ] as const
  let total = 0
  for (const [group, categories] of sections) {
    const chapter = rules.split(`\n# ${group}\n`)[1].split(/\n# /)[0]
    for (const category of categories) {
      const heading = `${category} Tags`
      const section = chapter.split(`\n## ${heading}\n`)[1].split(/\n## /)[0]
      const name = (group === 'Skill Tags' && category !== 'Restriction') || category === 'Flaw Function'
        ? heading : `${group} → ${heading}`
      const unit = group === 'Flaw Tags' ? 'Flaw Points' : 'BP'
      const expected = [...section.matchAll(/^\*\*• (.+?) \\\[(.*?)\\\]:\*\* (.+)$/gm)].map(([, cost, label, body]) => {
        const compiledCost = cost === '⏹' ? { kind: 'inherent' } : /^-?\d+$/.test(cost)
          ? { kind: 'fixed', amount: Number(cost), unit }
          : { kind: 'formula', expression: cost, unit }
        const text = body.replaceAll('\\[', '[').replaceAll('\\]', ']').replaceAll('**', '').replace(/<\/?u>/g, '').trim()
        return { label, cost: compiledCost, text }
      })
      assert.ok(expected.length > 0, `Empty source section: ${name}`)
      assert.deepEqual(tags.filter((tag) => tag.section === name).map(({ label, cost, ruleText }) =>
        ({ label, cost, text: ruleText })), expected, name)
      total += expected.length
    }
  }
  assert.equal(tags.length, total)
  assert.equal(tags.length, 220)
  assert.match(manifest.sections['Damage Tags'], /additional Damage Tags cost 5/)
  assert.equal(tags.filter((tag) => tag.label === 'No Improvement' && tag.contexts.includes('Reward')).length, 2)
  assert.equal(tags.filter((tag) => tag.label === 'Boost X' && tag.category === 'Boon').length, 3)
})

test('Tag searches combine bracketed terms, categories and contexts', () => {
  assert.deepEqual(findTags(tags, ' [SELF    only] ', 'Range', 'Skill').map(({ id }) => id), ['range.self-only'])
  assert.deepEqual(findTags(tags, '', 'Function', 'Flaw').map(({ id }) => id), ['flaw.function'])
  assert.equal(findTags(tags, 'Self', 'Expertise', '').length, 0)
})

test('the bundled reference loader detects missing files, duplicate IDs and unsupported manifests', () => {
  assert.throws(() => loadReferencePack(manifest, { ...files, 'tags/range.json': undefined }), /Missing Tag reference file/)
  const functionTags = files['tags/function.json']
  assert.throws(() => loadReferencePack(manifest, {
    ...files, 'tags/function.json': [...functionTags, functionTags[0]],
  }), /Duplicate Tag definition/)
  assert.throws(() => loadReferencePack({ ...manifest, schemaVersion: 99 }, files), /manifest is invalid/)
})

test('parameterized entries preserve published formulas, contexts, and confirmed bounds', () => {
  const review = readFileSync(new URL('../../../docs/RULES_REVIEW.md', import.meta.url), 'utf8')
  // docs/RULES_REVIEW.md → Designer decision log R13.
  assert.match(review, /Charges and Uses each allow integer N from 1 through 10, inclusive/)
  for (const [id, factor, context] of [['restriction.charges', 5, 'Skill'], ['reward.uses', 25, 'Reward']]) {
    const definition = tags.find((tag) => tag.id === id)
    assert.deepEqual(definition?.cost, { kind: 'formula', expression: `-((11-N)×${factor})`, unit: 'BP' })
    assert.deepEqual(definition?.contexts, [context])
    assert.deepEqual(definition?.parameters.map((parameter) =>
      parameter.kind === 'integer' ? [parameter.name, parameter.minimum, parameter.maximum] : [],
    ), [['N', 1, 10]])
  }
  const remove = tags.find((tag) => tag.id === 'effect.remove-specific')
  assert.deepEqual(remove?.parameters, [{ name: 'X', kind: 'tag', categories: ['Bane', 'Boon'] }])
  assert.deepEqual(tags.find((tag) => tag.id === 'effect.support')?.functions, ['Reaction'])
  assert.ok(findTags(tags, 'Uses', 'Restriction', 'Reward').some(({ id }) => id === 'reward.uses'))
})

test('the original manifest formats remain readable and invalid parameter bounds fail safely', () => {
  const { id, name, contentVersion, rulesRevision, dependencies, source, support } = manifest
  const former = {
    id, name, contentVersion, rulesRevision, dependencies, schemaVersion: 1,
    source: { title: source.title, path: source.path, license: source.license },
    support: { ...support, description: 'summary' },
    files: ['tags/function.json'],
  }
  const original = files['tags/function.json'].map(({ ruleText, ...record }: { ruleText: string }) =>
    ({ ...record, summary: ruleText }),
  )
  assert.equal(loadReferencePack(former, { 'tags/function.json': original }).tags.length, 6)
  assert.equal(loadReferencePack({ ...former, schemaVersion: 2 }, { 'tags/function.json': original }).tags.length, 6)

  const restrictions = files['tags/restriction.json']
  const [charges] = restrictions
  const broken = { ...charges, parameters: [{ ...charges.parameters[0], minimum: 11 }] }
  assert.throws(() => loadReferencePack(manifest, {
    ...files, 'tags/restriction.json': [broken, ...restrictions.slice(1)],
  }), /Invalid Tag definition/)
})


test('the six X Cost Tags price their nested definitions and wrapper-specific exceptions', () => {
  // RULES.md → Bane Tags, Boon Tags, Restriction Tags, and Independent Tags.
  const exhausting = linkedTag('restriction.exhausting-n', { N: '2' })
  for (const id of ['restriction.x-activation', 'independent.x-summon']) {
    assert.equal(editableTagCost(pack, { ...linkedTag(id), nestedTag: exhausting }), -50)
    assert.equal(editableTagCost(pack, linkedTag(id, { X: '[Exhausting 2]' })), -50)
    assert.equal(editableTagCost(pack, linkedTag(id, { X: 'Exhausting N' })), null)
  }
  assert.equal(editableTagCost(pack, exhausting), -25)
  for (const [category, base] of [['bane', 'bane.hinder'], ['boon', 'boon.boost']] as const) {
    const nestedTag = linkedTag(base)
    const baseCost = editableTagCost(pack, nestedTag)!
    assert.equal(editableTagCost(pack, { ...linkedTag(`${category}.cumulative-x`), nestedTag }), baseCost + 25)
    assert.equal(editableTagCost(pack, linkedTag(`${category}.cumulative-x`, { X: nestedTag.label })), baseCost + 25)
    assert.equal(editableTagCost(pack, { ...linkedTag(`${category}.delayed-n-x`, { N: '1' }), nestedTag }), baseCost - 5)
    assert.equal(editableTagCost(pack, { ...linkedTag(`${category}.delayed-n-x`, { N: '9' }), nestedTag }), 5)
  }
  const boost = linkedTag('boon.boost-x-universal-or-category', { X: 'Health' })
  assert.equal(editableTagCost(pack, linkedTag('boon.cumulative-x', { X: 'Boost Health' })), null)
  assert.equal(editableTagCost(pack, { ...linkedTag('boon.cumulative-x'), nestedTag: boost }), 35)
  assert.equal(editableTagCost(pack, { ...linkedTag('bane.cumulative-x'), nestedTag: boost }), null)
})

test('Skill Tags · N defaults to positive, Delay is exclusive and delayed Boons exclude Passives', async () => {
  const {coreReference} = await import('@mutts/core/library/official-rules')
  const {hasTagBinding} = await import('@mutts/core/library/reference')
  const {buildTagChoice} = await import('@mutts/core/library/build-tag-choices')
  const delayed = coreReference.tags.find(t=>t.id==='boon.delayed-n-x')!
  assert.deepEqual(delayed.functions,['Action','Reaction'])
  assert.equal(buildTagChoice(delayed,'Passive',[],false),false)
  const n=delayed.parameters.find(p=>p.name==='N')!
  assert.deepEqual(['-1','0','1','1.5'].map(v=>hasTagBinding(v,n)),[false,false,true,false])
  const conflict={...action,tags:[linkedTag('unique.delay'),linkedTag('restriction.delayed-n',{N:'2'})]}
  assert.ok(skillWarnings(pack,conflict).some(message=>message.includes('incompatible')))
})

test('Delayed N X only fits Action and Reaction and counts as its bound Tag in both saved forms', async () => {
  const {coreReference,corePin} = await import('@mutts/core/library/official-rules')
  const {canUseTagDefinition} = await import('@mutts/core/library/reference')
  const {skillTargets} = await import('@mutts/core/library/automatic-play')
  const {effectTagTarget, modifiedTotal} = await import('@mutts/core/library/skill-totals')
  const {conditionCatalogKey} = await import('@mutts/core/library/official-play')
  const {conditionPin} = await import('@mutts/core/library/official-rules')
  for (const category of ['Bane','Boon'] as const) {
    const id = category.toLowerCase() + '.delayed-n-x'
    const def = coreReference.tags.find(t => t.id === id)!
    assert.deepEqual(def.contexts,['Skill'])
    assert.deepEqual(def.functions,['Action','Reaction'])
    assert.equal(canUseTagDefinition(def,[category]),false)
    const bound = linkedTag(category === 'Bane' ? 'bane.blind' : 'boon.regenerate')
    Object.assign(bound.reference!,corePin)
    const wrapper = linkedTag(id,{N:'2',X:bound.label})
    Object.assign(wrapper.reference!,corePin)
    const target = effectTagTarget(bound)
    for (const tag of [wrapper,{...wrapper,nestedTag:bound}]) {
      const skill = {...action,tags:[tag]}
      assert.ok(skillTargets([skill]).some(t => t.id===target))
      assert.equal(modifiedTotal(50,skill,[{id:'buff',name:'Boost X',kind:'Boon',current:10,active:true,static:false,
        baseline:null,source:'Trainer',target,catalog:{...conditionPin,definitionId:'condition.boon.boost-x'}}],conditionCatalogKey).total,60)
    }
  }
})

test('Contradictory restrictions compare the bound Boon, and Self with another Range remains usable', () => {
  const notes = (...tags: ManualTag[]) => skillWarnings(pack,{...action,tags}).join(' ')
  const use = linkedTag('restriction.use-n-x',{N:'1',X:'Fire'})
  assert.match(notes(use,linkedTag('restriction.if-x',{X:'fire'})),/same Boon/)
  assert.doesNotMatch(notes(use,linkedTag('restriction.if-x',{X:'Water'})),/same Boon/)
  const own = [linkedTag('restriction.others'),linkedTag('range.self')]
  assert.match(notes(...own),/only Range/)
  assert.doesNotMatch(notes(...own,linkedTag('range.distance-1')),/only Range/)
})

test('Restriction Tags compare Wounded thresholds with target Damage only for a guaranteed self target', () => {
  const conflict = (n: string, ...ranges: string[]) => skillWarnings(pack, { ...action, tags: [
    linkedTag('restriction.if-target-not-wounded'), linkedTag('restriction.over-n-10-wounded', { N: n }),
    ...ranges.map(id => linkedTag('range.' + id)),
  ] }).some(warning => warning.includes('positive Defeat Threshold'))
  assert.ok(conflict('5', 'self-only'))
  assert.ok(conflict('1', 'self'))
  assert.ok(!conflict('0', 'self'))
  assert.ok(!conflict('', 'self'))
  assert.ok(!conflict('5', 'self', 'same-zone'))
  assert.ok(!conflict('5', 'same-zone'))
  const under = (n: string) => skillWarnings(pack, { ...action, tags: [
    linkedTag('range.self'), linkedTag('restriction.if-target-wounded'),
    linkedTag('restriction.under-n-10-wounded', { N: n }),
  ] }).some(warning => warning.includes('[Under 0% Wounded]'))
  assert.ok(under('0'))
  assert.ok(!under('1'))
})
