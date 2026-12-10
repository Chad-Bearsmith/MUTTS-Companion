import { useContext } from 'react'
import { SharedCombat } from '../shared/context'
import { useState } from 'react'
import { editEntity, emptyPlay, entityPlay, type PaidSkillUse, type PlayState } from '@mutts/core/domain/play'
import { permanentSources } from '@mutts/core/library/automatic-play'
import { coreReference, resolveCorePlay } from '../library/core'
import { conditionGroups } from '../library/condition-groups'
import type { Recipient } from '../library/fdos'
import { reduceSources, removableGroups, removalReceipt } from '../library/removal'
import type { EnvironmentalZone } from '../library/environment'
import { replaceUse } from '../library/skill-use'
import type { ChangePlay, CombatPlayChange } from '../storage/characters'
export function RemoveEffect({
  use,
  people,
  zones,
  owner,
  actor,
  self,
  revision,
  onChange,
  commit,
  onDone,
  onLater,
  busy,
}: {
  use: PaidSkillUse
  people: Recipient[]
  zones: EnvironmentalZone[]
  owner?: string
  actor: string
  self: string
  revision: number
  onChange: ChangePlay
  commit: (fn: () => Promise<void>) => Promise<void>
  onDone: (finished: boolean) => void
  onLater: () => void
  busy: boolean
}) {
  const shared = useContext(SharedCombat)
  const rule = use.removal!
  const [key, choose] = useState(''),
    [source, select] = useState(''),
    [dos, setDos] = useState('')
  const options = [
    ...people.filter((r) =>
      use.range === 'self' ? r.key === self : use.range !== 'others' || r.key !== self,
    ),
    ...zones
      .filter((z) => z.active && z.interactible && use.range !== 'self')
      .map((z) => ({ name: z.name, key: z.id })),
  ].filter((r) => !rule.targets.length || rule.targets.includes(r.key))
  const target = options.find((r) => r.key === key) ?? options[0]
  const zone = zones.find((z) => z.id === target?.key),
    person = people.find((r) => r.key === target?.key)
  const effects =
    zone?.effects ??
    (person
      ? entityPlay(resolveCorePlay(person.sheet.play ?? emptyPlay(), person.sheet.sheet!), person.owner?.id)
          .effects
      : [])
  const protectedIds = person
    ? permanentSources(person.sheet.sheet!, coreReference, person.owner)
    : new Set<string>()
  const groups = removableGroups(effects, rule, protectedIds)
  const group = groups.find((g) => g.key === source) ?? groups[0]
  const fdos = Number(dos),
    valid = !!group && dos.trim() !== '' && Number.isSafeInteger(fdos)
  const amount = Math.ceil(Math.max(0, fdos) / 5)
  const after =
    group && valid
      ? (conditionGroups(reduceSources(effects, group.key, amount, protectedIds)).find(
          (g) => g.key === group.key,
        )?.magnitude ?? 0)
      : 0
  function confirm(table = false) {
    void commit(async () => {
      if (!table && (!target || !valid || !group)) return
      const line = table
        ? 'Handled at Table'
        : target!.name +
          ' · ' +
          group!.name +
          ' · ' +
          (fdos < 0 ? 'Failed · ' : '') +
          group!.magnitude +
          ' → ' +
          after
      const next = removalReceipt(use, target?.key ?? '', table, line)
      if (shared) {
        await shared.send({
          type: 'resolve-removal',
          id: actor,
          owner,
          skill: use.id,
          target: target?.key ?? '',
          group: group?.key ?? '',
          fdos: valid ? fdos : 0,
          table,
        })
        setDos('')
        choose('')
        select('')
        onDone(!!next.result)
        return
      }
      const apply = (p: PlayState) =>
        editEntity(p, person?.owner?.id, (s) => ({
          ...s,
          effects: reduceSources(s.effects, group!.key, amount, protectedIds),
        }))
      let external: CombatPlayChange | undefined
      if (!table && zone)
        external = {
          id: zone.id,
          revision: zone.revision,
          zoneReduction: { source: group!.entries[0].id, amount },
        }
      if (!table && person && person.sheet.id !== actor)
        external = {
          id: person.sheet.id,
          owner: person.owner?.id,
          revision: person.sheet.revision,
          change: apply,
        }
      await onChange(
        (p) =>
          editEntity(!table && person && !external ? apply(p) : p, owner, (s) => {
            const paid = s.skillUses?.find((u) => u.id === use.id)
            if (JSON.stringify(paid?.removal) !== JSON.stringify(rule))
              throw new Error('This Remove use has already changed.')
            return replaceUse(s, next)
          }),
        revision,
        external,
      )
      setDos('')
      choose('')
      select('')
      onDone(!!next.result)
    })
  }
  return (
    <>
      <h4>{rule.label}</h4>
      <small>Cost Paid</small>
      <div className="remove-fields">
        <label>
          Recipient
          <select
            value={target?.key ?? ''}
            onChange={(e) => {
              choose(e.target.value)
              select('')
            }}
          >
            {options.map((r) => (
              <option key={r.key} value={r.key}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {rule.kind ?? 'Condition'} to Reduce
          <select value={group?.key ?? ''} onChange={(e) => select(e.target.value)}>
            {!groups.length && <option>No Matching Sources</option>}
            {groups.map((g) => (
              <option key={g.key} value={g.key}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Final DoS
          <input value={dos} type="number" step="1" onChange={(e) => setDos(e.target.value)} />
        </label>
      </div>
      {valid && group && (
        <strong aria-live="polite">
          {fdos < 0 ? 'Failed · ' : ''}
          {group.name} · Magnitude {group.magnitude} → {after}
        </strong>
      )}
      <div className="condition-actions">
        <button className="primary-button" disabled={!valid || busy} onClick={() => confirm()}>
          {fdos < 0 ? 'Confirm Failure' : 'Apply Reduction'}
        </button>
        <button className="secondary-button" onClick={onLater}>
          Resolve Later
        </button>
        <button className="secondary-button" disabled={busy} onClick={() => confirm(true)}>
          Handled at Table
        </button>
      </div>
    </>
  )
}
