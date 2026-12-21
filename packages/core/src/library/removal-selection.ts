// Skill Rules · Multiple Targets (or Selections), Remove, Multiremoval and Automatic.
// Eligibility of the targets themselves remains a table decision.
export type SelectionMode = 'one' | 'many' | 'all'
export function selectionMode(automatic: boolean, multiple: boolean): SelectionMode {
  return automatic ? 'all' : multiple ? 'many' : 'one'
}

export function declaredGroups(
  mode: SelectionMode,
  eligible: readonly string[],
  requested: readonly string[],
) {
  if (mode === 'all') return [...eligible]
  if (
    (mode === 'one' && requested.length > 1) ||
    new Set(requested).size !== requested.length ||
    requested.some((key) => !eligible.includes(key))
  )
    throw new Error('Review the selected conditions before continuing.')
  return [...requested]
}
