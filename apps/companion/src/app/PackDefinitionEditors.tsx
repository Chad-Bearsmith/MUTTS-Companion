import {
  conditionAmounts, conditionCleanup, conditionContexts, conditionScopes, conditionStacking, defaultConditionAutomation,
} from '@mutts/core/domain/condition-automation'
import { skillFunctions } from '@mutts/core/domain/sheet'
import { referenceCategories, tagContexts } from '@mutts/core/library/reference'
import type { ReferenceParameter, ReferenceTag } from '@mutts/core/library/reference'
import type { ConditionDefinition } from '@mutts/core/library/condition-reference'
import { Check } from './Check'

const tagFunctions = [...skillFunctions, 'Universal', 'Flaw'] as const

function Choices<T extends string>({ label, options, selected, onChange }: {
  label: string; options: readonly T[]; selected: readonly T[]; onChange: (values: T[]) => void
}) {
  return <fieldset className="sheet-fields panel"><legend>{label}</legend>
    {options.map((option) => <Check key={option} label={option} caption={option} checked={selected.includes(option)}
      onChange={(on) => onChange(on ? [...selected, option] : selected.filter((value) => value !== option))} />)}
  </fieldset>
}

function Options<T extends string>({ label, options, value, onChange }: {
  label: string; options: Record<T, string>; value: T; onChange: (value: T) => void
}) {
  return <label>{label}<select value={value} onChange={(event) => onChange(event.target.value as T)}>
    {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{String(text)}</option>)}
  </select></label>
}

function ParameterEditor({ parameter, onChange, onRemove }: {
  parameter: ReferenceParameter; onChange: (value: ReferenceParameter) => void; onRemove: () => void
}) {
  return <details className="sheet-item"><summary>Parameter {parameter.name}</summary>
    <div className="sheet-fields">
      <label>Variable<input value={parameter.name} onChange={(event) => onChange({ ...parameter, name: event.target.value })} /></label>
      <Options label="Parameter Type" options={{ text: 'Text', integer: 'Whole Number', tag: 'Tag' }}
        value={parameter.kind} onChange={(kind) => {
          const { name } = parameter
          if (kind === parameter.kind) return
          if (kind === 'tag') onChange({ name, kind, categories: ['Effect'] })
          else if (kind === 'integer') onChange({ name, kind, description: '', minimum: null, maximum: null })
          else onChange({ name, kind, description: '' })
        }} />
      {parameter.kind === 'tag' ? <Choices label="Allowed Tag Categories" options={referenceCategories} selected={parameter.categories}
        onChange={(categories) => onChange({ ...parameter, categories })} /> : <>
        <label>Description<textarea value={parameter.description}
          onChange={(event) => onChange({ ...parameter, description: event.target.value })} /></label>
        {parameter.kind === 'integer' && (['minimum', 'maximum'] as const).map((key) => <label key={key}>
          {key === 'minimum' ? 'Minimum' : 'Maximum'}
          <input type="number" value={parameter[key] ?? ''} onChange={(event) => onChange({ ...parameter,
            [key]: event.target.value === '' ? null : Math.trunc(event.target.valueAsNumber) })} />
        </label>)}
      </>}
      <button className="secondary-button" type="button" onClick={onRemove}>Remove Parameter</button>
    </div>
  </details>
}

export function TagDefinitionEditor({ tag, onChange, onRemove }: {
  tag: ReferenceTag; onChange: (entry: ReferenceTag) => void; onRemove: () => void
}) {
  const { cost } = tag
  const unit = cost.kind === 'inherent' ? 'BP' : cost.unit
  return <details className="sheet-item"><summary>{tag.label || 'New Tag'} · Tag</summary>
    <div className="sheet-fields">
      <label>Tag Name<input value={tag.label} onChange={(event) => onChange({ ...tag, label: event.target.value })} /></label>
      <label>Tag ID<input value={tag.id} onChange={(event) => onChange({ ...tag, id: event.target.value })} /></label>
      <label>Tag Category<select value={tag.category} onChange={(event) => {
        const category = referenceCategories.find((item) => item === event.target.value)
        if (category) onChange({ ...tag, category })
      }}>{referenceCategories.map((name) => <option key={name}>{name}</option>)}</select></label>
      <Choices label="Contexts" options={tagContexts} selected={tag.contexts} onChange={(contexts) => onChange({ ...tag, contexts })} />
      <Check label="Restrict Skill Functions" caption="Restrict Skill Functions" checked={tag.functions !== null}
        onChange={(restrict) => onChange({ ...tag, functions: restrict ? [...tagFunctions] : null })} />
      {tag.functions && <Choices label="Allowed Functions" options={tagFunctions} selected={tag.functions}
        onChange={(functions) => onChange({ ...tag, functions })} />}
      <Options label="Cost Type" options={{ fixed: 'Fixed', formula: 'Formula Reference', inherent: 'Inherent' }}
        value={cost.kind} onChange={(kind) => {
          if (kind === cost.kind) return
          onChange({ ...tag, cost: kind === 'inherent' ? { kind } : kind === 'fixed' ? { kind, unit, amount: 0 } : { kind, unit, expression: '' } })
        }} />
      {cost.kind !== 'inherent' && <Options label="Cost Unit" options={{ BP: 'BP', 'Flaw Points': 'Flaw Points' }}
        value={cost.unit} onChange={(unit) => onChange({ ...tag, cost: { ...cost, unit } })} />}
      {cost.kind === 'fixed' && <label>Cost<input type="number" value={cost.amount}
        onChange={(event) => onChange({ ...tag, cost: { ...cost, amount: Math.trunc(event.target.valueAsNumber || 0) } })} /></label>}
      {cost.kind === 'formula' && <label>Cost Formula Reference<input value={cost.expression}
        onChange={(event) => onChange({ ...tag, cost: { ...cost, expression: event.target.value } })} /></label>}
      <label>Rule Text<textarea value={tag.ruleText ?? ''} onChange={(event) => onChange({ ...tag, ruleText: event.target.value })} /></label>
      <label>Source Section<input value={tag.section} onChange={(event) => onChange({ ...tag, section: event.target.value })} /></label>
      {tag.parameters.map((parameter, index) => <ParameterEditor key={index} parameter={parameter}
        onChange={(next) => onChange({ ...tag, parameters: tag.parameters.map((item, i) => i === index ? next : item) })}
        onRemove={() => onChange({ ...tag, parameters: tag.parameters.filter((_, i) => i !== index) })} />)}
      <button className="secondary-button" type="button"
        onClick={() => onChange({ ...tag, parameters: [...tag.parameters, { name: '', kind: 'text', description: '' }] })}>Add Parameter</button>
      <button className="secondary-button" type="button" onClick={onRemove}>Remove Tag</button>
    </div>
  </details>
}

