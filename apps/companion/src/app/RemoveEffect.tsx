import { useContext, useState } from 'react'
import { SharedCombat } from '../shared/context'
import { editEntity, type PaidSkillUse, type PlayState } from '@mutts/core/domain/play'
import { RemovalChoices } from './RemovalChoices'
import { removalTarget, releaseRemoval, type Picks } from '../library/removal-declaration'
import { conditionGroups } from '../library/condition-groups'
import type { Recipient } from '../library/fdos'
import { reduceSources, removalReceipt } from '../library/removal'
import type { EnvironmentalZone } from '../library/environment'
import { replaceUse } from '../library/skill-use'
import type { ChangePlay, CombatPlayChange } from '../storage/characters'
import { RecipientAdjustments, adjustedDos } from './RecipientAdjustments'

export function RemoveEffect({
  drafts,
  setDrafts,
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
  drafts:Record<string,string>
  setDrafts:(next:Record<string,string>)=>void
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
  const [expanded,expand]=useState<string>()
  const ids=[...new Set(rule.pending?.map(p=>p.target)??rule.targets)]
  const active=expanded===''?'':expanded&&ids.includes(expanded)?expanded:ids[0]
  const multi=ids.length>1||!!rule.history.length
  const [targets, setTargets] = useState<string[]>(use.range === 'self' ? [self] : [])
  const [picks, setPicks] = useState<Picks>([])

  const actors = people.map((p) => p.sheet)
  const delay = rule.delay
  const [choosing, setChoosing] = useState(false)
  const options = [
    ...people.filter((r) =>
      use.range === 'self' ? r.key === self : use.range !== 'others' || r.key !== self,
    ),
    ...zones
      .filter((z) => z.active && z.interactible && use.range !== 'self')
      .map((z) => ({ name: z.name, key: z.id })),
  ].filter((r) => !rule.targets.length || rule.targets.includes(r.key))
  if (delay) {
    const release = () =>
      void commit(async () => {
        const selected = delay.deferred ? targets : rule.targets
        const next = releaseRemoval(use, self, selected, picks, actors, zones)
        if (shared)
          await shared.send({
            type: 'release-removal',
            id: actor,
            skill: use.id, useId:use.useId,
            owner,
            targets: selected,
            picks,
          })
        else await onChange((p) => editEntity(p, owner, (s) => replaceUse(s, next)), revision)
        onDone(!!next.result)
      })
    return (
      <>
        <h4>{rule.label} · Delayed</h4>
        <small>{delay.when}</small>
        {delay.deferred && !choosing ? <small>Choose targets and conditions on resolution.</small> : delay.deferred ? (
          <>
            {delay.limit === 1 ? (
              <label>
                Target
                <select
                  aria-label="Target"
                  value={targets[0] ?? ''}
                  disabled={use.range === 'self'}
                  onChange={(e) => {
                    setPicks([])
                    setTargets(e.target.value ? [e.target.value] : [])
                  }}
                >
                  <option value="">Choose Target</option>
                  {options.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              options.map((o) => (
                <div className="combat-target-row" key={o.key}>
                  <input
                    type="checkbox"
                    aria-label={o.name}
                    checked={targets.includes(o.key)}
                    disabled={!targets.includes(o.key) && targets.length >= delay.limit}
                    onChange={(e) => {
                      setTargets(e.target.checked ? [...targets, o.key] : targets.filter((t) => t !== o.key))
                      setPicks(picks.filter((p) => p.target !== o.key))
                    }}
                  />
                  <span>{o.name}</span>
                </div>
              ))
            )}
            <RemovalChoices
              rule={{ ...rule, targets }}
              mode={delay.mode}
              actors={actors}
              zones={zones}
              picks={picks}
              onPick={setPicks}
            />
            <small>Late selections leave the original roll unchanged.</small>
          </>
        ) : (
          rule.targets.map((t) => (
            <small key={t}>
              {options.find((o) => o.key === t)?.name} ·{' '}
              {rule.pending
                ?.filter((p) => p.target === t)
                .map((p) => p.name)
                .join(', ') || 'No selections'}
            </small>
          ))
        )}
        <div className="condition-actions">
          <button className="primary-button" disabled={busy} onClick={delay.deferred && !choosing ? () => setChoosing(true) : release}>
            {delay.deferred && choosing ? 'Confirm Selections' : 'Resolve Delay'}
          </button>
          <button className="secondary-button" onClick={onLater}>
            Resolve Later
          </button>
        </div>
      </>
    )
  }
  const available = new Map<string, ReturnType<typeof removalTarget>>()
  function proposal(key: string, source: string, dos: string, locked = false) {
    const target = options.find((r) => r.key === key)
    if (target && !available.has(key)) available.set(key, removalTarget(key, rule, actors, zones))
    const current = available.get(key)
    const zone = current?.zone,
      person = people.find((r) => r.key === target?.key)
    const { groups = [], effects = [], protectedIds = new Set<string>() } = current ?? {}
    const group = groups.find((g) => g.key === source) ?? (locked ? undefined : groups[0])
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
            ' · Final DoS ' +
            fdos +
            ' · ' +
            (fdos < 0 ? 'Failed · ' : '') +
            group!.magnitude +
            ' → ' +
            after
        const next = removalReceipt(use, target?.key ?? '', table, line, group?.key)
        if (shared) {
          await shared.send({
            type: 'resolve-removal',
            id: actor,
            owner,
            skill: use.id, useId:use.useId,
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
              const paid = s.skillUses?.find((u) => u.id === use.id && u.useId===use.useId)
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
    return { groups, group, valid, fdos, after, confirm }
  }
  const target = options.find((r) => r.key === key) ?? options[0]
  const { groups, group, valid, fdos, after, confirm } = proposal(target?.key ?? '', source, dos)
  if (rule.pending)
    return (
      <>
        <div className="removal-bar">
          <strong>{rule.label}</strong>

        </div>
        {!!rule.history.length&&<details><summary>Resolved Selections · {rule.history.length}</summary>{rule.history.map((line, i) => (
          <small key={i} className="removal-receipt">
            ✓ {line}
          </small>
        ))}</details>}
        {!use.roll&&<label>FDoS<input type="number" step="1" value={drafts.base??''} aria-label="Final DoS"
          onChange={e=>setDrafts({...drafts,base:e.target.value})}/></label>}
        <div className="fdos-resolve multi-resolve">
        {multi&&<><div className="recipient-tally"><b>All Recipients</b><small>{ids.length} Pending</small></div>
          <RecipientAdjustments ids={ids} candidates={options} drafts={drafts} setDrafts={setDrafts} only=""/></>}
        {ids.map((t) => {
          const rows = rule.pending!.filter((s) => s.target === t)
          const label = options.find((o) => o.key === t)?.name ?? 'Unavailable Target'
          const open=!multi||active===t
          return (
            <section key={t} className={multi?'recipient-section'+(open?' active':''):undefined}>
              {multi&&<button type="button" className="recipient-head" aria-expanded={open} disabled={busy} onClick={()=>expand(open?'':t)}>
                <strong>{label}</strong><span>{adjustedDos(drafts.base??'',drafts,t)} FDoS</span>
              </button>}
              {open&&<div className={multi?'recipient-form':undefined}>
              <RecipientAdjustments ids={ids} candidates={options} drafts={drafts} setDrafts={setDrafts} only={multi?t:undefined}/>
              {rows.map((r) => {
                const id = JSON.stringify([t, r.group])
                const value = adjustedDos(drafts.base??'',drafts,t)
                const result = proposal(t, r.group, value, true)
                const fail = result.valid && result.fdos < 0
                return (
                  <div key={id} className="removal-row">
                    <div>
                      <b>{r.name}</b>
                      <strong>
                        {result.group
                          ? 'Magnitude ' +
                            result.group.magnitude +
                            (result.valid && !fail ? ' → ' + result.after : '')
                          : 'No Longer Available'}
                      </strong>
                    </div>
                    <div>
                      <span>Final DoS {value || '—'}</span>
                      <button
                        className="primary-button"
                        disabled={!result.valid || busy}
                        onClick={() => result.confirm()}
                      >
                        {fail ? 'Confirm Failure' : 'Apply Reduction'}
                      </button>
                    </div>
                  </div>
                )
              })}
              </div>}
            </section>
          )
        })}
        </div>
        <div className="condition-actions">
          <button className="secondary-button" onClick={onLater}>
            Resolve Later
          </button>
          <button className="secondary-button" disabled={busy} onClick={() => confirm(true)}>
            Handled at Table
          </button>
        </div>
      </>
    )
  return (
    <>
      <h4>{rule.label}</h4>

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
