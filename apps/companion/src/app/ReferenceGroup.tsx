import { useId, useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { referenceSearchTerms } from '@mutts/core/library/reference'
import { alphabetical } from './alphabetical'

interface CatalogView {
  query: string
  filters: Record<string, string>
  expanded: Record<string, boolean>
}

// Keep each lookup in this tab while players consult another reference or sheet.
const views = new Map<string, CatalogView>()
const positions = new Map<string, number>()

export function useReferenceScroll(page: string) {
  useLayoutEffect(() => {
    const position = positions.get(page) ?? 0
    const frame = requestAnimationFrame(() => window.scrollTo(0, position))
    function remember() {
      if (window.location.hash === page) positions.set(page, window.scrollY)
    }
    window.addEventListener('scroll', remember, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', remember)
    }
  }, [page])
}

export function useCatalogView(page: string, entry?: { id: string; label: string }, params?: URLSearchParams) {
  const linked = Boolean(entry || params?.size)
  const [view, setView] = useState<CatalogView>(() => {
    if (!linked) return views.get(page) ?? { query: '', filters: {}, expanded: {} }
    const filters: Record<string, string> = {}
    for (const key of ['category', 'context', 'kind']) {
      const value = params?.get(key)
      if (value) filters[key] = value
    }
    return { query: entry?.label ?? params?.get('label') ?? params?.get('q') ?? '', filters,
      expanded: entry ? { [entry.id]: true } : {} }
  })
  useLayoutEffect(() => { if (!linked) views.set(page, view) }, [page, view, linked])
  const expand = (id: string, open: boolean) => setView(previous => {
    if (!!previous.expanded[id] === open) return previous
    return { ...previous, expanded: { ...previous.expanded, [id]: open } }
  })
  return {
    ...view, expand,
    queryChange: (query: string) => setView(previous => ({ ...previous, query })),
    filterChange: (id: string, value: string) => setView(previous => ({ ...previous, filters: { ...previous.filters, [id]: value } })),
    clearFilters: () => setView(previous => ({ ...previous, filters: {} })),
  }
}

export type CatalogControls = ReturnType<typeof useCatalogView>

export function rankedMatches<T extends { label: string }>(entries: T[], query: string) {
  const term = referenceSearchTerms(query).join(' ')
  const rank = (entry: T) => {
    const label = entry.label.toLowerCase()
    return label === term ? 0 : label.startsWith(term) ? 1 : label.includes(term) ? 2 : 3
  }
  return alphabetical(entries, entry => entry.label).sort((a, b) => rank(a) - rank(b))
}

export function ReferenceGroup({ title, count, expanded, toggle, filtered, children }: {
  title: string; count: number; expanded: boolean; toggle: () => void; filtered: boolean; children: ReactNode
}) {
  const id = useId()
  return <section className="reference-group" aria-label={title}>
    <h3 className="group-bar">{filtered ? title : <button type="button" aria-label={title} aria-describedby={id + '-count'} aria-expanded={expanded} aria-controls={id}
      onClick={toggle}>{title}<small id={id + '-count'} aria-hidden="true">{count}</small></button>}</h3>
    <div id={id} hidden={!filtered && !expanded}>{(filtered || expanded) && children}</div>
  </section>
}

export function ReferenceEntry({ id, summary, children, view }: {
  id: string; summary: ReactNode; children: ReactNode; view: CatalogControls
}) {
  return <details className="sheet-item" id={'reference-' + id} open={!!view.expanded[id]}
    onToggle={event => view.expand(id, event.currentTarget.open)}>
    <summary>{summary}</summary>
    <div className="sheet-fields">{children}</div>
  </details>
}

export function ReferenceFilters({ label, view, chosen, children, submitId }: {
  label: string; view: CatalogControls; chosen: string[]; children: ReactNode; submitId?: string
}) {
  return <aside className="panel sheet-fields catalog-filter">
    <label>{label}<input type="search" value={view.query} onChange={event => view.queryChange(event.target.value)}
      onKeyDown={event => {
        if (event.key !== 'Enter' || !submitId || event.nativeEvent.isComposing) return
        event.preventDefault()
        const entry = document.getElementById('reference-' + submitId)
        if (entry instanceof HTMLDetailsElement) {
          view.expand(submitId, true)
          entry.querySelector('summary')?.focus()
        }
      }} /></label>
    <details className="catalog-filter-options" open={!!view.expanded.filters}
      onToggle={event => view.expand('filters', event.currentTarget.open)}>
      <summary>Filters{chosen.length > 0 && ' · ' + chosen.join(', ')}</summary>
      <div className="sheet-grid">{children}</div>
    </details>
    {chosen.length > 0 && <button type="button" className="text-button" onClick={view.clearFilters}>Clear filters</button>}
  </aside>
}

export function singleMatchId(results: { id: string; label: string }[], query: string) {
  if (!query.trim()) return
  const term = referenceSearchTerms(query).join(' ')
  const exact = results.filter(entry => entry.label.toLowerCase() === term)
  if (exact.length === 1) return exact[0].id
  if (results.length === 1) return results[0].id
}
