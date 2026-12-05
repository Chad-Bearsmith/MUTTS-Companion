import { useState } from 'react'
import { diffWordsWithSpace } from '@mutts/data/changelog'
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

function Wording({ change }: { change: Change }) {
  const [open, setOpen] = useState(false)
  const { before, after } = change
  if (!before && !after) return null
  const diff = open ? diffWordsWithSpace(before ?? '', after ?? '') : []
  return <details className="changelog-wording" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{before && after ? 'Compare wording' : 'View wording'}<span className="visually-hidden"> for {change.section || change.title}</span></summary>
    {open && <dl>
      {before && <><dt>Previous</dt><dd>{diff.map((p, i) => p.added ? null : p.removed ? <del key={i}>{p.value}</del> : p.value)}</dd></>}
      {after && <><dt>Published</dt><dd>{diff.map((p, i) => p.removed ? null : p.added ? <ins key={i}>{p.value}</ins> : p.value)}</dd></>}
    </dl>}
  </details>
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
    return <div className="changelog-entry" key={key}>
      <strong>{href ? <a href={href}>{title}</a> : title}{section && ' · ' + section}</strong>
      <ul>{rows.map((change, i) => <li key={i}>{change.summary}<Wording change={change}/></li>)}</ul>
    </div>
  })
}

function EditionEntry({ entry }: { entry: Edition }) {
  const [open, setOpen] = useState(false)
  const { edition, date, changes } = entry
  const editorial = changes.filter(c => c.editorial)
  return <details className="changelog-edition" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary><span>{edition ? 'Edition ' + edition : 'Initial Publication'}</span>
      <time dateTime={date}>{dates.format(new Date(date + 'T00:00:00Z'))}</time></summary>
    {open && <div className="changelog-changes">
      <Entries changes={changes.filter(c => !c.editorial)}/>
      {!!editorial.length && <details className="changelog-editorial"><summary>Editorial Changes ({editorial.length})</summary>
        <Entries changes={editorial}/></details>}
      {!changes.length && <p>Republished this edition with the same rules and definitions.</p>}
    </div>}
  </details>
}

export default function Changelog() {
  return <section className="changelog-list" aria-label="SRD Changelog">
    {__SRD_CHANGELOG__.map(entry => <EditionEntry entry={entry} key={entry.edition}/>)}
  </section>
}
