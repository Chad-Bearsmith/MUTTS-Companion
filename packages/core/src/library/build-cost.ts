import { temporarySummon } from './summon-flaws.ts'
import {incompleteBinding} from './when-variables.ts'
import { bareName, tagDisplayName } from '../domain/bound-name.ts'
import { categoryOrder, packLockKey } from '../domain/sheet.ts'
import type { Flaw, ManualTag, Skill } from '../domain/sheet.ts'
import type { ContentPack } from './content-pack.ts'
import { findLinkedTag, isPublishedCore, hasTagBinding, tagSnapshot, tagVariableValue } from './reference.ts'
import type { ReferencePack, ReferenceTag } from './reference.ts'

interface CostLine {
  id: string
  label: string
  amount: number | null
  note?: string
  needsCreditApproval?: true
}

export interface CostBreakdown {
  lines: CostLine[]
  unit: 'BP' | 'Flaw Points'
  subtotal: number | null
  total: number | null
  message?: string
  result?: string
  skillTotal?: number
  staticMagnitude?: number
  remainder?: number
  invalidAllocation?: boolean
  approvalNeeded?: boolean
}

// These calculations cover the MUTTS Core 1.0.0 rule set.
function supportsCosts(pack: ReferencePack) {
  const { id, contentVersion } = pack.manifest
  return (id === 'mutts.core' && contentVersion === '1.0.0') || isPublishedCore(pack)
}

const integerCosts: Record<string, (n: number) => number> = {
  '(N×5)': (n) => n * 5, '(N×10)': (n) => n * 10, '(N×20)': (n) => n * 20,
  '(N×25)': (n) => n * 25, '(N×40)': (n) => n * 40, '(N×50)': (n) => n * 50,
  '((N-1)×10)': (n) => (n - 1) * 10, '-(N)': (n) => -n,
  '-(N×5)': (n) => -n * 5, '-(N×10)': (n) => -n * 10, '-((N×5)+10)': (n) => -(n * 5 + 10),
  '-((N-1)×25)': (n) => (1 - n) * 25, '-((10-N)×5)': (n) => (n - 10) * 5,
  '-((10-N)×10)': (n) => (n - 10) * 10,
  '-((11-N)×5)': (n) => (n - 11) * 5, '-((11-N)×25)': (n) => (n - 11) * 25,
}

const restrictionWrappers = ['restriction.x-activation', 'independent.x-summon']
const cumulativeWrappers = ['bane.cumulative-x', 'boon.cumulative-x']
const delayedWrappers = ['bane.delayed-n-x', 'boon.delayed-n-x']

export function usesNestedCost(id: string) {
  return [...restrictionWrappers, ...cumulativeWrappers, ...delayedWrappers].includes(id)
}

// Owner review · Repeating one modifier on the same Bane or Boon has
// no approved stacking rule. Preserve the Tag but do not price it twice.
export function repeatedModifier(pack: ReferencePack, tag: ManualTag) {
  const seen = new Set<string>()
  let current: ManualTag | undefined = tag
  while (current) {
    const def = findLinkedTag(pack, current)
    if (!def || !(delayedWrappers.includes(def.id) || cumulativeWrappers.includes(def.id))) break
    if (seen.has(def.id)) return delayedWrappers.includes(def.id) ? 'Delayed' : 'Cumulative'
    seen.add(def.id)
    current = current.nestedTag ?? legacyNestedTag(pack, tagVariableValue(current,'X'), [def.category], true)
  }
}

