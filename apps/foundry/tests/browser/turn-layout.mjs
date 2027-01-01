import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { chromium } from 'playwright'
import { build } from 'vite'

// Keep the actual one-shot ready registration in all four Zone fixtures.
async function installZoneHooks(page){
  await page.evaluate(()=>{
    globalThis.startZones=()=>{
      const pending=new Map()
      globalThis.Hooks.once=(name,callback)=>pending.set(name,callback)
      const menus=[]
      globalThis.game.settings??={}
      globalThis.game.settings.registerMenu=(namespace,key,config)=>menus.push([namespace,key,config.restricted])
      globalThis.foundry??={}
      globalThis.foundry.applications??={api:{ApplicationV2:class {}}}
      globalThis.zoneUI.registerZones()
      const ready=pending.get('ready')
      if(!ready)throw Error('Missing Zone Setup registration')
      pending.delete('ready')
      ready()
      const expected=globalThis.game.user.isGM ? [['mutts','zoneSetup',true]] : []
      if(JSON.stringify(menus)!==JSON.stringify(expected))throw Error('Invalid Zone Setup settings menu')
    }
  })
}

test('End of Turn stays centered and the carousel pin scales opposite Initiative', async t => {
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage()
  // Carolingian UI 4.6.11 scales the 40×24 Initiative field around its top left.
  await page.setContent(`<dialog open class="mutts-prompt mutts-end-turn-prompt">End of Turn</dialog>
    <div id="combat-popout"><div class="combatant" style="position:relative">
      <input style="box-sizing:border-box;position:absolute;top:1px;left:1px;width:40px;height:24px;
        transform:scale(var(--carousel-scale));transform-origin:top left">
      <button class="mutts-zone icon mz-pin">2</button>
    </div></div>`)
  for (const name of ['mutts', 'play-sheet']) {
    await page.addStyleTag({path:fileURLToPath(new URL('../../public/'+name+'.css',import.meta.url))})
  }
  for (const scale of [0.7, 1, 1.25]) {
    const errors = await page.evaluate(scale => {
      const row = globalThis.document.querySelector('.combatant')
      row.style.setProperty('--carousel-scale', scale)
      row.style.width = (88 * scale - 2) + 'px'
      const portrait = row.getBoundingClientRect()
      const pin = row.querySelector('button').getBoundingClientRect()
      const initiative = row.querySelector('input').getBoundingClientRect()
      const dialog = globalThis.document.querySelector('dialog')
      dialog.style.height = (scale * 320) + 'px'
      const rect = dialog.getBoundingClientRect()
      return [rect.x + rect.width/2 - globalThis.innerWidth/2, rect.y + rect.height/2 - globalThis.innerHeight/2,
        pin.right - portrait.right + 1, pin.top - portrait.top - 1, pin.width - initiative.width,
        Math.max(0, initiative.right - pin.left)]
    }, scale)
    assert.ok(errors.every(value => Math.abs(value) < 0.1), JSON.stringify({scale,errors}))
  }
})

