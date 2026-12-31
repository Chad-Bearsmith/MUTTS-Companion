import {InterposeOption} from './InterposeOption'
import {delayedInterpose,declareDelayedInterpose} from '../shared/targets'
import type {Positioned} from '../shared/movement'
import {listCombat} from '../storage/combat'
import {needsCompulsion} from '@mutts/core/library/compulsion'
import {useRole} from './useRole'
import {TargetPicker,RoleChoice} from './TargetPicker'
import { useContext, useState } from 'react'
import { SharedCombat } from '../shared/context'
import { editEntity, type PaidSkillUse, type PlayState } from '@mutts/core/domain/play'
import { RemovalChoices } from './RemovalChoices'
import { failDeferred, type Recipient } from '../library/fdos'
import { removalTarget, releaseRemoval, type Picks } from '../library/removal-declaration'
import { conditionGroups } from '../library/condition-groups'
import { reduceSources, removalFinal, removalReceipt } from '../library/removal'
import type { EnvironmentalZone } from '../library/environment'
import { replaceUse } from '../library/skill-use'
import type { ChangePlay, CombatPlayChange } from '../storage/characters'
import {reactionTotals,type ReactionLink} from '@mutts/core/library/reactions'
import { ReactionBreakdown, RecipientAdjustments, adjustedDos } from './RecipientAdjustments'

