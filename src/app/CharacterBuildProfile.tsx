import type { NativeFieldSetting } from '../domain/native-sheet-fields'
import type { CharacterSheet } from '../domain/sheet'
import { creationPackages } from '../domain/sheet-type'
import type { CreationPackage } from '../domain/sheet-type'
import { universalTotal } from '../library/skill-totals'
import { NativeFields } from './NativeFields'

export function CharacterBuildProfile({ sheet, settings, onChange }: {
  sheet: CharacterSheet
  settings?: NativeFieldSetting[]
  onChange: (name?: CreationPackage) => void
}) {
  const selected = sheet.creationPackage
  const flexible = selected === 'Flexible Basic Package'
  const wellRounded = selected === 'Well-Rounded Basic Package'
  const universal = (universalTotal(sheet.health) ?? 0) + (universalTotal(sheet.stamina) ?? 0)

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
        if (flexible || wellRounded) return <>
          {label && <h3>{label}</h3>}
          {/* Character Creation Packages → Flexible Basic Package and Well-Rounded Basic Package. */}
          <ul className="reference-rules" aria-label={label ?? 'Character Creation Budget'}>
            <li>Universal Skills · {universal} / 100 BP · 20–80 BP each</li>
            {wellRounded && <li>Expertise Skills · 200 BP · 10–100 BP each</li>}
            {wellRounded && <li>Defend Skills · 100 BP · 10–100 BP each</li>}
            <li>Skills · {flexible ? 600 : 300} BP · 10–100 BP each</li>
            <li>Extra BP from Flaws · Up to 200 BP for non-Universal Skills</li>
            <li>Starting Wealth · 100¤ · Available after Character Creation</li>
          </ul>
        </>
        return selected ? <p className="sheet-note">The rulebook leaves this package’s budgets open. Use your GM’s values.</p> : null
      },
    }} />
  </section>
}
