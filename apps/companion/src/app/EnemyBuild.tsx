import { allocateBuildBP, earnedFlawBP, spentSkillBP } from '@mutts/core/library/build-profile'
import { NativeFields } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { enemyThreats, enemyTiers } from '@mutts/core/domain/sheet-type'
import type { EnemyProfile } from '@mutts/core/domain/sheet-type'
import { universalTotal } from '@mutts/core/library/skill-totals'

const basicBudgets = {
  Foe: { universal: 100, min: 20, max: 80, expertise: 100, skills: 300, skillMax: 100, flaws: 100 },
  Elite: { universal: 125, min: 25, max: 100, expertise: 125, skills: 500, skillMax: 125, flaws: 250 },
  Boss: { universal: 150, min: 30, max: 120, expertise: 150, skills: 750, skillMax: 150, flaws: 450 },
}

export function EnemyBuild({ sheet, settings, onChange }: { sheet: CharacterSheet; settings?: NativeFieldSetting[]; onChange: (profile: EnemyProfile) => void }) {
  const profile = sheet.enemyProfile ?? { tier: 'Basic', threat: 'Foe' }
  // Enemy Rules → Basic Enemy Build Points.
  const budget = profile.tier === 'Basic' ? basicBudgets[profile.threat] : undefined
  const health = universalTotal(sheet.health)
  const stamina = universalTotal(sheet.stamina)
  const expertise = sheet.skills.filter(({ function: kind }) => kind === 'Expertise')
  const pools = budget && allocateBuildBP(sheet, { expertise: budget.expertise, general: budget.skills, flaws: budget.flaws })
  const universal = (health ?? 0) + (stamina ?? 0)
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
        budget: (label) => budget && pools ? <>
          {label && <h3>{label}</h3>}
          <ul className="reference-rules" aria-label={label ?? 'Basic Enemy Build Points'}>
            <li>Universal Skills · {universal} / {budget.universal} BP · {budget.min}–{budget.max} BP each</li>
            <li>Expertise Skills · {spentSkillBP(expertise)} / {budget.expertise} BP · 10–{budget.skillMax} BP each</li>
            <li>Other Skills · {spentSkillBP(skills)} / {budget.skills} BP before Flaw BP · 10–{budget.skillMax} BP each</li>
            <li>Extra BP from Flaws · {earnedFlawBP(sheet.flaws, budget.flaws)} / {budget.flaws} BP earned</li>
          </ul>
          <p className="sheet-note">BP remaining · Universal {Math.max(0, budget.universal - universal)} · Expertise {pools.remaining.expertise} · General {pools.remaining.general} · Flaws {pools.remaining.flaws}</p>
          {(pools.uncovered > 0 || universal > budget.universal) && <p className="sheet-note">
            {pools.uncovered + Math.max(0, universal - budget.universal)} BP over budget
          </p>}
        </> : <p className="sheet-note">The rulebook leaves this tier’s Build Points open. Enter your GM’s values in the sheet.</p>,
      }} defaults={(draw) => <><div className="sheet-grid">{draw('tier')}{draw('threat')}</div>{draw('budget')}</>} />
    </section>
  )
}
