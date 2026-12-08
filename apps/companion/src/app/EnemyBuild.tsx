import { BudgetPools } from './BudgetPools'
import { enemyBudget } from '@mutts/core/library/build-profile'
import { NativeFields } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { enemyThreats, enemyTiers } from '@mutts/core/domain/sheet-type'
import type { EnemyProfile } from '@mutts/core/domain/sheet-type'

export function EnemyBuild({ sheet, settings, onChange }: { sheet: CharacterSheet; settings?: NativeFieldSetting[]; onChange: (profile: EnemyProfile) => void }) {
  const profile = sheet.enemyProfile ?? { tier: 'Basic', threat: 'Foe' }
  const summary = enemyBudget(sheet)
  return (
    <section className="panel sheet-fields" aria-labelledby="enemy-build-title">
      <h2 id="enemy-build-title">Enemy Profile</h2>
      <NativeFields section="enemy" mode="build" settings={settings} views={{
        tier: (label) => <label>{label ?? 'Enemy Tier'}<select value={profile.tier} onChange={(event) => {
          const tier = enemyTiers.find((tier) => tier === event.target.value)
          if (tier) onChange({ ...profile, tier })
        }}>{enemyTiers.map((tier) => <option key={tier}>{tier}</option>)}</select></label>,
        threat: (label) => <label>{label ?? 'Enemy Threat'}<select value={profile.threat} onChange={(event) => {
          const threat = enemyThreats.find((threat) => threat === event.target.value)
          if (threat) onChange({ ...profile, threat })
        }}>{enemyThreats.map((threat) => <option key={threat}>{threat}</option>)}</select></label>,
        budget: (label) => summary ? <>
          {label && <h3>{label}</h3>}
          <BudgetPools budget={summary} />
          {summary.overBudget > 0 && <p className="sheet-note budget-warning">
            {summary.overBudget} BP over budget
          </p>}
        </> : <p className="sheet-note">The rulebook leaves this tier’s Build Points open. Enter your GM’s values in the sheet.</p>,
      }} defaults={(draw) => <><div className="sheet-grid">{draw('tier')}{draw('threat')}</div>{draw('budget')}</>} />
    </section>
  )
}
