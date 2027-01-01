import {initiative,deploy} from './deploy'
import { classifyTextFiles, openTextFiles } from './sheet-actions'
import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

// Run with the Companion pointed at a local combat Worker. Both clients have isolated browser storage.
test.skip(!process.env.MUTTS_SHARED_TEST_URL, 'Requires the shared encounter service.')
test('two seats run initiative and resolve a paid Skill on one numbered enemy', async ({browser}) => {
  test.setTimeout(120000)
  const gm = await browser.newPage({viewport:{width:1024,height:800}})
  const playerContext = await browser.newContext({viewport:{width:320,height:800}})
  const player = await playerContext.newPage()
  const url = process.env.MUTTS_SHARED_TEST_URL!
  async function seed(page: Page, name: string, type: string, lines: string[]) {
    await page.goto(url)
    await page.getByLabel('Import TXT Sheets', {exact:true}).setInputFiles({name:name+'.txt', mimeType:'text/plain',
      buffer:Buffer.from([name, ...lines].join('\n'))})
    await openTextFiles(page)
    await page.getByRole('combobox',{name:'Sheet Type',exact:true}).selectOption(type)
    await page.getByRole('button',{name:'Import 1 Sheet',exact:true}).click()
    await page.getByRole('link',{name:'Combat Tracker',exact:true}).click()
  }
  await seed(gm,'Stone Hound [F Rank]','enemy',['• 50 Health','• 45 Stamina'])
  await seed(player,'Rowan [F Rank]','character',['• 50 Health','• 55 Stamina','• 55 Wear Down [Action] – [Attack] [Bludgeoning] [Fatigue] [2 Targets] [Exhausting 2] [3 Charges] [0]',
    '• 45 Sweep [Action] – [Attack] [2 Targets] [0]'])
  const button = (p: Page, name: string) => p.getByRole('button',{name,exact:true})
  await expect(button(gm,'Shared Combat')).toHaveCount(0)
  await expect(gm.getByLabel('Encounter Code')).toHaveCount(0)
  const headerButtons = (page: Page) => page.locator('.tracker-header button')
  await expect(headerButtons(gm)).toHaveText(['Host Encounter','Join Encounter'])
  await gm.screenshot({path:test.info().outputPath('tracker-header-desktop.png')})
  await button(gm,'Host Encounter').click()
  const code = 'test-' + crypto.randomUUID().slice(0,8)
  await gm.getByLabel('Encounter Code').fill(code)
  await button(gm,'Create Encounter').click()
  await expect(headerButtons(gm)).toHaveText(['Invite Players'])
  await button(gm,'Combat Settings').click()
  await gm.getByRole('radio',{name:'Manual'}).check()
  await button(gm,'Cancel').click()
  await button(gm,'Combat Settings').click()
  await expect(gm.getByRole('radio',{name:'Guided'})).toBeChecked()
  await gm.getByRole('radio',{name:'Guided'}).check()
  await button(gm,'Save').click()
  await expect(gm.getByRole('dialog')).toHaveCount(0)
  await button(gm,'Invite Players').click()
  await expect(gm.getByLabel('Encounter Code')).toHaveValue(code.toUpperCase())
  await expect(button(gm,'Copy Code')).toBeVisible()
  await gm.getByRole('link',{name:'← Local Tracker'}).click()
  await expect(button(gm,'Host Encounter')).toHaveCount(0)
  await expect(button(gm,'Join Encounter')).toHaveCount(0)
  await expect(headerButtons(gm)).toHaveText(['Resume Encounter'])
  await button(gm,'Resume Encounter').click()
  const frames: string[] = []
  let requests = 0
  let snapshots = 0
  player.on('websocket', ws => {
    if (new URL(ws.url()).pathname.startsWith('/rooms/')) ws.on('framereceived', f => frames.push(String(f.payload)))
  })
  player.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname.startsWith('/rooms/')) requests++
    if (req.method() === 'GET' && url.searchParams.has('since')) snapshots++
  })
  await button(gm,'Add Enemies').click()
  await expect(button(gm,'Add Enemies')).toBeFocused()
  const addButton = await button(gm,'Add Enemies').boundingBox()
  const addForm = await gm.getByRole('combobox', {name:'Enemy Sheet',exact:true}).boundingBox()
  expect(addForm!.y).toBeGreaterThanOrEqual(addButton!.y + addButton!.height)
  await gm.getByLabel('Quantity').fill('2')
  await expect(gm.getByLabel('Initiative',{exact:true})).toHaveCount(0)
  await button(gm,'Add to Combat').click()
  await expect(gm.locator('.shared-row')).toHaveCount(2)
  await button(player,'Host Encounter').click()
  await player.getByLabel('Encounter Code').fill(code)
  await button(player,'Create Encounter').click()
  await expect(player.getByRole('alert')).toContainText('already in use')
  await expect(player.getByLabel('Encounter Code')).toHaveValue(code)
  await button(player,'Cancel').click()
  await expect(button(player,'Resume Encounter')).toHaveCount(0)
  await button(player,'Join Encounter').click()
  const field = player.getByLabel('Encounter Code')
  await expect(field).toBeFocused()
  await field.fill('!')
  await button(player,'Join').click()
  await expect(player.getByRole('alert')).toContainText('3–24')
  await button(player,'Cancel').click()
  await expect(field).toHaveCount(0)
  await expect(button(player,'Join Encounter')).toBeFocused()
  await button(player,'Join Encounter').click()
  await player.screenshot({path:test.info().outputPath('tracker-join-phone.png')})
  expect(await player.evaluate(() => [...document.querySelectorAll('body *')]
    .filter(el => el.getBoundingClientRect().right > innerWidth + 1)
    .map(el => el.tagName + '.' + el.className + ' ' + el.textContent?.trim().slice(0,80)))).toEqual([])
  expect(await player.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await field.fill(code)
  await button(player,'Join').click()
  await player.getByRole('link',{name:'← Local Tracker'}).click()
  await button(player,'Join Encounter').click()
  await field.fill(code.toUpperCase())
  await button(player,'Join').click()
  await expect(headerButtons(player)).toHaveText(['Join'])
  await button(player,'Combat Settings').click()
  const guided = player.getByRole('radio',{name:'Guided'})
  await expect(guided).toBeChecked()
  await expect(guided).toBeDisabled()
  await expect(button(player,'Save')).toHaveCount(0)
  await player.keyboard.press('Escape')
  expect(snapshots).toBe(0)
  await headerButtons(player).click()
  await expect(player.getByLabel('Initiative',{exact:true})).toHaveCount(0)
  await button(player,'Join Encounter').click()
  await expect(gm.locator('.shared-row')).toHaveCount(3)
  await expect(headerButtons(player)).toHaveCount(0)
  await expect(button(player,'Edit Initiative')).toHaveCount(0)
  const foe = (page: Page) => page.getByRole('article',{name:'Stone Hound [F Rank] 1',exact:true})
  await expect(foe(gm).getByText('Defeat Threshold', {exact:false})).toBeVisible()
  await expect(foe(gm).getByText('Action Point Threshold', {exact:false})).toBeVisible()
  await expect(foe(player).getByRole('spinbutton',{name:'Action Points',exact:true})).toBeDisabled()
  await expect(foe(gm).getByRole('button',{name:'Increase Action Points',exact:true})).toBeDisabled()
  await expect(foe(player).getByRole('spinbutton',{name:'Action Points',exact:true})).toHaveValue('0')
  await foe(gm).getByRole('button',{name:'Increase Damage Value',exact:true}).click()
  await expect(foe(player).getByRole('spinbutton',{name:'Damage Value',exact:true})).toHaveValue('1')
  await expect.poll(() => frames.some(frame => 'ready' in JSON.parse(frame))).toBe(true)
  await expect.poll(() => frames.filter(frame=>JSON.parse(frame).put).length).toBeGreaterThan(0)
  const idleRequests = requests, idleFrames = frames.length
  // A visible player must remain silent across two former polling intervals.
  await new Promise(resolve => setTimeout(resolve, 6500))
  expect(requests).toBe(idleRequests)
  expect(frames.length).toBe(idleFrames)
  await button(gm,'Start Combat').click()
  await gm.getByLabel('D100 Rowan [F Rank]',{exact:true}).fill('35')
  for(const n of [1,2])await gm.getByLabel('D100 Stone Hound [F Rank] '+n,{exact:true}).fill('32')
  await gm.getByRole('checkbox',{name:'Surprise Turn for Rowan [F Rank]'}).check()
  await player.context().setOffline(true)
  await expect(player.getByRole('status')).toContainText('Offline')
  await button(gm,'Confirm & Start Combat').click()
  await expect(gm.locator('.shared-turn')).toContainText('Rowan')
  await player.context().setOffline(false)
  await expect(player.locator('.shared-turn')).toContainText('Rowan')
  // Hold the GM's first HTTP acknowledgement while the socket already
  // presents the next deployment. The new dialog must wait for the lock.
  let acknowledge!: () => void
  const held = new Promise<void>(resolve => { acknowledge = resolve })
  await gm.route('**/rooms/*?changes=1', async route => {
    const response = await route.fetch()
    await held
    await route.fulfill({response})
  }, {times:1})
  await button(player,'Confirm Deployment').click()
  await button(gm,'End Turn').click()
  try {
    await expect(button(gm,'Confirm Deployment')).toBeVisible()
    await expect(button(gm,'Confirm Deployment')).toBeDisabled()
  } finally { acknowledge() }
  for (let i=0;i<2;i++){await button(gm,'Confirm Deployment').click();await button(gm,'End Turn').click()}
  await expect(player.locator('.shared-turn')).toContainText('Surprise')
  await player.getByLabel('D100',{exact:true}).fill('80')
  await button(player,'Add Action Points').click()
  const move=button(player,'Move Rowan [F Rank]')
  await move.click()
  await expect(button(player,'Destination 3')).toBeDisabled()
  await button(player,'Destination 2').click()
  await button(player,'Cancel').click()
  await expect(move).toHaveText('1')
  await move.click()
  await button(player,'Destination 2').click()
  await button(player,'Move').click()
  await expect(move).toHaveText('2')
  await expect(button(gm,'Move Rowan [F Rank]')).toHaveText('2')
  await button(gm,'End Turn').click()
  await button(player,'Later').click()
  await expect(player.locator('.shared-turn')).toContainText('Normal Round')
  const turns = frames.map(f => JSON.parse(f)).filter(msg => msg.put?.some(([key]: [string]) => key === 'turn'))
  expect(turns.some(msg => msg.put.length === 1 && !msg.remove.length)).toBe(true)
  await player.getByRole('link',{name:/Rowan.*Character/}).click()
  await expect(player.getByRole('link',{name:'← Shared Encounter',exact:true})).toBeVisible()
  const ap = player.getByLabel('Action Points',{exact:true})
  await ap.fill('3')
  const card = player.locator('.skill-card').filter({hasText:'Wear Down'})
  await card.locator('.sheet-item > summary').click()
  await card.getByRole('button',{name:/^Use /}).click()
  await button(player,'Choose Stunt Tags…').click()

  const picker = player.getByRole('dialog').getByRole('region',{name:'Choose a temporary Tag'})
  await picker.getByLabel('Temporary Tag',{exact:true}).selectOption('damage.fire')
  await picker.getByRole('button',{name:'Add Tag',exact:true}).click()
  await button(player,'Done').click()
  await expect(button(player,'Pay Cost')).toBeDisabled()
  await player.getByRole('dialog').getByRole('group',{name:'Choose Damage'}).getByRole('button',{name:/^Fire/}).click()
  await player.getByRole('dialog').getByRole('button',{name:'Choose Targets'}).click()
  for(const n of [2,1])await player.getByRole('dialog').getByRole('checkbox',{name:'Stone Hound [F Rank] '+n,exact:true}).check()
  await expect(player.getByRole('dialog').getByRole('checkbox',{name:'Rowan [F Rank]',exact:true})).toBeDisabled()
  await button(player,'Confirm').click()
  await player.locator('.roll-dice input').fill('23')
  await button(player,'Pay Cost').click()
  await expect(ap).toHaveValue('1')
  await player.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click()
  await player.reload()
  await card.locator('.sheet-item > summary').click()
  await card.getByRole('button',{name:/^1 pending use/}).click()
  await player.locator('.pending-list button').click()
  await expect(player.locator('.roll-receipt')).toContainText('12 DoS')
  await expect(player.getByRole('dialog').locator('.fdos-outcomes')).toContainText('12 Damage')
  await expect(player.getByRole('dialog').locator('.fdos-outcomes')).toContainText('Magnitude 3')
  await button(player,'Apply All Effects').click()
  await expect(player.getByRole('dialog').getByText('1 of 2 Resolved')).toBeVisible()
  await player.reload()
  await card.locator('.sheet-item > summary').click()
  await card.getByRole('button',{name:/^1 pending use/}).click()
  await player.locator('.pending-list button').click()
  await expect(player.locator('.roll-receipt')).toContainText('12 DoS')
  await expect(player.getByRole('spinbutton',{name:'Opposing Final DoS'})).toHaveCount(0)
  await button(gm,'Combat Settings').click()
  await gm.getByRole('radio',{name:'Manual'}).check()
  await button(gm,'Save').click()
  await player.locator('.recipient-form').getByRole('spinbutton',{name:'Opposing Final DoS'}).fill('13')
  await expect(player.getByRole('dialog').locator('.fdos-outcomes')).toContainText('Failed')
  await button(player,'Apply All Effects').click()
  await expect(card.getByRole('status')).toContainText('Stone Hound [F Rank] 2')
  await expect(card.getByRole('status')).toContainText('Stone Hound [F Rank] 1')
  await expect(ap).toHaveValue('1')
  const sweep = player.locator('.skill-card').filter({hasText:'Sweep'})
  await sweep.locator('.sheet-item > summary').click()
  await sweep.getByRole('button',{name:/^Use /}).click()
  await player.getByRole('dialog').getByRole('button',{name:'Choose Targets'}).click()
  for (const n of [1,2]) await player.getByRole('dialog').getByRole('checkbox',{name:'Stone Hound [F Rank] ' + n,exact:true}).check()
  await button(player,'Confirm').click()
  await player.locator('.roll-dice input').fill('12')
  await player.getByRole('dialog').getByRole('button',{name:'Pay Cost',exact:true}).click()
  await expect(sweep.getByRole('status')).toContainText('Stone Hound [F Rank] 1, Stone Hound [F Rank] 2')
  await expect(ap).toHaveValue('0')
  for (const [n,count] of [[2,1],[1,0]]) {
    await gm.getByRole('link',{name:new RegExp('Stone Hound.*'+n+' Enemy')}).click()
    await gm.getByRole('link',{name:'Effects',exact:true}).click()
    if(count)  await gm.locator('.source-group-head').filter({hasText:'Fatigue'}).click()
    await expect(gm.getByRole('group',{name:'Fatigue',exact:true})).toHaveCount(count)
    await gm.getByRole('link',{name:'← Shared Encounter',exact:true}).click()
  }
  await player.getByRole('link',{name:'← Shared Encounter',exact:true}).click()
  expect(await player.evaluate(() => [...document.querySelectorAll('body *')]
    .filter(el => el.getBoundingClientRect().right > innerWidth + 1)
    .map(el => el.tagName + '.' + el.className + ' ' + el.textContent?.trim().slice(0,80)))).toEqual([])
  expect(await player.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await Promise.all([gm.screenshot({path:test.info().outputPath('gm.png')}),player.screenshot({path:test.info().outputPath('player.png')})])
  const local = await player.context().newPage()
  await local.goto(new URL('#/library/combat',url).href)
  await expect(button(local,'Resume Encounter')).toBeVisible()
  await expect(button(local,'Host Encounter')).toHaveCount(0)
  await local.context().setOffline(true)
  await expect(button(local,'Resume Encounter')).toBeVisible()
  await local.context().setOffline(false)
  await button(gm,'End Shared Encounter').click()
  await gm.getByRole('dialog').getByRole('button',{name:'End Shared Encounter'}).click()
  await expect(button(gm,'Host Encounter')).toBeVisible()
  await expect(button(local,'Join Encounter')).toBeVisible()
  await expect(button(local,'Resume Encounter')).toHaveCount(0)
  await local.close()
  await player.bringToFront()
  await expect(player.locator('.shared-tracker [role=status]')).toContainText('ended')
  await gm.close()
  await playerContext.close()
})