test('Carolingian portraits leave Initiative clickable before combat and after carousel cloning', async t => {
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const row = `<li class="combatant crlngn-slide-down" data-combatant-id="one"
    style="position:relative;width:86px;height:110px">
    <div class="token-initiative"><button class="roll" style="position:absolute;inset:0">Roll</button></div>
  </li>`
  await page.setContent(`<body class="crlngn-ui crlngn-combat-tracker">
    <div id="combat-popout"><ol class="combat-tracker plain">${row}</ol></div>
    <div id="combat"><ol>${row}</ol></div></body>`)
  await page.addStyleTag({ path: fileURLToPath(new URL('../../public/mutts.css', import.meta.url)) })
  const assets = await build({ configFile: false, logLevel: 'silent', build: { write: false, lib: {
    entry: fileURLToPath(new URL('../../src/zone-controls.js', import.meta.url)), name: 'zoneUI', formats: ['iife']
  } } })
  await page.addScriptTag({ content: assets[0].output[0].code })
  await installZoneHooks(page)
  await page.evaluate(() => {
    const token = { uuid:'Token.one', actor: { type: 'character', isOwner: true }, flags: { mutts: { zone: 2 } } }
    const combatants = new Map([['one', { token }]])
    combatants[globalThis.Symbol.iterator] = combatants.values
    globalThis.game = { user: { isGM: true }, combat: { combatants, started:false } }
    globalThis.Hooks = { on(name, callback) {
      if (name === 'ready') callback()
      if (name === 'updateCombat') globalThis.refreshCombat = callback
    } }
    globalThis.startZones()
  })
  const pin = page.locator('#combat-popout .mz-pin')
  await page.locator('#combat-popout button.roll').click({ trial: true, timeout: 3000 })
  assert.equal(await pin.count(),0)
  await page.evaluate(()=>{globalThis.game.combat.started=true;globalThis.refreshCombat()})
  assert.equal(await pin.innerText({ timeout: 3000 }), '2')
  assert.equal(await page.locator('#combat .mutts-zone.zt').count(), 1)
  const portrait = await page.locator('#combat-popout li').boundingBox()
  const badge = await pin.boundingBox()
  assert.equal(badge.y, portrait.y + 1)
  assert.equal(badge.x + badge.width, portrait.x + portrait.width - 1)
  await page.locator('#combat-popout button.roll').click({ trial: true, timeout: 3000 })
  await page.evaluate(() => {
    const list = globalThis.document.querySelector('#combat-popout ol')
    const two = list.firstElementChild.cloneNode(true)
    two.dataset.combatantId = 'two'
    const clone = two.cloneNode(true)
    delete clone.dataset.combatantId
    clone.dataset.cloneSourceId = 'one'
    const token = { uuid:'Token.two', actor: { type: 'character', isOwner: true }, flags: { mutts: { zone: 4 } } }
    globalThis.game.combat.combatants.set('two', { token })
    list.append(two, clone)
  })
  await page.locator('#combat-popout [data-combatant-id=two] .mz-pin').filter({hasText:'4'}).waitFor({timeout:3000})
  assert.deepEqual(await pin.allTextContents(), ['2', '4', '2'])
  for (const item of await page.locator('#combat-popout li').all()) {
    const box = await item.boundingBox()
    const rect = await item.locator('.mz-pin').boundingBox()
    assert.equal(rect.y, box.y + 1)
    assert.equal(rect.x + rect.width, box.x + box.width - 1)
    await item.locator('button.roll').click({ trial: true, timeout: 3000 })
  }
  await page.locator('#combat-popout li:not(:first-child)').evaluateAll(items => items.forEach(item => item.remove()))
  await page.evaluate(() => globalThis.document.body.classList.remove('crlngn-combat-tracker'))
  await page.locator('#combat-popout .mutts-zone.zt + .token-initiative').waitFor({ state: 'attached', timeout: 3000 })
  assert.equal(await page.locator('#combat-popout .mutts-zone').count(), 1)
})

test('Movement · a mapped Move stays open and leaves a Reaction card clickable', async t => {
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const {newActor} = await import('../../src/exchange.ts')
  await page.addStyleTag({ path: fileURLToPath(new URL('../../public/mutts.css', import.meta.url)) })
  for (const [name, path] of [['zoneUI','zone-controls.js'],['cards','card-prompt.js']]) {
    const assets = await build({ configFile: false, logLevel: 'silent', build: { write: false, lib: {
      entry: fileURLToPath(new URL('../../src/' + path, import.meta.url)), name, formats: ['iife']
    } } })
    await page.addScriptTag({ content: assets[0].output[0].code })
  }
  await page.evaluate(async record => {
    const {document, zoneUI, cards} = globalThis
    globalThis.game = {user:{isGM:true}, settings:{get:()=>({colorScheme:{applications:'dark'}})}}
    const actor = {...record, documentName:'Actor', uuid:'Actor.scout',
      isOwner:true, effects:[], getFlag:()=>undefined}
    const data = JSON.parse(actor.system.portable)
    data.play.root.ap = 2
    actor.system.portable = JSON.stringify(data)
    const regions = [1,2].map(zone=>({flags:{mutts:{zone}},testPoint:p=>Math.ceil(p.x/100)===zone}))
    const token = {uuid:'Token.1',name:'Scout',actor,x:0,y:0,width:1,height:1,parent:{grid:{size:100},regions}}
    const member={actor,token,id:'one'}
    if(zoneUI.handleDrag(token,{x:100,y:0})!==undefined || document.querySelector('[data-move-token]'))
      throw new Error('Free positioning unexpectedly prompted for a Move.')
    globalThis.game.combat={id:'fight',round:2,started:true,combatant:member,combatants:[member]}
    zoneUI.handleDrag(token,{x:100,y:0})
    const element = document.createElement('div')
    element.innerHTML = '<div class="message-content"><button data-resolution-pending>Confirm Reaction</button></div>'
    element.querySelector('button').onclick = event => event.target.remove()
    await cards.openCardPrompt({id:'response',visible:true,isContentVisible:true,
      getFlag:(_,key)=>key==='rollCard'?{name:'Reaction'}:undefined,renderHTML:async()=>element},true)
  }, newActor('character','Scout'))
  assert.equal(await page.locator('dialog:modal').count(),0)
  assert.equal(await page.locator('dialog[open]').count(),2)
  await page.getByRole('button',{name:'Confirm Reaction'}).click({timeout:3000})
  await page.locator('dialog[data-mutts-card]').waitFor({state:'detached',timeout:3000})
  await page.locator('dialog[data-move-token]').getByRole('button',{name:'Move',exact:true}).click({trial:true,timeout:3000})
})

