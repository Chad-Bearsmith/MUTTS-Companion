import assert from 'node:assert/strict'
import process from 'node:process'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { fileURLToPath, URL } from 'node:url'
import { chromium } from 'playwright'

test('Group Skill Roll stays left of the macro bar for GMs across redraws, resizing and auto-hide',async t=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  page.setDefaultTimeout(4000)
  await page.route('http://sheet.test/',route=>route.fulfill({contentType:'text/html',body:`
    <style>
      * {box-sizing:border-box}
      #interface {position:fixed;inset:0;pointer-events:none}
      #players-active {position:absolute;bottom:0;left:0;width:220px;height:80px}
      .ui-control {background:var(--control-bg-color)}
      .ui-control:hover {background:rgb(11,10,19)}
      body.light #hotbar {--slot-color:rgba(255,255,255,.6)}
      #hotbar {--slot-color:rgba(11,10,19,.9);position:absolute;bottom:16px;left:50%;transform:translateX(-50%);width:700px;height:60px}
      #hotbar.compact {width:420px;height:128px}
      #hotbar.collapsed {bottom:-50px}
      #hotbar.compact.collapsed {bottom:-126px}
      #hotbar.collapsed > * {opacity:0}
    </style>
    <div id="interface"><div id="players-active"></div><div id="hotbar"></div></div>`}))
  for(const file of ['group-control.js','controls.js','icons.js']){
    await page.route('http://sheet.test/'+file,route=>route.fulfill({
      contentType:'text/javascript',path:fileURLToPath(new URL('../../src/'+file,import.meta.url))
    }))
  }
  await page.goto('http://sheet.test/')
  const css=await readFile(new URL('../../public/chat.css',import.meta.url),'utf8')
  await page.addStyleTag({content:'@layer system {'+css+'}'})
  await page.evaluate(async()=>{
    const {registerGroupControl}=await import('/group-control.js')
    const hooks=new Map()
    const game={}
    const on=(name,handler)=>hooks.set(name,handler)
    globalThis.rolls=0
    registerGroupControl({on,once:on},game,()=>globalThis.rolls++)
    globalThis.render=(isGM,event='renderHotbar')=>{
      game.user={isGM}
      hooks.get(event)()
    }
  })
  const button=page.getByRole('button',{name:'Group Skill Roll'})
  const bar=page.locator('#hotbar')
  await page.evaluate(()=>globalThis.render(false,'ready'))
  assert.equal(await button.count(),0)
  await page.evaluate(()=>{globalThis.render(true);globalThis.render(true)})
  assert.equal(await button.count(),1)
  assert.equal(await button.getAttribute('data-tooltip-direction'),'UP')
  const verify=async(x,y)=>{
    await page.waitForFunction(([x,y])=>{
      const rect=globalThis.document.getElementById('mutts-group-roll').getBoundingClientRect()
      return rect.x===x && rect.y===y
    },[x,y])
    assert.deepEqual(await button.boundingBox(),{x,y,width:60,height:60})
  }
  await verify(220,644)
  const background=()=>button.evaluate(el=>globalThis.getComputedStyle(el).backgroundColor)
  assert.equal(await background(),'rgba(11, 10, 19, 0.9)')
  await button.hover()
  assert.equal(await background(),'rgb(11, 10, 19)')
  await page.mouse.move(0,0)
  await page.locator('body').evaluate(body=>body.classList.add('light'))
  assert.equal(await background(),'rgba(255, 255, 255, 0.6)')
  assert.equal(await button.evaluate(el=>globalThis.getComputedStyle(el).fontSize),'24px')
  await button.click()
  await bar.evaluate(el=>{el.className='collapsed'})
  await verify(220,660)
  await button.click()
  assert.equal(await page.evaluate(()=>globalThis.rolls),2)
  await bar.evaluate(el=>{el.className='compact collapsed'})
  await verify(360,626)
  await bar.evaluate(el=>{el.className='compact';el.style.bottom='0px'})
  await verify(360,626)
  await bar.evaluate(el=>{el.style.bottom=''})
  await verify(360,610)
  await page.setViewportSize({width:960,height:720})
  await verify(200,570)
  await page.evaluate(()=>{
    const bar=globalThis.document.getElementById('hotbar')
    bar.replaceWith(bar.cloneNode())
    globalThis.render(true)
  })
  await page.setViewportSize({width:1280,height:720})
  await verify(360,610)
  await button.press('Enter')
  assert.equal(await page.evaluate(()=>globalThis.rolls),3)
  await page.evaluate(()=>globalThis.render(true,'closeHotbar'))
  assert.equal(await button.count(),0)
  await page.evaluate(()=>{globalThis.render(true);globalThis.render(false)})
  assert.equal(await button.count(),0)
})

