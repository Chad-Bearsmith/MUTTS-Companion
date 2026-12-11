import { useId, useMemo, useState } from 'react'
import { changePassages, compactParts, type Passage } from './changelog-passages'
import { chapters } from '@mutts/data/rulebook'
import { coreConditions, coreReference } from '../library/core'
import type { Change, Edition } from '../../config/changelog'

declare const __SRD_CHANGELOG__: Edition[]
const dates = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const destinations = new Map([
  ...chapters.map(page => [page.id, '#/srd/' + page.id] as const),
  ...coreReference.tags.map(tag => [tag.id, '#/system?entry=' + encodeURIComponent(tag.id)] as const),
  ...coreConditions.conditions.map(c => [c.id, '#/system/conditions?entry=' + encodeURIComponent(c.id)] as const),
])

const readings = new WeakMap<Change, Passage[]>()
function passages(change: Change) {
  let value = readings.get(change)
  if (!value) { value = changePassages(change); readings.set(change, value) }
  return value
}

function searchText(value: string) {
  return value.toLowerCase().replace(/\u2060/g, '').replace(/\s+/g, ' ').trim()
}

function passageMatches(passage: Passage, term: string) {
  return searchText(passage.parts.map(part => part.value).join('')).includes(term)
}

function searchEditions(editions: Edition[], term: string) {
  const number = /^(?:edition\s+)?(\d+)$/.exec(term)
  return editions.flatMap(entry => {
    if (number && term.startsWith('edition ')) return String(entry.edition) === number[1] ? [entry] : []
    if (String(entry.edition) === term || (!entry.edition && 'initial publication'.includes(term))) return [entry]
    const changes = entry.changes.filter(change =>
      [change.title, change.section].some(text => text && searchText(text).includes(term)) ||
      passages(change).some(passage => passageMatches(passage, term)))
    return changes.length ? [{ ...entry, changes }] : []
  })
}

function PassageField({ label, parts, reveal }: Passage & { reveal: boolean }) {
  const [expanded, setExpanded] = useState(reveal)
  const id = useId()
  const compact = compactParts(parts)
  return <><dt>{label}</dt><dd>
    <span id={id}>{(expanded ? parts : compact).map((part, i) => {
      if (!part.value) return null
      if (part.added) return <ins key={i}>{part.value}</ins>
      if (part.removed) return <del key={i}>{part.value}</del>
      return part.value
    })}</span>
    {compact !== parts && <>{'\u2060'}<button type="button" className="changelog-toggle"
      aria-label={(expanded ? 'Collapse ' : 'Expand ') + label.toLowerCase() + ' text'}
      aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}/></>}
  </dd></>
}

function Entries({ changes, term }: { changes: Change[]; term: string }) {
  const groups = new Map<string, Change[]>()
  for (const change of changes) {
    const key = JSON.stringify([change.kind, change.id, change.title, change.section])
    const group = groups.get(key)
    if (group) group.push(change)
    else groups.set(key, [change])
  }
  return [...groups].map(([key, rows]) => {
    const { title, section, id } = rows[0]
    const href = destinations.get(id)
    return <details className="changelog-entry" key={key} open={!!term}>
      <summary><strong>{title}{section && ' · ' + section}</strong></summary>
      <div className="changelog-body">
        {rows.map((change, i) => <dl className="changelog-reading" key={i}>
          {passages(change).map(passage => <PassageField {...passage} reveal={!!term && passageMatches(passage, term)} key={passage.label}/>)}
        </dl>)}
        {href && <div className="changelog-source"><a href={href}>
          {rows[0].kind === 'chapter' ? 'Open in Rulebook' : 'Open in Reference'}
        </a></div>}
      </div>
    </details>
  })
}

function EditionEntry({ entry, term = '' }: { entry: Edition; term?: string }) {
  const [open, setOpen] = useState(!!term)
  const { edition, date, changes } = entry
  return <details className="changelog-edition" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary><span>{edition ? 'Edition ' + edition : 'Initial Publication'}</span>
      <time dateTime={date}>{dates.format(new Date(date + 'T00:00:00Z'))}</time></summary>
    {open && <div className="changelog-changes">
      <Entries changes={changes} term={term}/>
      {!changes.length && <p>Republished this edition with the same rules and definitions.</p>}
    </div>}
  </details>
}

export function ChangelogList({ editions }: { editions: Edition[] }) {
  const [query, setQuery] = useState('')
  const term = searchText(query)
  const results = useMemo(() => term ? searchEditions(editions, term) : [], [term, editions])
  return <section className="reference-workspace" aria-label="SRD Changelog">
  <aside className="panel sheet-fields catalog-filter">
    <label>Search Changelog
      <input type="search" value={query}
        onChange={event => setQuery(event.target.value)} />
    </label>
  </aside>
  <div className="reference-results changelog-list">
    <div hidden={!!term}>{editions.map(entry => <EditionEntry entry={entry} key={entry.edition}/>)}</div>
    {term && <div key={term}>{results.map(entry => <EditionEntry entry={entry} term={term} key={entry.edition}/>)}
      {!results.length && <p role="status">No matching changes.</p>}
    </div>}
  </div>
</section>
}

export default function Changelog() {
  return <ChangelogList editions={__SRD_CHANGELOG__}/>
}
