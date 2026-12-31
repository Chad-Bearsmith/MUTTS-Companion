import { createBackup } from '@mutts/core/domain/backup'
import { emptyIndependentBuild } from '@mutts/core/domain/sheet'
import { example, tag } from '../activation-fixture'
import { expect, test, type Page } from '@playwright/test'
import { initiative, deploy } from './deploy'
import { classifyTextFiles } from './sheet-actions'

// SRD · Move and Reaction Skills. A Skill can cover several Zones without another AP charge.
test('Move and Reaction use the declared recipient on an offline phone', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const check = (name: string) => page.getByRole('checkbox', { name, exact: true })
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await page.getByLabel('Import TXT Sheets', { exact: true }).setInputFiles([
    {
      name: 'hound.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        'Hound\n• 50 Health\n• 50 Stamina\n• 99 Gale [Action] – [Move] [Any]\n• 80 Counter [Reaction] – [On Move] [Move] [Any]\n• 75 Swift [Reaction] – [On Move] [Move] [Automatic] [If Success] [Any]\n• 70 Return [Reaction] – [On Reaction] [Move] [Reactive] [Any]',
      ),
    },
  ])
  await classifyTextFiles(page, ['enemy'])
  await button('Import 1 Sheet').click()
  await page.getByRole('link', { name: 'Combat Tracker' }).click()
  await button('Add Enemies').click()
  await page.getByLabel('Quantity').fill('3')
  await button('Add to Combat').click()
  await initiative(page, ['Hound 1', 'Hound 2', 'Hound 3'])
  for (const zone of [2, 3, 4]) {
    await deploy(page, zone)
    await button('End Turn').click()
  }
  await button('Later').click()
  await button('Combat Settings').click()
  await page.getByRole('radio',{name:'Manual'}).check()
  await button('Save').click()
  await page.getByRole('article', { name: 'Hound 1' }).getByRole('link').click()
  const ap = page.locator('.play-sheet').getByLabel('Action Points', { exact: true })
  await ap.fill('3')
  await ap.blur()
  await button('Use Gale').click()
  await button('Choose Targets').click()
  await check('Hound 2').check()
  await button('Confirm').click()
  await page.getByLabel('D100 Gale', { exact: true }).fill('38')
  await button('Pay Cost').click()
  // Manual suppresses optional offers. Check the paid Move's participants
  // before completing it, while the success-only response is still ineligible.
  await page.getByRole('dialog',{name:'Gale',exact:true}).getByTitle('Close',{exact:true}).click()
  await button('Use Return').click()
  await expect(page.getByRole('combobox', { name: 'Trigger' })).toHaveCount(0)
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click()
  await button('Use Counter').click()
  await page.getByRole('combobox', { name: 'Trigger' }).selectOption({ label: 'Hound 1 · Gale · Use 1' })
  await button('Choose Targets').click()
  await expect(check('Hound 2')).toBeEnabled()
  await expect(check('Hound 3')).toHaveCount(0)
  await check('Show Ineligible').check()
  await expect(check('Hound 3')).toBeDisabled()
  await expect(page.getByRole('dialog').last()).toContainText('Outside Trigger')
  await page.reload()
  await page.getByRole('button',{name:/^1 pending use.*Gale/}).click()
  await page.locator('.pending-list button').click()
  await button('Destination 5').click()
  for (const box of await page.locator('.zo-dests button').all()) expect((await box.boundingBox())!.width).toBeGreaterThanOrEqual(44)
  await expect(page.getByRole('dialog')).toContainText('3 → 5')
  await button('Confirm Movement').click()
  await expect(ap).toHaveValue('2')
  // [Automatic] takes priority even in Manual mode and survives a reload.
  for(const reload of [false,true]){
    if(reload)await page.reload()
    const auto=page.getByRole('dialog',{name:'Swift'})
    await expect(auto).toContainText('Hound 1, Hound 2')
    await expect(auto.locator('.target-step')).not.toContainText('Hound 3')
    await expect(auto.getByRole('button',{name:/Pass|Close|Cancel/})).toHaveCount(0)
  }
})

