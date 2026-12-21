import type { Character } from '@mutts/core/domain/character'
import type { SelectionMode } from '@mutts/core/library/removal-selection'
import type { EnvironmentalZone } from '../library/environment'
import { removalTarget, type Picks, type Removal } from '../library/removal-declaration'
import './removal.css'

export function RemovalChoices({
  rule,
  mode,
  actors,
  zones,
  picks,
  onPick,
}: {
  rule: Removal
  mode: SelectionMode
  actors: Character[]
  zones: EnvironmentalZone[]
  picks: Picks
  onPick: (value: Picks) => void
}) {
  return rule.targets.map((target) => {
    const row = removalTarget(target, rule, actors, zones)
    if (!row) return <small key={target}>Target unavailable. Review your targets.</small>
    const count = picks.filter((p) => p.target === target).length
    return (
      <section className="removal-choices" key={target}>
        <div>
          <strong>
            {rule.targets.length > 1 ? row.name + ' · ' : ''}
            {rule.kind ? rule.kind + 's' : 'Conditions'} to Reduce
          </strong>
          <small>
            {mode === 'all'
              ? 'Automatic · All ' + row.groups.length
              : mode === 'many'
                ? count + ' Selected'
                : 'Up to 1'}
          </small>
        </div>
        {!row.groups.length && <small>No matching conditions.</small>}
        {row.groups.map(({ key: group, name, magnitude, entries }) => {
          const selected = picks.some((p) => p.target === target && p.group === group)
          const label = rule.kind ? name : entries[0].kind + ' · ' + name
          return (
            <div key={group}>
              <input
                type="checkbox"
                aria-label={row.name + ' · ' + label}
                checked={mode === 'all' || selected}
                disabled={mode === 'all'}
                onChange={() => {
                  const next = picks.filter(
                    (p) => p.target !== target || (mode !== 'one' && p.group !== group),
                  )
                  onPick(selected ? next : [...next, { target, group }])
                }}
              />
              <b>{label}</b>
              <small>Magnitude</small>
              <strong>{magnitude}</strong>
            </div>
          )
        })}
      </section>
    )
  })
}
