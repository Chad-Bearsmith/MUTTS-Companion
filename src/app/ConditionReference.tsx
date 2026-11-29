import { useState } from 'react'
import { conditionKinds, findConditions } from '../library/condition-reference'
import type { ConditionKind } from '../library/condition-reference'
import { coreConditions } from '../library/core'

export function ConditionReference() {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<ConditionKind | ''>('')
  const { conditions, contentVersion, rules } = coreConditions
  const results = findConditions(conditions, query, kind)

  return (
    <section className="sheet-fields" aria-labelledby="condition-reference-title">
      <div className="section-title">
        <h2 id="condition-reference-title">Banes &amp; Boons</h2>
        <span>Reference {contentVersion}</span>
      </div>
      <details className="sheet-item">
        <summary>Bane and Boon rules</summary>
        <div className="sheet-fields">
          <ul className="reference-rules">
            {rules.map((rule) => <li key={rule}>{rule}</li>)}
          </ul>
          <p className="sheet-note">Source section · Banes &amp; Boons</p>
        </div>
      </details>
      <div className="panel sheet-fields">
        <label>Search Banes &amp; Boons
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <label>Condition type
          <select value={kind} onChange={(event) =>
            setKind(conditionKinds.find((item) => item === event.target.value) ?? '')
          }>
            <option value="">All conditions</option>
            {conditionKinds.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
      </div>
      <p className="sheet-note" role="status">{results.length} {results.length === 1 ? 'condition found' : 'conditions found'}</p>
      {results.map((condition) => (
        <details className="sheet-item" key={condition.id}>
          <summary>{condition.label} · {condition.kind}</summary>
          <div className="sheet-fields">
            <p>{condition.ruleText}</p>
            <p className="sheet-note">Source section · {condition.kind === 'Bane' ? 'Banes' : 'Boons'}</p>
          </div>
        </details>
      ))}
    </section>
  )
}
