import { operations } from '../domain/layout-calculation'
import type { NumericFormula, NumericOperand } from '../domain/layout-calculation'

export type OperandChoice = { label: string; operand: Exclude<NumericOperand, { kind: 'constant' }> }
export const defaultFormula: NumericFormula = { operation: 'value', left: { kind: 'constant', value: 0 } }

function operandKey(operand: NumericOperand) {
  return 'id' in operand ? `${operand.kind}:${operand.id}` : operand.kind
}

function OperandEditor({ label, operand, choices, onChange }: {
  label: string
  operand: NumericOperand
  choices: OperandChoice[]
  onChange: (operand: NumericOperand) => void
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
    <OperandEditor label="First Value" operand={formula.left} choices={choices} onChange={(left) => onChange({ ...formula, left })} />
    {formula.right && <OperandEditor label="Second Value" operand={formula.right} choices={choices} onChange={(right) => onChange({ ...formula, right })} />}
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
