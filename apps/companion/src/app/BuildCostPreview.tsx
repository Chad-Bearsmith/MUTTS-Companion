import { useState } from 'react'
import type { CostBreakdown } from '@mutts/core/library/build-cost'
import type { ManualTag } from '@mutts/core/domain/sheet'

export function BuildCostPreview({ cost, tags, award }: { cost: CostBreakdown; tags: readonly ManualTag[]; award?: (amount: number) => void }) {
  const [given, setGiven] = useState(() => tags.map(t => t.id))
  const order = ['function', ...tags.flatMap(({ id, category }, index) =>
    category === 'Trigger' && tags[index + 1]?.category !== 'Trigger' ? [id, 'trigger-cap'] : [id])]
  const ranks = new Map(order.map((id, index) => [id, index]))
  const lines = [...cost.lines].sort((a, b) => (ranks.get(a.id) ?? order.length) - (ranks.get(b.id) ?? order.length))
  return (
    <details className="sheet-item">
      <summary>Cost Breakdown{cost.total === null ? ' · Table Review' : ` · ${cost.total} ${cost.unit}`}</summary>
      <div className="sheet-fields">
        <ul className="cost-lines">
          {lines.map(({ id, label, amount, note }) => (
            <li key={id}>
              {label} · {amount === null ? 'Pending' : `${amount} ${cost.unit}${note ? ' (reference cost)' : ''}`}
              {award && amount !== null && amount !== 0 && tags.some(tag => tag.id === id) && !given.includes(id) &&
                <button type="button" className="secondary-button" onClick={() => { award(amount); setGiven([...given, id]) }}>
                  Reward +{Math.abs(amount)} BP
                </button>}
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
