// Skill Rules · Selections and [Compel]. The two adapters store their
// condition IDs differently. A fixed [Compel X] already has its variable.
type Proposal = {action?:string; catalog?:{definitionId:string}; variable?:string}
export function needsCompulsion(effect:Proposal) {
  return (effect.action ?? effect.catalog?.definitionId) === 'condition.bane.compel-x' && !effect.variable
}

export function declareCompulsion<T extends Proposal>(effects:T[], choice?:string):T[] {
  if (!effects.some(needsCompulsion)) return effects
  if (typeof choice !== 'string' || !choice.trim()) throw new Error('Choose a compulsion.')
  return effects.map(effect => needsCompulsion(effect) ? {...effect,variable:choice.trim()} : effect)
}
