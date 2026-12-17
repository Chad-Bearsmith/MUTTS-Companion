import assert from 'node:assert/strict'
import process from 'node:process'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { fileURLToPath, URL } from 'node:url'
import { chromium } from 'playwright'

test('Group Skill Roll follows the active GM through player list renders and minimized avatar mode',async t=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  page.setDefaultTimeout(4000)
  await page.route('http://sheet.test/',route=>route.fulfill({contentType:'text/html',body:`
    <style>
      #players {width:84px}
      #players-active {width:230px;pointer-events:all;overflow:hidden}
      .minimized:not(:hover) #players-active {width:44px}
      .player {display:flex;height:36px}
      .player-name {min-width:0;overflow:hidden}
      #players.crlngn-ui .players-list button {display:flex;justify-content:flex-start}
    </style>
    <div id="players"><div id="players-active" class="players-list">
      <div class="player" data-user-id="another"><span class="player-name">Other GM</span></div>
      <div class="player" data-user-id="me"><span class="player-name">A very long GM name that uses the entire row</span></div>
    </div></div>`}))
  for(const file of ['group-control.js','controls.js','icons.js']){
    await page.route('http://sheet.test/'+file,route=>route.fulfill({
      contentType:'text/javascript',path:fileURLToPath(new URL('../../src/'+file,import.meta.url))
    }))
  }
  await page.goto('http://sheet.test/')
  const css=await readFile(new URL('../../public/chat.css',import.meta.url),'utf8')
  await page.addStyleTag({content:'@layer system {'+css+'}'})
  const players=page.locator('#players')
  const render=isGM=>players.evaluate(async (list,isGM)=>{
    const {installGroupControl}=await import('/group-control.js')
    installGroupControl(list,{id:'me',isGM},list.classList.contains('crlngn-ui'),()=>list.dataset.open='yes')
  },isGM)
  await render(false)
  assert.equal(await page.locator('.mutts-group-control').count(),0)
  await render(true)
  await render(true)
  const button=page.getByRole('button',{name:'Group Skill Roll'})
  assert.equal(await button.count(),1)
  assert.equal(await button.evaluate(el=>el.parentElement.dataset.userId),'me')
  await button.click()
  assert.equal(await players.getAttribute('data-open'),'yes')
  await players.evaluate(el=>{el.className='crlngn-ui';delete el.dataset.open})
  await render(true)
  const centered=()=>button.evaluate(el=>globalThis.getComputedStyle(el).justifyContent)
  assert.equal(await centered(),'center')
  await players.evaluate(el=>el.classList.add('minimized'))
  await page.mouse.move(350,60)
  await render(true)
  await render(true)
  assert.equal(await button.count(),1)
  assert.equal(await button.getAttribute('id'),'mutts-group-tab')
  assert.equal(await centered(),'center')
  const edge=await page.locator('#players-active').boundingBox()
  const pos=await button.boundingBox()
  assert.equal(pos.x,edge.x+edge.width)
  await page.mouse.move(pos.x+12,pos.y+12,{steps:25})
  await page.mouse.click(pos.x+12,pos.y+12)
  assert.equal(await players.getAttribute('data-open'),'yes')
  await page.mouse.move(edge.x+10,pos.y+12)
  assert.equal(await button.getAttribute('id'),'mutts-group-roll')
  await render(false)
  assert.equal(await page.locator('.mutts-group-control').count(),0)
})
