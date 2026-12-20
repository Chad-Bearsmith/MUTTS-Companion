import { expect, test, type Page } from '@playwright/test'

const install = (page: Page) => page.getByRole('button', { name: 'Install App' })

// Browser prompts are one-shot and are normally unavailable in private test contexts.
function offer(page: Page, fail = false) {
  return page.evaluate(fail => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      async prompt() {
        const root = document.documentElement
        root.dataset.promptCalls = String(Number(root.dataset.promptCalls ?? 0) + 1)
        if (fail) throw new Error('Install unavailable')
        return { outcome: 'dismissed' }
      },
    })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }, fail)
}

test('only a user action invokes an available install prompt, once per offer', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('combobox', { name: 'Color theme' })).toBeVisible()
  await expect(install(page)).toHaveCount(0)
  expect(await offer(page)).toBe(true)
  await expect(install(page)).toBeVisible()
  expect(await page.locator('html').getAttribute('data-prompt-calls')).toBeNull()
  await install(page).press('Enter')
  await expect(page.locator('html')).toHaveAttribute('data-prompt-calls', '1')
  await expect(install(page)).toHaveCount(0)

  await offer(page, true)
  await install(page).click()
  await expect(page.getByRole('dialog')).toContainText('installation prompt couldn’t open')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(install(page)).toHaveCount(0)

  await offer(page)
  await expect(install(page)).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await expect(install(page)).toHaveCount(0)
})

test('desktop shows Install App and phones keep a single row with a 44px icon button', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.header-inner')).toBeVisible()
  await offer(page)
  const button = install(page)
  const theme = page.getByRole('combobox', { name: 'Color theme' })
  for (const width of [1280, 545, 544, 390, 368, 360, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(button).toBeVisible()
    await expect(button.locator('span')).toBeVisible({ visible: width > 544 })
    const bounds = (await button.boundingBox())!
    expect(bounds.height).toBeGreaterThanOrEqual(44)
    if (width <= 544) expect(bounds.width).toBe(44)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
    expect((await page.locator('.header-inner').boundingBox())!.height).toBeLessThan(51)
    expect((await theme.boundingBox())!.x + (await theme.boundingBox())!.width).toBeLessThan(bounds.x)
  }
  await theme.selectOption('dark')
  await expect(theme).toHaveValue('dark')
})

test('iPhone offers Home Screen instructions and a library reminder, even offline', async ({ page, context }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone) Mobile Safari' }))
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await page.reload()
  await install(page).click()
  const dialog = page.getByRole('dialog', { name: 'Install MUTTS Companion' })
  await expect(dialog).toContainText('Add to Home Screen')
  await expect(dialog).toContainText('Export your library first')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(install(page)).toBeFocused()
})

test('iPad desktop mode offers instructions only outside the installed app', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperties(navigator, {
      platform: { value: 'MacIntel' }, maxTouchPoints: { value: 5 },
      standalone: { value: location.search === '?installed' },
    })
  })
  await page.goto('/')
  await expect(install(page)).toBeVisible()
  await page.goto('/?installed')
  await expect(page.locator('.header-inner')).toBeVisible()
  await expect(install(page)).toHaveCount(0)
})

test('standalone display mode suppresses the install button on launch', async ({ page }) => {
  await page.addInitScript(() => {
    const media = window.matchMedia.bind(window)
    window.matchMedia = query => media(query === '(display-mode: standalone)' ? 'all' : query)
  })
  await page.goto('/')
  await expect(page.locator('.header-inner')).toBeVisible()
  expect(await offer(page)).toBe(false)
  await expect(install(page)).toHaveCount(0)
})
