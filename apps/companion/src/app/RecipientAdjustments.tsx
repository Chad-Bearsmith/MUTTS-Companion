type Drafts = Record<string,string>
const signed = (n: number) => (n < 0 ? '−' + Math.abs(n) : '+' + n)
function valueFor(drafts:Drafts,field:string,id:string) {
  return Math.max(0,Number(drafts[field]||0)+Number(drafts[field+':'+id]||0))
}
export function adjustedDos(initial:string,drafts:Drafts,key:string) {
  if (!initial.trim()) return ''
  return String(Number(initial)+valueFor(drafts,'support',key)-valueFor(drafts,'opposing',key))
}
export function RecipientAdjustments({ids,candidates,drafts,setDrafts}:{
  ids: string[]; candidates:{key:string;name:string}[]; drafts:Drafts; setDrafts:(next:Drafts)=>void
}){
  function adjustments(id:string){
    return <div className="roll-fields">{['opposing','support'].map(field=>{
      const label=field==='opposing'?'Opposing Final DoS':'Support FDoS'
      const offset=Number(drafts[field+':'+id]||0)
      return <label key={field}><span>{label}{!!offset && <small> {signed(offset)}</small>}</span>
        <input type="number" min={0} step={1} value={id?valueFor(drafts,field,id):drafts[field]??'0'} onChange={e=>{
          const n=Math.max(0,Number(e.target.value))
          if(Number.isSafeInteger(n))setDrafts({...drafts,[id?field+':'+id:field]:String(n-(id?Number(drafts[field]||0):0))})
        }}/></label>
    })}</div>
  }
  return <details open className="recipient-adjustments">
    <summary>Recipients · {ids.length} pending</summary>
    {ids.length>1 && <><strong>All Recipients</strong>{adjustments('')}</>}
    {ids.map(id=><div key={id}><b>{candidates.find(c=>c.key===id)?.name??'At the Table'}</b>{adjustments(id)}</div>)}
  </details>
}
