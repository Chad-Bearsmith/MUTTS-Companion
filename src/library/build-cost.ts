import { categoryOrder } from '../domain/sheet.ts'
import type { Flaw, ManualTag, Skill } from '../domain/sheet.ts'
import type { loadReferencePack, ReferenceTag } from './reference.ts'

type ReferencePack = ReturnType<typeof loadReferencePack>

interface CostLine {
  id: string
  label: string
  amount: number | null
  note?: string
}

export interface CostBreakdown {
  lines: CostLine[]
  unit: 'BP' | 'Flaw Points'
  subtotal: number | null
  total: number | null
  message?: string
  result?: string
}

// These calculations cover the MUTTS Core 1.0.0 rule set.
function supportsCosts(pack: ReferencePack) {
  const { id, contentVersion } = pack.manifest
  return id === 'mutts.core' && contentVersion === '1.0.0'
}

function findDefinition(pack: ReferencePack, tag: ManualTag) {
  const { reference } = tag
  const { id, contentVersion, rulesRevision } = pack.manifest
  if (!reference || reference.packId !== id ||
      reference.contentVersion !== contentVersion || reference.rulesRevision !== rulesRevision) return
  // Backups carry readable descriptions. Use the bundled definition for arithmetic.
  return pack.tags.find((definition) => definition.id === reference.definitionId && definition.category === tag.category)
}

function variableValue(tag: ManualTag, name: string) {
  const matches = tag.variables.filter((variable) => variable.name === name)
  return matches.length === 1 ? matches[0].value.trim() : ''
}

function hasBinding(tag: ManualTag, parameter: ReferenceTag['parameters'][number]) {
  const value = variableValue(tag, parameter.name)
  if (parameter.kind !== 'integer') return value !== ''
  if (!/^[+-]?\d+$/.test(value)) return false
  const number = Number(value)
  return Number.isSafeInteger(number) && (parameter.minimum === null || number >= parameter.minimum) &&
    (parameter.maximum === null || number <= parameter.maximum)
}

function printedCost(tag: ManualTag, definition: ReferenceTag) {
  const { cost } = definition
  if (cost.kind === 'fixed') return cost.amount
  if (cost.kind === 'inherent') return 0

  // Restriction Tags and Wealth & Rewards → Restriction Tags. See R13 for N.
  if (definition.id === 'restriction.charges' || definition.id === 'reward.uses') {
    const n = variableValue(tag, 'N')
    if (/^\+?\d+$/.test(n) && Number(n) >= 1 && Number(n) <= 10) {
      return -(11 - Number(n)) * (definition.id === 'restriction.charges' ? 5 : 25)
    }
  }
  return null
}

function tagLine(pack: ReferencePack, tag: ManualTag, kind: Skill['function'] | 'Flaw'): CostLine {
  const line = { id: tag.id, label: tag.label || 'Unnamed Tag' }
  if (!tag.reference) return { ...line, amount: null, note: 'Manual Tag' }
  const definition = findDefinition(pack, tag)
  if (!definition || !supportsCosts(pack)) return { ...line, amount: null, note: 'Cost unavailable for this linked version' }
  const amount = printedCost(tag, definition)
  const isReward = definition.contexts.includes('Reward')
  if (kind === 'Flaw' ? !definition.contexts.includes('Flaw') :
    (!definition.contexts.includes('Skill') && !isReward) ||
    !categoryOrder[kind].some((category) => category === definition.category) ||
    (definition.functions !== null && !definition.functions.includes(kind))) {
    return { ...line, amount: null, note: 'Check this Tag’s context and Function' }
  }
  if (definition.parameters.some((parameter) => !hasBinding(tag, parameter))) {
    return { ...line, amount, note: definition.id === 'restriction.charges' || definition.id === 'reward.uses'
      ? 'Enter a whole number from 1 to 10'
      : 'Check the required variables' }
  }
  if (amount === null) return { ...line, amount: null, note: 'Manual cost calculation' }
  if (isReward) return { ...line, amount, note: 'Reward or GM approval required' }
  // Skill Tags → Restriction Tags and Rules Review R04.
  if (definition.category === 'Restriction') return { ...line, amount, note: 'Confirm the credit at the table' }
  if (definition.id === 'flaw.inherited' || definition.id === 'flaw.inherited-only') {
    return { ...line, amount, note: 'Review the Independent Skills requirement' }
  }
  return { ...line, amount }
}

