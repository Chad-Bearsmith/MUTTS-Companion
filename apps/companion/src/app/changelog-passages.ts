import { diffWordsWithSpace, type Change } from '@mutts/data/changelog'

type Part = { value: string; added?: boolean; removed?: boolean }
export type Passage = { label: string; parts: Part[] }

function plain(label: string, text: string): Passage[] {
  return [{ label, parts: [{ value: text }] }]
}

function comparison(before: string, after: string): Passage[] {
  const parts = diffWordsWithSpace(before, after)
  return [
    { label: 'Previous', parts: parts.map(part => part.added ? { ...part, value: '' } : part) },
    { label: 'Published', parts: parts.map(part => part.removed ? { ...part, value: '' } : part) },
  ]
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function changePassages({ summary, before, after }: Change): Passage[] {
  // Historical structured-field changes recorded both values in the summary alone.
  if (!before && !after) {
    const cost = /^Cost expression changed from (.+) to (.+)\.$/.exec(summary)
    if (cost) return comparison(cost[1], cost[2])
  }
  if (summary === 'Removed from the library.' && before) return plain('Removed from Library', before)
  const action = /^(Added|Removed|Moved|Published) ([\s\S]+)$/.exec(summary)
  const label = action?.[1]
  const body = action?.[2] ?? ''
  const quotedEdit = (label === 'Added' || label === 'Removed') && /^(“|the cross-reference “)/.test(body)
  if (before && after && before !== 'XXX' && !quotedEdit && label !== 'Moved') return comparison(before, after)

  if (!before || !after || (before === 'XXX' && label === 'Added')) {
    if (after) return plain('Added', after)
    if (before) return plain('Removed', before)
  }
  if (label && body.startsWith('the cross-reference “')) return plain(label, capitalize(body.slice(4)))
  if (label && quotedEdit && body.startsWith('“')) {
    const quote = /^“([\s\S]*?)”( (?:after|before) “[\s\S]*”)?$/.exec(body)
    if (quote) {
      let wording = quote[1]
      if (wording.endsWith('…') && before && after) {
        const delta = diffWordsWithSpace(before, after).filter(part => label === 'Added' ? part.added : part.removed)
        wording = delta.map(part => part.value).join('').trim() || wording
      }
      return plain(label, quote[2] ? '“' + wording + '”' + quote[2] : wording)
    }
  }
  if (label) return plain(label, capitalize(body))
  if (summary === 'Updated formatting.') return plain('Updated', 'Formatting.')
  return plain(summary.startsWith('Reformatted ') ? 'Formatting' : 'Updated', summary)
}

const excerptLimit = 158
export function compactParts(parts: Part[]): Part[] {
  const text = parts.map(part => part.value).join('')
  if (text.length <= excerptLimit) return parts
  const width = excerptLimit - 3
  let offset = 0, first = -1, last = 0
  for (const part of parts) {
    if (part.added || part.removed) {
      if (first < 0) first = offset
      last = offset + part.value.length
    }
    offset += part.value.length
  }
  const context = Math.max(18, Math.floor((width - (last - first)) / 2))
  let start = Math.max(0, Math.min(text.length - width, first - context))
  let end = start + width
  if (start && /\S/.test(text[start - 1]) && /\S/.test(text[start])) {
    const space = text.slice(start, start + 22).search(/\s/)
    if (space >= 0) start += space + 1
  }
  if (end < text.length && /\S/.test(text[end])) {
    const trailing = /\s\S*$/.exec(text.slice(end - 22, end))
    if (trailing) end = end - 22 + trailing.index
  }
  const excerpt: Part[] = start ? [{ value: '…' }] : []
  offset = 0
  for (const part of parts) {
    const value = part.value.slice(Math.max(0, start - offset), Math.max(0, end - offset))
    if (value) excerpt.push({ ...part, value })
    offset += part.value.length
  }
  if (end < text.length) excerpt.push({ value: '…' })
  return excerpt
}
