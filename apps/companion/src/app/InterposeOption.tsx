import type { interposePreview } from '../shared/targets'

export function InterposeOption({preview,interpose,replaceTarget,nameOf,guard,automatic=false}:{
  preview: NonNullable<ReturnType<typeof interposePreview>>
  automatic?: boolean
  interpose: boolean
  replaceTarget: (checked:boolean)=>void
  nameOf: (id:string)=>string
  guard: string
}) {
  return <div className="interpose-option">
        <div>{!automatic&&<input aria-label="Interpose" type="checkbox" checked={interpose} onChange={e=>replaceTarget(e.target.checked)}/>}
        <b>{preview.all?'Interpose for All Targets':'Interpose'}</b></div>
        {(automatic||interpose)&&<div className="reaction-hold">{preview.from.map(nameOf).join(', ')} → {guard}
          {preview.from.length>1&&<small>Apply once to {guard}.</small>}</div>}
      </div>
}