function escapePattern(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Legacy sheets kept X as text. Price it only when exactly one complete Core binding matches.
export function legacyNestedTag(pack: ReferencePack, value: string, categories: readonly string[], requireN: boolean) {
  const input = bareName(value)
  if (!input || input.length > 256) return
  const matches = pack.tags.flatMap((definition): ManualTag[] => {
    if (definition.label === 'Z' || definition.category === 'Function' || !categories.includes(definition.category) || !definition.contexts.includes('Skill')) return []
    const names = new Set(definition.parameters.map(({ name }) => name))
    const slots: string[] = []
    const pattern = definition.label.split(/(\(N×10\)|\b[A-Z]\b)/g).map((part) => {
      if (part === '(N×10)' && names.has('N')) {
        slots.push('%')
        return '([+-]?\\d+)'
      }
      if (!names.has(part)) return escapePattern(part)
      slots.push(part)
      return part === 'N' ? (requireN ? '([+-]?\\d+)' : '([+-]?\\d+|N)') : '(.+?)'
    }).join('')
    const match = new RegExp(`^${pattern}$`, 'i').exec(input)
    if (!match) return []
    const variables = new Map<string, string>()
    for (const [index, slot] of slots.entries()) {
      const name = slot === '%' ? 'N' : slot
      const text = slot === '%' ? String(Number(match[index + 1]) / 10) : match[index + 1]
      if ((name !== 'N' && name === text.toUpperCase()) || (variables.has(name) && variables.get(name) !== text)) return []
      variables.set(name, text)
    }
    const { id, contentVersion, rulesRevision } = pack.manifest
    return [{ id: definition.id, label: definition.label, category: definition.category,
      variables: [...variables].map(([name, value]) => ({ name, value })),
      reference: { packId: id, contentVersion, rulesRevision, definitionId: definition.id, snapshot: tagSnapshot(definition, 'Core') } }]
  })
  const exact = matches.filter(({ label, variables }) => !variables.length && label.toLowerCase() === input.toLowerCase())
  const candidates = exact.length ? exact : matches
  return candidates.length === 1 ? candidates[0] : undefined
}

export function boundRestriction(pack: ReferencePack, wrapper: ManualTag) {
  if (!restrictionWrappers.includes(findLinkedTag(pack, wrapper)?.id ?? '')) return
  if (wrapper.nestedTag) return wrapper.nestedTag
  const binding = legacyNestedTag(pack, tagVariableValue(wrapper, 'X'), ['Restriction'], true)
  return binding && { ...binding, id: wrapper.id }
}

function printedCost(tag: ManualTag, definition: ReferenceTag, pack: ReferencePack, installed: readonly ContentPack[], depth = 0): number | null {
  const { cost, id } = definition
  if (cost.kind === 'fixed') return cost.amount
  if (cost.kind === 'inherent') return 0
  if (tag.reference?.packId !== pack.manifest.id || depth > 8) return null

  const parameter = definition.parameters.find(({ name }) => name === 'N')
  const n = tagVariableValue(tag, 'N')
  const numericN = parameter?.kind === 'integer' && hasTagBinding(n, parameter) ? Number(n) : null
  if (usesNestedCost(id)) {
    if (repeatedModifier(pack,tag)) return null
    const x = definition.parameters.find(({ name }) => name === 'X')
    if (x?.kind !== 'tag') return null
    const restriction = restrictionWrappers.includes(id)
    const nested = tag.nestedTag ?? legacyNestedTag(pack, tagVariableValue(tag, 'X'), x.categories, restriction)
    const target = nested && pinnedCostDefinition(pack, nested, installed)
    if (!nested || !target || !x.categories.includes(target.category) || !target.contexts.some((context) => context !== 'Flaw') ||
        target.cost.kind === 'inherent' || target.cost.unit !== 'BP') return null
    if (target.parameters.some((parameter) =>
      (parameter.name !== 'N' || restriction || !['', 'N'].includes(tagVariableValue(nested, 'N'))) &&
      !hasTagBinding(tagVariableValue(nested, parameter.name), parameter))) return null
    const nestedCost = restriction && target.id === 'restriction.exhausting-n' && nested.reference?.packId === pack.manifest.id
      ? -25 * Number(tagVariableValue(nested, 'N')) : printedCost(nested, target, pack, installed, depth + 1)
    if (nestedCost === null) return null
    const amount = restriction ? nestedCost : cumulativeWrappers.includes(id) ? nestedCost + 25
      : numericN === null ? null : Math.max(5, nestedCost - numericN * 5)
    return Number.isSafeInteger(amount) ? amount : null
  }
  if (id === 'restriction.charges' && numericN !== null) {
    const step = /^-\(\(11-N\)×(\d{1,4})\)$/.exec(cost.expression)
    const rate = step ? Number(step[1]) : null
    if (rate !== null && rate >= 1 && rate <= 1000) return (numericN - 11) * rate
  }
  if (numericN === null || !Object.hasOwn(integerCosts, cost.expression)) return null
  const amount = integerCosts[cost.expression](numericN)
  return Number.isSafeInteger(amount) ? amount : null
}

function pinnedCostDefinition(pack: ReferencePack, tag: ManualTag, installed: readonly ContentPack[]) {
  const reference = tag.reference
  if (!reference) return
  if (reference.packId === pack.manifest.id) return supportsCosts(pack) ? findLinkedTag(pack, tag) : undefined
  const pinned = installed.find(({ manifest }) => packLockKey(manifest) === packLockKey(reference))
  return pinned?.tags.find(({ id, category }) => id === reference.definitionId && category === tag.category)
}

// SRD Tag Variables. A reference may leave N open through any number of
// nested wrappers. An effect being purchased still needs its actual N.
export function referencesChild(id: string | undefined) {
  return !!id && !usesNestedCost(id)
}

export function tagNeedsValue(pack: ReferencePack, tag: ManualTag, referenced = false): boolean {
  const definition = findLinkedTag(pack, tag)
  const missing = definition
    ? definition.parameters.some(parameter => {
      const value = tagVariableValue(tag, parameter.name)
      if (referenced && parameter.name === 'N' && (!value || value === 'N')) return false
      return !hasTagBinding(value, parameter)
    })
    : tag.variables.some(variable => !variable.value.trim())
  return missing || incompleteBinding(tag) || Boolean(tag.nestedTag && tagNeedsValue(pack, tag.nestedTag, referenced || referencesChild(definition?.id)))
}

export function canApproveTagCost(definition: ReferenceTag | undefined, tag: ManualTag, reviewSelfOnly = false) {
  return Boolean(definition && (definition.category === 'Restriction' || definition.contexts.includes('Reward') ||
    (definition.id === 'range.self-only' && (reviewSelfOnly || tag.creditConfirmed))))
}

export function editableTagCost(pack: ReferencePack, tag: ManualTag, installed: readonly ContentPack[] = []) {
  if (!tag.reference) return tag.cost ?? null
  const definition = pinnedCostDefinition(pack, tag, installed)
  return definition ? printedCost(tag, definition, pack, installed) : null
}

function tagLine(pack: ReferencePack, tag: ManualTag, kind: Skill['function'] | 'Flaw', installed: readonly ContentPack[]): CostLine {
  const line = { id: tag.id, label: tagDisplayName(tag) || 'Unnamed Tag' }
  if (!tag.reference) return tag.cost == null ? { ...line, amount: null, note: 'Enter the Tag cost' } : { ...line, amount: tag.cost }
  // Backups carry readable descriptions. Use the bundled definition for arithmetic.
  const definition = pinnedCostDefinition(pack, tag, installed)
  if (!definition) return { ...line, amount: null, note: 'Cost unavailable for this linked version' }
  if(incompleteBinding(tag))return {...line,amount:null,note:'Complete the referenced Tag variables'}
  const repeated = repeatedModifier(pack,tag)
  if (repeated) return {...line,amount:null,note:'Review repeated '+repeated+' on the same effect'}
  const amount = printedCost(tag, definition, pack, installed)
  const isReward = definition.contexts.includes('Reward')
  if (kind === 'Flaw' ? !definition.contexts.includes('Flaw') :
    (!definition.contexts.includes('Skill') && !isReward) ||
    !categoryOrder[kind].some((category) => category === definition.category) ||
    (definition.functions !== null && !definition.functions.includes(kind))) {
    return { ...line, amount: null, note: 'Check this Tag’s context and Function' }
  }
  if (definition.parameters.some((parameter) => !hasTagBinding(tagVariableValue(tag, parameter.name), parameter))) {
    const n = definition.parameters.find(parameter => parameter.kind === 'integer' && parameter.name === 'N')
    return { ...line, amount, note: n?.kind === 'integer' && (definition.id === 'restriction.charges' || definition.id === 'reward.uses')
      ? `Enter a whole number from ${n.minimum} to ${n.maximum}`
      : 'Check the required variables' }
  }
  if (amount === null) return { ...line, amount: null, note: usesNestedCost(definition.id)
    ? 'Choose and complete the nested Tag to calculate X Cost' : 'Manual cost calculation' }
  if (isReward && !tag.creditConfirmed) return { ...line, amount, needsCreditApproval: true as const, note: 'Reward or GM approval required' }
  // Skill Tags → Restriction Tags and Rules Review R04.
  if (definition.category === 'Restriction' && !tag.creditConfirmed) return { ...line, amount, needsCreditApproval: true as const, note: 'Confirm the credit at the table' }
  return { ...line, amount }
}

function breakdown(lines: CostLine[], unit: CostBreakdown['unit']): CostBreakdown {
  const priced = lines.filter((line) => !line.note)
  const sum = priced.reduce((total, line) => total + (line.amount ?? 0), 0)
  const subtotal = priced.length && Number.isSafeInteger(sum) ? sum : null
  return { lines, unit, subtotal, total: priced.length === lines.length ? subtotal : null }
}

export function skillCost(pack: ReferencePack, skill: Skill, installed: readonly ContentPack[] = []): CostBreakdown {
  const functionTag = pack.tags.find(({ id }) => id === `function.${skill.function.toLowerCase()}`)
  const functionCost = supportsCosts(pack) && functionTag?.cost.kind === 'fixed' ? functionTag.cost.amount : null
  const lines: CostLine[] = [{
    id: 'function',
    label: skill.function,
    amount: functionCost,
    note: functionCost === null ? 'Manual Function cost' : undefined,
  }]
  const definitionIds = new Set(skill.tags.map((tag) => findLinkedTag(pack, tag)?.id))
  // Rules Review R23: leave the potentially redundant Range credit for table review.
  const checkSelfOnly = definitionIds.has('restriction.self-active') &&
    !definitionIds.has('trigger.on-stamina') && !definitionIds.has('trigger.on-health')
  const pricedTags = skill.tags.map((tag) => {
    const line = tagLine(pack, tag, skill.function, installed)
    if (checkSelfOnly && tag.reference?.definitionId === 'range.self-only' && !line.note && !tag.creditConfirmed) {
      return { category: tag.category, line: { ...line, needsCreditApproval: true as const, note: 'Review overlap with Self-Active' } }
    }
    return { category: tag.category, line }
  })
  const damage = pricedTags.filter(({ category }) => category === 'Damage')
  const trigger = pricedTags.filter(({ category }) => category === 'Trigger')
  const pendingDamage = damage.some(({ line }) => line.note)
  const pendingTrigger = trigger.some(({ line }) => line.note)

  // Skill Tags → Damage Tags. This builder prices permanent Skills.
  lines.push(...pricedTags.map((entry) => {
    const { category, line } = entry
    if (line.note) return line
    if (category === 'Trigger' && pendingTrigger) return { ...line, note: 'Check the combined Trigger costs' }
    if (category !== 'Damage') return line
    if (pendingDamage) return { ...line, note: 'Check the combined Damage costs' }
    return entry === damage[0] ? line : { ...line, amount: 5 }
  }))
  // Skill Tags → Trigger Tags.
  if (!pendingTrigger) {
    const triggerSum = trigger.reduce((sum, { line }) => sum + (line.amount ?? 0), 0)
    if (triggerSum > 60) lines.push({ id: 'trigger-cap', label: 'Trigger cost cap', amount: 60 - triggerSum })
  }

  const cost = breakdown(lines, 'BP')
  if (cost.total === null) return { ...cost, message: 'Complete the remaining costs at the table.' }
  // Skill Tags → Net Tag cost. A negative result requires explicit GM approval.
  if (cost.total < 0 && !skill.gmApprovedNegativeCost) {
    return { ...cost, total: null, approvalNeeded: true, message: 'A negative Tag total requires GM approval.' }
  }
  if (skill.buildPoints === null) return cost
  const remaining = skill.buildPoints - cost.total
  if (!Number.isSafeInteger(remaining)) return { ...cost, message: 'The resulting value is outside the supported range.' }

  // Creating Skills; Creating [Passive] Skills; Improving & Upgrading a Passive Skill.
  if (skill.function === 'Passive') {
    if (remaining < 5) return { ...cost, message: 'At least 5 BP must remain to buy Static Magnitude 1.' }
    return { ...cost, staticMagnitude: Math.floor(remaining / 5), remainder: remaining % 5,
      result: `Calculated Static Magnitude ${Math.floor(remaining / 5)} · ${remaining % 5} remainder BP` }
  }
  if (remaining < 1) return { ...cost, message: 'At least 1 BP must remain to buy Skill Total 1.' }
  return { ...cost, skillTotal: remaining, result: `Calculated Skill Total ${remaining}` }
}

// Apply once on intake. Keep the source and ordinary edits untouched. Whole-sheet
// backups also retain explicit opt-outs. Only priced, eligible lines can qualify.
export function incomingSkill<T extends Skill>(pack: ReferencePack, skill: T, restoring = false): T {
  let result = skill
  const cost = skillCost(pack, skill)
  const credits = new Set(cost.lines.filter(line => line.needsCreditApproval).map(line => line.id))
  if (credits.size) {
    const tags = skill.tags.map(tag => credits.has(tag.id) && !(restoring && tag.creditConfirmed === false)
      ? { ...tag, creditConfirmed: true } : tag)
    if (tags.some((tag, i) => tag !== skill.tags[i])) result = { ...result, tags }
  }
  // Approving Restrictions can turn a previously incomplete total negative.
  if ((result === skill ? cost : skillCost(pack, result)).approvalNeeded &&
      !(restoring && skill.gmApprovedNegativeCost === false)) {
    result = { ...result, gmApprovedNegativeCost: true }
  }
  if (result.function === 'Independent' && result.entity) {
    const entity = result.entity
    const skills = entity.skills.map(child => incomingSkill(pack, child, restoring))
    if (skills.some((child, i) => child !== entity.skills[i])) result = { ...result, entity: { ...entity, skills } }
  }
  return result
}

export function flawCost(pack: ReferencePack, flaw: Flaw, installed: readonly ContentPack[] = []): CostBreakdown {
  // Creating Flaws and Flaw Tags → Bane Tags. Shared Banes use Flaw Points here.
  const lines = flaw.tags.map((tag) => tagLine(pack, tag, 'Flaw', installed))
  const bane = flaw.bane ? tagLine(pack, flaw.bane, 'Flaw', installed) : {
    id: 'bane', label: 'Bane Tag', amount: null, note: 'Choose a Bane Tag',
  }
  lines.push(bane)
  const cost = breakdown(lines, 'Flaw Points')
  if (cost.total === null) return { ...cost, message: 'Complete the remaining costs at the table.' }
  if (flaw.flawPoints === null) return cost
  const remaining = flaw.flawPoints - cost.total
  if (!Number.isSafeInteger(remaining)) return cost
  const definitions = flaw.tags.map((tag) => findLinkedTag(pack, tag)?.id)
  const growing = flaw.tags.filter((_, index) => temporarySummon(definitions[index]) || /^flaw\.n-(on|when)-/.test(definitions[index] ?? ''))
  const minimum = growing.length ? 0 : 5
  if (remaining < minimum * 5) return { ...cost, invalidAllocation: true, message: remaining < 0 ? `Allocate ${-remaining} more Flaw Points to cover the Tags.` : `At least ${minimum * 5} Flaw Points must remain to buy Static Magnitude ${minimum}.` }
  if (remaining % 5 !== 0) return { ...cost, invalidAllocation: true, message: 'Allocate the remaining Flaw Points in groups of 5 to buy Static Magnitude.' }
  const staticMagnitude = remaining / 5

  // Flaw Tags → Permanent and designer decision R22. Unclear Bane cases remain flagged under R26.
  if (definitions.includes('flaw.permanent')) {
    const id = flaw.bane && findLinkedTag(pack, flaw.bane)?.id
    if (!id || ['bane.compel', 'bane.control', 'bane.z-bane', 'flaw-bane.disable-x', 'flaw-bane.inactivate-x'].includes(id)) {
      return { ...cost, message: 'Confirm the Permanent Static Magnitude for this Bane at the table.' }
    }
    const usesBaneCost = id === 'bane.compel-x' || id.startsWith('bane.misfortune') || id === 'flaw-bane.misfortune-x'
    if (usesBaneCost && staticMagnitude !== bane.amount) {
      return { ...cost, invalidAllocation: true, message: `This Permanent Bane requires Static Magnitude ${bane.amount}.` }
    }
  }

  const message = growing.length && staticMagnitude < 5 && !growing.some((tag) => Number(tagVariableValue(tag, 'N')) >= 5)
    ? 'Either Static Magnitude or a growth Tag’s N must reach 5 to earn Flaw Points.'
    : undefined
  return { ...cost, ...(message && { invalidAllocation: true }), staticMagnitude, result: `Calculated Static Magnitude ${staticMagnitude}`, message }
}

export function flawStaticMagnitude(flaw: Flaw, cost: CostBreakdown) {
  return cost.staticMagnitude ?? flaw.magnitude
}
