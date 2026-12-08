import type { characterBudget, enemyBudget } from '@mutts/core/library/build-profile'

type Budget = NonNullable<ReturnType<typeof characterBudget | typeof enemyBudget>>

export function BudgetPools({ budget }: { budget: Budget }) {
  const { caps, pools } = budget
  const earned = pools.remaining.flaws + pools.spent.flaws
  const balances = [
    { name: 'Universal', spent: budget.universal, cap: caps.universal },
    ...(caps.expertise ? [{ name: 'Expertise', spent: pools.spent.expertise, cap: caps.expertise }] : []),
    ...('defend' in caps && caps.defend ? [{ name: 'Defend', spent: pools.spent.defend, cap: caps.defend }] : []),
    { name: 'General', spent: pools.spent.general + pools.uncovered, cap: caps.general },
  ]
  return <div className="budget-pools" aria-label="BP Budget">
    {balances.map(({ name, spent, cap }) => <div key={name}><small>{name}</small>
      <strong>{Math.abs(cap - spent)} <small>{spent > cap ? 'over' : 'left'}</small></strong>
      <progress aria-label={name + ' BP used'} max={cap} value={Math.min(spent, cap)} />
      <small>{spent} / {cap} BP used</small></div>)}
    <div><small>Flaw BP</small><strong>{pools.remaining.flaws} <small>available</small></strong>
      <progress aria-label="Flaw BP earned" max={caps.flaws} value={earned} /><small>{earned} / {caps.flaws} BP earned</small></div>
  </div>
}
