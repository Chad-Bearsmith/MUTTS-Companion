// SRD · Ignore and Reaction Skills. These checks suggest omissions only.
// The declared entry goes through strict targeting and payment again on roll.
import { previewIgnore } from '@mutts/core/library/skill-availability'
import { relevantEvent } from '@mutts/core/library/reactions'
import { targeting } from '@mutts/core/library/targeting'
import { actionPointTerms, defaultPayment, paymentChoices } from './payment.js'
import { rollProfile } from './chat-card.js'
import { checkCosts } from './play.js'

export function targetOffer(entry, source, facts, event, tokens) {
  return previewIgnore(entry, candidate => {
    const rules = targeting(candidate, source, facts, false, relevantEvent(candidate, event), true)
    const targets = tokens.filter(key => !rules.reasons.get(key))
    return targets.length ? targets : undefined
  })
}

export function reactionFunding(doc, entry, scope, combat) {
  const {state,record}=scope
  return previewIgnore(entry, candidate => {
    try {
      const profile = rollProfile(candidate, state, record.sheet.sheetType)
      const payment = actionPointTerms(profile)
      payment.counter = profile.costs?.find(c => c.freeUse)?.counter
      // Use the same preference as the roll prompt, including a refreshed Free use.
      const choice = !payment.innate && defaultPayment(paymentChoices(doc, {...profile, payment},combat))
      if (!payment.innate && !choice) return
      // Charges and Cooldown have a separate availability check and explicit
      // Ignore / Stunt Ignore choice. Reward Uses can never be omitted.
      checkCosts(doc, profile.costs?.filter(c => !c.freeUse && c.kind !== 'ap' && c.counterLabel !== 'Charges'), entry.id,scope)
      if (payment.innate) return 'Innate'
      return choice.id === 'free' ? 'Free Use · 0 AP' : payment.amount + ' AP'
    } catch {
      return
    }
  })
}
