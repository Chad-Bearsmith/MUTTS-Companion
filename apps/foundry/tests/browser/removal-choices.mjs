import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import { URL, fileURLToPath } from 'node:url'
import { build } from 'vite'
import { chromium } from 'playwright'

// SRD · Selections, Multiremoval, Automatic, Delay. No GM client or Observer access.
test('Players choose eligible conditions on visible tokens and lock them on use or on resolution', async (t) => {
  const entry = fileURLToPath(new URL('../../src/removal.js', import.meta.url))
  const [asset] = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, lib: { entry, name: 'surface', formats: ['iife'] } },
  })
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.route('https://review.test/', (route) =>
    route.fulfill({ body: '<main></main>', contentType: 'text/html' }),
  )
  await page.goto('https://review.test/')
  await page.addScriptTag({ content: asset.output[0].code })
  await page.evaluate(() => {
    const tokens = ['East', 'West'].map((name) => ({
      uuid: 'Scene.s.Token.' + name,
      name,
      getFlag: () => null,
      object: { isVisible: true },
      actor: { isOwner: false, uuid: 'Actor.' + name, testUserPermission: () => false },
    }))
    globalThis.game = { user: { id: 'player' } }
    globalThis.canvas = { scene: { tokens } }
    globalThis.ui = { notifications: { error: (text) => (globalThis.notice = text) } }
    const effects = ['Blind', 'Fatigue', 'Hidden'].map((name, i) => ({
      id: name,
      name,
      active: true,
      current: i + 5,
      kind: i === 2 ? 'Boon' : 'Bane',
      source: 'Private',
    }))
    const scope = () => ({ state: { effects } })
    const targets = tokens.map((t) => ({
      label: t.name,
      target: t.uuid,
      doc: { uuid: t.uuid, isOwner: false },
    }))
    const roll = { effects: [{ action: 'heal' }, { action: 'remove', removeKind: 'Bane' }] }
    const show = (node) => globalThis.document.querySelector('main').replaceChildren(node)
    globalThis.start = (options) => {
      const draw = () => picker.render({ ...roll, ...options }, targets, false)
      const picker = globalThis.surface.removalDeclaration({ uuid: 'Actor.hero' }, scope, draw)
      draw()
      show(picker.area)
      globalThis.finish = () => picker.snapshot('1234567890ABCDEF', targets, ['east', 'west'])
    }
    globalThis.late = () => {
      const msg = {
        id: '1234567890ABCDEF',
        getFlag: () => null,
        setFlag: (_, key, ids) => (globalThis.locked = { key, ids }),
      }
      show(
        globalThis.surface.confirmRemovals(
          msg,
          { ...roll, delay: { targets: 'later' } },
          'east',
          1,
          targets[0].doc,
          scope,
        ),
      )
      globalThis.change = () => effects[0].current++
    }
  })
  const check = (name) => page.getByRole('checkbox', { name, exact: true })
  const finish = async (counts) => {
    const result = await page.evaluate(() => globalThis.finish())
    assert.deepEqual(
      Object.values(result).map((row) => row[1].length),
      counts,
    )
    assert.doesNotMatch(JSON.stringify(result), /Blind|Fatigue|Hidden|Private|Actor|Token/)
    assert.doesNotMatch(await page.locator('main').innerText(), /Hidden|Private|Actor|Token/)
  }
  await page.evaluate(() => globalThis.start({}))
  await check('East · Blind').check()
  await check('East · Fatigue').check()
  assert.equal(await check('East · Blind').isChecked(), false)
  await finish([1, 0])
  await page.evaluate(() => globalThis.start({ multiremoval: true }))
  await check('East · Blind').check()
  await check('East · Fatigue').check()
  await check('West · Fatigue').check()
  await finish([2, 1])
  await page.evaluate(() => globalThis.start({ automatic: true }))
  assert.equal(await page.getByRole('checkbox').count(), 0)
  assert.equal(await page.getByText('Automatic · All 2').count(), 2)
  await finish([2, 2])
  await page.evaluate(() => globalThis.late())
  await check('Blind').check()
  await page.evaluate(() => globalThis.change())
  const confirm = page.getByRole('button', { name: 'Confirm Selections' })
  await confirm.click()
  await page.waitForFunction(() => globalThis.notice?.includes('Review the current conditions'))
  assert.equal(await page.evaluate(() => globalThis.locked), undefined)
  await confirm.click()
  await page.waitForFunction(() => globalThis.locked)
  const locked = await page.evaluate(() => globalThis.locked)
  assert.equal(locked.key, 'removals.east.1')
  assert.equal(locked.ids.length, 1)
  assert.match(locked.ids[0], /^[a-f0-9]{16}$/)
})

