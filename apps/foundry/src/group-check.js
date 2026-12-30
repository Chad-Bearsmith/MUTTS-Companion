// Basics & Dice Rules → Group Skill Rolls and Assisting Skill Rolls.
// A contribution belongs to the Character even when using an Independent’s Skill.
export function groupCheck(rows, initiator, chosen, difficulty) {
  if (new Set(rows.map(r => r.actor)).size !== rows.length) throw new Error('A Character can contribute only once.')
  // Edition 48 counts adjusted Untrained totals in both the minimum and ties.
  if (rows.some(r => r.unavailable)) return {eligible: [], roller: undefined, total: null}
  const lowest = Math.min(...rows.map(r => r.total))
  const eligible = rows.filter(r => initiator ? r.actor === initiator : r.total === lowest)
  const roller = eligible.find(r => r.actor === chosen) ?? eligible[0]
  const sum = rows.reduce((value,r) => value + (r === roller ? 0 : r.total),0)
  const bonus = Math.ceil(sum / 5)
  const total = (roller?.total ?? 0) + bonus + difficulty
  if (![sum,difficulty,total,...rows.map(r => r.total)].every(Number.isSafeInteger)) throw new Error('Check the contributed totals and Difficulty.')
  return {eligible, roller, sum, bonus, total}
}

export function canManage(state,user) {
  return user.isGM || state.creator === user.id
}

export function canRoll(state,user) {
  return state.phase === 'ready' && !state.rows.some(r=>r.unavailable) && state.rows.some(r => r.actor === state.chosen && (r.user === user.id || user.isGM))
}

// The GM decides whom an Assisting consequence affects. A Group result is indivisible.
export function affectedCharacters(state,selected) {
  if (!state.initiator) return state.rows
  const rows=state.rows.filter(row=>selected.includes(row.actor))
  if (!rows.length || rows.length!==selected.length) throw new Error('Choose affected participants from this roll.')
  return rows
}
