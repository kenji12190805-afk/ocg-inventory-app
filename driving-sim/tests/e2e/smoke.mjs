// 実際のブラウザで、タッチ操作から走行までを確かめる。使い方: npm run build && node tests/e2e/smoke.mjs [画像の保存先]
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const page0 = new URL('../../dist/driving-sim.html', import.meta.url).href
const out = process.argv[2] ?? fileURLToPath(new URL('../../dist/', import.meta.url))
const fail = []
const check = (ok, what) => (console.log(ok ? 'ok  ' : 'NG  ', what), ok || fail.push(what))

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
await Promise.all([['wide', 844, 390], ['small', 667, 375], ['portrait', 390, 844], ['short', 568, 260]].map(async ([name, width, height]) => {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('request', (r) => /^https?:/.test(r.url()) && errors.push(`外部通信 ${r.url()}`))
  await page.goto(page0)
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${out}/${name}-start.png` })
  await page.tap('#go2')

  const cdp = await context.newCDPSession(page)
  const center = async (id, fx, fy) => {
    const b = await page.locator(id).boundingBox()
    return width < height
      ? { x: b.x + b.width * (1 - fy), y: b.y + b.height * fx } // 回した画面
      : { x: b.x + b.width * fx, y: b.y + b.height * fy }
  }
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  const number = async (id) => parseFloat(await page.textContent(id))

  const boxes = await page.evaluate(() =>
    [...document.querySelectorAll('#hud > *')].map((e) => ({ id: e.id, ...e.getBoundingClientRect().toJSON() })))
  const hits = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map((b) => `${a.id}/${b.id}`))
  check(hits.length === 0, `${name}: 操作部の重なりなし ${hits}`)
  check(boxes.every((b) => b.left >= 0 && b.top >= 0 && b.right <= width && b.bottom <= height), `${name}: 全部が画面の中`)

  // 右の車線へ寄るので、先に右の合図を出しておく
  await touch('touchStart', [{ ...(await center('#blinkRight', 0.5, 0.5)), id: 9 }])
  await touch('touchEnd', [])
  const gas = { ...(await center('#throttle', 0.5, 0.95)), id: 1 }
  await touch('touchStart', [gas])
  await page.waitForTimeout(2000)
  check((await number('#speed')) > 8, `${name}: アクセルで加速 ${await number('#speed')}km/h`)
  await page.screenshot({ path: `${out}/${name}-drive.png` })
  const top = { ...(await center('#wheel', 0.5, 0.08)), id: 2 }
  await touch('touchStart', [gas, top])
  await touch('touchMove', [gas, { ...(await center('#wheel', 0.7, 0.13)), id: 2 }])
  await page.waitForTimeout(120)
  const steer = Number(await page.getAttribute('#wheel', 'aria-valuenow'))
  check(steer > 3, `${name}: 同時押しで右へ ${steer}`)
  await touch('touchEnd', [])
  await touch('touchStart', [{ ...(await center('#brake', 0.5, 1)), id: 5 }])
  await page.waitForTimeout(2500)
  if (await page.isVisible('#panel')) console.log('    途中で:', await page.textContent('#title'), await page.textContent('#message'))
  check((await number('#speed')) === 0 && !(await page.isVisible('#panel')), `${name}: ブレーキで停止`)
  const holdBrake = { ...(await center('#brake', 0.5, 1)), id: 5 }
  await touch('touchStart', [holdBrake, { ...(await center('#blinkLeft', 0.5, 0.5)), id: 3 }])
  await touch('touchEnd', [holdBrake])
  await page.waitForTimeout(150)
  check((await page.getAttribute('#blinkLeft', 'aria-pressed')) === 'true', `${name}: ウィンカー`)
  await touch('touchStart', [holdBrake, { ...(await center('#lookRight', 0.5, 0.5)), id: 4 }])
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/${name}-look.png` })
  await touch('touchEnd', [])
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  check(await page.isVisible('#panel'), `${name}: 画面を離れると一時停止`)
  // 違反すると理由が出て、少し手前からやり直せる
  await page.tap('#go2')
  await touch('touchStart', [{ ...(await center('#throttle', 0.5, 0.95)), id: 6 }])
  await page.waitForSelector('#panel:not([hidden])', { timeout: 15000 })
  await touch('touchEnd', [])
  check((await page.textContent('#title')) === '速度オーバー', `${name}: 違反の理由が出る ${await page.textContent('#message')}`)
  await page.screenshot({ path: `${out}/${name}-coach.png` })
  await page.tap('#go')
  await page.waitForTimeout(300)
  check(!(await page.isVisible('#panel')) && (await number('#speed')) < 5, `${name}: 少し手前からやり直し`)
  check(errors.length === 0, `${name}: エラーなし ${errors.slice(0, 3)}`)
  await context.close()
}))
await browser.close()
if (fail.length) process.exit(1)