test('SRD 42 · a delayed Automatic Remove locks targets and picks in the release update before Reactions',async t=>{
  const {newActor,effectSource}=await import('../../src/exchange.ts')
  const {freezeTrigger}=await import('../../src/reaction-events.js')
  const data=newActor('character','Caster')
  data.effects.push(effectSource({id:globalThis.crypto.randomUUID(),kind:'Bane',name:'Blind',source:'Test',current:10,baseline:null,static:false,active:true}))
  const id='Scene.s.Token.a'
  const deferredTrigger=await freezeTrigger({id:'late'},{source:id,recipients:[id]})
  const {tag}=await import('../../../companion/tests/activation-fixture.ts')
  const entry=fileURLToPath(new URL('../../src/declarations.js',import.meta.url))
  const [asset]=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{entry,name:'api',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.route('https://review.test/',r=>r.fulfill({body:'<main></main>',contentType:'text/html'}))
  await page.goto('https://review.test/')
  await page.addScriptTag({content:asset.output[0].code})
  await page.evaluate(({data,tags,deferredTrigger})=>{
    const actor={...data,uuid:'Actor.caster',name:'Caster',isOwner:true,documentName:'Actor',getFlag:()=>null}
    const token={uuid:'Scene.s.Token.a',name:'Caster',actor,getFlag:()=>null}
    const combatants=new Map([['caster',{id:'caster',actor,token}]])
    combatants[globalThis.Symbol.iterator]=combatants.values
    const combat={started:true,round:3,id:'c',combatants,getFlag:()=>({caster:{count:globalThis.turnCount??0}})}
    globalThis.game={user:{isGM:true},messages:new Map([['move',{id:'move',flags:{mutts:{movement:{}}}}]]),combats:new Map([['c',combat]]),combat}
    globalThis.canvas={scene:{tokens:[token]}}
    globalThis.fromUuidSync=id=>id===actor.uuid?actor:token
    globalThis.ui={notifications:{error:text=>globalThis.failed=text}}
    const roll={fn:'Reaction',roller:actor.uuid,triggerMessage:'move',deferredTrigger,deferredTags:tags,automatic:true,delay:{when:'Next Turn',targets:'later',combat:'c',due:1,caster:'caster'},
      effects:[{action:'remove',removeKind:'Bane'}]}
    const message={id:'late',isAuthor:true,flags:{mutts:{rollCard:roll}},update:changes=>globalThis.changes=changes}
    globalThis.document.querySelector('main').append(globalThis.api.delayControl(message,roll))
  },{data,deferredTrigger,tags:['trigger.on-move','range.any','restriction.automatic','effect.remove-bane'].map(id=>tag(id))})
  assert.equal(await page.getByRole('button',{name:'Release Skill'}).count(),0)
  assert.match(await page.locator('main').innerText(),/1 Turn Remaining/)
  await page.evaluate(()=>{globalThis.turnCount=1;globalThis.document.querySelector('[data-delay-review]').dispatchEvent(new globalThis.Event('mutts-turn-refresh'))})
  await page.getByText('Automatic · All 1').waitFor({timeout:4000})
  assert.equal(await page.getByRole('button',{name:'Choose Targets'}).count(),0)
  assert.equal(await page.getByRole('button',{name:'Confirm Selections'}).count(),0)
  await page.getByRole('button',{name:'Release Skill'}).click({timeout:4000})
  await page.waitForFunction(()=>globalThis.failed||globalThis.changes,undefined,{timeout:4000})
  const {changes,failed}=await page.evaluate(()=>({changes:globalThis.changes,failed:globalThis.failed}))
  assert.equal(failed,undefined)
  assert.equal(changes['flags.mutts.rollCard.delay.released'],true)
  const [target]=changes['flags.mutts.rollCard.declaredTargets']
  assert.ok(target)
  assert.equal(changes['flags.mutts.rollCard.removals'][target][0].length,1)
  assert.equal(changes['flags.mutts.rollCard.linkTargets'][target],'all')
  assert.doesNotMatch(JSON.stringify(changes),/Blind|Scene\.s|Actor\.caster/)
})
