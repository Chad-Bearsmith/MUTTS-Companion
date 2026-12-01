import { completeCleanup, sessionScopes, improvementPlan } from '../../apps/foundry/src/progression.js'
export { canImprove } from '../../apps/foundry/src/progression.js'
// Skill Improvement, Improving & Upgrading a Passive Skill, and Companion PlayCleanup.
import { conditionResets } from '@mutts/core/domain/play'
import { improvementResult } from '../../apps/foundry/src/dice.ts'
import { esc } from './effects-review.js'
import { sheet, play, playWithBuildSources } from './model.js'

export function cleanupReview(session,{modal,dialog,refresh,post,name,packs}) {
  const scopes=sessionScopes(sheet,play), label=session?'End Session':'End Scene/Combat'
  const plan=session?improvementPlan(sheet,play,scopes,packs):[]
  const effects=sessionScopes(sheet,playWithBuildSources(packs)).flatMap(s=>s.state.effects).filter(e=>conditionResets(e,session))
  const pending=plan.filter(r=>!r.skip)
  modal(label,`<p>Reset Action Points and scene counters for <b>${esc(name)}</b> and its Independent Skills. Independents with Reset also clear Damage Value and Defeated.</p><div class="pool">Temporary Sources Removed<b>${effects.filter(e=>!e.static).length}</b></div><div class="pool">Static Sources Restored<b>${effects.filter(e=>e.static&&e.baseline!=null).length}</b></div>
    ${session?`<h3 class="session-heading">Skill Improvement</h3><p>Session counters reset. Each pending Skill rolls once against its unmodified total. Finish any Training before confirming.</p>${plan.map(r=>`<div class="pool"><span>${esc(r.label)}</span><b>${esc(r.skip??(r.problem?'Review BP and Tag costs in Build':'Roll against '+r.target))}</b></div>`).join('')||'<small>No Skills marked for Improvement.</small>'}`:''}
    <div class="actions"><button type="button" data-action="close">Cancel</button><button type="button" class="primary" data-confirm-cleanup ${pending.some(r=>r.problem)?'disabled':''}>Confirm ${label}</button></div>`)
  const confirm=dialog.querySelector('[data-confirm-cleanup]')
  confirm.addEventListener('click',()=>{
    confirm.disabled=true
    const results=pending.map(r=>{
      const die=1+Math.floor(Math.random()*100)
      return {...r,die,...improvementResult(die,r.target)}
    })
    completeCleanup(play,scopes,session,results)
    Object.assign(play,playWithBuildSources(packs))
    dialog.close();refresh()
    if(session){
      const card=document.createElement('article');card.className='mutts-chat'
      card.innerHTML=`<small class="mc-kind">End Session</small><h3 class="mc-title">Skill Improvement</h3><small>${esc(name)}</small>`+
        results.map(r=>`<section class="mc-effect"><div class="source-title"><b>${esc(r.label)}</b><strong>+${r.bp} BP</strong></div><strong>${r.outcome}</strong><small>D100 ${r.die} · Target ${r.target} · BP ${r.before} → ${r.before+r.bp}</small></section>`).join('')+
        plan.filter(r=>r.skip).map(r=>`<small>${esc(r.label)} · ${r.skip}</small>`).join('')+
        `<small>${results.length?'Improvement marks cleared. Any Tag upgrades are your choice.':'Session cleanup complete. No Improvement rolls.'}</small>`
      post(card)
    }
  },{once:true})
}
