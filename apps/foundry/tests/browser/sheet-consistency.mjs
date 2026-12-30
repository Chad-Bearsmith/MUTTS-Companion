import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import process from 'node:process'
import { test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { build } from 'vite'

const asset = path => readFile(new URL('../../public/'+path,import.meta.url),'utf8')

test('Build filters combine exact Function and trimmed text, and leave Flaws independent', async t => {
  const result = await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/build-tab.js',import.meta.url)),name:'buildUI',formats:['iife']}}})
  const browser = await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page = await browser.newPage()
  await page.setContent(`<section class="build-study">
    <button data-ledger="Skills">Skills</button><button data-ledger="Flaws">Flaws</button>
    <label><select data-build-function><option value="">All</option><option>Action</option></select></label>
    <label><span data-search-label></span><input data-build-search></label>
    <div data-kind="Skills" data-function="Action" data-text="Fire">Fire</div>
    <div data-kind="Skills" data-function="Reaction" data-text="Fire Guard">Fire Guard</div>
    <p data-build-empty><span></span><button data-clear-filters>Clear filters</button></p>
  </section>`)
  await page.addScriptTag({content:result[0].output[0].code})
  await page.evaluate(()=>globalThis.buildUI.bindBuild({},globalThis.document.body,{skillCount:2,flawCount:0},{}))
  const rows = page.locator('[data-kind]:visible')
  const filter = page.locator('[data-build-function]')
  await filter.selectOption('Action')
  await page.locator('[data-build-search]').fill('  FIRE  ')
  assert.deepEqual(await rows.allTextContents(),['Fire'])
  await page.locator('[data-build-search]').fill('Guard')
  assert.equal(await rows.count(),0)
  await page.locator('[data-clear-filters]').click()
  assert.equal(await rows.count(),2)
  await page.locator('[data-ledger="Flaws"]').click()
  assert.equal(await filter.isVisible(),false)
  assert.equal(await page.locator('[data-build-empty]').innerText(),'No flaws yet.')
})

test('narrow editor actions fit, resolved marks remain centered and Flaw Events have one arrow', async t=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const template=await asset('templates/builder.hbs')
  const footer=template.slice(template.indexOf('<footer>'),template.indexOf('</footer>')+9)
    .replaceAll('{{kind}}','Skill').replaceAll(/{{[^}]+}}/g,'')
  await page.setContent(`<div class="mutts-actor" style="container-type:inline-size;width:340px">
    <div class="item-builder">${footer}</div><div class="mutts-desk">
      <div class="build-entry"><label class="improvement-check"><input type="checkbox" checked><small>Resolved</small></label></div>
      <details class="mc-action"><summary>Declare a Flaw Event</summary></details>
    </div></div>`)
  for(const name of ['item-builder','build','chat'])await page.addStyleTag({content:await asset(name+'.css')})
  assert.deepEqual(await page.locator('footer button').allTextContents(),['','Cancel','Save'])
  assert.equal(await page.locator('footer [role=status]').count(),0)
  const remove=page.getByRole('button',{name:'Remove Skill',exact:true})
  assert.deepEqual(await page.locator('footer button').evaluateAll(buttons=>buttons.map(b=>b.offsetHeight)),[34,34,34])
  assert.equal((await remove.boundingBox()).width,34)
  assert.equal(await remove.getAttribute('title'),'Remove Skill')
  assert.equal(await remove.locator('[data-icon=trash]').count(),1)
  assert.ok(await page.locator('footer button').evaluateAll(buttons=>buttons.every(b=>{
    const center=e=>e.getBoundingClientRect().top+e.getBoundingClientRect().height/2
    return Math.abs(center(b)-center(buttons[0]))<1
  })))
  assert.ok(await page.locator('footer').evaluate(e=>e.scrollWidth<=e.clientWidth))
  assert.ok(await page.locator('footer button').evaluateAll(buttons=>buttons.every(b=>b.getBoundingClientRect().right<=b.closest('footer').getBoundingClientRect().right)))
  assert.ok(await page.locator('input').evaluate(el=>{
    const center=e=>e.getBoundingClientRect().top+e.getBoundingClientRect().height/2
    return Math.abs(center(el)-center(el.closest('.build-entry')))<=1
  }))
  assert.equal(await page.locator('summary').evaluate(e=>globalThis.getComputedStyle(e).listStyleType),'none')
})

test('Independent Health sits evenly between Place Token and Open Sheet', async t=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.setContent(`<div class="mutts-actor" style="container-type:inline-size">
    <div class="mutts-desk"><div class="skill"><div class="row">
      <button class="disclose">Prismling</button>
      <button class="minor place-token" data-place>+</button>
      <span class="total"><strong>20</strong><small>Health</small></span>
      <button class="roll" data-open-play>↗</button>
    </div></div></div></div>`)
  for(const name of ['sheet-interior','play-sheet'])await page.addStyleTag({content:await asset(name+'.css')})
  for(const width of [800,360]){
    await page.setViewportSize({width,height:260})
    for(const value of ['5','20','105']){
      const [left,right,gap]=await page.locator('.row').evaluate((row,value)=>{
        const score=row.querySelector('strong')
        score.textContent=value
        const range=score.ownerDocument.createRange()
        range.selectNodeContents(score)
        const text=range.getBoundingClientRect()
        return [text.left-row.querySelector('[data-place]').getBoundingClientRect().right,
          row.querySelector('[data-open-play]').getBoundingClientRect().left-text.right,
          parseFloat(globalThis.getComputedStyle(row).columnGap)]
      },value)
      assert.ok(Math.abs(left-right)<1 && left>=gap-1,`${width}px, Health ${value}, gaps ${left} and ${right}`)
    }
  }
})
