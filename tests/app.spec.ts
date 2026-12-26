import { test, expect, type Download } from '@playwright/test'
import { PNG } from 'pngjs'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { names } from '../src/trim'

function png(name: string, bg = 'alpha', width = 48, height = 42) {
  const png = new PNG({ width, height })
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4
      const inside = x >= 8 && x < width - 12 && y >= 5 && y < height - 7
      const shade = bg === 'checker' && (Math.floor(x / 5) + Math.floor(y / 5)) % 2 ? 200 : 255
      const color = inside ? [253, 45, 72, 255] : [shade, shade, shade, bg === 'alpha' ? 0 : 255]
      png.data.set(color, offset)
    }
  return { name, mimeType: 'image/png', buffer: PNG.sync.write(png) }
}
async function bytes(dl: Download) {
  return readFile(await dl.path())
}
test('layout', async ({ page }, info) => {
  await page.goto('/')
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [820, 900],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: info.outputPath(width + '.png'), fullPage: true })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
  }
  await page.getByRole('button', { name: 'How it works' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('#theme').click()
  await expect(page.locator('html')).toHaveClass('light')
})

test('multiple PNGs, preview, batch rename and ZIP', async ({ page }, info) => {
  await page.goto('/')
  await page
    .locator('#picker')
    .setInputFiles([png('cat.png'), png('dog.png', 'white'), png('grid.png', 'checker')])
  await expect(page.locator('#save')).toBeEnabled()
  for (const [i, bg] of ['Transparent', 'Solid color', 'Checkerboard'].entries()) {
    await expect(page.locator('article small').nth(i)).toHaveText('48 × 42 → 28 × 30 · ' + bg)
  }
  await expect(page.locator('#pattern')).toHaveValue('ORIGINAL-NAME-trimmed')
  await expect(page.locator('#start')).toHaveCount(0)
  await expect(page.locator('#example')).toHaveText('cat-trimmed.png')
  await page.screenshot({ path: info.outputPath('batch.png'), fullPage: true })
  await page.locator('.thumb').first().click()
  await expect(page.locator('#preview')).toBeVisible()
  await page.keyboard.press('Escape')
  const download = page.waitForEvent('download')
  await page.locator('#save').click()
  const files = unzipSync(await bytes(await download))
  expect(Object.keys(files)).toEqual(['cat-trimmed.png', 'dog-trimmed.png', 'grid-trimmed.png'])
  for (const file of Object.values(files)) {
    const out = PNG.sync.read(Buffer.from(file))
    expect([out.width, out.height]).toEqual([28, 30])
    expect([...out.data.slice(0, 4)]).toEqual([253, 45, 72, 255])
  }
  await page.getByLabel('Remove', { exact: true }).first().click()
  await expect(page.locator('article strong').first()).toHaveText('dog-trimmed.png')
  await page.locator('#rename').click()
  await expect(page.locator('article strong').first()).toHaveText('dog.png')
  await page.locator('#pattern').fill('new-ORIGINAL-NAME')
  await expect(page.locator('article strong').first()).toHaveText('new-dog.png')
  await page.locator('#clear').click()
  await expect(page.locator('#drop')).toBeVisible()
})

test('drop, padding, settings changes and single file', async ({ page }) => {
  await page.goto('/')
  const dt = await page.evaluateHandle(
    (data) => {
      const dt = new DataTransfer()
      dt.items.add(new File([new Uint8Array(data)], 'white.png', { type: 'image/png' }))
      return dt
    },
    [...png('white.png', 'solid').buffer],
  )
  await page.dispatchEvent('#drop', 'drop', { dataTransfer: dt })
  await page.locator('#mode').selectOption('Transparent')
  await expect(page.locator('article small')).toContainText('→ 48 × 42')
  await page.locator('#reset').click()
  await page.locator('#padding').fill('2')
  await page.locator('#plus').click()
  await expect(page.locator('article small')).toContainText('→ 34 × 36')
  const download = page.waitForEvent('download')
  await page.locator('#save').click()
  expect((await download).suggestedFilename()).toBe('white-trimmed.png')
  expect(PNG.sync.read(await bytes(await download)).width).toBe(34)
})

test('bad input cannot block other files', async ({ page }) => {
  await page.goto('/')
  await page
    .locator('#picker')
    .setInputFiles([
      png('one.png'),
      { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('bad') },
    ])
  await expect(page.locator('.error')).toContainText('Invalid PNG')
  await expect(page.locator('#save')).toBeEnabled()
})
test('filenames are unique and safe', () => {
  expect(names(['a.png', 'A.png', 'a-2.png'], '')).toEqual(['a.png', 'A-2.png', 'a-2-2.png'])
  expect(names(['abc.png'], 'product/xxxx')).toEqual(['product_xxxx.png'])
})

test('offline HTML processes a 12 image batch across scan strips', async ({ page, context }) => {
  const { pathToFileURL } = await import('node:url')
  const { resolve } = await import('node:path')
  await context.setOffline(true)
  const external: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('http')) external.push(request.url())
  })
  await page.goto(pathToFileURL(resolve('dist/TrimPNG.html')).href)
  const sample = png('sample.png', 'alpha', 2048, 2048)
  const files = Array.from({ length: 12 }, (_, idx) => ({
    ...sample,
    name: 'sample-' + idx + '.png',
  }))
  const begin = Date.now()
  await page.locator('#picker').setInputFiles(files)
  await page.waitForFunction(() => document.querySelectorAll('article img').length === 12)
  console.log('12 synthetic 2048 x 2048 PNGs to cropped blobs in ' + (Date.now() - begin) + ' ms')
  await expect(page.locator('article small').last()).toContainText('→ 2028 × 2036')
  const download = page.waitForEvent('download')
  await page.locator('#save').click()
  const archive = unzipSync(await bytes(await download))
  expect(Object.keys(archive)).toHaveLength(12)
  expect(PNG.sync.read(Buffer.from(archive['sample-11-trimmed.png'])).height).toBe(2036)
  expect(external).toEqual([])
})

test('clipboard image and faint border tolerance', async ({ page }) => {
  await page.goto('/')
  const sample = png('sprite.png')
  const decoded = PNG.sync.read(sample.buffer)
  decoded.data[3] = 4
  await page.evaluate(
    (bytes) => {
      const clipboardData = new DataTransfer()
      clipboardData.items.add(new File([new Uint8Array(bytes)], 'paste.png', { type: 'image/png' }))
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData }))
    },
    [...PNG.sync.write(decoded)],
  )
  await expect(page.locator('article small')).toContainText('→ 28 × 30')
  await page.locator('#tolerance').press('Home')
  await expect(page.locator('article small')).toContainText('→ 36 × 35')
})
