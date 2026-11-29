import { useState } from 'react'
import { coreReference } from '../library/core'
import { findTags, referenceCategories, tagContexts } from '../library/reference'
import type { ReferenceTag } from '../library/reference'

function costLabel(cost: ReferenceTag['cost']) {
  if (cost.kind === 'inherent') return 'Inherent'
  if (cost.kind === 'formula') return `${cost.expression} ${cost.unit}`
  return `${String(cost.amount).replace(/^-/, '−')} ${cost.unit}`
}

export function SystemReference() {
  const { manifest, tags } = coreReference
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<ReferenceTag['category'] | ''>('')
  const [context, setContext] = useState<ReferenceTag['contexts'][number] | ''>('')
  const results = findTags(tags, query, category, context)

  return (
    <section className="sheet-fields system-reference" aria-labelledby="tag-library-title">
      <div className="section-title">
        <h2 id="tag-library-title">Tag library</h2>
        <span>{manifest.name} {manifest.contentVersion}</span>
      </div>
      <p>Browse Function, Range, Expertise, and Effect Tags, plus selected Restriction Tags. The summaries and costs are for reference. Build costs and validation are manual.</p>

      <div className="panel sheet-fields">
        <label>Search Tags
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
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
      {results.map((tag) => (
        <details className="sheet-item" key={tag.id}>
          <summary>[{tag.label}] · {costLabel(tag.cost)}</summary>
          <div className="sheet-fields">
            <p>{tag.summary}</p>
            {tag.parameters.length > 0 && (
              <dl className="tag-parameters">
                {tag.parameters.map((parameter) => (
                  <div key={parameter.name}>
                    <dt>{parameter.name}</dt>
                    <dd>{parameter.kind === 'integer'
                      ? `${parameter.description}. Whole number from ${parameter.minimum} to ${parameter.maximum}.`
                      : `Choose a ${parameter.categories.join(' or ')} Tag and specify its X, Y, and Z variables where applicable. N is optional unless the rules state otherwise.`}</dd>
                  </div>
                ))}
              </dl>
            )}
            <p className="sheet-note">{[tag.contexts.join(', '), tag.category, tag.functions?.join(', ')].filter(Boolean).join(' · ')}</p>
            <p className="sheet-note">Source section · {tag.section}</p>
          </div>
        </details>
      ))}
      <p className="sheet-note">Based on {manifest.source.title}. <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">{manifest.source.license}</a></p>
    </section>
  )
}