export function RemoveEffect({
  manual, drafts, participants, guard,
  setDrafts,round,links,
  use,
  rules,
  people,
  zones,
  owner,
  actor,
  self,
  revision,
  onChange,
  commit,
  onDone,
  busy,
}: {
  drafts:Record<string,string>
  participants:Positioned[]
  guard:string
  manual:boolean
  setDrafts:(next:Record<string,string>)=>void
  round?:number;links:ReactionLink[]
  use: PaidSkillUse
  rules:ReturnType<typeof import('../shared/targets').eligibility>
  people: Recipient[]
  zones: EnvironmentalZone[]
  owner?: string
  actor: string
  self: string
  revision: number
  onChange: ChangePlay
  commit: (fn: () => Promise<void>) => Promise<void>
  onDone: (finished: boolean) => void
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
  const [selection, setTargets] = useState<string[]>(use.range === 'self' ? [self] : [])
  const [interpose,replaceTarget]=useState(false)
  const [picks, setPicks] = useState<Picks>([])

  const actors = people.map((p) => p.sheet)
  const delay = rule.delay
  const [compulsion,setCompulsion] = useState('')
  const chooseCompulsion = delay?.deferred && use.options.some(needsCompulsion)
  const targets = rules.automatic && delay?.deferred ? rules.expand([]) : selection
  const role=useRole(use.useId,rules,use.reactionTrigger,use.eventTags)
  const rows = [
    ...people.filter((r) =>
      use.range !== 'self' || r.key === self,
    ),
    ...zones
      .filter((z) => z.active && z.interactible && use.range !== 'self')
      .map((z) => ({ name: z.name, key: z.id })),
  ]
  const options = rows.filter(r=>!rule.targets.length || rule.targets.includes(r.key))
  if (delay) {
    const impossible=!!round&&delay.deferred&&!rules.hasEligible
    const reactionRole=delay.deferred?role.read(targets):undefined
    const releasing=reactionRole?{...use,reactionRole}:use
    const preview=!impossible && delayedInterpose(participants,releasing,self,targets)
    const release = () =>
      void commit(async () => {
        const selected = impossible ? [] : delay.deferred ? targets : rule.targets
        const issue=!impossible&&delay.deferred&&rules.problem(selected,!!round)
        if(issue)throw new Error(issue)
        const swap=!!preview && (rules.automatic||interpose)
        const declaration=swap&&!shared?declareDelayedInterpose(await listCombat(),releasing,self,selected):releasing
        const next = impossible ? failDeferred(use,round) : releaseRemoval({...declaration,eventRound:round,...(delay.deferred && selected.length>0 && {declared:selected})}, self, selected, picks, actors, zones, compulsion)
        if (shared)
          await shared.send({
            type: 'release-removal', reactionRole, interpose:swap, compulsion,
            id: actor,
            skill: use.id, useId:use.useId,
            owner,
            targets: selected,
            picks,
          })
        else await onChange((p) => editEntity(p, owner, (s) => replaceUse(s, next)), revision)
        onDone(!!next.result)
      })
    if(impossible)return <>
      <h4>{rule.label} · Delayed</h4>
      <small>No eligible targets.</small>
      <button className="primary-button" disabled={busy} onClick={release}>Record Failure</button>
    </>
    return (
      <>
        <h4>{rule.label} · Delayed</h4>
        {delay.when!=='Indefinitely' && <small>{delay.when}</small>}
        {chooseCompulsion&&<label>Compulsion<input value={compulsion} onChange={e=>setCompulsion(e.target.value)}/></label>}
        {delay.deferred ? (
          <>
            {use.range!=='self'&&<TargetPicker role={role} trigger={use.reactionTrigger} table={!round} caption={rule.label} rules={rules} busy={busy} rows={rows} value={targets}
              change={ids=>{replaceTarget(false);setTargets(ids);setPicks(picks.filter(p=>ids.includes(p.target)))}}/>}
            <RoleChoice role={role} ids={targets} nameOf={id=>rows.find(r=>r.key===id)?.name??'Target'} interpose={interpose} disabled={busy}/>
            {preview&&<InterposeOption automatic={rules.automatic} preview={preview} interpose={interpose} replaceTarget={replaceTarget}
              guard={guard} nameOf={id=>rows.find(r=>r.key===id)?.name??'Unavailable'}/>}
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
          <button className="primary-button" disabled={busy||chooseCompulsion&&!compulsion.trim()||!!round&&delay.deferred&&!targets.length} onClick={release}>
            Release Skill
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
    const fdos = locked && group ? removalFinal(use,effects,group.key,self===key,Number(dos)) : Number(dos),
      valid = !!group && dos.trim() !== '' && Number.isSafeInteger(fdos)
    const amount = Math.ceil(Math.max(0, fdos) / 5)
    const after =
      group && valid
        ? (conditionGroups(reduceSources(effects, group.key, amount, protectedIds)).find(
            (g) => g.key === group.key,
          )?.magnitude ?? 0)
        : 0
    function confirm() {
      void commit(async () => {
        if (!target || !valid || !group) return
        const line = target!.name +
            ' · ' +
            group!.name +
            ' · Final DoS ' +
            fdos +
            ' · ' +
            (fdos < 0 || drafts.critical==='failure' ? 'Failed · ' : '') +
            group!.magnitude +
            ' → ' +
            after
        const next = removalReceipt(use, target?.key ?? '', false, line, group?.key, fdos)
        if (shared) {
          await shared.send({
            type: 'resolve-removal',
            id: actor,
            owner,
            skill: use.id, useId:use.useId,
            target: target?.key ?? '',
            group: group?.key ?? '',
            fdos: Number(dos),
            table:false,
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
        if (zone)
          external = {
            id: zone.id,
            revision: zone.revision,
            zoneReduction: { source: group!.entries[0].id, amount },
          }
        if (person && person.sheet.id !== actor)
          external = {
            id: person.sheet.id,
            owner: person.owner?.id,
            revision: person.sheet.revision,
            change: apply,
          }
        await onChange(
          (p) =>
            editEntity(person && !external ? apply(p) : p, owner, (s) => {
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
          {manual&&<RecipientAdjustments ids={ids} candidates={options} drafts={drafts} setDrafts={setDrafts} only=""/>}</>}
        {ids.map((t) => {
          const rows = rule.pending!.filter((s) => s.target === t)
          const label = options.find((o) => o.key === t)?.name ?? 'Unavailable Target'
          const linked=reactionTotals(links,t)
          const open=!multi||active===t
          return (
            <section key={t} className={multi?'recipient-section'+(open?' active':''):undefined}>
              {multi&&<button type="button" className="recipient-head" aria-expanded={open} disabled={busy} onClick={()=>expand(open?'':t)}>
                <strong>{label}</strong><span>{rows.length} {rows.length===1?'Selection':'Selections'}</span>
              </button>}
              {open&&<div className={multi?'recipient-form':undefined}>
              <ReactionBreakdown {...linked}/>
              {manual&&<RecipientAdjustments ids={ids} candidates={options} drafts={drafts} setDrafts={setDrafts} only={multi?t:undefined}/>}
              {rows.map((r) => {
                const id = JSON.stringify([t, r.group])
                const value = adjustedDos(drafts.base??'',drafts,t,false,reactionTotals(links,t))
                const result = proposal(t, r.group, value, true)
                const fail = result.valid && (result.fdos < 0 || drafts.critical==='failure')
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
                      <span>Final DoS {result.valid ? result.fdos : '—'}</span>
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
      </div>
    </>
  )
}
