import { execFileSync } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import type { Chapter } from '../../../packages/data/rulebook.ts'
import { chargesCatalog } from '../../../packages/data/charges.ts'

type Kind = 'chapter' | 'tag' | 'condition'
export interface Change {
  kind: Kind
  id: string
  title: string
  summary: string
  before?: string
  after?: string
}
export interface Edition { edition: number; date: string; changes: Change[] }
type Definition = { id: string; label: string; ruleText?: string; summary?: string } & Record<string, unknown>
interface Snapshot {
  edition: number
  chapters: Chapter[]
  tags: Record<string, Definition>
  conditions: Record<string, Definition>
}

// Reviewed summaries for the recent editions used in the approved design.
// Future publications use their actual changed passages and definition fields.
const reviewed: Record<string, Record<string, string>> = {
  '805099c': { 'skill-rules': 'Reformatted the Skill labeling examples by Function.' },
  aae7a85: { 'banes-boons': 'Added guidance on reducing Static and non-Static Magnitudes together. Split the two outcomes for reapplying a Bane or Boon into separate bullets.' },
  a846587: {
    'skill-rules': 'Independent Skills gain Fatigue when their Character goes without Rest.',
    'independent.reset': 'Independent Skills with [Reset] are exempt from that Fatigue.',
  },
  '37d0b5a': {
    'basics-dice-rules': 'Clarified that a rule can specify an exception to rounding up.',
    'skill-rules': 'Clarified how remaining Build Points increase Skill Total and Static Magnitude.',
    'flaw-rules': 'Clarified that every 5 remaining Flaw Points increase Static Magnitude by 1.',
    'banes-boons': 'A Magnitude of 0 cannot apply or increase a Bane or Boon. Clarified that reductions apply to every Magnitude of the affected Bane or Boon.',
    'wealth-rewards': 'Added the negative total Tag cost to the GM notes for two reward examples.',
    'flaw.permanent': 'Replaced Blind with Compel X as an example of a Bane whose result does not depend on Magnitude.',
  },
}

