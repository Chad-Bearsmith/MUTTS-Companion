import { skillFunctions } from '@mutts/core/domain/sheet'

export const entryKinds = [...skillFunctions, 'Flaw'] as const
type EntryKind = typeof entryKinds[number]
export type LineRole = EntryKind | 'Start Sheet Before Line' | 'Sheet Name' | 'Health' | 'Stamina' | 'Details'
export interface LineChoice { role: LineRole; value: string; amount: string; tags: string }
export type LineChoices = Record<number, LineChoice>
export const rankedHeader = /^(.+?)\s+\[([^\]]+\s+Rank)\](?:\s*[-–—]\s*(.+))?$/i
export const resource = /^(\d+)(?:\s*\((\d+)\))?\s+(Health|Stamina)$/i
const bullet = /^(?:[•*–-]|\d+[.)])\s+/
const separator = /^[-–—=]{3,}$/
export const functionMarker = /\[(Action|Reaction|Expertise|Independent|Passive|Flaw)\]/i
const aliases = new Map<string, EntryKind>(entryKinds.map(kind => [kind.toLowerCase(), kind]))

function sectionName(text: string) {
  const label = text.replace(/^#{1,6}\s+/, '').replace(/:$/, '').trim().toLowerCase()
  if (/^(notes|details|description)$/.test(label)) return 'Details'
  if (/^(skills|resources|stats|attributes|combat skills)$/.test(label)) return ''
  const kind = label.replace(/ skills?$/, '').replace(/s$/, '')
  return aliases.get(kind)
}

function resourceLine(text: string) {
  const named = /^(health|stamina)\s*(?::|=|\s)\s*(\d+(?:\s*\(\d+\))?)$/i.exec(text)
  return named ? named[2] + ' ' + named[1] : resource.test(text) ? text : undefined
}

function tagList(input: string) {
  return input.split(/[,;|]/).map(value => value.trim()).filter(Boolean)
    .map(value => value.startsWith('[') ? value : '[' + value + ']').join(' ')
}

function entry(name: string, kind: EntryKind, amount: string, tags: string) {
  return kind === 'Passive' || kind === 'Flaw'
    ? name + ' [' + kind + '] – Magnitude ' + amount + ' ' + tags
    : amount + ' ' + name + ' [' + kind + '] ' + tags
}

// Convert common layouts to the ranked importer's notation before applying any mechanics.
function entryLine(text: string, section?: EntryKind | '') {
  if (/^\d+(?:\s*\(\d+\))?\s/.test(text) && functionMarker.test(text)) return text
  if (functionMarker.test(text) && /\bMagnitude\s+\d+/i.test(text)) return text
  const columns = text.split('|').map(part => part.trim()).filter(Boolean)
  const kindColumn = columns.length >= 3 && aliases.get(columns[1].toLowerCase())
  if (kindColumn && /^\d+$/.test(columns[2])) return entry(columns[0], kindColumn, columns[2], tagList(columns.slice(3).join(',')))

  const marker = functionMarker.exec(text) ?? /\((Action|Reaction|Expertise|Independent|Passive|Flaw)\)/i.exec(text)
  const kind = marker ? aliases.get(marker[1].toLowerCase()) : section
  if (!kind) return text
  let rest = marker ? text.replace(marker[0], ' ').trim() : text
  const tags: string[] = []
  rest = rest.replace(/\[([^\]]+)\]/g, (token, label: string, index: number) => {
    if (marker ? index < marker.index : /\sRank$/i.test(label)) return token
    tags.push(token)
    return ' '
  }).trim()
  const labelTags = /\s+Tags?\s*:\s*(.+)$/i.exec(rest)
  if (labelTags) { tags.push(tagList(labelTags[1])); rest = rest.slice(0, labelTags.index).trim() }
  const first = /^(\d+(?:\s*\(\d+\))?)\s+(.+)$/.exec(rest)
  const last = /^(.+?)(?:\s*[:=–—]\s*|\s+)(?:Magnitude\s+|Total\s+)?(\d+(?:\s*\(\d+\))?)$/i.exec(rest)
  if (!first && !last) return text
  const name = (first ? first[2] : last![1]).trim()
  if (!name || /\b(?:BP|Build Points|Flaw Points)\b/i.test(rest)) return text
  return entry(name, kind, first ? first[1] : last![2], tags.join(' '))
}

