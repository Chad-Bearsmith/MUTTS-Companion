// SRD 44 · Compel X. A fulfillment affects every source that was active at
// that point. Keep source IDs even when two applications have the same name.
export type CompelSource = {id:string; name:string}
export type CompelInterval = {ids:string[]; name:string; recorded:string[]; priorityMet?:true; notice?:string}
export type CompelTurn = CompelInterval[]

export function startCompel(sources:CompelSource[]):CompelTurn {
  return sources.length ? [{ids:sources.map(s=>s.id), name:'', recorded:[]}] : []
}

export function syncCompel(turn:CompelTurn, sources:CompelSource[], notice:()=>string | undefined):CompelTurn {
  const previous=turn.at(-1)
  const added=sources.filter(s=>!previous?.ids.includes(s.id))
  if(!added.length)return turn
  const name=[...new Set(added.map(s=>s.name))].join(' / ')
  const token=notice()
  return [...turn,{ids:sources.map(s=>s.id),name,recorded:[],...(token && {notice:token})}]
}

export function recordCompel(turn:CompelTurn,name:string,priority:boolean):CompelTurn {
  const last=turn.at(-1)
  if(!last)throw new Error('Review the active compulsions.')
  return [...turn.slice(0,-1),{...last,...(priority&&{priorityMet:true as const}),recorded:[...last.recorded,name]}]
}

export function intervalLabel(turn:CompelTurn,index:number) {
  if(turn.length===1)return 'Fulfillments This Turn'
  const next=turn[index+1]
  if(index===0)return 'Before '+next.name+' Applied'
  return next?'After '+turn[index].name+' / Before '+next.name+' Applied':'After '+turn[index].name+' Applied'
}

export function recordedCounts(turn:CompelTurn){return turn.map(slice=>slice.recorded.length)}

// Counts include sheet confirmations. Only the remaining actions are new.
export function compelReductions(turn:CompelTurn,counts:number[]) {
  const reductions=new Map<string,number>()
  if(!Array.isArray(counts)||counts.length!==turn.length)throw new Error('Review the current compulsions.')
  for(const [i,slice] of turn.entries()){
    const delta=counts[i]-slice.recorded.length
    if(!Number.isSafeInteger(counts[i])||delta<0)throw new Error('Check the fulfillment count.')
    if(delta)for(const id of slice.ids) reductions.set(id,Math.min(Number.MAX_SAFE_INTEGER,(reductions.get(id)??0)+delta))
  }
  return reductions
}
