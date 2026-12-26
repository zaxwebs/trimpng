import { test, expect } from '@playwright/test'
import { PNG } from 'pngjs'

test('long filenames and controls fit across screen sizes', async ({ page }) => {
  await page.goto('/')
  const png = new PNG({ width: 4, height: 4 })
  png.data.fill(255)
  await page.locator('#picker').setInputFiles({
    name: 'long-filename-'.repeat(7) + 'image.png',
    mimeType: 'image/png',
    buffer: PNG.sync.write(png),
  })
  await expect(page.locator('#save')).toBeEnabled()

  for (const width of [280, 320, 390, 520, 768, 801, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `page width at ${width}px`,
    ).toBeLessThanOrEqual(width)
    await expect(page.locator('#example')).toBeVisible()
    await expect(page.locator('#save')).toBeEnabled()
  }

  await page.setViewportSize({ width: 320, height: 800 })
  await page.locator('.thumb').click()
  await expect(page.locator('#preview')).toBeVisible()
  expect(
    await page.locator('#preview').evaluate((dialog) => dialog.scrollWidth),
  ).toBeLessThanOrEqual(await page.locator('#preview').evaluate((dialog) => dialog.clientWidth))
})
