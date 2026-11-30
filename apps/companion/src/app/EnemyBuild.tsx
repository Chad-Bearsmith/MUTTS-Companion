import { enemyBudget, earnedFlawBP, spentSkillBP } from '@mutts/core/library/build-profile'
import { NativeFields } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { enemyThreats, enemyTiers } from '@mutts/core/domain/sheet-type'
import type { EnemyProfile } from '@mutts/core/domain/sheet-type'

export function EnemyBuild({ sheet, settings, onChange }: { sheet: CharacterSheet; settings?: NativeFieldSetting[]; onChange: (profile: EnemyProfile) => void }) {
  const profile = sheet.enemyProfile ?? { tier: 'Basic', threat: 'Foe' }
  const summary = enemyBudget(sheet)
  const budget = summary?.caps
  const expertise = sheet.skills.filter(({ function: kind }) => kind === 'Expertise')
  const skills = sheet.skills.filter(({ function: kind }) => kind !== 'Expertise')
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
        budget: (label) => budget && summary ? <>
          {label && <h3>{label}</h3>}
          <ul className="reference-rules" aria-label={label ?? 'Basic Enemy Build Points'}>
            <li>Universal Skills · {summary.universal} / {budget.universal} BP · {budget.min}–{budget.max} BP each</li>
            <li>Expertise Skills · {spentSkillBP(expertise)} / {budget.expertise} BP · 10–{budget.skillMax} BP each</li>
            <li>Other Skills · {spentSkillBP(skills)} / {budget.general} BP before Flaw BP · 10–{budget.skillMax} BP each</li>
            <li>Extra BP from Flaws · {earnedFlawBP(sheet.flaws, budget.flaws)} / {budget.flaws} BP earned</li>
          </ul>
          <p className="sheet-note">BP remaining · Universal {summary.universalRemaining} · Expertise {summary.pools.remaining.expertise} · General {summary.pools.remaining.general} · Flaws {summary.pools.remaining.flaws}</p>
          {summary.overBudget > 0 && <p className="sheet-note">
            {summary.overBudget} BP over budget
          </p>}
        </> : <p className="sheet-note">The rulebook leaves this tier’s Build Points open. Enter your GM’s values in the sheet.</p>,
      }} defaults={(draw) => <><div className="sheet-grid">{draw('tier')}{draw('threat')}</div>{draw('budget')}</>} />
    </section>
  )
}
