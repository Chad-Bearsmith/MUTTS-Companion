import { ReferenceGroup } from './ReferenceGroup'
import { useState } from 'react'
import { conditionKinds, findConditions } from '@mutts/core/library/condition-reference'
import type { ConditionKind } from '@mutts/core/library/condition-reference'
import { coreConditions } from '../library/core'
import { alphabetical } from './alphabetical'
import { SuggestInput, textSuggestions } from './SuggestInput'

export function ConditionReference() {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<ConditionKind | ''>('')
  const { conditions, contentVersion, rules } = coreConditions
  const results = alphabetical(findConditions(conditions, query, kind), ({ label }) => label)

  return (
    <section className="sheet-fields reference-desk" aria-labelledby="condition-reference-title">
      <div className="section-title">
        <h2 id="condition-reference-title">Banes &amp; Boons</h2>
        <span>Reference {contentVersion}</span>
      </div>
      <div className="reference-workspace"><aside className="panel sheet-fields catalog-filter">
        <SuggestInput label="Search Banes & Boons" value={query} onChange={setQuery}
          choices={textSuggestions(findConditions(conditions, '', kind).map(({ label }) => label))} />
        <label>Condition Type
          <select value={kind} onChange={(event) =>
            setKind(conditionKinds.find((item) => item === event.target.value) ?? '')
          }>
            <option value="">All conditions</option>
            {conditionKinds.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
      {Boolean(query || kind) && <button type="button" className="text-button" onClick={() => { setQuery(''); setKind('') }}>Clear filters</button>}
      </aside><div className="reference-results">
      <details className="sheet-item">
        <summary>Bane &amp; Boon Rules</summary>
        <div className="sheet-fields">
          <ul className="reference-rules">
            {rules.map((rule) => <li key={rule}>{rule}</li>)}
          </ul>
          <p className="sheet-note">Source section · Banes &amp; Boons</p>
        </div>
      </details>
      <p className="sheet-note" role="status">{results.length} {results.length === 1 ? 'condition found' : 'conditions found'}</p>
      {conditionKinds.map((groupKind) => {
        const entries = results.filter((condition) => condition.kind === groupKind)
        if (!entries.length) return null
        const heading = groupKind === 'Bane' ? 'Banes' : 'Boons'
        return (
          <ReferenceGroup title={heading} key={groupKind} count={entries.length} filtered={Boolean(query || kind)}>
            {entries.map((condition) => (
              <details className="sheet-item" key={condition.id}>
                <summary>{condition.label} · {condition.kind}</summary>
                <div className="sheet-fields">
                  <p>{condition.ruleText}</p>
                  <p className="sheet-note">Source section · {heading}</p>
                </div>
              </details>
            ))}
          </ReferenceGroup>
        )
      })}
      </div></div>
    </section>
  )
}
