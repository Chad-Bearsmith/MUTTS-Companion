import { useState } from 'react'
import type { PaidSkillUse } from '@mutts/core/domain/play'
import { previewUse, outputName } from '../library/fdos'
import type { Recipient, ResolutionInput } from '../library/fdos'
const signed = (n: number) => (n < 0 ? '−' + Math.abs(n) : '+' + n)
export function ResolveAttack({
  paid,
  raw,
  setRaw,
  skillName,
  candidates,
  self,
  onApply,
  onLater,
  busy,
}: {
  raw: string
  setRaw: (s: string) => void
  paid: PaidSkillUse
  skillName: string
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
  const target = candidates.find((c) => c.key === key)
  const bindings = fields[key] ?? {}
  const entered = /^[+-]?\d+$/.test(raw) && Number.isSafeInteger(Number(raw))
  const input: ResolutionInput = { mode: 'apply', target: key, fdos: Number(raw), bindings }
  const preview = target && entered ? previewUse(paid, target, self, input) : undefined
  const results = preview?.results ?? []
  const safe =
    results.length > 0 &&
    results.every((r) => !r.needed && Number.isSafeInteger(r.row.fdos) && Number.isSafeInteger(r.row.value))
  const state = preview?.state,
    cap = preview?.cap
  function setBinding(id: string, value: string) {
    bind({ ...fields, [key]: { ...bindings, [id]: value } })
  }
  const title = target?.name ?? 'At the Table'
  return (
    <div className="sheet-fields fdos-resolve">
      <h4>Resolve {skillName}</h4>
      <small className="sheet-note">
        Cost Paid{use.total != null ? ' · Skill Total ' + use.total : ''}
        {use.damage ? ' · [' + use.damage + ']' : ''}
      </small>
      {use.remaining.length > 1 ? (
        <label>
          Recipient
          <select aria-label="Recipient" value={key} onChange={(e) => select(e.target.value)}>
            {use.remaining.map((k) => (
              <option value={k} key={k}>
                {candidates.find((c) => c.key === k)?.name ?? 'At the Table'}
              </option>
            ))}
          </select>
        </label>
      ) : (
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
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
            />
          </label>
          {results.length > 0 && (
            <div className="fdos-outcomes" aria-live="polite">
              {results.map(({ row, field, choices }) => {
                const { effect, modifiers, value, fdos, magnitudeLines, failed } = row
                const damage = effect.kind === 'Damage'
                return (
                  <div className="fdos-outcome" key={effect.id}>
                    <div className="fdos-title">
                      <strong>
                        {outputName(effect)} {effect.kind}
                      </strong>
                      <b>{failed ? 'Failed' : damage ? value + ' Damage' : 'Magnitude ' + value}</b>
                    </div>
                    <small>
                      {raw} FDoS{modifiers.map((m) => ' ' + signed(m.value) + ' ' + m.label).join('')} → {fdos}{' '}
                      FDoS
                    </small>
                    {!failed &&
                      (!damage ? (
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
                  </div>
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