export function sheetLines(source: string[], choices: LineChoices, entriesOnly = false) {
  const cleaned = source.map(raw => raw.trim().replace(bullet, '').trim())
  const next = new Array<string>(source.length)
  let following = ''
  for (let i = source.length - 1; i >= 0; i--) {
    next[i] = following
    if (cleaned[i]) following = cleaned[i]
  }
  let section: EntryKind | 'Details' | '' | undefined
  let inside = false
  return cleaned.map((text, i) => {
    const correction = choices[i]
    const before = correction?.role === 'Start Sheet Before Line' ? correction.value.trim() : undefined
    if (before) { inside = true; section = undefined }
    const choice = correction?.role === 'Start Sheet Before Line' ? undefined : correction
    let header: string | undefined
    const group = sectionName(text)
    if (choice?.role === 'Sheet Name') header = choice.value.trim()
    else if (!entriesOnly && !before && !choice && group === undefined && !functionMarker.test(text) && !bullet.test(source[i].trim())) {
      const named = /^(?:name|character name|enemy name|sheet name)\s*:\s*(.+)$/i.exec(text)
      const markdown = /^#{1,6}\s+(.+)$/.exec(text)
      const boundary = !inside || i === 0 || !cleaned[i - 1] || separator.test(cleaned[i - 1])
      const evidence = resourceLine(next[i]) || sectionName(next[i]) !== undefined || functionMarker.test(next[i]) || entryLine(next[i]) !== next[i]
      if (named || markdown) header = (named ?? markdown)![1].trim()
      else if (rankedHeader.test(text)) header = text
      else if (boundary && evidence && text && !separator.test(text) && !resourceLine(text) && !/[[\]|:]/.test(text) && !/^\d/.test(text) && entryLine(text) === text) header = text
    }
    if (header) { section = undefined; inside = true; return { header, text: '', raw: source[i] } }
    if (choice) {
      if (choice.role === 'Details' || choice.role === 'Sheet Name' || choice.role === 'Start Sheet Before Line') return { details: true, text: choice.value, raw: source[i] }
      const line = choice.role === 'Health' || choice.role === 'Stamina' ? choice.amount + ' ' + choice.role :
        entry(choice.value, choice.role, choice.amount, tagList(choice.tags))
      return { text: line, raw: source[i] }
    }
    if (group !== undefined) { section = group; return { before, text: '', raw: source[i] } }
    if (section === 'Details' && !(entriesOnly && functionMarker.test(text))) return { details: true, text: source[i], raw: source[i] }
    if (/^(?:description|notes?):/i.test(text)) return { before, text, raw: source[i] }
    // A declared investment is data, not a printed Skill Total to reverse-price.
    // Mask bracketed names and Tags without changing the offsets of real point values.
    const unbracketed = text.replace(/\[[^\]]+\]/g, token => '.'.repeat(token.length))
    const investment = /\b(\d+)\s*(BP|FP|Build Points?|Flaw Points?)\b/i.exec(unbracketed)
    if (investment) {
      const stripped = text.slice(0, investment.index) + investment[1] + text.slice(investment.index + investment[0].length)
      const normalized = entryLine(stripped, section === 'Details' ? undefined : section)
      const kind = functionMarker.exec(normalized)?.[1].toLowerCase()
      const flawPoints = /^(fp|flaw)/i.test(investment[2])
      const otherValues = unbracketed.replace(investment[0], '')
      if (kind && !/[-−+]$/.test(text.slice(0, investment.index)) && (kind === 'flaw') === flawPoints && !/\b(?:total|magnitude|\d+)\b/i.test(otherValues) &&
          Number.isSafeInteger(Number(investment[1]))) {
        return { before, text: normalized, raw: source[i], investment: Number(investment[1]) }
      }
      return { before, text: source[i], raw: source[i], unresolved: true }
    }
    return { before, text: resourceLine(text) ?? entryLine(text, section === 'Details' ? undefined : section), raw: source[i] }
  })
}
