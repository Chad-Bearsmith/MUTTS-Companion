import { coreReference } from '../library/core'
import { findTags, referenceCategories, referenceCost, tagContexts } from '@mutts/core/library/reference'
import type { ReferenceTag } from '@mutts/core/library/reference'
import { ConditionReference } from './ConditionReference'
import { TextImport } from './TextImport'
import type { TextImportProps } from './TextImport'
import { PlayReference } from './PlayReference'
import { ReferenceParameters } from './ReferenceParameters'
import { rankedMatches, ReferenceEntry, ReferenceFilters, ReferenceGroup, singleMatchId, useCatalogView, useReferenceScroll } from './ReferenceGroup'

export const systemPages = [
  { href: '#/system', label: 'Tag Library' },
  { href: '#/system/conditions', label: 'Banes & Boons' },
  { href: '#/help', label: 'Quick Rules' },
  { href: '#/system/tools', label: 'Tools' },
] as const

export function SystemReference({ page, onImport }: { page: typeof systemPages[number]['href'] } & TextImportProps) {
  const { source } = coreReference.manifest
  useReferenceScroll(page)
  return (
    <div className="sheet-fields reference-pages">
      <nav className="system-nav" aria-label="System reference">
        {systemPages.map(({ href, label }) => (
          <a key={href} className="secondary-button" href={href} aria-current={page === href ? 'page' : undefined}>{label}</a>
        ))}
      </nav>
      {page === '#/system/tools' ? <TextImport onImport={onImport} /> : page === '#/help' ? <PlayReference /> : page === '#/system/conditions' ? <ConditionReference /> : <TagLibrary />}
      {page !== '#/system/tools' && <p className="sheet-note"><a href={coreReference.manifest.contentVersion === '1.0.0'
        ? 'https://docs.google.com/document/d/1-6kdlDALGNzKrOguzxKeVZMQhvBGUXS4QPWreO-lFTw/edit?usp=sharing'
        : 'https://mutts-author.neckbearmc.workers.dev/srd'}>{source.title}</a> by {source.attribution}. [<a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">{source.license}</a>]</p>}
    </div>
  )
}

function TagLibrary() {
  const { manifest, tags } = coreReference
  const view = useCatalogView('tags')
  const category = referenceCategories.find(item => item === view.filters.category) ?? ''
  const context = tagContexts.find(item => item === view.filters.context) ?? ''
  const results = rankedMatches(findTags(tags, view.query, category, context), view.query)
  const searching = Boolean(view.query.trim())

  function renderTag(tag: ReferenceTag) {
    return <ReferenceEntry key={tag.id} id={tag.id} view={view} summary={<>
      <span>[{tag.label}] · {referenceCost(tag)}</span>
      {searching && <small className="match-context">{tag.contexts.join(', ')} · {tag.category}</small>}
    </>}>
      <p>{tag.ruleText ?? tag.summary}</p>
      {tag.decisionNote && <p className="sheet-note">{tag.decisionNote}</p>}
      {manifest.sections?.[tag.section] && <ReferenceEntry id={tag.id + '-rules'} view={view} summary="Category Rules">
        <p className="sheet-description">{manifest.sections[tag.section]}</p>
      </ReferenceEntry>}
      <ReferenceParameters parameters={tag.parameters} />
      <p className="sheet-note">{[tag.contexts.join(', '), tag.category, tag.functions?.join(', ')].filter(Boolean).join(' · ')}</p>
      <p className="sheet-note">Source section · {tag.section}</p>
    </ReferenceEntry>
  }

  return <section className="reference-workspace" aria-label="Tag Library">
    <ReferenceFilters label="Search Tags" view={view} chosen={[category, context].filter(Boolean)} submitId={singleMatchId(results, view.query)}>
      <label>Category<select value={category} onChange={event => view.filterChange('category', event.target.value)}>
        <option value="">All categories</option>
        {referenceCategories.filter(item => tags.some(tag => tag.category === item)).map(item => <option key={item}>{item}</option>)}
      </select></label>
      <label>Context<select value={context} onChange={event => view.filterChange('context', event.target.value)}>
        <option value="">All contexts</option>
        {tagContexts.filter(item => tags.some(tag => tag.contexts.includes(item))).map(item => <option key={item}>{item}</option>)}
      </select></label>
    </ReferenceFilters>
    <div className="reference-results">
      <div className="catalog-count"><span role="status">{results.length} {results.length === 1 ? 'Tag found' : 'Tags found'}</span>
        <small>{manifest.name} {manifest.contentVersion}</small></div>
      {searching ? results.map(renderTag) : referenceCategories.map(group => {
        const entries = results.filter(tag => tag.category === group)
        if (!entries.length) return null
        return <ReferenceGroup key={group} title={group + ' Tags'} count={entries.length} filtered={Boolean(category || context)}
          expanded={!!view.expanded[group]} toggle={() => view.expand(group, !view.expanded[group])}>{entries.map(renderTag)}</ReferenceGroup>
      })}
    </div>
  </section>
}
