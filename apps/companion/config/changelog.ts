import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { comparePublications } from '../../../packages/data/changelog.ts'
import type { Snapshot, Definition, Change } from '../../../packages/data/changelog.ts'
import { chargesCatalog } from '../../../packages/data/charges.ts'
export { comparePublications }
export type { Change }

export interface Edition { edition: number; date: string; changes: Change[] }

// Reviewed summaries for the recent editions used in the approved design.
// Future publications use their actual changed passages and definition fields.
const reviewed: Record<string, Record<string, string>> = {
  '8a79497': { 'enemy-rules': 'The GM may declare an Enemy Defeated when it can no longer meaningfully engage in combat. Consider whether it can reasonably recover.' },
  '02393bb': { 'skill-advancement': 'Moved Skill Improvement, Training, and Learning New Skills from Skill Rules to this page.' },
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
  let previous: (Snapshot & { rulesRevision: string }) | undefined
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
    const release = read<Omit<Snapshot, 'tags' | 'conditions'> & { edition: number; rulesRevision: string; changelog?: { from: string; to: string; changes: Change[] }; tags: Record<string, { definition: Definition } | null>; conditions: Record<string, Definition | null> }>(releasePath)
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
    const published = release.changelog
    const recorded = previous && release.edition !== previous.edition && published?.from === previous.rulesRevision &&
      published?.to === release.rulesRevision ? published.changes : undefined
    const changes: Change[] = recorded ?? (previous ? comparePublications(previous, next) : [{
      kind: 'chapter', id: 'introduction', title: 'Introduction', summary: 'Published the initial Rulebook with ' + next.chapters.length + ' pages.',
    }])
    if (changes.length || !editions.has(next.edition)) {
      const entry = editions.get(next.edition) ?? { edition: next.edition, date, changes: [] }
      const historyNotes = { ...reviewed[commit.slice(0, 7)] }
      for (const change of changes) {
        if (!recorded && historyNotes[change.id]) {
          change.summary = historyNotes[change.id]
          delete historyNotes[change.id]
        }
        entry.changes.push(change)
      }
      editions.set(next.edition, entry)
    }
    previous = next
  }
  if (!previous) throw Error('The published SRD history is missing.')
  return [...editions.values()].reverse()
}
