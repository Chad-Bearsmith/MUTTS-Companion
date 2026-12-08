import { BudgetPools } from './BudgetPools'
import { characterBudget } from '@mutts/core/library/build-profile'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { creationPackages } from '@mutts/core/domain/sheet-type'
import type { CreationPackage } from '@mutts/core/domain/sheet-type'
import { NativeFields } from './NativeFields'

export function CharacterBuildProfile({ sheet, settings, onChange }: {
  sheet: CharacterSheet
  settings?: NativeFieldSetting[]
  onChange: (name?: CreationPackage) => void
}) {
  const selected = sheet.creationPackage
  const budget = characterBudget(sheet)

  return <section className="panel sheet-fields" aria-labelledby="creation-profile-title">
    <h2 id="creation-profile-title">Build Profile</h2>
    <NativeFields section="character:profile" mode="build" settings={settings} views={{
      package: (label) => <label>{label ?? 'Character Creation Package'}
        <select value={selected ?? ''} onChange={(event) => onChange(creationPackages.find((name) => name === event.target.value))}>
          <option value="">No Package Selected</option>
          {creationPackages.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>,
      budget: (label) => {
        if (budget) return <>
          {label && <h3>{label}</h3>}
          {/* Character Creation Packages → Flexible Basic Package and Well-Rounded Basic Package. */}
          <BudgetPools budget={budget} />
          {budget.overBudget > 0 && <p className="sheet-note budget-warning">
            {budget.overBudget} BP over budget
          </p>}
        </>
        return selected ? <p className="sheet-note">The rulebook leaves this package’s budgets open. Use your GM’s values.</p> : null
      },
    }} />
  </section>
}
