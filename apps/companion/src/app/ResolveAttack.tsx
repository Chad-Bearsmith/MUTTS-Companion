import {linkKind,reactionTotals,type ReactionLink} from '@mutts/core/library/reactions'
import {Destinations,ZoneChange} from './CombatZones'
import type {EnvironmentalZone} from '../library/environment'
import {useRollDraft} from './roll-draft'
import { ReactionBreakdown, RecipientAdjustments, adjustedDos, valueFor } from './RecipientAdjustments'
import { useState } from 'react'

import type { PaidSkillUse } from '@mutts/core/domain/play'
import { previewUse, missingOutput, outputName, manualDelayNote } from '../library/fdos'
import type { Recipient, ResolutionInput } from '../library/fdos'
const signed = (n: number) => (n < 0 ? '−' + Math.abs(n) : '+' + n)
export function ResolveAttack({
  paid, areas,links=[],
  manual, drafts,
  setDrafts,
  candidates,
  self,
  onApply, onCancel,
  busy,
}: {
  drafts: Record<string, string>
  manual:boolean
  setDrafts: (drafts: Record<string, string>) => void
  areas: EnvironmentalZone[]
  links?:ReactionLink[]
  paid: PaidSkillUse
  candidates: Recipient[]
  self: string
  busy: boolean
  onCancel?: () => void
  onApply: (input: ResolutionInput) => void
}) {
  const use = paid.combat!
  const draftKey=self+'.'+(paid.useId??paid.id)
  const [selected, select] = useState('')
  const [fields, bind] = useRollDraft<Record<string, Record<string, string>>>(draftKey+'.fields',{})
  const key = use.remaining.includes(selected) ? selected : use.remaining[0]
  const initial = drafts.base ?? (use.lastFdos === undefined ? '' : String(use.lastFdos))
  const kind=linkKind(paid.eventTags)
  const linked=reactionTotals(links,key)
  function adjusted(id:string,final=true){
    const total=reactionTotals(links,id)
    return adjustedDos(initial,drafts,id,final,total)
  }
  const raw=adjusted(key,false)
  const count = use.remaining.length + (use.resolved?.length ?? 0)
  const target = candidates.find((c) => c.key === key)
  const bindings = fields[key] ?? {}
  const entered = /^[+-]?\d+$/.test(raw) && Number.isSafeInteger(Number(raw))
  const input: ResolutionInput = {
    mode: 'apply',
    target: key,
    fdos: entered ? Number(raw) : 0,
    linked,opposing: valueFor(drafts, 'opposing', key)+linked.opposing,
    support: valueFor(drafts, 'support', key)+linked.support,
    bindings,
  }
  const before = adjustedDos(initial,{weak:drafts.weak},key,false)
  const equation = before+(input.opposing?' − '+input.opposing:'')+(input.support?' + '+input.support:'')
  const preview = target && entered ? previewUse(paid, target, self, input) : undefined
  const [moves,setMoves]=useState<Record<string,number>>({})
  const moving=preview?.destinations.find(d=>d.to===moves[key])
  if(moving){input.destination=moving.to;input.from=moving.from}
  const results = preview?.results ?? []
  // Confirm rows independently, then apply together against one pre-effect snapshot.
  const [checks, setChecks] = useRollDraft<Record<string, Record<string, string>>>(draftKey+'.checks',{})
  const confirmed = checks[key] ?? {}
  const confirm = (next: Record<string, string>) => setChecks({ ...checks, [key]: next })
  const signature = JSON.stringify([key, raw, input.opposing, input.support, bindings, results,moving?.to,moving?.from])
  const multiple = results.filter((r) => confirmed[r.row.effect.id] !== signature).length > 1
  const safe =
    (!!preview&&(!!use.movement||!!kind)||results.length > 0) &&
    results.every((r) => !r.needed && Number.isSafeInteger(r.row.fdos) && Number.isSafeInteger(r.row.value))
  const state = preview?.state,
    cap = preview?.cap
  function setBinding(id: string, value: string) {
    bind({ ...fields, [key]: { ...bindings, [id]: value } })
  }
  const title = target?.name ?? (key === 'table' ? 'At the Table' : 'Left Encounter')
  const multi = count > 1
  const [closed, collapse] = useState('')
  const current = key !== closed || selected !== key
  const shared = { ids: use.remaining, candidates, drafts, setDrafts }
  const stamps = use.resolved ?? []
  const order = [...new Set([...(use.recipientOrder ?? []), ...use.remaining])].filter(
    (id) => use.remaining.includes(id) || stamps.some((s) => s.id === id),
  )
  const form = (
    <>
      {use.history.length > stamps.length && (
        <details>
          <summary>Earlier Resolutions</summary>
          {use.history.slice(0, use.history.length - stamps.length).map((line, i) => (
            <small key={i}>{line}</small>
          ))}
        </details>
      )}
      {paid.roll?.weak && <small>Weak · Halve positive DoS before opposition.</small>}
      {paid.roll?.minimal && <small>Minimal · Maximum 1 Final DoS after adjustments.</small>}
      {target && (
        <>
          {!paid.roll && (
            <label className="fdos-input">
              FDoS
              <input
                aria-label="FDoS"
                type="number"
                step="1"
                placeholder="0"
                value={initial}
                onChange={(e) => setDrafts({ ...drafts, base: e.target.value })}
              />
            </label>
          )}
          <ReactionBreakdown {...linked}/>
          {manual&&<RecipientAdjustments {...shared} only={multi ? key : undefined} />}
          {missingOutput(paid)&&<div className="fdos-outcome">
            <strong>{adjusted(key)} FDoS</strong>
            <p>This older roll has no saved effect details. Handle the effect manually and record the result. No additional cost will be paid.</p>
            <div className="condition-actions">
              {(['Success','Failure'] as const).map(legacyResult=><button key={legacyResult} type="button"
                className="secondary-button" disabled={busy||!entered}
                onClick={()=>onApply({...input,legacyResult})}>Record {legacyResult}</button>)}
            </div>
          </div>}
          {kind && entered && (!!results.length || use.movement) && <div className="zo-line">
            <strong>{kind === 'support' ? 'Support' : 'Opposition'}</strong>
            <b>{preview?.link} FDoS</b>
          </div>}
          {kind&&!results.length&&!use.movement&&<div className="zo-line">
            <b>{preview?.link} FDoS</b>
            <button type="button" className="primary-button" disabled={busy||!safe} onClick={()=>onApply(input)}>Record {kind==='support'?'Support':'Opposition'}</button>
          </div>}
          {use.movement&&preview&&<div className="fdos-outcome zo-content">
            <div className="zo-line"><strong>{preview.final?.failed && 'Failed · '}{preview.final?.fdos} Final DoS</strong><small>Up to {Math.ceil(preview.allowance/25)} {Math.ceil(preview.allowance/25)===1?'Zone':'Zones'}</small></div>
            {preview.allowance>0 && (preview.from ? <>
              <Destinations from={preview.from} to={moving?.to??preview.from}
                legal={n=>n===preview.from||preview.destinations.some(d=>d.to===n)}
                choose={to=>setMoves({...moves,[key]:to})}/>
              <ZoneChange from={preview.from} areas={areas} plan={moving??{end:preview.from,prevented:0}}/>
            </>:<small>Position unknown · Resolve movement at the table.</small>)}
            {!results.length&&<div className="zo-confirm">
              <button type="button" className="primary-button" disabled={busy||!safe} onClick={()=>onApply(input)}>{preview.final?.failed?'Confirm Failure':preview.allowance?'Confirm Movement':'Confirm Success'}</button>
              {onCancel&&<button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Close</button>}
            </div>}
          </div>}
          {results.length > 0 && (
            <div className="fdos-outcomes" aria-live="polite">
              {results.map(({ row, field, choices }) => {
                const { effect, modifiers, value, fdos, magnitudeLines, failed } = row
                const damage = effect.kind === 'Damage'
                const recover = effect.kind === 'Recover'
                const delay=use.delays?.find(d=>d.id===effect.id)
                return (
                  <details className="fdos-outcome" open={confirmed[effect.id] !== signature} key={key + effect.id}>
                    <summary className="fdos-title">
                      <strong>
                        {outputName(effect)} {!recover && effect.kind} {delay && '· Delayed'}
                      </strong>
                      <b>
                        {confirmed[effect.id] === signature
                          ? '✓ Confirmed'
                          : failed
                            ? 'Failed'
                            : recover
                              ? value + ' Damage restored'
                              : damage
                                ? value + ' Damage'
                                : 'Magnitude ' + value}
                      </b>
                    </summary>
                    <div className="effect-confirm-row">
                      <div className="effect-math">
                        {delay && !paid.round && !failed && value>0 && <small>{manualDelayNote(delay.turns)}.</small>}
                        <small>
                          {modifiers.length ? equation+' '+modifiers.map(m=>signed(m.value)+' '+m.label).join(' ')+' → '
                            : Number(raw)!==fdos ? equation+' → ' : equation!==raw ? equation+' = ' : ''}{fdos} FDoS
                        </small>
                        {!failed &&
                          (recover ? (
                            <small>
                              {effect.locked
                                ? 'Damage is locked'
                                : 'Damage Value ' + state!.damage + ' → ' + (state!.damage - value)}
                            </small>
                          ) : !damage ? (
                            <small>
                              Round up({fdos} ÷ 5)
                              {magnitudeLines.map((m) => ' ' + signed(m.value) + ' ' + m.label).join('')} = {value}
                            </small>
                          ) : (
                            <small>
                              Damage Value {state!.damage} → {Math.min(cap ?? Number.MAX_SAFE_INTEGER, state!.damage + value)}
                              {cap != null && state!.damage + value >= cap ? ' · Defeat Threshold ' + cap : ''}
                            </small>
                          ))}
                        {field &&
                          (choices?.length ? (
                            <label>
                              {field}
                              <select
                                aria-label={field}
                                value={bindings[effect.id] ?? ''}
                                onChange={(e) => setBinding(effect.id, e.target.value)}
                              >
                                <option value="">Choose…</option>
                                {choices.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : (
                            <label>
                              {field}
                              <input
                                value={bindings[effect.id] ?? ''}
                                onChange={(e) => setBinding(effect.id, e.target.value)}
                              />
                            </label>
                          ))}
                      </div>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy || !safe}
                        onClick={() => {
                          const next = { ...confirmed, [effect.id]: signature }
                          if (results.every((r) => next[r.row.effect.id] === signature)) onApply(input)
                          else confirm(next)
                        }}
                      >
                        {failed ? 'Resolve Failure' : 'Confirm'}
                      </button>
                    </div>
                  </details>
                )
              })}
            </div>
          )}
        </>
      )}
      {multiple && <div className="condition-actions" data-group="many">
        <button type="button" className="primary-button" disabled={busy || !safe} onClick={()=>onApply(input)}>Apply All Effects</button>
      </div>}
    </>
  )
  if (!multi)
    return (
      <div className="sheet-fields fdos-resolve">
        {!target && (
          <div className="fdos-recipient">
            <small>Recipient</small> <strong>{title}</strong>
          </div>
        )}
        {form}
      </div>
    )
  return (
    <div className="sheet-fields fdos-resolve multi-resolve">
      <div className="recipient-tally">
        <b>All Recipients</b>
        <small aria-live="polite">
          {stamps.length} of {count} Resolved
        </small>
      </div>
      {manual&&<RecipientAdjustments {...shared} only="" />}
      <div className="recipient-stack">
        {order.map((id) => {
          const stamp = stamps.find((r) => r.id === id)
          const name =
            candidates.find((c) => c.key === id)?.name ?? stamp?.name ?? (id === 'table' ? 'At the Table' : 'Left Encounter')
          if (stamp)
            return (
              <details key={id} className="recipient-section finished">
                <summary>
                  <strong>{name}</strong>
                  <span>✓ {stamp.summary}</span>
                </summary>
                <div className="recipient-history">
                  {stamp.mode === 'apply' ? (
                    <>
                      <small>
                        Opposing Final DoS <b>{stamp.opposing}</b> · Support FDoS <b>{stamp.support}</b>
                      </small>
                    </>
                  ) : (
                    <small>Resolved without applying effects.</small>
                  )}
                </div>
              </details>
            )
          const expanded = key === id && current
          const n = adjusted(id)
          return (
            <section className={'recipient-section' + (expanded ? ' active' : '')} key={id}>
              <button
                type="button"
                className="recipient-head"
                aria-expanded={expanded}
                disabled={busy}
                onClick={() => {
                  select(id)
                  collapse(expanded ? id : '')
                }}
              >
                <strong>{name}</strong>
                <span>{n} FDoS</span>
              </button>
              {expanded && (
                <div className="recipient-form" key={id}>
                  {form}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
