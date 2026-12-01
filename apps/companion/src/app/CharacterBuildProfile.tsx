import { characterBudget, earnedFlawBP, isDefendSkill, spentSkillBP } from '@mutts/core/library/build-profile'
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
  const flexible = selected === 'Flexible Basic Package'
  const wellRounded = selected === 'Well-Rounded Basic Package'
  const expertise = sheet.skills.filter(({ function: kind }) => kind === 'Expertise')
  const defend = sheet.skills.filter(isDefendSkill)
  const other = sheet.skills.filter((skill) => skill.function !== 'Expertise' && !isDefendSkill(skill))
  const budget = characterBudget(sheet)

  const pools = budget ? [
    { name: 'Universal', left: budget.universalRemaining, cap: budget.caps.universal },
    ...(wellRounded ? [{ name: 'Expertise', left: budget.pools.remaining.expertise, cap: budget.caps.expertise },
      { name: 'Defend', left: budget.pools.remaining.defend, cap: budget.caps.defend ?? 0 }] : []),
    { name: 'General', left: budget.pools.remaining.general, cap: budget.caps.general },
    { name: 'Earned Flaw', left: budget.pools.remaining.flaws, cap: budget.pools.spent.flaws + budget.pools.remaining.flaws },
  ] : []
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
          <div className="budget-pools" aria-label="BP Budget">{pools.map(pool => <div key={pool.name}><small>{pool.name}</small>
            <strong>{pool.left} <small>left</small></strong><progress max={pool.cap || 1} value={pool.cap - pool.left} />
            <small>{pool.cap - pool.left} / {pool.cap} BP</small></div>)}</div>
          <details><summary>Budget details</summary><ul className="reference-rules" aria-label={label ?? 'Character Creation Budget'}>
            <li>Universal Skills · {budget.universal} / {budget.caps.universal} BP · 20–80 BP each</li>
            {wellRounded && <li>Expertise Skills · {spentSkillBP(expertise)} / {budget.caps.expertise} BP · 10–100 BP each</li>}
            {wellRounded && <li>Defend Skills · {spentSkillBP(defend)} / {budget.caps.defend} BP · 10–100 BP each</li>}
            {flexible
              ? <li>Skills · {spentSkillBP(sheet.skills)} / {budget.caps.general} BP before Flaw BP · 10–100 BP each</li>
              : <>
                <li>Other Skills · {spentSkillBP(other)} / {budget.caps.general} BP general budget before Flaw BP · 10–100 BP each</li>
                <li>Total non-Universal Skills · {spentSkillBP(sheet.skills)} BP invested</li>
              </>}
            <li>Extra BP from Flaws · {earnedFlawBP(sheet.flaws, budget.caps.flaws)} / {budget.caps.flaws} BP earned · For non-Universal Skills</li>
            <li>Starting Wealth · 100¤ · Available after Character Creation</li>
          </ul></details>
          <p className="sheet-note">BP remaining · Universal {budget.universalRemaining}{wellRounded && ` · Expertise ${budget.pools.remaining.expertise} · Defend ${budget.pools.remaining.defend}`} · General {budget.pools.remaining.general} · Flaws {budget.pools.remaining.flaws}</p>
          {budget.overBudget > 0 && <p className="sheet-note">
            {budget.overBudget} BP over budget
          </p>}
        </>
        return selected ? <p className="sheet-note">The rulebook leaves this package’s budgets open. Use your GM’s values.</p> : null
      },
    }} />
  </section>
}