type Incoming = NonNullable<NonNullable<ConditionDefinition['automation']>['incoming']>

function IncomingOptions({ incoming, onChange }: { incoming: Incoming; onChange: (value: Incoming) => void }) {
  return <>
    <Options label="Incoming Kind" options={{ any: 'Any', Bane: 'Bane', Boon: 'Boon' }} value={incoming.kind}
      onChange={(kind) => onChange({ ...incoming, kind })} />
    <Options label="Incoming Entry" options={{ any: 'Any', static: 'Static Only', temporary: 'Temporary Only' }} value={incoming.entry}
      onChange={(entry) => onChange({ ...incoming, entry })} />
    <label>Incoming Pack ID (optional)<input value={incoming.packId}
      onChange={(event) => onChange({ ...incoming, packId: event.target.value })} /></label>
    <label>Condition Definition ID (optional)<input value={incoming.definitionId}
      onChange={(event) => onChange({ ...incoming, definitionId: event.target.value })} /></label>
    <Options label="Direction" options={{ increase: 'Increase', decrease: 'Decrease' }} value={incoming.direction}
      onChange={(direction) => onChange({ ...incoming, direction })} />
  </>
}

export function ConditionDefinitionEditor({ condition, onChange, onRemove }: {
  condition: ConditionDefinition; onChange: (entry: ConditionDefinition) => void; onRemove: () => void
}) {
  const { kind, automation } = condition
  return <details className="sheet-item"><summary>{condition.label || 'New ' + kind} · {kind}</summary>
    <div className="sheet-fields">
      <label>{kind} Name<input value={condition.label} onChange={(event) => onChange({ ...condition, label: event.target.value })} /></label>
      <label>{kind} ID<input value={condition.id} onChange={(event) => onChange({ ...condition, id: event.target.value })} /></label>
      <label>Rule Text<textarea value={condition.ruleText} onChange={(event) => onChange({ ...condition, ruleText: event.target.value })} /></label>
      <Check label="Enable Automation" caption="Enable Automation" checked={Boolean(automation)}
        onChange={(enabled) => {
          const next = { ...condition }
          if (enabled) next.automation = { ...defaultConditionAutomation }
          else delete next.automation
          onChange(next)
        }} />
      {automation && <>
        <Options label="Apply To" options={{ skill: 'Skill Totals While Active', incoming: 'Incoming Magnitude (Once per Entry)' }}
          value={automation.incoming ? 'incoming' : 'skill'} onChange={(mode) => {
            const next = { ...automation }
            if (mode === 'incoming') next.incoming = { kind: 'any', direction: 'increase', entry: 'any', definitionId: '', packId: '' }
            else delete next.incoming
            onChange({ ...condition, automation: next })
          }} />
        {automation.incoming ? <IncomingOptions incoming={automation.incoming}
          onChange={(incoming) => onChange({ ...condition, automation: { ...automation, incoming } })} /> : <>
          <Options label="Affected Skills" options={conditionScopes} value={automation.target}
            onChange={(target) => onChange({ ...condition, automation: { ...automation, target } })} />
          <Options label="Roll Context" options={conditionContexts} value={automation.context}
            onChange={(context) => onChange({ ...condition, automation: { ...automation, context } })} />
        </>}
        <Options label="Amount Based On" options={conditionAmounts} value={automation.basis}
          onChange={(basis) => onChange({ ...condition, automation: { ...automation, basis } })} />
        {automation.basis !== 'fixed' && <label>Multiplier<input type="number" step="any" value={automation.factor}
          onChange={(event) => onChange({ ...condition, automation: { ...automation, factor: event.target.valueAsNumber || 0 } })} /></label>}
        <label>{automation.basis === 'fixed' ? 'Fixed Amount' : 'Add to Amount'}<input type="number" value={automation.offset}
          onChange={(event) => onChange({ ...condition, automation: { ...automation, offset: Math.trunc(event.target.valueAsNumber || 0) } })} /></label>
        <Options label="Stacking" options={conditionStacking} value={automation.stacking}
          onChange={(stacking) => onChange({ ...condition, automation: { ...automation, stacking } })} />
        <Options label="Cleanup" options={conditionCleanup} value={automation.cleanup}
          onChange={(cleanup) => onChange({ ...condition, automation: { ...automation, cleanup } })} />
      </>}
      <button className="secondary-button" type="button" onClick={onRemove}>Remove {kind}</button>
    </div>
  </details>
}
