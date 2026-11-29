import { useState } from 'react'
import { coreReference } from '../library/core'
import { findTags, referenceCategories, referenceCost, tagContexts } from '../library/reference'
import type { ReferenceTag } from '../library/reference'
import { ConditionReference } from './ConditionReference'

export function SystemReference({ showConditions }: { showConditions: boolean }) {
  const { source } = coreReference.manifest
  return (
    <div className="sheet-fields">
      <nav className="system-nav" aria-label="System reference">
        <a className="secondary-button" href="#/system" aria-current={!showConditions ? 'page' : undefined}>Tag library</a>
        <a className="secondary-button" href="#/system/conditions" aria-current={showConditions ? 'page' : undefined}>Banes and Boons</a>
      </nav>
      {showConditions ? <ConditionReference /> : <TagLibrary />}
      <p className="sheet-note">Rule text from {source.title} by {source.attribution}, with formatting adapted for this reference. <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">{source.license}</a></p>
    </div>
  )
}

function TagLibrary() {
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
      <p>Browse Skill, Flaw, and Reward Tags. Build previews supported costs and flags selected requirements and conflicts.</p>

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
          <summary>[{tag.label}] · {referenceCost(tag)}</summary>
          <div className="sheet-fields">
            <p>{tag.ruleText ?? tag.summary}</p>
            {tag.decisionNote && <p className="sheet-note">{tag.decisionNote}</p>}
            {manifest.sections?.[tag.section] && (
              <details className="sheet-item">
                <summary>Category rules</summary>
                <div className="sheet-fields"><p className="sheet-description">{manifest.sections[tag.section]}</p></div>
              </details>
            )}
            {tag.parameters.length > 0 && (
              <dl className="tag-parameters">
                {tag.parameters.map((parameter) => (
                  <div key={parameter.name}>
                    <dt>{parameter.name}</dt>
                    <dd>{parameter.kind === 'integer'
                      ? parameter.minimum !== null && parameter.maximum !== null
                        ? `${parameter.description}. Whole number from ${parameter.minimum} to ${parameter.maximum}.`
                        : `${parameter.description}. See the rule for any limits.`
                      : parameter.kind === 'text' ? parameter.description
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
    </section>
  )
}
