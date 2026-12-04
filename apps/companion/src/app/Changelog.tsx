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

function Entry({ change }: { change: Change }) {
  const href = destinations.get(change.id)
  return <div className="changelog-entry">
    <strong>{href ? <a href={href}>{change.title}</a> : change.title}</strong>
    <p>{change.summary}</p>
    {(change.before || change.after) && <details className="changelog-wording">
      <summary>{change.before && change.after ? 'Compare wording' : 'View wording'}<span className="visually-hidden"> for {change.title}</span></summary>
      <dl>{change.before && <><dt>Previous</dt><dd>{change.before}</dd></>}
        {change.after && <><dt>Published</dt><dd>{change.after}</dd></>}</dl>
    </details>}
  </div>
}

export default function Changelog() {
  return <section className="changelog-list" aria-label="SRD Changelog">
    {__SRD_CHANGELOG__.map(({ edition, date, changes }, index) => <details className="changelog-edition" key={edition} open={index === 0}>
      <summary><span>{edition ? 'Edition ' + edition : 'Initial Publication'}</span>
        <time dateTime={date}>{dates.format(new Date(date + 'T00:00:00Z'))}</time></summary>
      <div className="changelog-changes">{changes.length ? changes.map((change, i) => <Entry key={i} change={change} />)
        : <p>Republished this edition with the same rules and definitions.</p>}</div>
    </details>)}
  </section>
}
