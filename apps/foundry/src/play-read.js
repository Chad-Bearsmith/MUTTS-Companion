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
