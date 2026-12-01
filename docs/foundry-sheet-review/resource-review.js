import { canImprove } from './session-review.js'
import { rollView, rollProfile } from '../../apps/foundry/src/chat-card.js'
import { resolveRoll, reverseDie, staminaActionPoints } from '../../apps/foundry/src/dice.ts'
import { esc } from './effects-review.js'
import { play,changeResource } from './model.js'
import { identity } from './details-review.js'
export function resourceReview({dialog,modal,refresh}) {
  const cards=[]
  const show=(name,node)=>{modal(name,'');dialog.append(node)}
  function chat(){
    modal('Chat',cards.length?'':'<p>No messages yet.</p>')
    for(const node of [...cards].reverse()) dialog.append(node)
  }
  function post(node){
    cards.push(node);show('Chat',node)
  }
  function applyButton(card,label,apply) {
    const button=document.createElement('button');button.className='primary';button.textContent=label
    button.onclick=()=>{try{const msg=apply();button.disabled=true;button.textContent=msg;refresh()}catch(e){button.title=e.message;card.querySelector('[role=status]').textContent=e.message}}
    card.insertAdjacentHTML('beforeend','<small role="status"></small>');card.append(button)
  }
  function adjust(key,delta,owner) {
    const scope=owner?play.independent.find(i=>i.id===owner.id).state:play.root
    if(key==='ap'&&scope.defeated&&delta>0)throw Error('Action Points cannot increase while Defeated.')
    if(!Number.isSafeInteger(delta)||!Number.isSafeInteger(scope[key]+delta))throw Error('Enter a whole number within range.')
    changeResource(key,delta,owner)
    return scope[key]
  }
  function roll(entry,inspect,scope){
    const untrained=!entry,name=entry?.name??'Untrained Skill Roll'
    modal(untrained?name:'Roll '+name,`<form>${untrained?'':'<label>Context<select name="context"><option value="ordinary">Ordinary</option><option value="other-target">Targeting Others</option></select></label>'}<label>Difficulty Modifier<input type="number" name="difficulty" value="0" step="1"></label>${['Action','Reaction'].includes(entry?.function)?'<label>Skill Stunting Penalty<input type="number" name="stunt" min="0" value="0" step="1"></label>':''}<label>Roll Mode<select name="mode"><option value="ordinary">Ordinary</option><option value="advantage">Advantage</option><option value="disadvantage">Disadvantage</option></select></label><div class="pool">Adjusted Skill Total <b></b></div><div class="actions"><button class="primary">Roll D100</button></div></form>`)
    const form=dialog.querySelector('form'),f=form.elements
    const values=()=>{const v=untrained?{base:25,total:25,modifiers:[]}:inspect(entry,f.context.value);const difficulty=Number(f.difficulty.value),stunt=-Number(f.stunt?.value||0);return {...v,difficulty,stunt,total:v.total==null?null:v.total+difficulty+stunt}}
    const update=()=>{form.querySelector('.pool b').textContent=values().total??'—'};form.oninput=update;update()
    form.onsubmit=e=>{e.preventDefault();const v=values();if(!Number.isSafeInteger(v.total))return
      const die=Math.floor(Math.random()*100)+1,mode=f.mode.value,r={...rollProfile(entry??{},scope),...v,...resolveRoll(die,v.total,mode),name,die,mode,reverse:reverseDie(die),context:f.context?.selectedOptions[0].text??'Ordinary'}
      if(untrained)r.fn='Untrained'
      const marks=entry?.function==='Independent'?play.root:scope
      if(r.critical && entry && canImprove(entry) && !marks.improvement.some(m=>m.skillId===entry.id)){
        marks.improvement.push({skillId:entry.id,name:entry.name,status:'pending'})
        r.improvement='Marked'
        refresh()
      }
      const card=rollView(r)
      if(entry?.id==='stamina'&&entry.universal) {
        const success=r.degrees>=0
        const effect=document.createElement('section');effect.className='ap-effect'
        effect.innerHTML=`<div class="source-title"><b>Action Points</b><strong data-gain></strong></div><small>${esc(identity.name)}</small>${success?'<label>Final Degrees of Success<input type="number" min="0" step="1" value="'+r.degrees+'"></label>':''}${!success&&r.critical?'<p>Disadvantage on your next Skill Roll.</p>':''}`
        const degrees=effect.querySelector('input')
        const gain=()=>staminaActionPoints(success,r.critical,Number(degrees?.value??0))
        const update=()=>effect.querySelector('[data-gain]').textContent='+'+gain()+' AP';effect.oninput=update;update()
        applyButton(effect,'Apply Action Points',()=>{if(degrees&&!degrees.reportValidity())throw Error('Enter whole, non-negative Final Degrees of Success.');const n=adjust('ap',gain(),null);if(degrees)degrees.disabled=true;return 'Applied · '+n+' AP'})
        card.append(effect)
      }
      post(card)
    }
  }
  return {chat,post,roll,adjust,reset:()=>cards.splice(0)}
}
