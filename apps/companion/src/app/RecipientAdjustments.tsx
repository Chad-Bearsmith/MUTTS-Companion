import { PlayNumber } from './PlayNumber'
type Drafts = Record<string, string>
const signed = (n: number) => (n < 0 ? '−' + Math.abs(n) : '+' + n)
export function valueFor(drafts: Drafts, field: string, id: string) {
  return Math.max(0, Number(drafts[field] || 0) + Number(drafts[field + ':' + id] || 0))
}
export function adjustedDos(initial: string, drafts: Drafts, key: string, final=true,linked={opposing:0,support:0}) {
  if (!initial.trim()) return ''
  const base = Number(initial)
  const n =
    (drafts.weak && base > 0 ? Math.ceil(base / 2) : base) +
    valueFor(drafts, 'support', key) + linked.support - linked.opposing -
    valueFor(drafts, 'opposing', key)
  if (!final) return String(n)
  const result = drafts.critical === 'success' ? Math.max(0, n) : drafts.critical === 'failure' ? Math.min(0, n) : n
  return String(drafts.minimal ? Math.min(1, result) : result)
}
export function RecipientAdjustments({
  ids,
  candidates,
  drafts,
  setDrafts,
  only,
}: {
  only?: string
  ids: string[]
  candidates: { key: string; name: string }[]
  drafts: Drafts
  setDrafts: (next: Drafts) => void
}) {
  function adjustments(id: string) {
    return (
      <div className="roll-fields step-pair">
        {['opposing', 'support'].map((field) => {
          const label = field === 'opposing' ? 'Opposing Final DoS' : 'Support FDoS'
          const offset = Number(drafts[field + ':' + id] || 0)

          const value = id ? valueFor(drafts, field, id) : Number(drafts[field] || 0)
          const write = (n: number) => {
            if (Number.isSafeInteger(n) && n >= 0)
              setDrafts({ ...drafts, [id ? field + ':' + id : field]: String(n - (id ? Number(drafts[field] || 0) : 0)) })
          }
          return (
            <div className="step-field" key={field}>
              <PlayNumber wholeInput label={label} value={value} onChange={write} onStep={(step) => write(value + step)} />
              {(only !== undefined || ids.length > 1) && !!offset && <small>{signed(offset)}</small>}
            </div>
          )
        })}
      </div>
    )
  }
  if (only !== undefined) return adjustments(only)
  return (
    <details open className="recipient-adjustments">
      <summary>Recipients · {ids.length} pending</summary>
      {ids.length > 1 && (
        <>
          <strong>All Recipients</strong>
          {adjustments('')}
        </>
      )}
      {ids.map((id) => (
        <div key={id}>
          <b>{candidates.find((c) => c.key === id)?.name ?? 'At the Table'}</b>
          {adjustments(id)}
        </div>
      ))}
    </details>
  )
}

export function ReactionBreakdown({opposing,support}:{opposing:number;support:number}){
  if(!opposing&&!support)return null
  return <div className="roll-pair linked-values">
    <b>Linked Reactions</b>
    <span>{!!opposing&&<span>Opposition −{opposing}</span>}{!!support&&<span>Support +{support}</span>}</span>
  </div>
}
