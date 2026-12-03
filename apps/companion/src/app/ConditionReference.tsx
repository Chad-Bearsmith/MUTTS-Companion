import { conditionKinds, findConditions } from '@mutts/core/library/condition-reference'
import type { ConditionDefinition } from '@mutts/core/library/condition-reference'
import { coreConditions } from '../library/core'
import { rankedMatches, ReferenceEntry, ReferenceFilters, ReferenceGroup, singleMatchId, useCatalogView } from './ReferenceGroup'

export function ConditionReference({ entry }: { entry?: string }) {
  const view = useCatalogView('conditions', coreConditions.conditions.find(item => item.id === entry))
  const kind = conditionKinds.find(item => item === view.filters.kind) ?? ''
  const { conditions, contentVersion, rules } = coreConditions
  const results = rankedMatches(findConditions(conditions, view.query, kind), view.query)

  function renderCondition(condition: ConditionDefinition) {
    return <ReferenceEntry key={condition.id} id={condition.id} view={view} summary={condition.label + ' · ' + condition.kind}>
      <p>{condition.ruleText}</p>
      <p className="sheet-note">Source section · {condition.kind === 'Bane' ? 'Banes' : 'Boons'}</p>
    </ReferenceEntry>
  }

  return <section className="reference-workspace" aria-label="Banes & Boons">
    <ReferenceFilters label="Search Banes & Boons" view={view} chosen={kind ? [kind] : []} submitId={singleMatchId(results, view.query)}>
      <label>Condition Type<select value={kind} onChange={event => view.filterChange('kind', event.target.value)}>
        <option value="">All conditions</option>
        {conditionKinds.map(item => <option key={item}>{item}</option>)}
      </select></label>
    </ReferenceFilters>
    <div className="reference-results">
      <div className="catalog-count"><span role="status">{results.length} {results.length === 1 ? 'condition found' : 'conditions found'}</span>
        <small>Reference {contentVersion}</small></div>
      {!view.query.trim() && <ReferenceEntry id="condition-rules" view={view} summary="Bane & Boon Rules">
        <ul className="reference-rules">{rules.map(rule => <li key={rule}>{rule}</li>)}</ul>
        <p className="sheet-note">Source section · Banes &amp; Boons</p>
      </ReferenceEntry>}
      {view.query.trim() ? results.map(renderCondition) : conditionKinds.map(group => {
        const entries = results.filter(condition => condition.kind === group)
        if (!entries.length) return null
        return <ReferenceGroup key={group} title={group === 'Bane' ? 'Banes' : 'Boons'} count={entries.length} filtered={Boolean(kind)}
          expanded={!!view.expanded[group]} toggle={() => view.expand(group, !view.expanded[group])}>{entries.map(renderCondition)}</ReferenceGroup>
      })}
    </div>
  </section>
}