function breakdown(lines: CostLine[], unit: CostBreakdown['unit']): CostBreakdown {
  const priced = lines.filter((line) => !line.note)
  const sum = priced.reduce((total, line) => total + (line.amount ?? 0), 0)
  const subtotal = priced.length && Number.isSafeInteger(sum) ? sum : null
  return { lines, unit, subtotal, total: priced.length === lines.length ? subtotal : null }
}

export function skillCost(pack: ReferencePack, skill: Skill): CostBreakdown {
  const functionTag = pack.tags.find(({ id }) => id === `function.${skill.function.toLowerCase()}`)
  const functionCost = supportsCosts(pack) && functionTag?.cost.kind === 'fixed' ? functionTag.cost.amount : null
  const lines: CostLine[] = [{
    id: 'function',
    label: skill.function,
    amount: functionCost,
    note: functionCost === null ? 'Manual Function cost' : undefined,
  }]
  const definitionIds = new Set(skill.tags.map(({ reference }) => reference?.definitionId))
  // Rules Review R23: leave the potentially redundant Range credit for table review.
  const checkSelfOnly = definitionIds.has('restriction.self-active') &&
    !definitionIds.has('trigger.on-stamina') && !definitionIds.has('trigger.on-health')
  const pricedTags = skill.tags.map((tag) => {
    const line = tagLine(pack, tag, skill.function)
    if (checkSelfOnly && tag.reference?.definitionId === 'range.self-only' && !line.note) {
      return { category: tag.category, line: { ...line, note: 'Review overlap with Self-Active' } }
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
  if (cost.total < 0) return { ...cost, total: null, message: 'A negative Tag total requires GM approval.' }
  if (skill.buildPoints === null) return cost
  const remaining = skill.buildPoints - cost.total

  // Creating Skills; Creating [Passive] Skills; Improving & Upgrading a Passive Skill.
  if (skill.function === 'Passive') {
    if (remaining < 5) return { ...cost, message: 'At least 5 BP must remain to buy Static Magnitude 1.' }
    return { ...cost, result: `Calculated Static Magnitude ${Math.floor(remaining / 5)} · ${remaining % 5} remainder BP` }
  }
  if (remaining < 1) return { ...cost, message: 'At least 1 BP must remain to buy Skill Total 1.' }
  return { ...cost, result: `Calculated Skill Total ${remaining}` }
}

export function flawCost(pack: ReferencePack, flaw: Flaw): CostBreakdown {
  // Creating Flaws and Flaw Tags → Bane Tags. Shared Banes use Flaw Points here.
  const lines = flaw.tags.map((tag) => tagLine(pack, tag, 'Flaw'))
  lines.push(flaw.bane ? tagLine(pack, flaw.bane, 'Flaw') : {
    id: 'bane', label: 'Bane Tag', amount: null, note: 'Choose a Bane Tag',
  })
  const cost = breakdown(lines, 'Flaw Points')
  if (cost.total === null) return { ...cost, message: 'Complete the remaining costs at the table.' }
  if (flaw.flawPoints === null) return cost
  if (flaw.tags.some((tag) => tag.reference?.definitionId === 'flaw.permanent')) {
    return { ...cost, message: 'Check the Permanent Flaw’s Static Magnitude at the table.' }
  }
  const remaining = flaw.flawPoints - cost.total
  if (!Number.isSafeInteger(remaining)) return cost
  if (remaining < 25) return { ...cost, message: 'At least 25 Flaw Points must remain to buy Static Magnitude 5.' }
  if (remaining % 5 !== 0) return { ...cost, result: `${remaining} Flaw Points left to spend on Static Magnitude` }
  return { ...cost, result: `Calculated Static Magnitude ${remaining / 5}` }
}
