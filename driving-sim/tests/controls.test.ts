import { expect, it } from 'vitest'
import { ControlState } from '../src/ui/controls'
import { toStage } from '../src/ui/stage'

// x, yは部品の中の位置（左上が0,0、右下が1,1）
it('ハンドルとアクセルを別の指で同時に操作できる', () => {
  const c = new ControlState()
  c.pointerDown(1, 'wheel', 0.5, 0.05)
  c.pointerDown(2, 'throttle', 0.5, 0.9)
  c.pointerMove(1, 0.95, 0.5) // 上から右へ90度
  expect(c.wheelDegrees).toBeCloseTo(90, -1)
  expect(c.input.steer).toBeCloseTo(0.63, 1)
  expect(c.input.throttle).toBeGreaterThan(0.8)
})

it('左に回すと負になり、回しすぎても-1で止まる', () => {
  const c = new ControlState()
  c.pointerDown(1, 'wheel', 0.5, 0)
  c.pointerMove(1, 0, 0.5)
  expect(c.wheelDegrees).toBeCloseTo(-90, 0)
  c.pointerMove(1, 0.5, 1)
  c.pointerMove(1, 1, 0.5)
  expect(c.input.steer).toBe(-1)
})

it('触れただけではハンドルが動かない', () => {
  const c = new ControlState()
  c.pointerDown(1, 'wheel', 0.9, 0.6)
  expect(c.input.steer).toBe(0)
})

it('手を離すとハンドルが0.4秒で戻る', () => {
  const c = new ControlState()
  c.pointerDown(1, 'wheel', 0.5, 0)
  c.pointerMove(1, 1, 0.5)
  c.pointerMove(1, 0.5, 1)
  c.pointerUp(1)
  c.update(0.2, 0)
  expect(c.wheelDegrees).toBeGreaterThan(40)
  c.update(0.21, 0)
  expect(c.input.steer).toBe(0)
})

it('指を離したペダルだけ0に戻る', () => {
  const c = new ControlState()
  c.pointerDown(1, 'throttle', 0.5, 0.5)
  c.pointerDown(2, 'brake', 0.5, 1)
  c.pointerUp(1)
  expect(c.input.throttle).toBe(0)
  expect(c.input.brake).toBe(1)
})

it('ペダルは下ほど強い', () => {
  const c = new ControlState()
  c.pointerDown(1, 'brake', 0.5, 0)
  expect(c.input.brake).toBeCloseTo(0.2)
  c.pointerMove(1, 0.5, 1)
  expect(c.input.brake).toBeCloseTo(1)
})

it('ペダルから指が大きく外れたら離した扱いになる', () => {
  const c = new ControlState()
  c.pointerDown(1, 'throttle', 0.5, 0.9)
  c.pointerMove(1, -0.8, 0.9)
  expect(c.input.throttle).toBe(0)
})

it('releaseAllでハンドルとペダルと見る操作が切れ、合図は残る', () => {
  const c = new ControlState()
  c.pointerDown(9, 'blinkLeft', 0.5, 0.5)
  c.pointerDown(1, 'throttle', 0.5, 1)
  c.pointerDown(2, 'lookLeft', 0.5, 0.5)
  expect(c.look).toBe('left')
  c.releaseAll()
  c.pointerMove(1, 0.5, 1)
  expect(c.input).toEqual({ steer: 0, throttle: 0, brake: 0, blinker: 'left' })
  expect(c.look).toBe(null)
})

it('合図は同じボタンで消え、反対のボタンで切り替わる', () => {
  const c = new ControlState()
  const tap = (part: 'blinkLeft' | 'blinkRight') => (c.pointerDown(1, part, 0.5, 0.5), c.pointerUp(1))
  tap('blinkLeft')
  expect(c.input.blinker).toBe('left')
  tap('blinkRight')
  expect(c.input.blinker).toBe('right')
  tap('blinkRight')
  expect(c.input.blinker).toBe(null)
})

it('合図は曲がり終えると消え、少し向きが変わっただけでは消えない', () => {
  const c = new ControlState()
  c.update(0.1, 0)
  c.pointerDown(1, 'blinkLeft', 0.5, 0.5)
  c.update(0.1, -0.3)
  expect(c.input.blinker).toBe('left')
  c.update(0.1, -1.4)
  expect(c.input.blinker).toBe(null)
})

it('縦持ちでは画面を90度回して、指の位置も合わせる', () => {
  expect(toStage(100, 50, 844, 390)).toEqual({ x: 100, y: 50 })
  // 縦390x844。右上の角が、横向きにした画面の左上になる
  expect(toStage(390, 0, 390, 844)).toEqual({ x: 0, y: 0 })
  expect(toStage(0, 844, 390, 844)).toEqual({ x: 844, y: 390 })
})

it('ハンドルの中央付近は、少し動かしてもおだやかに曲がる', () => {
  const c = new ControlState()
  const at = (deg: number) => [0.5 + 0.4 * Math.sin((deg * Math.PI) / 180), 0.5 - 0.4 * Math.cos((deg * Math.PI) / 180)] as const
  c.pointerDown(1, 'wheel', ...at(0))
  c.pointerMove(1, ...at(10))
  expect(c.input.steer).toBeGreaterThan(0)
  expect(c.input.steer).toBeLessThan(0.03)
  for (const d of [60, 120]) c.pointerMove(1, ...at(d))
  expect(c.input.steer).toBeCloseTo(1)
})