test('only the GM advances and a retried turn advances exactly once', async ({request}) => {
  const api = process.env.MUTTS_SHARED_TEST_API
  test.skip(!api, 'Requires the combat service address.')
  const gm = {Authorization: 'Bearer ' + crypto.randomUUID()}
  const guest = {Authorization: 'Bearer ' + crypto.randomUUID()}
  const created = await request.post(api + '/rooms', {headers:gm})
  expect(created.ok()).toBe(true)
  const {id} = await created.json()
  const endpoint = api + '/rooms/' + id
  const write = (headers: typeof gm, revision: number, command: object) => request.post(endpoint, {headers, data:{revision, command}})
  const {emptySheet} = await import('@mutts/core/domain/sheet')
  try {
    const sheet = {id:crypto.randomUUID(),name:'Scout',sheet:emptySheet()}
    const added = await write(guest,1,{type:'add',sheet,initiative:12,quantity:1})
    expect(added.ok()).toBe(true)
    const view = await added.json()
    expect(view.gm).toBe(false)
    expect(view.owned).toEqual([view.actors[0].id])
    const add = {type:'add', sheet:{...sheet, id:crypto.randomUUID()}, initiative:10, quantity:1}
    expect((await write(guest,2,add)).status()).toBe(400)
    expect((await write(gm,2,{...add,quantity:2})).status()).toBe(400)
    expect((await write(guest,2,{type:'advance'})).ok()).toBe(false)
    expect((await write(gm,2,{type:'advance'})).ok()).toBe(false)
    const start={type:'order',mode:'start',entries:[{id:view.actors[0].id,initiative:12,tie:0,surprise:false,revision:1}]}
    expect((await write(guest,2,start)).ok()).toBe(false)
    const attempted = await Promise.all([write(gm,2,start),write(gm,2,start)])
    expect(attempted.map(r=>r.status()).sort()).toEqual([200,409])
    const current = await (await request.get(endpoint,{headers:gm})).json()
    expect(current.round).toBe(1)
    expect(current.turn).toBe(view.actors[0].id)
    expect((await write(guest,3,{type:'end'})).ok()).toBe(false)
    const hosted = await (await write(gm,3,add)).json()
    expect(hosted.hostCharacterIds).toEqual([add.sheet.id])
    expect((await write(gm,4,add)).status()).toBe(400)
    expect((await write(guest,4,{type:'remove', id:hosted.actors[1].id})).status()).toBe(400)
    const guestView = await (await request.get(endpoint,{headers:guest})).json()
    expect(guestView.owned).toEqual(view.owned)
    expect(JSON.stringify(guestView)).not.toContain(add.sheet.id)
  } finally {
    const current = await (await request.get(endpoint,{headers:gm})).json()
    await write(gm,current.revision,{type:'end'})
  }
})

