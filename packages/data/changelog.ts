import { diffArrays, diffWordsWithSpace } from 'diff'
import type { Chapter } from './rulebook.ts'
export { diffWordsWithSpace }

export interface Change {
  kind: 'chapter' | 'tag' | 'condition'
  id: string
  title: string
  section?: string
  editorial?: boolean
  summary: string
  before?: string
  after?: string
}
export type Definition = { id: string; label: string; ruleText?: string; summary?: string } & Record<string, unknown>
export interface Snapshot {
  edition?: number
  chapters: Chapter[]
  tags: Record<string, Definition>
  conditions: Record<string, Definition>
}
type Subject = Pick<Change, 'kind' | 'id' | 'title' | 'section'>

export function noteKey(change: Change) {
  // Scope an override to the actual edit. Further changes to the same rule get a fresh suggestion.
  const text = JSON.stringify([change.section, change.summary, change.before, change.after])
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return change.kind + '/' + change.id + '/' + (hash >>> 0).toString(36)
}

function plain(text: string) {
  return text.replace(/\*\*/g, '').replace(/^(?:> |• |::(?:formula|example) )+/g, '').replace(/^---$/, '')
    .replace(/(\[[^\]]+\])\(tag:[\w.-]+\)/g, '$1').trim()
}

function sections(page?: Chapter) {
  const result = new Map<string, string[]>()
  if (!page) return result
  let heading = ''
  let firstHeading = true
  result.set(heading, [])
  for (const line of page.body.split(/\r?\n/)) {
    const match = /^(#{1,3})\s+(.+)/.exec(line)
    if (match) {
      heading = match[1] === '#' && firstHeading ? '' : plain(match[2])
      firstHeading = false
      if (!result.has(heading)) result.set(heading, [])
    } else if (plain(line)) result.get(heading)!.push(plain(line))
  }
  return result
}

const quote = (text: string) => '“' + text + '”'
function brief(text: string) {
  return text.length <= 158 ? text : text.slice(0, 155).replace(/\s+\S*$/, '') + '…'
}
function describe(before: string, after: string): Pick<Change, 'summary' | 'editorial'> {
  const reference = /(?:^|\s)\(?See [^.!?\n]+[.!?]\)?/gi
  const normalize = (s: string) => s.replace(reference, '').replace(/\s+/g, ' ').trim()
  const refs = (s: string) => (s.match(reference) ?? []).map(r => r.trim()).join(' ')
  if (refs(before) !== refs(after) && normalize(before) === normalize(after)) {
    const summary = !refs(after) ? 'Removed the cross-reference ' + quote(refs(before)) :
      !refs(before) ? 'Added the cross-reference ' + quote(refs(after)) :
      'Cross-reference changed from ' + quote(refs(before)) + ' to ' + quote(refs(after))
    return { summary, editorial: true }
  }
  const spacing = (s: string) => s.replace(/\s+/g, ' ').replace(/\s*([×÷=])\s*/g, '$1').trim()
  if (spacing(before) === spacing(after)) return { summary: 'Updated formatting.', editorial: true }
  if (!after || !before) return { summary: (after ? 'Added ' : 'Removed ') + quote(brief(after || before)) }
  const words = diffWordsWithSpace(before, after)
  const first = words.findIndex(w => w.added || w.removed)
  const last = words.length - 1 - [...words].reverse().findIndex(w => w.added || w.removed)
  const parts = words.slice(first, last + 1)
  const old = parts.filter(w => !w.added).map(w => w.value).join('').trim()
  const next = parts.filter(w => !w.removed).map(w => w.value).join('').trim()
  // Include neighboring words so a numeric or single-word change has a subject and unit.
  const left = (words[first - 1]?.value.trim().split(/\s+/).slice(-5).join(' ') ?? '')
  const right = (words[last + 1]?.value.trim().split(/\s+/).slice(0, 4).join(' ') ?? '')
  const context = (value: string) => [left, value, right].filter(Boolean).join(' ').replace(/\s+([.,!?:)])/g, '$1')
  if (old && next && old.length + next.length < 110) return { summary: quote(context(old)) + ' → ' + quote(context(next)) }
  if (!old || !next) return { summary: (next ? 'Added ' : 'Removed ') + quote(brief(next || old)) +
    (left ? ' after ' + quote(left) : right ? ' before ' + quote(right) : '') }
  return { summary: quote(brief(old)) + ' → ' + quote(brief(next)) }
}

