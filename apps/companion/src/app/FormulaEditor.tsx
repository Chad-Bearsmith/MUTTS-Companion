import { comparisons, operations } from '@mutts/core/domain/layout-calculation'
import type { Comparison, ComparisonOperand, ConditionalOutput, ConditionalResult, NumericFormula, NumericOperand } from '@mutts/core/domain/layout-calculation'

export type OperandChoice = { label: string; operand: Exclude<NumericOperand, { kind: 'constant' }> }
export const defaultFormula: NumericFormula = { operation: 'value', left: { kind: 'constant', value: 0 } }

type ComparisonChoice = { label: string; operand: Exclude<ComparisonOperand, { kind: 'constant' }> }

function operandKey(operand: ComparisonOperand) {
  return 'id' in operand ? `${operand.kind}:${operand.id}` : operand.kind
}

function OperandEditor({ label, operand, choices, onChange }: {
  label: string
  operand: ComparisonOperand
  choices: ComparisonChoice[]
  onChange: (operand: ComparisonOperand) => void
}) {
  const key = operandKey(operand)
  return <div className="sheet-fields">
    <label>{label}<select value={key} onChange={(event) => {
      onChange(choices.find(({ operand }) => operandKey(operand) === event.target.value)?.operand ?? defaultFormula.left)
    }}>
      <option value="constant">Number</option>
      {key !== 'constant' && !choices.some(({ operand }) => operandKey(operand) === key) &&
        <option value={key}>Unavailable reference · {key}</option>}
      {choices.map(({ label, operand }) => <option key={operandKey(operand)} value={operandKey(operand)}>{label}</option>)}
    </select></label>
    {operand.kind === 'constant' && <label>{label} Number<input type="number" step="any"
      key={operand.value} defaultValue={operand.value} onBlur={(event) => {
        const parsed = event.target.valueAsNumber
        const value = Number.isFinite(parsed) ? parsed : 0
        event.currentTarget.value = String(value)
        if (value !== operand.value) onChange({ kind: 'constant', value })
      }} /></label>}
  </div>
}

