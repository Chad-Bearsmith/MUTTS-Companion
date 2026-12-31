import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import process from 'node:process'
import {test} from 'node:test'
import {build} from 'vite'
import {newActor} from '../../src/exchange.ts'
import {URL,fileURLToPath} from 'node:url'
import {chromium} from 'playwright'

async function cardPage(t){
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.route('http://cards.test/**',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<main></main>'})
    const body=await readFile(new URL('../../src'+path,import.meta.url),'utf8')
    return route.fulfill({contentType:'text/javascript',body})
  })
  await page.goto('http://cards.test/')
  return page
}

test('Only resolved rows collapse and reopened receipts survive a chat rerender',async t=>{
  const page=await cardPage(t)
  const states=await page.evaluate(async()=>{
    const {cardRow}=await import('/card-row.js')
    const first=cardRow('receipt','Damage'),second=cardRow('pending','Recovery',false)
    globalThis.document.body.append(first.node,second.node)
    first.update(false)
    const opened=[first.node.open,second.node.open]
    first.update(true)
    const settled=[first.node.open,second.node.open]
    first.node.querySelector('summary').click()
    const replaced=cardRow('receipt','Damage')
    first.node.replaceWith(replaced.node)
    replaced.update(true)
    const manual=cardRow('manual','Resolve Another Effect',undefined,'',false)
    manual.update(false)
    const manualClosed=!manual.node.open
    manual.node.querySelector('summary').click()
    const remounted=cardRow('manual','Resolve Another Effect',undefined,'',false)
    remounted.update(false)
    return {opened,settled,reopened:replaced.node.open,manualClosed,manualReopened:remounted.node.open}
  })
  assert.deepEqual(states,{opened:[true,true],settled:[false,true],reopened:true,manualClosed:true,manualReopened:true})
})

test('Confirmation keeps the receipt in view and a second chat view keeps its own position',async t=>{
  const page=await cardPage(t)
  const result=await page.evaluate(async()=>{
    const {captureCardPosition,trackCardAction,preserveMessageReplacement}=await import('/card-scroll.js')
    const {document}=globalThis
    function mount(){
      const root=document.createElement('div')
      root.style.cssText='overflow:auto;height:240px;width:280px;overflow-anchor:none'
      const message=document.createElement('article')
      message.className='message';message.dataset.messageId='roll'
      message.innerHTML='<div class="mutts-chat"><div style="height:310px"></div><details class="mc-action" open><summary data-card-anchor="effect">Effect</summary><section data-card-anchor="target"><button>Confirm</button></section></details><p data-card-anchor="next">Next effect</p><div style="height:600px"></div></div>'
      const card=message.firstChild
      card.querySelector('section').style.height='140px'
      root.append(message);document.body.append(root)
      return {root,message,card}
    }
    const chat=mount(),panel=mount()
    const top=(view,key)=>view.card.querySelector('[data-card-anchor="'+key+'"]').getBoundingClientRect().top-view.root.getBoundingClientRect().top
    // The sidebar reader is looking ahead at the next effect.
    chat.root.scrollTop=top(chat,'next')-24
    panel.root.scrollTop=top(panel,'target')-65
    const before=[top(chat,'next'),top(panel,'target')]
    trackCardAction(panel.card)
    panel.card.querySelector('button').click()
    const restore=captureCardPosition(panel.card)
    const replacement=chat.message.cloneNode(true)
    replacement.querySelector('details').open=false
    preserveMessageReplacement({id:'roll'},replacement)
    chat.message.replaceWith(replacement);chat.card=replacement.firstChild
    panel.card.querySelector('details').open=false
    restore(panel.card)
    await new Promise(resolve=>globalThis.requestAnimationFrame(resolve))
    return {before,after:[top(chat,'next'),top(panel,'effect')]}
  })
  assert.deepEqual(result.after,result.before)
})

