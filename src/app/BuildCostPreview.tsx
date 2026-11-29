import type { CostBreakdown } from '../library/build-cost'

export function BuildCostPreview({ cost }: { cost: CostBreakdown }) {
  return (
    <details className="sheet-item">
      <summary>Cost Breakdown{cost.total === null ? ' · Table Review' : ` · ${cost.total} ${cost.unit}`}</summary>
      <div className="sheet-fields">
        <ul className="cost-lines">
          {cost.lines.map(({ id, label, amount, note }) => (
            <li key={id}>
              {label} · {amount === null ? 'Pending' : `${amount} ${cost.unit}${note ? ' (reference cost)' : ''}`}
              {note && <span className="sheet-note"> · {note}</span>}
            </li>
          ))}
        </ul>
        {cost.total === null && cost.subtotal !== null && <p>Priced entries subtotal · {cost.subtotal} {cost.unit}</p>}
        {cost.result && <p>{cost.result}</p>}
        {cost.message && <p className="sheet-note">{cost.message}</p>}
      </div>
    </details>
  )
}
