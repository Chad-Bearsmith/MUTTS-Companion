import type { interposePreview } from '../shared/targets'

export function InterposeOption({preview,interpose,replaceTarget,nameOf,guard}:{
  preview: NonNullable<ReturnType<typeof interposePreview>>
  interpose: boolean
  replaceTarget: (checked:boolean)=>void
  nameOf: (id:string)=>string
  guard: string
}) {
  return <div className="interpose-option">
        <div><input aria-label="Interpose" type="checkbox" checked={interpose} onChange={e=>replaceTarget(e.target.checked)}/>
        <b>{preview.all?'Interpose for All Targets':'Interpose'}</b></div>
        {interpose&&<div className="reaction-hold">{preview.from.map(nameOf).join(', ')} → {guard}
          {preview.from.length>1&&<small>Apply once to {guard}.</small>}</div>}
      </div>
}
