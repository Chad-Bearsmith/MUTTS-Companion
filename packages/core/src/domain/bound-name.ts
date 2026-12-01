import type { ManualTag } from './sheet.ts'
import type { Effect } from './play.ts'

export function bareName(name: string) {
  return name.trim().replace(/^\[(.*)\]$/, '$1').trim()
}

export function boundName(template: string, variables: readonly { name: string; value: string }[]) {
  const bindings = new Map(variables.filter(({ name, value }) => /^[A-Z]$/.test(name) && value.trim())
    .map(({ name, value }) => [name, bareName(value)]))
  return template.replace(/\(N×10\)|\b[A-Z]\b/g, (placeholder) => {
    if (placeholder !== '(N×10)') return bindings.get(placeholder) || placeholder
    const n = bindings.get('N')
    return n && /^[+-]?\d+$/.test(n) && Number.isSafeInteger(Number(n) * 10) ? String(Number(n) * 10) : placeholder
  })
}

export function tagDisplayName(tag: ManualTag): string {
  return boundName(tag.label, tag.nestedTag
    ? [...tag.variables, { name: 'X', value: tagDisplayName(tag.nestedTag) }]
    : tag.variables)
}

export function effectDisplayName(effect: Effect) {
  if (effect.catalog?.definitionId === 'condition.' + effect.kind.toLowerCase() + '.z' && effect.variable?.trim()) return bareName(effect.variable)
  return boundName(effect.name, [{ name: 'X', value: effect.variable ?? '' }])
}
