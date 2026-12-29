import { startCompel, syncCompel, recordCompel, compelReductions } from '@mutts/core/library/compel-turn'
import { isEffectActive } from '@mutts/core/library/skill-totals'
import { projected } from './environment.ts'
import type { Effect, EntityPlay, PlayState } from '@mutts/core/domain/play'
import { conditionId } from '@mutts/core/library/skill-totals'
import { conditionCatalogKey } from './core.ts'
import { conditionGroups } from './condition-groups.ts'
import { reduceSources } from './removal.ts'

// Banes → Compel X and Controlled by X. Only the affected participant breaks ties.
export function priorityChoices(effects: Effect[]) {
  const groups = conditionGroups(effects)
  return ['condition.bane.compel-x', 'condition.bane.controlled-by-x'].flatMap(id => {
    const active = groups.filter(g => g.magnitude > 0 && conditionId(g.entries[0], conditionCatalogKey) === id)
    const highest = Math.max(...active.map(g => g.magnitude))
    return active.length ? [{ id, active, choices: active.filter(g => g.magnitude === highest) }] : []
  })
}

export function fulfillPriority(effects: Effect[], key: string, protectedIds: Set<string>) {
  const group = priorityChoices(effects).find(row => (row.id.endsWith('compel-x') ? row.active : row.choices).some(g => g.key === key))
  return group ? group.active.reduce((all, g) => reduceSources(all, g.key, 1, protectedIds), effects) : effects
}

export function compelSources(effects:Effect[]){
  return effects.filter(e=>isEffectActive(e)&&e.current>0&&
    conditionId(e,conditionCatalogKey)==='condition.bane.compel-x')
    .map(e=>({id:e.id,name:e.variable||e.name}))
}

// An encounter saved before turn bookkeeping was introduced can resume mid-turn.
// Its current sources are the baseline. Never infer an action from AP spent.
export function resumeCompel(play:PlayState):PlayState {
  if(play.root.compelTurn)return play
  const start=(s:EntityPlay)=>({...s,compelTurn:s.compelTurn??startCompel(compelSources(s.effects))})
  return {...play,root:start(play.root),independent:play.independent.map(i=>({...i,state:start(i.state)}))}
}

export function trackCompel(state:EntityPlay):EntityPlay{
  if(!state.compelTurn)return state
  // Environmental effects count toward priority. Entering a Zone does not
  // create an application trigger or a new random notice on each preview.
  const sources=compelSources(state.effects)
  const previous=state.compelTurn.at(-1)
  const personal=sources.some(s=>!s.id.startsWith('environment/')&&!previous?.ids.includes(s.id))
  const turn=syncCompel(state.compelTurn,sources,()=>personal?crypto.randomUUID():undefined)
  return turn===state.compelTurn?state:{...state,compelTurn:turn}
}

export function compelHistory(state:EntityPlay){
  return trackCompel(state).compelTurn??startCompel(compelSources(state.effects))
}

export function reduceCompel(state:EntityPlay,counts:number[],protectedIds:Set<string>){
  const amounts=compelReductions(compelHistory(state),counts)
  const active=new Set(compelSources(state.effects).map(e=>e.id))
  return state.effects.flatMap(e=>{
    const amount=amounts.get(e.id)
    if(!amount||projected(e)||!active.has(e.id)||protectedIds.has(e.id))return [e]
    const current=Math.max(0,e.current-amount)
    return current||e.static?[{...e,current}]:[]
  })
}

export function confirmCompel(state:EntityPlay,key:string,protectedIds:Set<string>):EntityPlay {
  const row=priorityChoices(state.effects).find(g=>g.id.endsWith('compel-x'))
  const group=row?.active.find(g=>g.key===key)
  if(!row||!group)throw new Error('Review the active compulsion.')
  const effects=fulfillPriority(state.effects,key,protectedIds)
  const turn=compelHistory(state)
  if(!state.compelTurn||!turn.length)return {...state,effects}
  return {...state,effects,compelTurn:recordCompel(turn,group.name,row.choices.includes(group))}
}
