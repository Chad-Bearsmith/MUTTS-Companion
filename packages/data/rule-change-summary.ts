import type { Change } from './changelog.ts'

// Model only the printed terms we can compare exactly. An extra condition, changed
// operator, or second edit leaves the ordinary wording comparison in place.
const stuntPenalty = /^To do so you must accept a Skill Total Penalty on that roll equal to -\((\d+) \+ (?:the costs of all Tags|the total cost of the Tags) you are temporarily applying\)\.$/
const unableToFight = 'Whenever an Enemy is rendered unable to meaningfully engage in combat, '
const defeatAdvice = unableToFight + 'they should be considered Defeated and removed from combat regardless of their Damage Value.'
const defeatDecision = unableToFight + 'the GM may consider them Defeated and remove them from combat regardless of their Damage Value.'

function direction(before: number, after: number) {
  return after > before ? 'increased' : 'decreased'
}

// Each capture is the part that can change. Compare the entire remaining sentence
// on both sides so qualifications and exceptions survive in the summary.
const terms = [
  /\b(?:costs?|spend|restore|gain|reduce by|increase by) (\d+ (?:Action Points?|Build Points?|BP|AP|Intervals?|turns?|rounds?))\b/gi,
  /\bup to (\d+ (?:eligible )?targets?)\b/gi,
  /\b(?:greater than|less than|at least|at most|equal to) ([+-]?\d+%?)(?![\w%]|\.\d)/gi,
  /\bat the (start|end) of (?:combat|(?:each |the |your |a )?(?:turn|round|scene|session))\b/gi,
  /\b(starting|current|Static) Magnitude\b/g,
  /\b(before|after) rolling\b/gi,
  /\b(?:selects?|targets?|affects?) (each|one|every|all|any number of) (?:eligible )?(?:targets?|recipients?|sources?)\b/gi,
  /\bThe GM (may|must|should) (?!(?:not|never)\b)/g,
]

function changedTerm(before: string, after: string) {
  if (after.length > 260 || /[\n]/.test(before + after)) return
  for (const pattern of terms) {
    for (const old of before.matchAll(pattern)) {
      for (const next of after.matchAll(pattern)) {
        if (old[1] === next[1]) continue
        const valueStart = (match: RegExpExecArray) => match.index + match[0].lastIndexOf(match[1])
        const left = valueStart(old), right = valueStart(next)
        if (before.slice(0, left) !== after.slice(0, right) ||
            before.slice(left + old[1].length) !== after.slice(right + next[1].length)) continue
        if (/^\d+ /.test(old[1]) && old[1].replace(/^\d+ /, '').replace(/s$/i, '').toLowerCase() !==
            next[1].replace(/^\d+ /, '').replace(/s$/i, '').toLowerCase()) continue
        const numeric = /^[+-]?\d/.test(old[1])
        const end = numeric ? right + next[1].length : next.index + next[0].length
        const previous = numeric ? old[1] : '“' + old[0] + '”'
        return after.slice(0, end) + ' (previously ' + previous + ')' + after.slice(end)
      }
    }
  }
}

export function suggestedSummary(change: Change): string {
  const { before, after } = change
  if (change.editorial || !before || !after) return change.summary
  if (change.id === 'skill-rules' && change.section === 'Skill Stunting') {
    const old = stuntPenalty.exec(before), next = stuntPenalty.exec(after)
    if (old && next) {
      const a = Number(old[1]), b = Number(next[1])
      if (a !== b && Number.isSafeInteger(a) && Number.isSafeInteger(b)) {
        return 'The base Skill Stunt penalty ' + direction(a, b) + ' from ' + a + ' to ' + b + '. Temporary Tag costs still apply.'
      }
    }
  }
  if (change.id === 'enemy-rules' && before === defeatAdvice && after === defeatDecision) {
    return 'When an Enemy can no longer meaningfully engage in combat, the GM may declare it Defeated and remove it from combat regardless of its Damage Value.'
  }
  const threshold = /^(Defeat Threshold|Action Point Threshold) = (Health|Stamina) Skill Total\s*×\s*(\d+)\.?$/
  const old = threshold.exec(before), next = threshold.exec(after)
  if (old && next && old[1] === next[1] && old[2] === next[2] && old[3] !== next[3]) {
    return next[1] + ' now uses ' + next[3] + ' times the ' + next[2] + ' Skill Total (previously ' + old[3] + ' times).'
  }
  // Raw comparisons also identify existing draft notes. Shorten only the display fallback.
  const fallback = change.summary.startsWith('“') && change.summary.includes('” → “') && change.summary.endsWith('”')
    ? 'Text edited.' : change.summary
  return changedTerm(before, after) ?? fallback
}

// Keep the original comparison intact: saved draft notes are keyed to its source
// and original wording. Classify and rewrite only the copy shown or published.
export function reviewChange(change: Change, override?: string): Change {
  if (change.editorial && /cross-reference/i.test(change.summary) &&
      /\bSee [^.!?\n]*(?:[;:]|\b(?:unless|except|only if|must|may|should|instead|otherwise)\b)/i.test([change.before, change.after].join('\n'))) {
    const wording = change.before && change.after ? 'Text edited.' : '“' + (change.before || change.after) + '”'
    return { ...change, editorial:false, summary:override ?? wording }
  }
  return { ...change, summary:override ?? suggestedSummary(change) }
}
