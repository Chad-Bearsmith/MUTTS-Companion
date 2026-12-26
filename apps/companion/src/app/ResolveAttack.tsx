import { RecipientAdjustments, adjustedDos } from './RecipientAdjustments'
import { useState } from 'react'
import type { PaidSkillUse } from '@mutts/core/domain/play'
import { previewUse, outputName } from '../library/fdos'
import type { Recipient, ResolutionInput } from '../library/fdos'
const signed = (n: number) => (n < 0 ? '−' + Math.abs(n) : '+' + n)
export function ResolveAttack({
  paid,
  drafts,
  setDrafts,
  candidates,
  self,
  onApply,
  onLater,
  busy,
}: {
  drafts: Record<string, string>
  setDrafts: (drafts: Record<string, string>) => void
  paid: PaidSkillUse
  candidates: Recipient[]
  self: string
  busy: boolean
  onLater: () => void
  onApply: (input: ResolutionInput) => void
}) {
  const use = paid.combat!
  const [selected, select] = useState('')
  const [fields, bind] = useState<Record<string, Record<string, string>>>({})
  const key = use.remaining.includes(selected) ? selected : use.remaining[0]
  const initial = drafts.base ?? (use.lastFdos === undefined ? '' : String(use.lastFdos))
  const raw = adjustedDos(initial, drafts, key)
  const count = use.remaining.length + use.history.length
  const target = candidates.find((c) => c.key === key)
  const bindings = fields[key] ?? {}
  const entered = /^[+-]?\d+$/.test(raw) && Number.isSafeInteger(Number(raw))
  const input: ResolutionInput = { mode: 'apply', target: key, fdos: Number(raw), bindings }
  const preview = target && entered ? previewUse(paid, target, self, input) : undefined
  const results = preview?.results ?? []
  // Confirm rows independently, then apply together against one pre-effect snapshot.
  const [confirmed,confirm]=useState<Record<string,string>>({})
  const signature=JSON.stringify([key,raw,bindings,results])
  const safe =
    results.length > 0 &&
    results.every((r) => !r.needed && Number.isSafeInteger(r.row.fdos) && Number.isSafeInteger(r.row.value))
  const state = preview?.state,
    cap = preview?.cap
  function setBinding(id: string, value: string) {
    bind({ ...fields, [key]: { ...bindings, [id]: value } })
  }
  const title = target?.name ?? (key === 'table' ? 'At the Table' : 'Left Encounter')
  return (
    <div className="sheet-fields fdos-resolve">
      {count > 1 && (
        <div className="fdos-progress">
          {use.history.length ? (
            <details>
              <summary>
                {use.history.length} of {count} Recipients Resolved
              </summary>
              <ul>
                {use.history.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </details>
          ) : (
            <small>0 of {count} Recipients Resolved</small>
          )}
        </div>
      )}
      {use.remaining.length > 1 ? (
        <label>
          Recipient
          <select aria-label="Recipient" value={key} onChange={(e) => select(e.target.value)}>
            {use.remaining.map((k) => (
              <option value={k} key={k}>
                {candidates.find((c) => c.key === k)?.name ?? (k === 'table' ? 'At the Table' : 'Left Encounter')}
              </option>
            ))}
          </select>
        </label>
      ) : !target && (
        <div className="fdos-recipient">
          <small>Recipient</small> <strong>{title}</strong>
        </div>
      )}
      {target && (
        <>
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
          <RecipientAdjustments ids={use.remaining} candidates={candidates} drafts={drafts} setDrafts={setDrafts}/>
          {results.length > 0 && (
            <div className="fdos-outcomes" aria-live="polite">
              {results.map(({ row, field, choices }) => {
                const { effect, modifiers, value, fdos, magnitudeLines, failed } = row
                const damage = effect.kind === 'Damage'
                const recover = effect.kind === 'Recover'
                return (
                  <details className="fdos-outcome" open={confirmed[effect.id]!==signature} key={key+effect.id}>
                    <summary className="fdos-title">
                      <strong>
                        {outputName(effect)} {!recover && effect.kind}
                      </strong>
                      <b>{confirmed[effect.id]===signature?'✓ Confirmed':failed ? 'Failed' : recover ? value + ' Damage restored' : damage ? value + ' Damage' : 'Magnitude ' + value}</b>
                    </summary>
                    <small>
                      {raw} FDoS{modifiers.map((m) => ' ' + signed(m.value) + ' ' + m.label).join('')} → {fdos}{' '}
                      FDoS
                    </small>
                    {!failed &&
                      (recover ? <small>{effect.locked ? 'Damage is locked' : 'Damage Value '+state!.damage+' → '+(state!.damage-value)}</small> : !damage ? (
                        <small>
                          Round up({fdos} ÷ 5)
                          {magnitudeLines.map((m) => ' ' + signed(m.value) + ' ' + m.label).join('')} = {value}
                        </small>
                      ) : (
                        <small>
                          Damage Value {state!.damage} →{' '}
                          {Math.min(cap ?? Number.MAX_SAFE_INTEGER, state!.damage + value)}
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
                    <button type="button" className="secondary-button" disabled={busy||!safe}
                      onClick={()=>{
                        const next={...confirmed,[effect.id]:signature}
                        if(results.every(r=>next[r.row.effect.id]===signature))onApply(input)
                        else confirm(next)
                      }}>{failed?'Resolve Failure':'Confirm'}</button>
                  </details>
                )
              })}
            </div>
          )}
        </>
      )}
      <div className="condition-actions">
        <button
          type="button"
          className="primary-button"
          disabled={busy || (!!target && !safe)}
          onClick={() => onApply({ ...input, mode: target ? 'apply' : 'table' })}
        >
          {target ? 'Apply to Target' : 'Handled at Table'}
        </button>
        <button type="button" className="secondary-button" disabled={busy} onClick={onLater}>
          Resolve Later
        </button>
        {target && (
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => onApply({ ...input, mode: 'miss' })}
          >
            No Effect
          </button>
        )}
      </div>
    </div>
  )
}