async function declareBite(page:Page,mode:string,extra='',deplete=false){
  await page.setViewportSize({width:360,height:800})
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state','ready')
  if(extra)await page.context().setOffline(true)
  await page.getByLabel('Import TXT Sheets',{exact:true}).setInputFiles([{
    name:'hound.txt',mimeType:'text/plain',buffer:Buffer.from(
      'Hound\n• 50 Health\n• 50 Stamina\n• 82 Bite [Action] – [Attack] [Piercing] [Any]\n• 80 Block [Reaction] – [On Attack] [Defend] [Innate] [Reactive] [Self Only]'+extra),
  }])
  await classifyTextFiles(page,['enemy'])
  await button('Import 1 Sheet').click()
  await page.getByRole('link',{name:'Combat Tracker'}).click()
  await button('Add Enemies').click()
  await page.getByLabel('Quantity').fill('2')
  await button('Add to Combat').click()
  await initiative(page,['Hound 1','Hound 2'])
  for(const zone of [2,3]){await deploy(page,zone);await button('End Turn').click()}
  await button('Later').click()
  if(deplete){
    await page.getByRole('article',{name:'Hound 2'}).getByRole('link').click()
    await page.locator('.skill-card').filter({hasText:'Block'}).locator('.sheet-item > summary').click()
    const counter=page.getByRole('spinbutton',{name:'2 Charges'})
    await counter.fill('0')
    await counter.blur()
    await page.getByRole('link',{name:'Combat Tracker',exact:true}).click()
    await button('Later').click()
  }
  if(mode==='Assisted'){
    await button('Combat Settings').click()
    await page.getByRole('radio',{name:mode}).check()
    await button('Save').click()
  }
  await page.getByRole('article',{name:'Hound 1'}).getByRole('link').click()
  const ap=page.locator('.play-sheet').getByLabel('Action Points',{exact:true})
  await ap.fill('3')
  await ap.blur()
  await button('Use Bite').click()
  await button('Choose Targets').click()
  await page.getByRole('checkbox',{name:'Hound 2'}).check()
  await button('Confirm').click()
  await expect(button('React · 1')).toHaveCount(0)
  await page.getByLabel('D100 Bite',{exact:true}).fill('37')
  await button('Pay Cost').click()
  return {button,ap,top:page.locator('dialog[open]').last()}
}

for(const mode of ['Guided','Assisted']){
test('SRD 42 · '+mode+' Defend on a phone responds to a paid roll without duplicating opposition',async({page})=>{
  const {button,ap,top}=await declareBite(page,mode)
  if(mode==='Assisted'){
    const offer=page.getByRole('dialog',{name:'Reactions',exact:true})
    await expect(offer).toBeVisible()
    await expect(top.getByRole('spinbutton',{name:'Opposing Final DoS'})).toHaveCount(0)
    await button('Confirm').click()
    await expect(offer).toHaveCount(0)
    await expect(ap).toHaveValue('2')
    return
  }
  await expect(top).toHaveAccessibleName('Reactions')
  await page.keyboard.press('Escape')
  await expect(top).toHaveAccessibleName('Reactions')
  await expect(top.getByRole('button',{name:'Close'})).toHaveCount(0)
  await top.getByRole('button',{name:'Use Block'}).click()
  await expect(top).toContainText('Responding to')
  await page.getByLabel('D100 Block',{exact:true}).fill('60')
  await button('Pay Cost').click()
  await expect(page.locator('body')).toContainText('Awaiting Reaction')
  await button('Record Opposition').click()
  await expect(page.getByRole('dialog',{name:'Reactions',exact:true})).toHaveCount(0)
  await expect(top.getByRole('button',{name:'Use Block'})).toHaveCount(0)
  await expect(top).toContainText('25 Damage')
  await expect(top).toContainText('Opposition −20')
  await button('Confirm').click()
  await expect(ap).toHaveValue('2')
})
}

// SRD 44 · Ignore. Each unmet restriction must be declared before payment.
test('Guided Reaction on an offline phone previews trigger, target and cost omissions together',async({page})=>{
  const {button,top}=await declareBite(page,'Guided',' [Ignore] [If Initial Failure] [If Target Wounded] [Use 1 Fortune]')
  const row=top.locator('.reaction-list section').filter({hasText:'Hound 2'})
  await expect(row).toContainText('Requires Ignore')
  await row.getByRole('button',{name:'Use Block'}).click()
  await page.getByLabel('D100 Block',{exact:true}).fill('53')
  await expect(button('Pay Cost')).toBeDisabled()
  const warning=top.locator('.availability-warning')
  for(const name of ['If Initial Failure','If Target Wounded','Use 1 Fortune'])await expect(warning).toContainText(name)
  await button('Ignore Restrictions').click()
  await expect(button('Pay Cost')).toBeEnabled()
  await button('Undo').click()
  await expect(button('Pay Cost')).toBeDisabled()
  await button('Ignore Restrictions').click()
  await button('Pay Cost').click()
  await expect(top).toContainText('AP paid')
  await expect(top).toContainText('2 DoS')
})