export function FormulaEditor({ formula, choices, onChange }: {
  formula: NumericFormula
  choices: OperandChoice[]
  onChange: (formula: NumericFormula) => void
}) {
  return <div className="sheet-fields">
    <label>Operation<select value={formula.operation} onChange={(event) => {
      const operation = event.target.value as NumericFormula['operation']
      const { right, ...rest } = formula
      onChange(operation === 'value' ? { ...rest, operation } : { ...rest, operation, right: right ?? defaultFormula.left })
    }}>
      {Object.entries(operations).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <OperandEditor label="First Value" operand={formula.left} choices={choices} onChange={(left) => { if (left.kind !== 'result') onChange({ ...formula, left }) }} />
    {formula.right && <OperandEditor label="Second Value" operand={formula.right} choices={choices} onChange={(right) => { if (right.kind !== 'result') onChange({ ...formula, right }) }} />}
    <label>Rounding<select value={formula.round ?? ''} onChange={(event) => {
      const { round: previous, ...rest } = formula
      const round = event.target.value
      if (previous !== round) onChange(round === 'up' || round === 'down' ? { ...rest, round } : rest)
    }}>
      <option value="">Keep decimals</option>
      <option value="up">Always Round Up</option>
      <option value="down">Round down</option>
    </select></label>
  </div>
}

export const defaultConditional: ConditionalOutput = { cases: [], otherwise: { kind: 'numeric', value: { kind: 'result' } }, unavailable: '' }
const defaultTest: Comparison = { left: { kind: 'result' }, operator: 'gte', right: { kind: 'constant', value: 0 } }

function OutputEditor({ label, value, choices, onChange }: {
  label: string; value: ConditionalResult; choices: ComparisonChoice[]; onChange: (value: ConditionalResult) => void
}) {
  const text = typeof value === 'string'
  return <div className="sheet-fields">
    <label>{label}<select value={text ? 'text' : 'number'} onChange={(event) =>
      onChange(event.target.value === 'text' ? '' : { kind: 'numeric', value: { kind: 'result' } })
    }><option value="text">Text</option><option value="number">Number or Reference</option></select></label>
    {text ? <label>{label} Text<input value={value} maxLength={500} onChange={(event) => onChange(event.target.value)} /></label> :
      <OperandEditor label={label + ' Value'} operand={typeof value === 'number' ? { kind: 'constant', value } : value.value}
        choices={choices} onChange={(value) => onChange({ kind: 'numeric', value })} />}
  </div>
}

export function ConditionalEditor({ value, choices, onChange }: {
  value: ConditionalOutput; choices: OperandChoice[]; onChange: (value: ConditionalOutput) => void
}) {
  const operands: ComparisonChoice[] = [{ label: 'Calculated Result', operand: { kind: 'result' } }, ...choices]
  return <div className="sheet-fields">
    <h4>Conditional Outputs</h4>
    <p className="sheet-note">The first matching case determines the output.</p>
    {value.cases.map((rule, index) => {
      const update = (next: typeof rule) => onChange({ ...value, cases: value.cases.map((item) => item.id === rule.id ? next : item) })
      const move = (step: number) => {
        const cases = [...value.cases]
        cases.splice(index + step, 0, ...cases.splice(index, 1))
        onChange({ ...value, cases })
      }
      return <details key={rule.id} className="sheet-item">
        <summary>Case {index + 1}</summary>
        <div className="sheet-fields">
          <label>Match<select value={rule.match} onChange={(event) => update({ ...rule, match: event.target.value === 'any' ? 'any' : 'all' })}>
            <option value="all">All Conditions</option><option value="any">Any Condition</option>
          </select></label>
          {rule.tests.map((test, at) => {
            function change(next: Comparison) {
              update({ ...rule, tests: rule.tests.map((item, i) => i === at ? next : item) })
            }
            return <fieldset key={at} className="panel sheet-fields">
              <legend>Condition {at + 1}</legend>
              <OperandEditor label="Compare" operand={test.left} choices={operands} onChange={(left) => change({ ...test, left })} />
              <label>Comparison<select value={test.operator} onChange={(event) => change({ ...test, operator: event.target.value as Comparison['operator'] })}>
                {Object.entries(comparisons).map(([operator, label]) => <option key={operator} value={operator}>{label}</option>)}
              </select></label>
              <OperandEditor label="Against" operand={test.right} choices={operands} onChange={(right) => change({ ...test, right })} />
              {rule.tests.length > 1 && <button className="secondary-button" type="button"
                onClick={() => update({ ...rule, tests: rule.tests.filter((_, i) => i !== at) })}>Remove Condition</button>}
            </fieldset>
          })}
          <button className="secondary-button" type="button" disabled={rule.tests.length >= 20}
            onClick={() => update({ ...rule, tests: [...rule.tests, defaultTest] })}>Add Condition</button>
          <OutputEditor label="Output" value={rule.output} choices={operands} onChange={(output) => update({ ...rule, output })} />
          <div className="inline-actions">
            <button className="secondary-button" type="button" disabled={!index} onClick={() => move(-1)}>Move Case Up</button>
            <button className="secondary-button" type="button" disabled={index === value.cases.length - 1} onClick={() => move(1)}>Move Case Down</button>
            <button className="secondary-button" type="button"
              onClick={() => onChange({ ...value, cases: value.cases.filter(({ id }) => id !== rule.id) })}>Remove Case</button>
          </div>
        </div>
      </details>
    })}
    <button className="secondary-button" type="button" disabled={value.cases.length >= 50} onClick={() => onChange({ ...value, cases: [
      ...value.cases, { id: 'case-' + crypto.randomUUID(), match: 'all', tests: [defaultTest], output: '' },
    ] })}>Add Case</button>
    <OutputEditor label="Otherwise" value={value.otherwise} choices={operands} onChange={(otherwise) => onChange({ ...value, otherwise })} />
    <OutputEditor label="Missing Input" value={value.unavailable} choices={operands} onChange={(unavailable) => onChange({ ...value, unavailable })} />
  </div>
}
