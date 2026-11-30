import { lazy, Suspense, useState } from 'react'
import { coreReference } from '../library/core'
import { findTags, referenceCategories, referenceCost, tagContexts } from '@mutts/core/library/reference'
import type { ReferenceTag } from '@mutts/core/library/reference'
import { ConditionReference } from './ConditionReference'
import { ReferenceParameters } from './ReferenceParameters'
import { alphabetical } from './alphabetical'
import { SuggestInput, textSuggestions } from './SuggestInput'

const ContentPacks = lazy(() => import('./ContentPacks').then(({ ContentPacks }) => ({ default: ContentPacks })))

export const systemPages = [
  { href: '#/system', label: 'Tag Library' },
  { href: '#/system/conditions', label: 'Banes & Boons' },
  { href: '#/system/packs', label: 'Content Packs' },
] as const

export function SystemReference({ page }: { page: typeof systemPages[number]['href'] }) {
  const { source } = coreReference.manifest
  return (
    <div className="sheet-fields">
      <nav className="system-nav" aria-label="System reference">
        {systemPages.map(({ href, label }) => (
          <a key={href} className="secondary-button" href={href} aria-current={page === href ? 'page' : undefined}>{label}</a>
        ))}
      </nav>
      {page === '#/system/packs' ? <Suspense fallback={<p role="status">Opening Content Packs…</p>}><ContentPacks /></Suspense> : page === '#/system/conditions' ? <ConditionReference /> : <TagLibrary />}
      <p className="sheet-note">Rule text from {source.title} by {source.attribution}, with formatting adapted for this reference. <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">{source.license}</a></p>
    </div>
  )
}

function TagLibrary() {
  const { manifest, tags } = coreReference
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<ReferenceTag['category'] | ''>('')
  const [context, setContext] = useState<ReferenceTag['contexts'][number] | ''>('')
  const results = alphabetical(findTags(tags, query, category, context), ({ label }) => label)

  return (
    <section className="sheet-fields system-reference" aria-labelledby="tag-library-title">
      <div className="section-title">
        <h2 id="tag-library-title">Tag Library</h2>
        <span>{manifest.name} {manifest.contentVersion}</span>
      </div>
      <p>Browse Skill, Flaw, and Reward Tags. Build previews supported costs and flags selected requirements and conflicts.</p>

      <div className="panel sheet-fields">
        <SuggestInput label="Search Tags" value={query} onChange={setQuery}
          choices={textSuggestions(findTags(tags, '', category, context).map(({ label }) => label))} />
        <div className="sheet-grid">
          <label>Category
            <select value={category} onChange={(event) =>
              setCategory(referenceCategories.find((item) => item === event.target.value) ?? '')
            }>
              <option value="">All categories</option>
              {referenceCategories.filter((item) => tags.some((tag) => tag.category === item)).map((item) =>
                <option key={item}>{item}</option>
              )}
            </select>
          </label>
          <label>Context
            <select value={context} onChange={(event) =>
              setContext(tagContexts.find((item) => item === event.target.value) ?? '')
            }>
              <option value="">All contexts</option>
              {tagContexts.filter((item) => tags.some((tag) => tag.contexts.includes(item))).map((item) =>
                <option key={item}>{item}</option>
              )}
            </select>
          </label>
        </div>
      </div>

      <p className="sheet-note" role="status">{results.length} {results.length === 1 ? 'Tag found' : 'Tags found'}</p>
      {referenceCategories.map((groupCategory) => {
        const entries = results.filter((tag) => tag.category === groupCategory)
        if (!entries.length) return null
        const headingId = `tag-category-${groupCategory.toLowerCase()}`
        return (
          <section className="sheet-fields reference-group" key={groupCategory} aria-labelledby={headingId}>
            <h3 className="section-heading" id={headingId}>{groupCategory} Tags</h3>
            {entries.map((tag) => (
              <details className="sheet-item" key={tag.id}>
                <summary>[{tag.label}] · {referenceCost(tag)}</summary>
                <div className="sheet-fields">
                  <p>{tag.ruleText ?? tag.summary}</p>
                  {tag.decisionNote && <p className="sheet-note">{tag.decisionNote}</p>}
                  {manifest.sections?.[tag.section] && (
                    <details className="sheet-item">
                      <summary>Category Rules</summary>
                      <div className="sheet-fields"><p className="sheet-description">{manifest.sections[tag.section]}</p></div>
                    </details>
                  )}
                  <ReferenceParameters parameters={tag.parameters} />
                  <p className="sheet-note">{[tag.contexts.join(', '), tag.category, tag.functions?.join(', ')].filter(Boolean).join(' · ')}</p>
                  <p className="sheet-note">Source section · {tag.section}</p>
                </div>
              </details>
            ))}
          </section>
        )
      })}
    </section>
  )
}