test('An exhausted Reaction without a printed Ignore declares the required stunt on the offer',async({page})=>{
  const {top}=await declareBite(page,'Guided',' [2 Charges]',true)
  await expect(top.locator('.reaction-line')).toContainText('Requires Stunt Ignore')
  await top.getByRole('button',{name:'Use Block'}).click()
  await top.getByRole('button',{name:'Stunt Ignore'}).click()
  await expect(top).toContainText('Total −80')
})

test('Autonomous N · deploy offline, move, recall and redeploy without refilling AP after reload',async ({page})=>{
  const record=example()
  record.sheet.stamina.total=50
  record.sheet.health.total=50
  record.sheet.skills=[{id:crypto.randomUUID(),name:'Prism',description:'',function:'Independent',total:20,buildPoints:null,
    tags:[tag('independent.summon'),tag('independent.autonomous-n',{N:'2'})],entity:emptyIndependentBuild()}]
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state','ready')
  await page.context().setOffline(true)
  await page.getByLabel('Import Sheets & Library',{exact:true}).setInputFiles({
    name:'summon.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createBackup([record]))),
  })
  await button('Import').click()
  await page.getByRole('link',{name:'Combat Tracker'}).click()
  await button('Add Characters').click()
  await button('Add to Combat').click()
  await initiative(page,['Mara'])
  await page.getByLabel('Deploy Prism',{exact:true}).uncheck()
  await deploy(page)
  await button('End Turn').click()
  await page.locator('dialog').getByLabel('D100',{exact:true}).fill('31')
  await button('Add Action Points').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await page.reload()
  await button('Summon Prism').click()
  await expect(page.getByRole('dialog')).toContainText('Autonomous · +2 AP → 2 AP')
  await button('Summon').click()
  await expect(button('Summon Prism')).toHaveCount(0)
  await page.reload()
  await button('Prism, ally, Zone 2').click()
  await button('Destination 3').click()
  await expect(page.getByRole('dialog')).toContainText('2 → 1')
  await button('Move').click()
  await button('Prism, ally, Zone 3').click()
  await page.getByRole('dialog').getByRole('button',{name:'Unsummon',exact:true}).click()
  await expect(button('Summon Prism')).toBeVisible()
  await page.getByRole('article',{name:'Mara',exact:true}).getByRole('link').click()
  await page.locator('a[href$="/independents"]').first().click()
  await page.locator('a[href*="/independent/"]').first().click()
  const ap=page.getByRole('spinbutton',{name:'Autonomous AP',exact:true})
  await expect(ap).toBeDisabled()
  await expect(ap).toHaveValue('1')
  await page.reload()
  await expect(ap).toBeDisabled()
  await page.getByRole('link',{name:'Combat Tracker'}).click()
  await button('Summon Prism').click()
  await expect(page.getByRole('dialog')).toContainText('Retained AP · 1')
  await expect(page.getByRole('dialog')).not.toContainText('Autonomous · +')
  await button('Summon').click()
  await button('Prism, ally, Zone 2').click()
  await button('Destination 3').click()
  // Edition 55 · spend the retained point without touching the owner's AP.
  await expect(page.getByRole('dialog')).toContainText('1 → 0')
  await button('Move').click()
  await expect(page.getByRole('article',{name:'Mara',exact:true}).getByLabel('Action Points',{exact:true})).toHaveValue('3')
})