test('Automatic Self Only validates a scene token and records the Actor exactly once', async t=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const {newActor}=await import('../../src/exchange.ts')
  const {tag}=await import('../../../companion/tests/activation-fixture.ts')
  const assets=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/roll-targets.js',import.meta.url)),name:'targetUI',formats:['iife']}}})
  await page.addScriptTag({content:assets[0].output[0].code})
  const result=await page.evaluate(({data,tags})=>{
    const actor={...data,uuid:'Actor.roller',name:'Courier',isOwner:true,documentName:'Actor',getFlag:()=>null,effects:[]}
    const token={uuid:'Scene.s.Token.a',name:'Courier',actor,actorLink:true,actorId:'roller',object:{isVisible:true},getFlag:()=>null}
    const other={...token,uuid:'Scene.s.Token.b'}
    globalThis.fromUuidSync=id=>[actor,token,other].find(row=>row.uuid===id)
    globalThis.game={user:{isGM:true,targets:new Set([{document:other}])},messages:[]}
    globalThis.canvas={scene:{tokens:[token,other]}}
    const controls=globalThis.targetUI.rollTargets(actor,()=>{})
    const entry={id:'probe',name:'Probe',function:'Reaction',tags}
    return controls.read({fn:'Reaction',selfTarget:true,effects:[],trigger:{source:token.uuid,recipients:[token.uuid]}},false,false,entry).targets
  },{data:newActor('character','Courier'),tags:['restriction.automatic','range.self-only','effect.recover','trigger.on-move'].map(id=>tag(id))})
  assert.deepEqual(result.map(t=>t.target),['Actor.roller'])
})

test('Paid Move refreshes both open controls after leaving, returning and losing the token', async t=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const {newActor}=await import('../../src/exchange.ts')
  const assets=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/zone-controls.js',import.meta.url)),name:'zoneUI',formats:['iife']}}})
  await page.addScriptTag({content:assets[0].output[0].code})
  await installZoneHooks(page)
  await page.evaluate(data=>{
    const {document}=globalThis
    const hooks={}
    globalThis.Hooks={on:(key,fn)=>{hooks[key]=fn}}
    const actor={...data,uuid:'Actor.roller',name:'Courier',isOwner:true,documentName:'Actor',getFlag:()=>null,effects:[]}
    const token={uuid:'Scene.s.Token.a',id:'a',name:'Courier',actor,flags:{mutts:{zone:2}},parent:{tokens:new Set(['a'])}}
    globalThis.fromUuidSync=()=>token
    const movement={pending:true,token:token.uuid,eventScope:'fight/2',from:2,to:3,paid:true}
    const message={isContentVisible:true,flags:{mutts:{movement}},id:'step'}
    const member={actor,token,id:'one'}
    const combat={id:'fight',round:2,started:true,combatant:member,combatants:[member]}
    globalThis.game={user:{isGM:true},combat,messages:new Map([['step',message]])}
    globalThis.startZones()
    for(const tag of ['div','dialog']){
      const panel=document.createElement(tag)
      panel.innerHTML='<div class="message-content"></div>'
      document.body.append(panel)
      hooks.renderChatMessageHTML(message,panel)
      if(tag==='dialog')panel.show()
    }
    globalThis.relocate=zone=>{
      if(zone===null)token.parent.tokens.clear()
      else token.flags.mutts.zone=zone
      hooks[zone===null?'deleteToken':'updateToken']()
    }
  },newActor('character','Courier'))
  for(const [zone,label] of [[2,'Complete Move'],[undefined,'Record Failure'],[5,'Record Failure'],[2,'Complete Move'],[null,'Record Failure']]){
    await page.evaluate(n=>globalThis.relocate(n),zone)
    await page.getByRole('button',{name:label,exact:true}).nth(1).waitFor({timeout:3000})
    assert.equal(await page.locator('dialog[open]').count(),1)
  }
})