function passages(subject: Subject, from: string[], to: string[], splitSentences = true): Change[] {
  const result: Change[] = []
  const hunks = diffArrays(from, to)
  for (let i = 0; i < hunks.length; i++) {
    const h = hunks[i]
    if (!h.added && !h.removed) continue
    const old = h.removed ? h.value : []
    const next = h.added ? h.value : hunks[i + 1]?.added ? hunks[++i].value : []
    if (!old.length || !next.length || old.join(' ').trim() === 'XXX') {
      const before = old.join('\n\n'), after = next.join('\n\n')
      const detail = describe(before, after)
      if (before === 'XXX') detail.summary = 'Added ' + quote(brief(after))
      result.push({ ...subject, ...detail, before: before || undefined, after: after || undefined })
      continue
    }
    for (let j = 0; j < Math.max(old.length, next.length); j++) {
      const before = old[j], after = next[j]
      const detail = describe(before ?? '', after ?? '')
      if (splitSentences && before && after && !detail.editorial) {
        const sentences = (s: string) => s.split(/(?<=[.!?])\s+(?=[A-Z]|\[)/)
        const left = sentences(before), right = sentences(after)
        if (left.length > 1 && right.length > 1) {
          result.push(...passages(subject, left, right, false))
          continue
        }
      }
      result.push({ ...subject, ...detail, before, after })
    }
  }
  return result
}

function fieldValue(value: unknown): string {
  if (value == null) return 'None'
  if (Array.isArray(value)) return value.map(fieldValue).join(', ') || 'None'
  if (typeof value === 'object') return Object.entries(value).map(([k, v]) => k + ' ' + fieldValue(v)).join(', ')
  return String(value)
}
function fieldChanges(subject: Subject, key: string, before: unknown, after: unknown): Change[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return []
  if (key === 'parameters' && Array.isArray(before) && Array.isArray(after) &&
      [...before, ...after].every(p => p && typeof p.name === 'string')) {
    const old = new Map(before.map(p => [p.name, p])), next = new Map(after.map(p => [p.name, p]))
    return [...new Set([...old.keys(), ...next.keys()])].flatMap(name => fieldChanges(subject, 'parameter ' + name, old.get(name), next.get(name)))
  }
  if (before && after && typeof before === 'object' && typeof after === 'object' && !Array.isArray(before) && !Array.isArray(after)) {
    const a = before as Record<string, unknown>, b = after as Record<string, unknown>
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => fieldChanges(subject, key + ' ' + k, a[k], b[k]))
  }
  const label = key[0].toUpperCase() + key.slice(1).replace(/[A-Z]/g, x => ' ' + x.toLowerCase())
  return [{ ...subject, summary: label + ' changed from ' + fieldValue(before) + ' to ' + fieldValue(after) + '.' }]
}