test('reusing a code creates an isolated encounter and preserves collision ownership', async ({request}) => {
  const api = process.env.MUTTS_SHARED_TEST_API
  test.skip(!api, 'Requires the combat service address.')
  const code = 'test-' + crypto.randomUUID().slice(0,8)
  const url = api + '/rooms/by-code/' + code
  const seats = [crypto.randomUUID(), crypto.randomUUID()].map(key => ({Authorization:'Bearer ' + key}))
  expect((await request.get(url,{headers:seats[0]})).status()).toBe(404)
  const attempts = await Promise.all(seats.map(headers => request.post(url,{headers})))
  expect(attempts.map(r => r.status()).sort()).toEqual([200,409])
  const winner = attempts.findIndex(r => r.ok())
  const {id} = await attempts[winner].json()
  const end = (id: string, index: number) => request.post(api + '/rooms/' + id,{
    headers:seats[index],data:{revision:1, command:{type:'end'}}
  })
  expect((await (await request.post(url,{headers:seats[winner]})).json()).id).toBe(id)
  expect((await end(id,winner)).ok()).toBe(true)
  expect((await request.get(url,{headers:seats[winner]})).status()).toBe(404)
  const next = await (await request.post(url,{headers:seats[1-winner]})).json()
  try {
    expect(next.id).not.toBe(id)
    expect((await request.get(api + '/rooms/' + id,{headers:seats[winner]})).status()).toBe(404)
    expect((await end(id,winner)).status()).toBe(404)
    expect((await (await request.get(url,{headers:seats[winner]})).json()).view.gm).toBe(false)
  } finally { expect((await end(next.id,1-winner)).ok()).toBe(true) }
})