test('Token HUD leaves Summons on sheets and allows pointer clicks only on editable Zones',async t=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const assets=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/zone-controls.js',import.meta.url)),name:'zoneUI',formats:['iife']
  }}})
  for(const theme of ['', 'crlngn-ui crlngn-combat-tracker']){
    const page=await browser.newPage()
    await page.setContent(`<body class="${theme}"><form id="token-hud" style="pointer-events:none">
      <div class="col left"><div class="attribute elevation"></div></div>
      <div class="col right"><button data-action="combat"></button></div></form></body>`)
    await page.addStyleTag({path:fileURLToPath(new URL('../../public/mutts.css',import.meta.url))})
    await page.addScriptTag({content:assets[0].output[0].code})
    await installZoneHooks(page)
    await page.evaluate(()=>{
      const scene={id:'map',tokens:[],regions:[]}
      const token={parent:scene,id:'owner',actor:{type:'character',isOwner:true},flags:{mutts:{zone:2}}}
      const hud={object:{document:token},element:globalThis.document.querySelector('#token-hud')}
      globalThis.canvas={tokens:{hud},scene}
      globalThis.game={user:{isGM:false},messages:[]}
      globalThis.Hooks={on(name,fn){if(name==='renderTokenHUD')globalThis.refreshHUD=()=>fn(hud)}}
      globalThis.startZones()
      globalThis.refreshHUD()
    })
    const pin=page.locator('#token-hud .mutts-zone')
    await page.evaluate(()=>new Promise(resolve=>globalThis.requestAnimationFrame(()=>resolve())))
    assert.equal(await pin.count(),0)
    await page.evaluate(()=>{
      const token=globalThis.canvas.tokens.hud.object.document
      const member={token,tokenId:token.id,id:'one',actor:token.actor}
      globalThis.game.combat={id:'fight',round:2,started:true,combatant:member,combatants:[member]}
      globalThis.refreshHUD()
    })
    await pin.click({timeout:3000})
    assert.equal(await page.locator('#mutts-zone-picker .curr').textContent(),'2')
    assert.equal(await page.locator('#token-hud .mutts-summons').count(),0)
    await page.evaluate(()=>{
      globalThis.document.querySelector('#mutts-zone-picker').remove()
      globalThis.canvas.scene.regions=[{testPoint:()=>true,flags:{mutts:{zone:3}}}]
      globalThis.canvas.scene.grid={size:100}
      globalThis.refreshHUD()
    })
    await page.waitForSelector('#token-hud [aria-disabled=true]',{timeout:3000})
    assert.equal(await pin.textContent(),'3')
    assert.equal(await pin.evaluate(b=>globalThis.getComputedStyle(b).pointerEvents),'none')
    await page.close()
  }
})

