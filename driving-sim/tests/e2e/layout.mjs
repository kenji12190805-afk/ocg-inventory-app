// いろいろな画面の広さで、操作部とミラーがどれも重ならないかを確かめる。使い方: node tests/e2e/layout.mjs [画像の保存先]
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const page0 = new URL('../../dist/driving-sim.html', import.meta.url).href
const out = process.argv[2]
// ブラウザの上下のバーで狭くなった画面と、縦持ちも含む
const sizes = [[932, 430], [844, 390], [844, 340], [750, 331], [740, 300], [667, 375], [667, 280], [568, 320], [568, 232], [1180, 820], [390, 844], [390, 664], [360, 560], [375, 548], [320, 454]]
let bad = 0
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await (await browser.newContext({ hasTouch: true, isMobile: true })).newPage()
await page.goto(page0)
await page.tap('#go')
for (const [width, height] of sizes) {
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(250)
  const boxes = await page.evaluate(() => {
    document.getElementById('hint').hidden = false
    return [...document.querySelectorAll('#hud > *')].map((e) => ({ id: e.id, ...e.getBoundingClientRect().toJSON() }))
  })
  const hits = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5).map((b) => `${a.id}/${b.id}`))
  const outside = boxes.filter((b) => b.left < 0 || b.top < 0 || b.right > width + 0.5 || b.bottom > height + 0.5).map((b) => b.id)
  const ok = hits.length + outside.length === 0 && boxes.length >= 15
  if (!ok) bad++
  console.log(ok ? 'ok  ' : 'NG  ', `${width}x${height}`, `部品${boxes.length}`, hits.length ? `重なり ${hits}` : '', outside.length ? `はみ出し ${outside}` : '')
  if (out) await page.screenshot({ path: `${out}/layout-${width}x${height}.png` })
}
await browser.close()
if (bad) process.exit(1)