function plain(text: string) {
  return text.replace(/^(?:> |#{1,3} |• |::(?:formula|example) )+/gm, '')
    .replace(/^---$/gm, '').replace(/\*\*/g, '').replace(/(\[[^\]]+\])\(tag:[\w.-]+\)/g, '$1').trim()
}

function excerpt(text: string, limit = 320, difference = 0) {
  if (text.length <= limit) return text
  const start = Math.max(0, Math.min(text.length - limit, difference - Math.floor(limit / 3)))
  const end = start + limit
  const passage = text.slice(start, end)
  const trimmed = start ? '…' + passage.replace(/^\S*\s+/, '') : passage
  return end < text.length ? trimmed.replace(/\s+\S*$/, '') + '…' : trimmed
}

function wording(previous: string, current: string) {
  const lines = (body: string) => body.split(/\n\s*\n/).map(plain).filter(Boolean)
  const a = lines(previous), b = lines(current)
  let start = 0, endA = a.length, endB = b.length
  while (start < endA && start < endB && a[start] === b[start]) start++
  while (start < endA && start < endB && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  if (start === endA && start === endB) return { summary: 'Updated formatting.' }
  const old = a.slice(start, endA).join(' '), next = b.slice(start, endB).join(' ')
  let pos = 0
  while (pos < old.length && pos < next.length && old[pos] === next[pos]) pos++
  const verb = !old ? 'Added' : !next ? 'Removed' : 'Revised'
  return {
    summary: verb + ' wording — “' + excerpt(next || old, 150, pos) + '”',
    before: old ? excerpt(old, 320, pos) : undefined,
    after: next ? excerpt(next, 320, pos) : undefined,
  }
}

export function comparePublications(previous: Snapshot, current: Snapshot): Change[] {
  const changes: Change[] = []
  const oldPages = new Map(previous.chapters.map(c => [c.id, c]))
  const newPages = new Map(current.chapters.map(c => [c.id, c]))
  for (const id of new Set([...newPages.keys(), ...oldPages.keys()])) {
    const old = oldPages.get(id), page = newPages.get(id)
    const change = { kind: 'chapter' as const, id, title: (page ?? old)!.title }
    if (!page || !old) {
      changes.push({ ...change, summary: page ? 'Added this Rulebook page.' : 'Removed this Rulebook page.' })
      continue
    }
    const notes: string[] = []
    if (old.title !== page.title) notes.push('Renamed from “' + old.title + '”.')
    if (old.parent !== page.parent) notes.push(page.parent ? 'Moved under ' + newPages.get(page.parent)?.title + '.' : 'Moved to the top level of Contents.')
    const body = old.body !== page.body ? wording(old.body, page.body) : undefined
    if (body || notes.length) changes.push({ ...change, ...body, summary: [...notes, body?.summary].filter(Boolean).join(' ') })
  }
  // Compare surviving siblings, so inserting or removing a page does not report every later page as moved.
  for (const parent of new Set(current.chapters.map(c => c.parent))) {
    const siblings = (pages: Chapter[], other: Map<string, Chapter>) => pages.filter(c => c.parent === parent && other.get(c.id)?.parent === parent).map(c => c.id)
    const old = siblings(previous.chapters, newPages), next = siblings(current.chapters, oldPages)
    if (!isDeepStrictEqual(old, next)) {
      const id = next.find((id, i) => id !== old[i])!
      changes.push({ kind: 'chapter', id, title: 'Contents', summary: 'Reordered pages under ' + (parent ? newPages.get(parent)?.title : 'the Rulebook root') + '.' })
    }
  }
  for (const kind of ['tag', 'condition'] as const) {
    const key = kind === 'tag' ? 'tags' : 'conditions'
    const oldEntries = previous[key], newEntries = current[key]
    for (const id of new Set([...Object.keys(newEntries), ...Object.keys(oldEntries)])) {
      const old = oldEntries[id], entry = newEntries[id]
      if (isDeepStrictEqual(old, entry)) continue
      const def = entry ?? old
      const title = kind === 'tag' ? '[' + def.label + ']' : def.label + ' · ' + def.kind
      const change = { kind, id, title }
      if (!old || !entry) {
        changes.push({ ...change, summary: old ? 'Removed from the library.' : 'Added to the library.', after: entry && excerpt(entry.ruleText ?? entry.summary ?? '') })
        continue
      }
      const fields = [...new Set([...Object.keys(old), ...Object.keys(entry)])].filter(k => !isDeepStrictEqual(old[k], entry[k]))
      const text = fields.includes('ruleText') || fields.includes('summary')
        ? wording(old.ruleText ?? old.summary ?? '', entry.ruleText ?? entry.summary ?? '') : undefined
      const settings = fields.filter(k => k !== 'ruleText' && k !== 'summary').map(k => k.replace(/[A-Z]/g, c => ' ' + c.toLowerCase()))
      const summary = [text?.summary, settings.length ? 'Updated ' + settings.join(', ') + '.' : ''].filter(Boolean).join(' ')
      changes.push({ ...change, ...text, summary })
    }
  }
  return changes
}

const data = 'packages/data/'
const releasePath = data + 'releases/srd.json'
const root = fileURLToPath(new URL('../../../', import.meta.url))
function git(...args: string[]) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trimEnd()
}

export function publishedHistory(): Edition[] {
  const paths = [releasePath, data + 'tags', data + 'conditions/reference.json', data + 'releases/charges.json']
  const commits = git('log', '--first-parent', '--reverse', '--format=%H %cs', '--', ...paths).split('\n')
  const editions = new Map<number, Edition>()
  const blobs = new Map<string, string>()
  let previous: Snapshot | undefined
  for (const line of commits) {
    const [commit, date] = line.split(' ')
    const tree = git('ls-tree', '-r', '--format=%(objectname) %(path)', commit, '--', ...paths)
    const files = new Map(tree.split('\n').map(line => { const [hash, path] = line.split(' '); return [path, hash] }))
    if (!files.has(releasePath)) continue
    function read<T>(path: string): T {
      const hash = files.get(path)!
      if (!blobs.has(hash)) blobs.set(hash, git('cat-file', 'blob', hash))
      return JSON.parse(blobs.get(hash)!)
    }
    const release = read<Omit<Snapshot, 'tags' | 'conditions'> & { tags: Record<string, { definition: Definition } | null>; conditions: Record<string, Definition | null> }>(releasePath)
    if (!previous && release.edition !== 0) throw Error('The SRD changelog needs Git history back to the initial publication. Fetch the full main branch history.')
    const tags: Snapshot['tags'] = {}
    for (const path of files.keys()) {
      if (path?.startsWith(data + 'tags/') && path.endsWith('.json')) for (const tag of read<Definition[]>(path)) tags[tag.id] = tag
    }
    const charges = chargesCatalog(read(data + 'releases/charges.json')).definition
    tags[charges.id] = charges
    for (const [id, entry] of Object.entries(release.tags)) {
      if (entry) tags[id] = entry.definition
      else delete tags[id]
    }
    const conditions = read<{conditions: Definition[]}>(data + 'conditions/reference.json').conditions
    const effectiveConditions = Object.fromEntries(conditions.map(c => [c.id, c]))
    for (const [id, entry] of Object.entries(release.conditions)) {
      if (entry) effectiveConditions[id] = entry
      else delete effectiveConditions[id]
    }
    const next = { ...release, tags, conditions: effectiveConditions }
    const changes: Change[] = previous ? comparePublications(previous, next) : [{
      kind: 'chapter', id: 'introduction', title: 'Introduction', summary: 'Published the initial Rulebook with ' + next.chapters.length + ' pages.',
    }]
    if (changes.length || !editions.has(next.edition)) {
      const entry = editions.get(next.edition) ?? { edition: next.edition, date, changes: [] }
      for (const change of changes) {
        change.summary = reviewed[commit.slice(0, 7)]?.[change.id] ?? change.summary
        entry.changes.push(change)
      }
      editions.set(next.edition, entry)
    }
    previous = next
  }
  if (!previous) throw Error('The published SRD history is missing.')
  return [...editions.values()].reverse()
}
