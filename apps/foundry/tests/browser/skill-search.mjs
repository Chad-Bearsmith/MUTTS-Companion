import assert from 'node:assert/strict'
import process from 'node:process'
import {test} from 'node:test'
import {fileURLToPath,URL} from 'node:url'
import {chromium} from 'playwright'

test('Skill search updates group counts, hiding empty groups until the filter clears', async t=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.route('http://sheet.test/',route=>route.fulfill({contentType:'text/html',body:`
    <section class="group"><div class="group-head"><span class="count">2</span></div>
    <article data-filter="ember lance"></article><article data-filter="frost"></article></section>
    <p data-empty>No results</p>`}))
  for(const file of ['sheet-state.js','wealth-input.js']){
    await page.route('http://sheet.test/'+file,route=>route.fulfill({
      contentType:'text/javascript',path:fileURLToPath(new URL('../../src/'+file,import.meta.url))
    }))
  }
  await page.goto('http://sheet.test/')
  const counts=await page.evaluate(async()=>{
    const {syncList}=await import('/sheet-state.js')
    const panel=globalThis.document.body
    return ['Ember','missing',''].map(term=>{
      syncList(panel,new Set(),term)
      return [panel.querySelector('.count').textContent,panel.querySelector('.group').hidden,panel.querySelector('[data-empty]').hidden]
    })
  })
  assert.deepEqual(counts,[['1',false,true],['0',true,false],['2',false,true]])
})
