import { useId, useState } from 'react'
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

function PassageField({ label, parts }: Passage) {
  const [expanded, setExpanded] = useState(false)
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

function Entries({ changes }: { changes: Change[] }) {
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
    return <details className="changelog-entry" key={key}>
      <summary><strong>{title}{section && ' · ' + section}</strong></summary>
      <div className="changelog-body">
        {rows.map((change, i) => <dl className="changelog-reading" key={i}>
          {changePassages(change).map(passage => <PassageField {...passage} key={passage.label}/>)}
        </dl>)}
        {href && <div className="changelog-source"><a href={href}>
          {rows[0].kind === 'chapter' ? 'Open in Rulebook' : 'Open in Reference'}
        </a></div>}
      </div>
    </details>
  })
}

function EditionEntry({ entry }: { entry: Edition }) {
  const [open, setOpen] = useState(false)
  const { edition, date, changes } = entry
  return <details className="changelog-edition" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary><span>{edition ? 'Edition ' + edition : 'Initial Publication'}</span>
      <time dateTime={date}>{dates.format(new Date(date + 'T00:00:00Z'))}</time></summary>
    {open && <div className="changelog-changes">
      <Entries changes={changes}/>
      {!changes.length && <p>Republished this edition with the same rules and definitions.</p>}
    </div>}
  </details>
}

export function ChangelogList({ editions }: { editions: Edition[] }) {
  return <section className="changelog-list" aria-label="SRD Changelog">
    {editions.map(entry => <EditionEntry entry={entry} key={entry.edition}/>)}
  </section>
}

export default function Changelog() {
  return <ChangelogList editions={__SRD_CHANGELOG__}/>
}