// Non-combat Rolls · both surfaces can stay open without a ChatMessage write.
test('Group and Assisting offers and Untrained controls follow live combat membership',async t=>{
  const {build}=await import('vite')
  const scripts=await Promise.all(['group-ui','skill-controls','play-sheet'].map(async(name,index)=>{
    const output=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
      entry:fileURLToPath(new URL('../../src/'+name+'.js',import.meta.url)),name:'adapter'+index,formats:['iife']}}})
    return output[0].output[0].code
  }))
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.setContent('<div class="mutts-desk"><button data-assist></button><button data-untrained></button></div>')
  for(const content of scripts)await page.addScriptTag({content})
  const {newItem}=await import('../../src/exchange.ts')
  const states=await page.evaluate(item=>{
    const {document}=globalThis
    const handlers={}
    globalThis.Hooks={on:(k,fn)=>(handlers[k]??=[]).push(fn),once(){}}
    globalThis.CONFIG={queries:{}}
    const user={id:'p',isGM:false},gm={id:'gm',isGM:true}
    const actor={type:'character',uuid:'Actor.Scout',id:'Scout',testUserPermission:()=>true,items:[],getFlag:()=>placement}
    const combat={id:'arena',started:true,round:3,combatants:[]}
    const member={parent:combat,actor,flags:{mutts:{lateDeployment:true}}}
    let placement
    globalThis.game={user,actors:Object.assign([actor],{get:id=>id===actor.id?actor:null}),combats:[combat],combat,users:[user,gm],ready:false}
    globalThis.adapter0.registerGroupRolls()
    globalThis.adapter1.registerSkillControls()
    const sheet=document.querySelector('.mutts-desk')
    globalThis.adapter1.bindSkills(sheet,actor,[],false,{state:{defeated:false}})
    const rail=document.createElement('div')
    rail.className='rail'
    sheet.append(rail)
    let renders=0
    globalThis.adapter2.bindPlaySheet({document:actor,render:()=>renders++},sheet)
    const independent=document.createElement('div')
    independent.className='mutts-desk'
    independent.innerHTML='<button data-untrained></button>'
    document.body.append(independent)
    const child=Object.assign(item,{documentName:'Item',actor})
    const id=JSON.parse(child.system.portable).entry.id
    globalThis.adapter1.bindSkills(independent,child,[],false,{state:{defeated:false}})
    function notify(name,...args){for(const fn of handlers[name]??[])fn(...args)}
    for(const initiator of [null,'other']){
      const group={creator:'gm',initiator,phase:'open',difficulty:0,rows:[],invites:[]}
      const parent=document.createElement('div')
      parent.innerHTML='<section class="message-content"></section>'
      document.body.append(parent)
      notify('renderChatMessageHTML',{author:gm,visible:true,isContentVisible:true,getFlag:()=>group},parent)
    }
    function status(){
      const join=Array.from(document.querySelectorAll('.mutts-chat button')).filter(b=>b.textContent==='Join Roll' && !b.hidden)
      return [join.length,sheet.querySelector('[data-assist]').hidden,sheet.querySelector('[data-untrained]').disabled,
        independent.querySelector('button').disabled,renders]
    }
    const result=[status()]
    combat.combatants.push(member);notify('createCombatant',member)
    result.push(status())
    placement={arena:{zone:1,children:{}}}
    notify('updateCombat',combat)
    result.push(status())
    placement.arena.children[id]=1
    notify('updateActor',actor,{flags:{mutts:{placements:placement}}})
    result.push(status())
    placement.arena.children[id]=null
    notify('updateActor',actor,{flags:{mutts:{placements:placement}}})
    result.push(status())
    placement=undefined
    notify('updateCombat',combat)
    combat.combatants.pop();notify('deleteCombatant',member)
    result.push(status())
    return result
  },newItem('skill','Shard','Independent'))
  // The AP rail stays locked both outside combat and during late placement.
  // Render once on gaining AP access and once on losing it.
  assert.deepEqual(states,[[2,false,false,false,0],[0,true,true,true,0],[0,true,false,true,1],
    [0,true,false,false,1],[0,true,false,true,1],[2,false,false,false,2]])
})

