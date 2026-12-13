// Basics & Dice Rules → Group Skill Rolls and Assisting Skill Rolls.
// A contribution belongs to the Character even when using an Independent’s Skill.
export function groupCheck(rows, initiator, chosen, difficulty) {
  if (new Set(rows.map(r => r.actor)).size !== rows.length) throw new Error('A Character can contribute only once.')
  const relevant = rows.filter(r => !r.untrained)
  const lowest = Math.min(...relevant.map(r => r.total))
  const eligible = initiator ? rows.filter(r => r.actor === initiator) :
    relevant.length ? relevant.filter(r => r.total === lowest) : rows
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
  return state.phase === 'ready' && state.rows.some(r => r.actor === state.chosen && (r.user === user.id || user.isGM))
}

// The GM decides whom an Assisting consequence affects. A Group result is indivisible.
export function affectedCharacters(state,selected) {
  if (!state.initiator) return state.rows
  const rows=state.rows.filter(row=>selected.includes(row.actor))
  if (!rows.length || rows.length!==selected.length) throw new Error('Choose affected participants from this roll.')
  return rows
}