test('a hosted player resolves Remove on the shared zone and both seats see the result', async ({ browser }) => {
  test.skip(!process.env.MUTTS_SHARED_TEST_URL)
  test.setTimeout(120_000)
  const gm = await browser.newPage(), player = await browser.newPage({viewport:{width:390,height:800}})
  gm.setDefaultTimeout(15_000)
  player.setDefaultTimeout(15_000)
  const button = (p:Page,name:string)=>p.getByRole('button',{name,exact:true})
  const base=process.env.MUTTS_SHARED_TEST_URL!
  const code='Zone'+crypto.randomUUID().slice(0,7)
  const back=async(p:Page)=>{await p.getByRole('link',{name:'← Shared Encounter',exact:true}).click()}
  try {
    await gm.goto(base);await gm.getByRole('link',{name:'Environmental Zones',exact:true}).click()
    await gm.getByLabel('Environmental Zone Name').fill('Cold Ground');await button(gm,'Create').click()
    await expect(gm.getByRole('heading',{name:'Cold Ground'})).toBeVisible()
    await gm.getByRole('link',{name:'Combat Tracker',exact:true}).click()
    await button(gm,'Host Encounter').click();await gm.getByLabel('Encounter Code').fill(code);await button(gm,'Create Encounter').click()
    await expect(gm.getByRole('region',{name:'Shared Combat Tracker'})).toBeVisible()
    await expect(button(gm,'End Shared Encounter')).toBeVisible()
    await button(gm,'Add').click();await button(gm,'Add to Encounter').click()
    await gm.getByRole('link',{name:'Cold Ground',exact:true}).click()
    await button(gm,'Edit Portrait').click()
    const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII='
    await gm.getByLabel('Portrait File').setInputFiles({name:'ice.png',mimeType:'image/png',buffer:Buffer.from(pixel,'base64')})
    await button(gm,'Apply Portrait').click()
    await expect(button(gm,'Edit Portrait').locator('img')).toBeVisible()
    const coverage=gm.getByRole('checkbox',{name:'Combat Zone 2',exact:true});await coverage.click();await expect(coverage).toBeChecked()
    const interact=gm.getByLabel('Interactable');await interact.click();await expect(interact).toBeChecked()
    await button(gm,'Add Bane').click();await gm.getByRole('combobox',{name:'Bane',exact:true}).selectOption('condition.bane.fatigue')
    await gm.getByLabel('Magnitude',{exact:true}).fill('10');await button(gm,'Add Bane').click();await expect.poll(async()=>await button(gm,'Increase Fatigue').count() ? 'Saved' : (await gm.getByRole('alert').allTextContents()).join(' / '),{timeout:15000}).toBe('Saved')
    await back(gm)
    await player.goto(base);await player.getByLabel('Import TXT Sheets',{exact:true}).setInputFiles({name:'Rowan.txt',mimeType:'text/plain',buffer:Buffer.from('Rowan\n• 50 Health\n• 50 Stamina\n• Shelter [Passive] – Magnitude 5 [Reduce Environmental Bane]\n• Tireless [Passive] – Magnitude 3 [Reduce Fatigue]\n• 55 Dispel [Action] – [Remove Bane] [0]')})
    await openTextFiles(player)
    await player.getByRole('combobox',{name:'Sheet Type',exact:true}).selectOption('character');await button(player,'Import 1 Sheet').click()
    await player.getByRole('link',{name:'Combat Tracker',exact:true}).click();await button(player,'Join Encounter').click();await player.getByLabel('Encounter Code').fill(code);await button(player,'Join').click()
    const shared=player.getByRole('region',{name:'Shared Combat Tracker'})
    await shared.getByRole('button',{name:'Join',exact:true}).click()
    await shared.getByRole('button',{name:'Join Encounter',exact:true}).click()
    await expect(shared.getByRole('article',{name:'Rowan'})).toBeVisible()
    await expect(player.locator('.zone-summary img')).toHaveAttribute('src','data:image/png;base64,'+pixel)
    await player.getByRole('link',{name:'Cold Ground',exact:true}).click()
    await expect(player.locator('.sheet-portrait img')).toBeVisible()
    await expect(button(player,'Edit Portrait')).toHaveCount(0)
    await expect(button(player,'Cold Ground')).toHaveCount(0)
    await back(player)
    await initiative(gm,['Rowan'])
    await deploy(player)
    await expect(gm.getByRole('article',{name:'Rowan'})).toContainText('Fatigue 10 → 2')
    for (const seat of [player, gm]) await expect(button(seat,'Move Rowan')).toHaveText('2')
    await expect(button(player,'Increase Action Points')).toBeDisabled()
    await button(gm,'End Turn').click()
    await player.getByLabel('D100',{exact:true}).fill('35')
    await button(player,'Add Action Points').click()
    await expect(button(player,'Move Rowan')).toBeEnabled()
    await player.getByRole('link',{name:/Rowan/}).click()
    const card=player.locator('.skill-card').filter({has:player.locator('.entry-title',{hasText:'Dispel'})})
    await card.locator('.sheet-item > summary').click();await card.getByRole('button',{name:/^Use /}).click()
    await button(player,'Choose Targets').click()
    await player.getByRole('checkbox',{name:'Cold Ground',exact:true}).check()
    await button(player,'Confirm').click()
    await player.getByRole('checkbox',{name:'Cold Ground · Fatigue'}).check()
    await player.locator('.roll-dice input').fill('32')
    await button(player,'Pay Cost').click()
    await button(player,'Apply Reduction').click()
    await expect(card.getByRole('status')).toContainText('10 → 5')
    await expect(gm.getByRole('article',{name:'Rowan'})).toContainText('Fatigue 5 → 0')
    await button(gm,'Remove Cold Ground from Encounter').click();await expect(gm.getByRole('article',{name:'Rowan'})).not.toContainText('Fatigue')
  } finally {
    if (!gm.isClosed()) {
      const room = await gm.evaluate(() => localStorage.getItem('mutts.shared-combat.room'))
      const seat = await gm.evaluate(() => localStorage.getItem('mutts.shared-combat.seat'))
      if (room && seat && process.env.MUTTS_SHARED_TEST_API) {
        const url = process.env.MUTTS_SHARED_TEST_API + '/rooms/' + room
        const headers = { Authorization: 'Bearer ' + seat }
        const current = await gm.request.get(url, { headers })
        if (current.ok()) {
          const { revision } = await current.json()
          await gm.request.post(url, { headers, data: { revision, command: { type: 'end' } } })
        }
      }
    }
    await gm.close();await player.close()
  }
})

