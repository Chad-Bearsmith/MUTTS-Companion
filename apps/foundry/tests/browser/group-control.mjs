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