// A GM can have both a contribution and an invitation picker open while a
// different Character is added to the tracker. Neither can silently retarget.
test('Join Roll keeps eligible choices and Request Participation cannot submit an empty selection', async t=>{
  const {build}=await import('vite')
  const {newActor,newItem,readItem,itemSource}=await import('../../src/exchange.ts')
  const output=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/group-ui.js',import.meta.url)),name:'group',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.setContent('<div id="message"><div class="message-content"></div></div>')
  await page.addScriptTag({content:output[0].output[0].code})
  const quarry=newActor('character','Quarry')
  const trail=readItem(newItem('skill','Trail Sense','Expertise')).entry
  quarry.items.push(itemSource({...trail,buildPoints:80,total:80},0))
  const result=await page.evaluate(actors=>{
    const {document,Event}=globalThis,handlers={}
    globalThis.Hooks={on:(k,fn)=>(handlers[k]??=[]).push(fn),once(){}}
    globalThis.CONFIG={queries:{}}
    const gm={id:'gm',isGM:true,active:true},user={id:'player',active:true,name:'Scout'}
    const combat={started:true,id:'encounter',round:3,combatants:[]}
    for(const a of actors)Object.assign(a,{id:a.name,uuid:'Actor.'+a.name,
      testUserPermission:u=>u.isGM||a.name==='Rowan',getFlag:()=>undefined})
    globalThis.game={user:gm,actors,combats:[combat],combat,users:[gm,user],ready:false,
      settings:{get:()=>({colorScheme:{applications:'dark'}})},messages:[]}
    globalThis.ui={notifications:{error:message=>{throw Error(message)}}}
    globalThis.group.registerGroupRolls()
    const notify=(name,...args)=>{for(const fn of handlers[name]??[])fn(...args)}
    const state={creator:'gm',phase:'open',difficulty:0,rows:[],invites:[]}
    const message=document.querySelector('#message')
    notify('renderChatMessageHTML',{author:gm,visible:true,isContentVisible:true,getFlag:()=>state},message)
    const click=name=>Array.from(message.querySelectorAll('button')).find(b=>b.textContent===name).click()
    click('Join Roll')
    const picker=document.querySelector('dialog[open]')
    const select=label=>picker.querySelector('select[aria-label="'+label+'"]')
    const actor=select('Character'),context=select('Roll Context')
    actor.value='Quarry'
    actor.dispatchEvent(new Event('change'))
    const skills=select('Contributing Skill')
    const key=Array.from(skills.options).find(o=>o.text.includes('Trail Sense')).value
    skills.value=key
    click('Request Participation')
    const panel=document.querySelector('dialog[aria-label="Request Participation"]')
    const send=panel.querySelector('.primary')
    const initial=send.disabled
    const member={actor:actors[0],parent:combat}
    combat.combatants.push(member)
    notify('createCombatant',member)
    const retained=[picker.open,actor.value,actor.options.length,context===null,select('Contributing Skill').value===key]
    const empty=[send.disabled,panel.querySelectorAll('input').length]
    actors[1].isOwner=true
    globalThis.group.createRoll(actors[1])
    const assist=document.querySelector('dialog[aria-label="Assisting Skill Roll"]')
    const fixed=assist.querySelector('select[aria-label="Contributing Skill"]')
    fixed.value=key
    const item=actors[1].items.pop()
    notify('deleteItem',item)
    const removed=[actor.value,context===null,skills.value,skills.selectedOptions[0].text,fixed.selectedOptions[0].text]
    actors[1].items.push(item)
    notify('createItem',item)
    const restored=[skills.value,Array.from(skills.options).some(o=>o.value===key)]
    combat.combatants.pop()
    notify('deleteCombatant',member)
    const available=panel.querySelector('input')
    const rejoined=[send.disabled,available.checked]
    available.click()
    const chosen=send.disabled
    const original=actors[0].testUserPermission
    actors[0].testUserPermission=u=>u.isGM
    notify('updateActor',actors[0])
    const revoked=[send.disabled,panel.querySelectorAll('input').length]
    actors[0].testUserPermission=original
    notify('updateActor',actors[0])
    const granted=[send.disabled,panel.querySelector('input').checked]
    panel.querySelector('input').click()
    user.active=false
    notify('userConnected',user,false)
    const disconnected=send.disabled
    member.actor=actors[1]
    combat.combatants.push(member)
    notify('createCombatant',member)
    const lost=[picker.open,actor.value,select('Contributing Skill').disabled,assist.open]
    return {retained,initial,empty,rejoined,chosen,disconnected,lost,removed,restored,revoked,granted}
  },[newActor('character','Rowan'),quarry])
  assert.deepEqual(result,{retained:[true,'Quarry',1,true,true],initial:false,empty:[true,0],
    rejoined:[true,false],chosen:false,disconnected:true,lost:[true,'',true,false],
    removed:['Quarry',true,'','Choose a replacement…','Choose a replacement…'],restored:['',true],revoked:[true,0],granted:[true,false]})
})