test('the host adds multiple distinct Characters while joined players keep their own seat', async ({browser}) => {
  const url = process.env.MUTTS_SHARED_TEST_URL!
  const host = await browser.newPage({viewport:{width:320,height:800}})
  const player = await browser.newPage()
  const button = (p: Page, name: string) => p.getByRole('button', {name, exact:true})
  const code = 'test-' + crypto.randomUUID().slice(0,8)
  for (const [page, names] of [[host,['Ada','Zed']], [player,['Lou']]] as const) {
    await page.goto(url)
    await page.getByLabel('Import TXT Sheets', {exact:true}).setInputFiles(names.map(name => ({
      name: name + '.txt', mimeType:'text/plain', buffer:Buffer.from(name + '\n• 50 Health\n• 50 Stamina'),
    })))
    await classifyTextFiles(page, names.map(() => 'character'))
    await button(page,names.length === 1 ? 'Import 1 Sheet' : 'Import 2 Sheets').click()
    await page.getByRole('link',{name:'Combat Tracker',exact:true}).click()
  }
  await button(host,'Host Encounter').click()
  await host.getByLabel('Encounter Code').fill(code)
  await button(host,'Create Encounter').click()
  await expect(button(host,'Invite Players')).toBeVisible()
  try {
    await button(player,'Join Encounter').click()
    await player.getByLabel('Encounter Code').fill(code)
    await button(player,'Join').click()
    await player.locator('.tracker-header').getByRole('button',{name:'Join',exact:true}).click()
    await button(player,'Join Encounter').click()
    await expect(host.locator('.shared-row')).toHaveCount(1)
    await expect(button(player,'Add Characters')).toHaveCount(0)
    await expect(button(player,'Join')).toHaveCount(0)
    const picker = host.getByRole('combobox',{name:'Character Sheet',exact:true})
    for (const [n,name] of ['Ada','Zed'].entries()) {
      await button(host,'Add Characters').click()
      await expect(picker.locator('option')).toHaveText(n ? ['Zed'] : ['Ada','Zed'])
      await expect(host.getByLabel('Quantity')).toHaveCount(0)
      await expect(host.getByLabel('Initiative',{exact:true})).toHaveCount(0)
      if (!n) for (const width of [320,1024]) {
        await host.setViewportSize({width,height:800})
        expect(await host.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
        await host.locator('.shared-tracker').screenshot({path:test.info().outputPath('host-' + width + '.png')})
      }
      await button(host,'Add to Combat').click()
      await expect(player.getByRole('article',{name,exact:true})).toBeVisible()
      await expect(picker).toHaveCount(0)
    }
    await expect(button(host,'Add Characters')).toBeDisabled()
    await host.reload()
    await expect(host.locator('.shared-row')).toHaveCount(3)
    await expect(button(host,'Add Characters')).toBeDisabled()
    const ap=(p:Page)=>p.getByRole('article',{name:'Zed',exact:true}).getByLabel('Action Points',{exact:true})
    await expect(ap(host)).toBeDisabled()
    await expect(ap(player)).toHaveValue('0')
    await button(host,'Start Combat').click()
    await host.getByRole('combobox',{name:'Entry',exact:true}).selectOption('manual')
    await expect(button(host,'Confirm & Start Combat')).toBeDisabled()
    for(const [name,score] of [['Lou','0'],['Ada','10'],['Zed','11']]){
      await host.locator('.shared-order-row').filter({hasText:name}).getByLabel('Initiative',{exact:true}).fill(score)
    }
    await button(host,'Confirm & Start Combat').click()
    await expect(host.locator('.shared-turn')).toContainText('Zed’s Turn')
    await button(host,'Confirm Deployment').click()
    const ada = (p: Page) => p.getByRole('article',{name:'Ada',exact:true})
    await expect(ada(player).getByRole('link')).toHaveCount(0)
    await expect(ada(player).getByLabel('Action Points',{exact:true})).toBeDisabled()
    await expect(ada(host).getByRole('button',{name:'Increase Action Points'})).toBeDisabled()
    await expect(ada(player).getByLabel('Action Points',{exact:true})).toHaveValue('0')
    const damage=(p:Page)=>ada(p).getByLabel('Damage Value',{exact:true})
    await ada(host).getByRole('button',{name:'Increase Damage Value'}).click()
    await expect(damage(player)).toHaveValue('1')
    let release!:()=>void
    const delivered=new Promise<void>(resolve=>{release=resolve})
    await host.route('**/*returns=1&state=1',async route=>{
      await delivered
      await route.abort()
    },{times:1})
    await button(host,'Remove Ada').click()
    await host.getByRole('dialog').getByRole('button',{name:'Remove',exact:true}).click()
    await expect(ada(player)).toHaveCount(0)
    await button(host,'Add Characters').click()
    try {
      await expect(picker.locator('option')).toHaveText(['Ada'])
      await expect(host.getByText('Saving combat progress…')).toBeVisible()
      await expect(button(host,'Add to Combat')).toBeDisabled()
    } finally { release() }
    await expect(host.getByText('Combat progress could not be saved.',{exact:false})).toBeVisible()
    await expect(button(host,'Add to Combat')).toBeDisabled()
    await button(host,'Retry').click()
    await button(host,'Add to Combat').click()
    await expect(damage(player)).toHaveValue('1')
    await expect(damage(host)).toHaveValue('1')
    await expect(ada(player).getByLabel('Action Points',{exact:true})).toHaveValue('0')
    await expect(host.locator('.shared-order-row')).toHaveCount(1)
    await host.getByLabel('D100 Ada',{exact:true}).fill('12')
    await button(host,'Save Initiative').click()
    await expect(host.locator('.shared-turn')).toContainText('Ada · Deployment')
    await deploy(host,3)
    await expect(button(player,'Move Ada')).toHaveText('3')
    await expect(host.locator('.shared-turn')).toContainText('Zed’s Turn')
    await expect(player.locator('.combat-initiative')).toHaveText(['38','11','0'])
    await button(host,'End Turn').click()
    await expect(host.getByRole('dialog',{name:'End of Turn'})).toHaveCount(0)
    await expect(ap(player)).toHaveValue('0')
    await expect(player.locator('.shared-turn')).toContainText('Lou’s Turn')
  } finally {
    await button(host,'End Shared Encounter').click()
    await host.getByRole('dialog').getByRole('button',{name:'End Shared Encounter'}).click()
    await expect(button(host,'Host Encounter')).toBeVisible()
    await host.close()
    await player.close()
  }
})

test('hosted Activated Boons cannot spend AP while staging and still activate on Deployment',async ({request})=>{
  const api = process.env.MUTTS_SHARED_TEST_API
  test.skip(!api, 'Requires the combat service address.')
  const {example} = await import('../activation-fixture')
  const gm = {Authorization: 'Bearer ' + crypto.randomUUID()}
  const player = {Authorization: 'Bearer ' + crypto.randomUUID()}
  const created = await request.post(api + '/rooms', {headers:gm})
  expect(created.ok()).toBe(true)
  const endpoint = api + '/rooms/' + (await created.json()).id
  const write = (revision:number,command:object) => request.post(endpoint,{headers:player,data:{revision,command}})
  try {
    const sheet = example()
    const added = await write(1,{type:'add',sheet,initiative:10,quantity:1})
    expect(added.ok()).toBe(true)
    const [actor] = (await added.json()).actors
    const id = actor.id
    const choice = {skill:sheet.sheet.skills[1].id,pool:'parent',selected:sheet.play.root.effects.slice(2).map(e=>e.id)}
    const enabled = await write(2,{type:'activation',id,revision:actor.revision,choice})
    expect(enabled.ok()).toBe(false)
    expect(actor.play.root.ap).toBe(0)
    const declaration = {pool:'parent',selected:[sheet.play.root.effects[0].id]}
    expect((await write(2,{type:'position',position:2,id})).ok()).toBe(false)
    const start=await request.post(endpoint,{headers:gm,data:{revision:2,command:{type:'order',mode:'start',
      entries:[{id,revision:actor.revision,initiative:10,tie:0,surprise:false}]}}})
    expect(start.ok()).toBe(true)
    const [current]=(await start.json()).actors
    expect((await write(3,{type:'turn-task',action:'deploy',round:1,id,revision:current.revision,
      placement:{zone:2,children:{}},choice:declaration})).ok()).toBe(true)
    const [view] = (await (await request.get(endpoint,{headers:gm})).json()).actors
    expect(view.play.root.ap).toBe(0)
    expect(view.play.root.effects.map((e:{active:boolean})=>e.active)).toEqual([true,false,false,false])
  } finally {
    const {revision} = await (await request.get(endpoint,{headers:gm})).json()
    await request.post(endpoint,{headers:gm,data:{revision,command:{type:'end'}}})
  }
})

test('Same seat and Character rejoin with stable targeting and distinct return deliveries',async({request})=>{
  const api=process.env.MUTTS_SHARED_TEST_API
  test.skip(!api,'Requires the combat service address.')
  const headers={Authorization:'Bearer '+crypto.randomUUID()}
  const {id}=await (await request.post(api+'/rooms',{headers})).json()
  const url=api+'/rooms/'+id
  const {emptySheet}=await import('@mutts/core/domain/sheet')
  const sheet={id:crypto.randomUUID(),name:'Scout',sheet:emptySheet()}
  let revision=1
  async function send(command:object){
    const response=await request.post(url,{headers,data:{revision,command}})
    expect(response.ok()).toBe(true)
    const view=await response.json()
    revision=view.revision
    return view
  }
  try{
    const add={type:'add',sheet,quantity:1}
    await send({...add,sheet:{...sheet,id:crypto.randomUUID(),name:'Guide'}})
    const actor=(await send(add)).actors[1].id
    const remove={type:'remove',id:actor}
    await send(remove)
    const pickup=async()=> (await request.get(url+'?returns=1',{headers})).json()
    const [first]=await pickup()
    expect(first.combatId).toBe(actor)
    const stale=await request.post(url,{headers,data:{revision,command:add}})
    expect(stale.status()).toBe(409)
    expect((await stale.json()).message).toContain('combat progress')
    expect(await pickup()).toEqual([first])
    const ack=()=>request.post(url+'?returns=1&ack='+first.id,{headers})
    await ack()
    expect((await send(add)).actors[1].id).toBe(actor)
    await send(remove)
    const [second]=await pickup()
    expect(second.combatId).toBe(actor)
    expect(first.id).not.toBe(second.id)
    await ack()
    expect(await pickup()).toEqual([second])
  }finally{
    await send({type:'end'})
  }
})

test('hosted Compel preserves the player’s confirmation across GM advancement',async({request})=>{
  const api=process.env.MUTTS_SHARED_TEST_API
  test.skip(!api,'Requires the combat service address.')
  const {emptySheet}=await import('@mutts/core/domain/sheet')
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const gm={Authorization:'Bearer '+crypto.randomUUID()}
  const player={Authorization:'Bearer '+crypto.randomUUID()}
  const created=await request.post(api+'/rooms',{headers:gm})
  const endpoint=api+'/rooms/'+(await created.json()).id
  const view=async()=> (await request.get(endpoint,{headers:gm})).json()
  async function write(headers:typeof gm,command:object){
    const response=await request.post(endpoint,{headers,data:{revision:(await view()).revision,command}})
    expect(response.ok(),await response.text()).toBe(true)
    return (await response.json()).actors[0]
  }
  try{
    const sheet=emptySheet()
    sheet.stamina.total=50
    const actor=await write(player,{type:'add',sheet:{id:crypto.randomUUID(),name:'Scout',sheet},quantity:1})
    const id=actor.id
    const start=await write(gm,{type:'order',mode:'start',entries:[{id,revision:actor.revision,initiative:10,tie:0,surprise:false}]})
    await write(player,{type:'turn-task',action:'deploy',round:1,id,revision:start.revision,
      placement:{zone:2,children:{}},choice:{selected:[],pool:'parent'}})
    const open=await write(gm,{type:'advance'})
    const current=await write(player,{type:'turn-task',action:'complete',round:(await view()).round,id,revision:open.revision,
      key:JSON.stringify([null,'Stamina']),entry:{raw:15,mode:'Ordinary'}})
    const bane=(variable:string,current:number)=>({id:crypto.randomUUID(),kind:'Bane',name:'Compel X',
      variable,current,active:true,static:false,baseline:null,source:'Order',catalog:{...conditionPin,definitionId:'condition.bane.compel-x'}})
    const play=current.play
    play.root.effects.push(bane('Guard the Gate',5))
    const first=await write(gm,{type:'play',id,play})
    expect(first.play.root.compelTurn[0].notice).toBeTruthy()
    const recorded=first.play
    recorded.root.effects[0].current=4
    recorded.root.compelTurn[0].recorded=['Compel Guard the Gate']
    recorded.root.compelTurn[0].priorityMet=true
    const saved=await write(player,{type:'play',id,play:recorded})
    saved.play.root.effects.push(bane('Mark Prey',3))
    const second=await write(gm,{type:'play',id,play:saved.play})
    const next=await write(gm,{type:'advance',actor:id,revision:second.revision,compulsions:[{counts:[2,1]}]})
    expect(next.play.root.effects.map((e:{current:number})=>e.current)).toEqual([2,2])
    expect(next.play.root.ap).toEqual(current.play.root.ap)
  }finally{
    await request.post(endpoint,{headers:gm,data:{revision:(await view()).revision,command:{type:'end'}}})
  }
})