test('Detached Stationary Summon retains its last Zone across a gap and offers only Redeploy', async t=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const {newActor,newItem,readItem,itemSource}=await import('../../src/exchange.ts')
  const {tag}=await import('../../../companion/tests/activation-fixture.ts')
  const {emptyIndependentBuild}=await import('@mutts/core/domain/sheet')
  const entry=readItem(newItem('skill','Prism','Independent')).entry
  entry.entity=emptyIndependentBuild()
  entry.tags=['summon','detached','stationary'].map(id=>tag('independent.'+id))
  entry.tags.push(tag('independent.x-summon',{X:'Draining 5'}))
  await page.setContent('<div><button data-place="b" data-placement-item="Actor.a.Item.b"></button></div>'+
    '<div><button data-place="" data-placement-item="Actor.a.Item.b"></button></div>')
  const assets=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/zone-controls.js',import.meta.url)),name:'zoneUI',formats:['iife']
  }}})
  await page.addScriptTag({content:assets[0].output[0].code})
  await installZoneHooks(page)
  const actual=await page.evaluate(({root,item,id})=>{
    const prior={zone:2,children:{[id]:1}}
    const actor={...root,uuid:'Actor.a',documentName:'Actor',isOwner:true,
      getFlag:(_,key)=>key==='placements'?{battle:prior}:undefined}
    const child={...item,id:'b',uuid:'Actor.a.Item.b',actor,documentName:'Item',isOwner:true,getFlag(){}}
    actor.items=[child]
    actor.items.has=i=>i===child.id
    const regions=[1,2,4].map(zone=>({flags:{mutts:{zone}},testPoint:p=>Math.ceil(p.x/100)===zone}))
    const scene={id:'map',grid:{size:100},regions}
    const token={id:'t',uuid:'Token.t',parent:scene,name:'Prism',flags:{mutts:{independentItem:child.uuid}},
      width:1,height:1,x:0,y:0}
    scene.tokens=[token]
    const member={actor,id:'a'}
    const combat={id:'battle',started:true,round:3,scene,combatants:[member],combatant:member,getFlag(){}}
    globalThis.game={user:{isGM:false},combat,combats:[combat],actors:[],messages:[],
      settings:{get:()=>({colorScheme:{applications:'dark'}})}}
    globalThis.canvas={scene}
    globalThis.fromUuidSync=()=>child
    globalThis.Hooks={on(name,fn){if(name==='updateActor')globalThis.placement=z=>{prior.children[id]=z;fn()}}}
    globalThis.startZones()
    globalThis.placement(1)
    const drag=x=>globalThis.zoneUI.handleDrag(token,{x,y:0})!==false
    const gap=drag(200)
    token.x=200
    return [gap,drag(210),drag(0),drag(300)]
  },{root:newActor('character','Tester'),item:itemSource(entry,0),id:entry.id})
  assert.deepEqual(actual,[true,true,true,false])
  const dialog=page.locator('dialog[open]')
  assert.match(await dialog.innerText(),/Combat Zone 1 → 4/)
  assert.match(await dialog.innerText(),/Damage Value 0 → 5/)
  assert.equal(await dialog.getByText('Ordinary Move').count(),0)
  assert.ok(await dialog.getByRole('button',{name:'Redeploy',exact:true}).isEnabled())
  await dialog.getByRole('button',{name:'Cancel'}).click()
  assert.equal(await page.locator('[data-placement-action="Unsummon"]').count(),2)
  await page.evaluate(()=>globalThis.placement(null))
  await page.waitForSelector('[data-placement-action="Summon"]',{timeout:2000})
  assert.equal(await page.locator('[data-placement-action="Summon"]').count(),2)
})

test('Chat margins stay compact and Apply fills its row before and after moving the turn prompt',async t=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.setContent(`<style>h3,p{margin-block:2em}button{width:auto}</style>
    <article class="mutts-chat mc-flaws"><h3>Flaw Events</h3><p>Applied</p></article>
    <div class="mutts-turn-prompts"><dialog open class="mutts-prompt">
      <article class="mutts-chat" data-turn-review><div class="mc-action-body">
        <details class="mutts-adjustments"><summary>Adjustments</summary></details>
        <div>Damage Value</div><button>Apply</button>
      </div></article></dialog></div>`)
  for(const name of ['mutts','chat']){
    await page.addStyleTag({path:fileURLToPath(new URL('../../public/'+name+'.css',import.meta.url))})
  }
  for(const moved of [false,true]){
    const sizes=await page.evaluate(moved=>{
      const {document,getComputedStyle}=globalThis
      if(moved)document.body.append(document.querySelector('dialog'))
      const row=document.querySelector('.mc-action-body')
      return [row.lastElementChild.offsetWidth,row.firstElementChild.offsetWidth,
        ...Array.from(document.querySelectorAll('h3,p'),n=>getComputedStyle(n).margin)]
    },moved)
    assert.deepEqual(sizes,[sizes[1],sizes[1],'0px','0px'])
    assert.ok(sizes[0]>250)
  }
})
