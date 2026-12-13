import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import process from 'node:process'
import {test} from 'node:test'
import {URL} from 'node:url'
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
  const states=await page.evaluate(async()=>{
    const {document}=globalThis
    const {rollTargets}=await import('/roll-targets.js')
    const actor={uuid:'Actor.roller',name:'Courier',isOwner:true}
    const sighted={uuid:'Scene.s.Token.sentry',name:'Sentry',actorId:'enemy',object:{isVisible:true},getFlag:()=>null}
    globalThis.game={user:{isGM:false,targets:new Set([{document:sighted}])}}
    globalThis.canvas={scene:{tokens:[sighted]}}
    const controls=rollTargets(actor,()=>{})
    document.body.append(controls.area)
    const skill={fn:'Action',tags:['Range Self','Range 0'],effects:[]}
    const othersContext=controls.render(skill)
    globalThis.game.user.targets.clear()
    const declared=controls.read(skill).targets.map(row=>row.target)
    sighted.object.isVisible=false
    let notice
    try{controls.read(skill)}catch(error){notice=error.message}
    const deferredContext=controls.render(skill,true),deferred=controls.read(skill,true)
    globalThis.fromUuidSync=()=>actor
    actor.documentName='Actor'
    const self=controls.read({...skill,tags:['Range Self']}).targets[0].target
    const selfContext=controls.render({...skill,selfTarget:true})
    const emptyContext=controls.render(skill)
    controls.render({fn:'Expertise'})
    return {declared,notice,deferred,self,othersContext,deferredContext,selfContext,emptyContext,hidden:controls.area.hidden}
  })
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

test('A growing Training receipt follows the bottom without moving someone reading older chat',async t=>{
  const page=await cardPage(t)
  const positions=await page.evaluate(async()=>{
    const {preserveMessageReplacement}=await import('/card-scroll.js')
    const root=globalThis.document.querySelector('main')
    root.style.cssText='overflow-y:auto;height:120px'
    root.innerHTML='<div style="height:400px"></div><div class="message" data-message-id="training"><article class="mutts-chat mc-training">Health</article></div>'
    async function append(position){
      root.scrollTop=position
      const current=root.lastElementChild
      const replacement=current.cloneNode(true)
      replacement.firstChild.append(globalThis.document.createElement('p'))
      preserveMessageReplacement({id:'training'},replacement)
      current.replaceWith(replacement)
      await new Promise(resolve=>globalThis.requestAnimationFrame(resolve))
      return root.scrollTop
    }
    const bottom=await append(root.scrollHeight)
    return [root.scrollHeight-root.clientHeight-bottom,await append(42)]
  })
  assert.deepEqual(positions,[0,42])
})
