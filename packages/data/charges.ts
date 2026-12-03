import base from './manifest.json' with { type: 'json' }
import restrictions from './tags/restriction.json' with { type: 'json' }
import published from './releases/charges.json' with { type: 'json' }

export interface ChargesFields {
  label: string
  rule: string
  min: number
  max: number
  rate: number
  intro: string
}
interface Release { rulesRevision: string; draft: ChargesFields }
const baseCharges = restrictions.find(tag => tag.id === 'restriction.charges')!
export function chargesDefinition(draft: ChargesFields) {
  return { ...baseCharges, label: draft.label, ruleText: draft.rule,
    cost: { ...baseCharges.cost, expression: `-((11-N)×${draft.rate})` },
    parameters: baseCharges.parameters.map(p => ({ ...p, minimum: draft.min, maximum: draft.max })) }
}
export function chargesCatalog(releases: readonly Release[]) {
  const history = new Map<string, typeof baseCharges | ReturnType<typeof chargesDefinition>>([[base.contentVersion + '/' + base.rulesRevision, baseCharges]])
  let manifest = base
  let definition: typeof baseCharges | ReturnType<typeof chargesDefinition> = baseCharges
  for (const [index, release] of releases.entries()) {
    const { draft, rulesRevision } = release
    if (!/^sha256:[a-f0-9]{64}$/.test(rulesRevision) || !draft || !draft.label?.includes('N') || !draft.rule?.trim() || !draft.intro?.trim()
      || !Number.isInteger(draft.rate) || draft.rate < 1 || draft.rate > 1000 || !Number.isInteger(draft.min)
      || !Number.isInteger(draft.max) || draft.min < 1 || draft.max > 10 || draft.min > draft.max) throw Error('Invalid published Charges revision')
    definition = chargesDefinition(draft)
    manifest = { ...base, contentVersion: `1.0.${index + 1}`, rulesRevision, sections: { ...base.sections, 'Skill Tags → Restriction Tags': draft.intro } }
    history.set(manifest.contentVersion + '/' + rulesRevision, definition)
  }
  return { manifest, definition, history }
}
export const officialCharges = chargesCatalog(published)
