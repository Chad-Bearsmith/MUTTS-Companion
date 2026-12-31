import { referenceText } from './RuleText'
import { lazy, Suspense, useEffect } from 'react'
import { coreReference } from '../library/core'
import { findTags, referenceCategories, referenceCost, tagContexts } from '@mutts/core/library/reference'
import type { ReferenceTag } from '@mutts/core/library/reference'
import { ConditionReference } from './ConditionReference'
import { ReferenceParameters } from './ReferenceParameters'
import { rankedMatches, ReferenceEntry, ReferenceFilters, ReferenceGroup, singleMatchId, useCatalogView, useReferenceScroll } from './ReferenceGroup'

const Changelog = lazy(() => import('./Changelog'))

export const systemPages = [
  { href: '#/system', label: 'Tag Library' },
  { href: '#/system/conditions', label: 'Banes & Boons' },
  { href: '#/system/changelog', label: 'Changelog' },
] as const

export function ReferenceTabs({ page, params }: { page: typeof systemPages[number]['href']; params: URLSearchParams }) {
  const origin = params.get('reader')
  const originQuery = origin ? '?' + new URLSearchParams({ reader: origin }) : ''
  return (
    <nav className="system-nav" aria-label="Reference">
      {systemPages.map(({ href, label }) => (
        <a key={href} className="secondary-button" href={href + originQuery} aria-current={page === href ? 'page' : undefined}>{label}</a>
      ))}
    </nav>
  )
}

// Both the Companion and the embedded Foundry reader use this reference layout.
export function ReferenceDesk({ page, params }: { page: typeof systemPages[number]['href']; params: URLSearchParams }) {
  return <>
    <div className="section-band app-desk desktop-page"><ReferenceTabs page={page} params={params} /></div>
    <main aria-label="Reference" className="layout app-desk desktop-page desktop-inset">
      <SystemReference key={page + '?' + params} page={page} params={params} entry={params.get('entry') ?? undefined} />
    </main>
  </>
}

export function SystemReference({ page, entry, params }: { entry?: string; params: URLSearchParams; page: typeof systemPages[number]['href'] }) {
  useReferenceScroll(page + (params.size ? '?' + params : ''))
  useEffect(() => {
    if (!entry) return
    const frame = requestAnimationFrame(() => {
      document.getElementById('reference-' + entry)?.querySelector('summary')?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [entry])
  return (
    <div className="sheet-fields reference-pages">
      {page === '#/system' && <TagLibrary entry={entry} params={params} />}
      {page === '#/system/conditions' && <ConditionReference entry={entry} params={params} />}
      {page === '#/system/changelog' && <Suspense fallback={<p role="status">Opening Changelog…</p>}><Changelog /></Suspense>}
    </div>
  )
}

export function TagLibrary({ entry, params }: { entry?: string; params?: URLSearchParams }) {
  const { manifest, tags } = coreReference
  const view = useCatalogView('tags', tags.find(tag => tag.id === entry), params)
  const category = referenceCategories.find(item => item === view.filters.category) ?? ''
  const context = tagContexts.find(item => item === view.filters.context) ?? ''
  const exact = params?.get('label')
  const matches = findTags(tags, view.query, category, context)
  const results = rankedMatches(exact && view.query === exact ? matches.filter(tag => tag.label === exact) : matches, view.query)
  const searching = Boolean(view.query.trim())

  function renderTag(tag: ReferenceTag) {
    const link = (text: string) => referenceText(text, params, tag.contexts.length===1 ? tag.contexts[0] : context, tag.section)
    return <ReferenceEntry key={tag.id} id={tag.id} view={view} summary={<>
      <span>[{tag.label}] · {referenceCost(tag)}</span>
      {searching && <small className="match-context">{tag.contexts.join(', ')} · {tag.category}</small>}
    </>}>
      <p>{link(tag.ruleText ?? tag.summary ?? '')}</p>
      {tag.decisionNote && <p className="sheet-note">{tag.decisionNote}</p>}
      <p className="sheet-note">{[tag.contexts.join(', '), tag.category, tag.functions?.join(', ')].filter(Boolean).join(' · ')}</p>
      {manifest.sections?.[tag.section] && <ReferenceEntry id={tag.id + '-rules'} view={view} summary="Category Rules">
        <p className="sheet-description">{link(manifest.sections[tag.section])}</p>
      </ReferenceEntry>}
      <ReferenceParameters id={tag.id} parameters={tag.parameters} />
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