test('Targeting · native targets seed the review once and a lost target must be reviewed before rolling',async t=>{
  const page=await cardPage(t)
  const assets=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/roll-targets.js',import.meta.url)),name:'targetUI',formats:['iife']}}})
  await page.addScriptTag({content:assets[0].output[0].code})
  const states=await page.evaluate(async data=>{
    const {document}=globalThis
    const {rollTargets}=globalThis.targetUI
    const actor={...data,uuid:'Actor.roller',name:'Courier',isOwner:true,documentName:'Actor',getFlag:()=>null}
    globalThis.fromUuidSync=id=>id===actor.uuid?actor:undefined
    const sighted={uuid:'Scene.s.Token.sentry',name:'Sentry',actorId:'enemy',object:{isVisible:true},getFlag:()=>null}
    globalThis.game={settings:{get:()=>({colorScheme:{applications:'light'}})},user:{isGM:false,targets:new Set([{document:sighted}])}}
    globalThis.canvas={scene:{tokens:[sighted]}}
    const controls=rollTargets(actor,()=>{})
    document.body.append(controls.area)
    const skill={fn:'Action',tags:['Range Self','Range 0'],effects:[]}
    const othersContext=controls.render(skill)
    // The live Foundry target set can change until Confirm pins the review.
    controls.area.querySelector('button').click()
    Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='Confirm').click()
    globalThis.game.user.targets.clear()
    const declared=controls.read(skill).targets.map(row=>row.target)
    const combatants=[{token:sighted}]
    globalThis.game.combat={id:'fight',started:true,round:2,combatants}
    const empty=rollTargets(actor,()=>{})
    empty.render(skill)
    document.body.append(empty.area)
    empty.area.querySelector('button').click()
    const picker=document.querySelector('dialog[open]')
    const outside=!empty.missing()&&picker.innerText.includes('At the Table')&&!picker.innerText.includes('Sentry')
    combatants.push({actor})
    picker.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
    const required=outside&&empty.missing()&&picker.innerText.includes('Sentry')&&!picker.innerText.includes('At the Table')&&
      Array.from(picker.querySelectorAll('button')).find(b=>b.textContent==='Confirm').disabled
    picker.close()
    let refused=false
    try{empty.read(skill)}catch{refused=true}
    globalThis.game.combat=undefined
    sighted.object.isVisible=false
    let notice
    try{controls.read(skill)}catch(error){notice=error.message}
    const deferredContext=controls.render(skill,true),deferred=controls.read(skill,true)
    globalThis.fromUuidSync=()=>actor
    actor.documentName='Actor'
    const self=controls.read({...skill,tags:['Range Self']}).targets[0].target
    const selfContext=controls.render({...skill,selfTarget:true})
    const emptyContext=rollTargets(actor,()=>{}).render(skill)
    controls.render({fn:'Expertise'},false,true)
    if(controls.read({fn:'Expertise'},false,true))throw new Error('A timed Expertise roll cannot declare targets')
    return {required,refused,declared,notice,deferred,self,othersContext,deferredContext,selfContext,emptyContext,hidden:controls.area.hidden}
  },newActor('character','Courier'))
  assert.ok(states.required&&states.refused)
  assert.deepEqual(states.declared,['Scene.s.Token.sentry'])
  assert.match(states.notice,/no longer visible/)
  assert.equal(states.deferred,undefined)
  assert.equal(states.self,'Actor.roller')
  assert.equal(states.hidden,true)
  assert.equal(states.othersContext,'other-target')
  assert.equal(states.selfContext,'ordinary')
  assert.equal(states.deferredContext,'deferred')
  assert.equal(states.emptyContext,undefined)
})

test('Reaction Skills open directly on untracked and Manual sheets without a trigger filter',async t=>{
  const page=await cardPage(t)
  const assets=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/skill-controls.js',import.meta.url)),name:'skills',formats:['iife']}}})
  await page.addScriptTag({content:assets[0].output[0].code})
  for(const started of [false,true]){
    const result=await page.evaluate(async ({started,data})=>{
      const actor={...data,uuid:'Actor.roller',name:'Courier',isOwner:true,documentName:'Actor',getFlag:()=>null}
      globalThis.fromUuidSync=id=>id===actor.uuid?actor:undefined
      const combat={started,round:3,combatants:[{actor}]}
      globalThis.game={combat,combats:[combat],messages:[],settings:{get:()=> 'Manual'},user:{isGM:true}}
      globalThis.canvas={scene:{tokens:[]}}
      const root=globalThis.document.querySelector('main')
      root.innerHTML='<section data-panel="Combat"><div class="heading">Reaction Skills</div><div class="skill"><button data-skill-action="ward"></button></div></section>'
      const entry={id:'ward',function:'Reaction',name:'Ward',tags:[]}
      globalThis.skills.bindSkills(root,actor,[{name:'Ward',portableId:entry.id,entry,playState:{trackers:[]}}],true)
      const use=root.querySelector('[data-skill-action]')
      let rolls=0
      await use.chooseRoll(()=>rolls++)
      return [root.querySelector('.heading').textContent,use.title,use.disabled,rolls]
    },{started,data:newActor('character','Courier')})
    assert.deepEqual(result,['Reaction Skills','Roll · Ward',false,1])
  }
})

test('Resolution renders the Chat Card controls directly, checks visibility and reads fresh state on refresh',async t=>{
  const page=await cardPage(t)
  const result=await page.evaluate(async()=>{
    const {registerCardContent,promptContent}=await import('/card-content.js')
    const {readOnce,withPlayRead}=await import('/play-read.js')
    const actor={ap:2}
    const message={visible:true,isContentVisible:true,renderHTML(){throw Error('Should not render a full message')}}
    let chat,reads=0
    const scope=()=>readOnce(actor,()=>{reads++;return {ap:actor.ap}})
    registerCardContent({on(_,handler){chat=handler}},(_,el)=>{
      const ap=scope().ap
      const balance=withPlayRead(()=>scope().ap)
      el.querySelector('.message-content').textContent=ap+' / '+balance
    })
    const outer=globalThis.document.createElement('div')
    outer.innerHTML='<div class="message-content"></div>'
    chat(message,outer)
    const first=promptContent(message).textContent
    actor.ap=1
    const second=promptContent(message).textContent
    message.isContentVisible=false
    return [outer.textContent,first,second,!!promptContent(message),reads]
  })
  assert.deepEqual(result,['2 / 2','2 / 2','1 / 1',false,3])
})
