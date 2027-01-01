// Only share derived values inside one synchronous preview or render. Never
// carry a read across an await, a user decision, or into a later submission.
let reading
export function withPlayRead(render) {
  if (reading) return render()
  reading = new WeakMap()
  try { return render() }
  finally { reading = undefined }
}

export function readOnce(doc, build) {
  if (!reading) return build()
  if (!reading.has(doc)) reading.set(doc, build())
  return reading.get(doc)
}

// Read-only membership checks need just two fields. Foundry replaces the
// portable string on edit, import and remote update. Never cache mutable state.
const headers=new WeakMap()
export function itemHeader(item){
  const source=item.system.portable
  const prior=headers.get(item)
  if(prior && prior.source===source)return prior
  const {entry}=JSON.parse(source)
  const header=Object.freeze({source,id:entry?.id,fn:entry?.function})
  headers.set(item,header)
  return header
}