test('Detached Summons · choose Move or Redeploy on a phone and preview paid Stationary redeployment',async ({page})=>{
  await page.setViewportSize({width:320,height:740})
  const record=example()
  record.sheet.stamina.total=50
  record.sheet.health.total=50
  record.sheet.flaws=[{id:crypto.randomUUID(),name:'Prism Debt',description:'Light scatters.',flawPoints:null,magnitude:0,
    bane:tag('flaw-bane.hinder-initiative'),tags:[tag('flaw.n-when-summon-x',{X:'Prism',N:'7'}),tag('flaw.n-while-summon-x',{X:'Prism',N:'5'})]}]
  record.sheet.skills=['Prism','Wisp'].map((name,i)=>({id:crypto.randomUUID(),name,description:'',function:'Independent',total:20,buildPoints:null,
    tags:[tag('independent.summon'),tag('independent.detached'),...(i?[]:[tag('independent.stationary'),tag('independent.x-summon',{X:'Draining 5'})])],entity:emptyIndependentBuild()}))
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.goto('/')
  await page.getByLabel('Import Sheets & Library',{exact:true}).setInputFiles({
    name:'prisms.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createBackup([record]))),
  })
  await button('Import').click()
  await page.getByRole('link',{name:'Combat Tracker'}).click()
  await button('Add Characters').click()
  await button('Add to Combat').click()
  await initiative(page,['Mara'])
  await expect(page.getByLabel('Deploy Prism',{exact:true})).toBeDisabled()
  const ownerZone=page.getByLabel('Combat Zone',{exact:true})
  const detached=page.getByLabel('Detached · Zone').last()
  await ownerZone.selectOption('4')
  await expect(detached).toHaveValue('4')
  await detached.selectOption('2')
  await ownerZone.selectOption('3')
  await expect(detached).toHaveValue('2')
  await deploy(page)
  await button('End Turn').click()
  await page.locator('dialog').getByLabel('D100',{exact:true}).fill('31')
  await button('Add Action Points').click()
  await button('Summon Prism').click()
  await button('Destination 1').click()
  await expect(page.getByRole('dialog').getByText(/^Prism Debt/)).toHaveText(['Prism Debt · 0 → 12'])
  await button('Summon').click()
  await expect(page.locator('.play-notice')).toContainText('Mara · Prism Debt · Accumulated +7')
  await button('Prism, ally, Zone 1').click()
  await button('Destination 5').click()
  await expect(button('Move')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toContainText('Damage Value 5 → 10')
  await expect(page.getByRole('dialog').getByText(/^Prism Debt/)).toHaveText(['Prism Debt · 12 → 19'])
  await page.getByRole('dialog').getByText('Cancel',{exact:true}).click()
  await button('Prism, ally, Zone 1').click()
  await button('Destination 5').click()
  await button('Redeploy').click()
  await expect(button('Prism, ally, Zone 5')).toBeVisible()
  await button('Wisp, ally, Zone 2').click()
  await button('Destination 3').click()
  await expect(button('Move')).toBeEnabled()
  await button('Redeploy Summon').click()
  await button('Redeploy').click()
  await expect(button('Wisp, ally, Zone 3')).toBeVisible()
  await page.getByRole('article',{name:'Mara',exact:true}).getByRole('link').click()
  await page.getByRole('link',{name:'Flaws',exact:true}).click()
  await page.locator('.entry-title').filter({hasText:'Prism Debt'}).click()
  const history=page.getByRole('region',{name:'Flaw Events'})
  await expect(history.locator('details details > summary')).toHaveText([/Prism Debt .* Accumulated \+7/,/Prism Debt .* Accumulated \+7/])
  await expect(history).not.toContainText('Static Magnitude')
  const modifiers=page.locator('.skill-modifiers:visible')
  await expect(modifiers.locator('p')).toHaveText(['Base 0','Accumulated +14','Deployed Summons +5','Adjusted 19'])
  expect(await modifiers.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('Full JSON preview identifies inherited and repeated Summon Tags and still allows repair',async ({page})=>{
  const record=example()
  const glass=emptyIndependentBuild()
  glass.flaws=[{id:crypto.randomUUID(),name:'Bad Child',description:'',magnitude:5,flawPoints:65,
    bane:tag('flaw-bane.hinder-initiative'),tags:[tag('flaw.inherited-only')]}]
  record.sheet.skills=['Glass','Wisp'].map((name,i)=>({id:crypto.randomUUID(),name,description:'',function:'Independent',total:20,
    buildPoints:null,tags:[tag('independent.summon')],entity:i?emptyIndependentBuild():glass}))
  const bound=tag('flaw.n-when-summon-x',{N:'5',X:'Glass'})
  bound.whenTarget={kind:'Skill',id:record.sheet.skills[0].id}
  record.sheet.flaws=[{id:crypto.randomUUID(),name:'Two Echoes',description:'',magnitude:5,flawPoints:65,
    bane:tag('flaw-bane.hinder-initiative'),tags:[bound,tag('flaw.n-when-summon-x',{N:'6',X:'Glass'})]}]
  await page.goto('/')
  await page.getByLabel('Import Sheets & Library',{exact:true}).setInputFiles({
    name:'review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createBackup([record]))),
  })
  await expect(page.getByText(/Glass · Bad Child · .*cannot be built directly/).first()).toBeVisible()
  await expect(page.getByText(/Two Echoes · Use each Summon/).first()).toBeVisible()
  await page.getByRole('button',{name:'Import',exact:true}).click()
  await expect(page.getByRole('link',{name:'Mara',exact:true})).toBeVisible()
})