export function comparePublications(previous: Snapshot, current: Snapshot): Change[] {
  const changes: Change[] = []
  const oldPages = new Map(previous.chapters.map(c => [c.id, c]))
  const newPages = new Map(current.chapters.map(c => [c.id, c]))
  function locations(pages: Chapter[]) {
    const map = new Map<string, Chapter[]>()
    for (const page of pages) for (const heading of sections(page).keys()) {
      if (heading) map.set(heading, [...map.get(heading) ?? [], page])
    }
    return map
  }
  const oldLocations = locations(previous.chapters), newLocations = locations(current.chapters)
  function relocation(heading: string) {
    const old = oldLocations.get(heading), next = newLocations.get(heading)
    if (old?.length === 1 && next?.length === 1 && old[0].id !== next[0].id) return { old: old[0], next: next[0] }
  }
  for (const id of new Set([...newPages.keys(), ...oldPages.keys()])) {
    const old = oldPages.get(id), page = newPages.get(id)
    const subject: Subject = { kind: 'chapter', id, title: (page ?? old)!.title }
    if (!page || !old) {
      const topics = [...sections(page ?? old).keys()].filter(Boolean)
      changes.push({ ...subject, summary: (page ? 'Added a page' : 'Removed a page') +
        (topics.length ? ' covering ' + topics.slice(0, 4).join(', ') : '') + '.' })
      if (page) for (const section of topics) {
        const moved = relocation(section)
        if (moved) {
          const item = { ...subject, section }
          changes.push({ ...item, editorial:true, summary:'Moved here from ' + moved.old.title + '.' })
          changes.push(...passages(item, sections(moved.old).get(section)!, sections(page).get(section)!))
        }
      }
      continue
    }
    if (old.title !== page.title) changes.push({ ...subject, summary: 'Renamed from ' + quote(old.title) + '.', editorial: true })
    if (old.parent !== page.parent) changes.push({ ...subject, summary: page.parent ? 'Moved under ' + newPages.get(page.parent)?.title + '.' : 'Moved to the top level of Contents.', editorial: true })
    if (old.body === page.body) continue
    const printed = (body: string) => body.split(/\r?\n/).map(l => plain(l.replace(/^#{1,3} /, ''))).filter(Boolean).join(' ').replace(/\s+/g,' ')
    if (printed(old.body) === printed(page.body)) {
      changes.push({ ...subject, summary:'Updated formatting.', editorial:true })
      continue
    }
    const left = sections(old), right = sections(page), start = changes.length
    for (const section of new Set([...right.keys(), ...left.keys()])) {
      const item = { ...subject, section }
      if (section && (!right.has(section) || !left.has(section))) {
        const added = right.has(section)
        const moved = relocation(section)
        if (moved) {
          if (added) {
            changes.push({ ...item, editorial:true, summary:'Moved here from ' + moved.old.title + '.' })
            changes.push(...passages(item, sections(moved.old).get(section)!, right.get(section)!))
          }
          continue
        }
        const text = (added ? right : left).get(section)!.join('\n\n')
        changes.push({ ...item, summary: text ? (added ? 'Added ' : 'Removed ') + quote(brief(text.split('\n')[0])) : (added ? 'Added' : 'Removed') + ' the section heading.',
          ...(added ? { after: text } : { before: text }) })
      } else changes.push(...passages(item, left.get(section) ?? [], right.get(section) ?? []))
    }
    if (changes.length === start && ![...left.keys()].some(k => relocation(k))) {
      const moved = [...left.keys()].join('\n') !== [...right.keys()].join('\n')
      changes.push({ ...subject, summary: moved ? 'Reordered sections.' : 'Updated formatting.', editorial: true })
    }
  }
  for (const parent of new Set(current.chapters.map(c => c.parent))) {
    const siblings = (pages: Chapter[], other: Map<string, Chapter>) => pages.filter(c => c.parent === parent && other.get(c.id)?.parent === parent).map(c => c.id)
    const old = siblings(previous.chapters, newPages), next = siblings(current.chapters, oldPages)
    const id = next.find((id, i) => old[i] !== id)
    if (id) changes.push({ kind:'chapter', id, title:'Contents', editorial:true, summary:'Reordered pages under ' + (parent ? newPages.get(parent)?.title : 'the Rulebook root') + '.' })
  }
  for (const kind of ['tag', 'condition'] as const) {
    const key = kind === 'tag' ? 'tags' : 'conditions'
    for (const id of new Set([...Object.keys(current[key]), ...Object.keys(previous[key])])) {
      const a = previous[key][id], b = current[key][id], def = b ?? a
      const subject: Subject = {kind, id, title: kind === 'tag' ? '[' + def.label + ']' : def.label + ' · ' + def.kind}
      if (!a || !b) {
        changes.push({ ...subject, summary: (b ? 'Added to' : 'Removed from') + ' the library.', ...(b ? {after:def.ruleText} : {before:def.ruleText}) })
        continue
      }
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (a[k] === b[k]) continue
        if (k === 'ruleText' || k === 'summary') changes.push(...passages(subject, a[k] ? [a[k]!] : [], b[k] ? [b[k]!] : []))
        else changes.push(...fieldChanges(subject, k, a[k], b[k]))
      }
    }
  }
  return changes
}
