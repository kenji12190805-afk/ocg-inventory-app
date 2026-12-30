import { expect, it } from 'vitest'
import { overlaps } from '../src/sim/collide'
import { TOWN } from '../src/sim/town'
import type { Input } from '../src/sim/types'
import { createCar, DT } from '../src/sim/vehicle'
import { advance, createWorld, stepWorld } from '../src/sim/world'

const go = (over: Partial<Input> = {}): Input => ({ steer: 0, throttle: 0.5, brake: 0, blinker: null, ...over })

it('画面を離れて30秒たっても、0.1秒分しか進まない', () => {
  const w = createWorld({ seed: 1 })
  advance(w, () => go(), 30)
  expect(w.t).toBeLessThanOrEqual(0.1 + DT)
})

it('コマの間隔がばらばらでも、進む時間の合計は合う', () => {
  const w = createWorld({ seed: 1 })
  for (let i = 0; i < 100; i++) advance(w, () => go(), i % 2 ? 0.011 : 0.029)
  expect(Math.abs(w.t - 2)).toBeLessThan(2 * DT)
})

it('同じ種と同じ入力なら、同じ結果になる', () => {
  const run = () => {
    const w = createWorld({ seed: 5 })
    for (let i = 0; i < 1000; i++) stepWorld(w, go({ steer: Math.sin(i / 50) * 0.1 }))
    return w
  }
  expect(run()).toEqual(run())
})

it('指定した車線の上から、停止した状態で始まる', () => {
  const lane = TOWN.lanes['n10>n11']
  const w = createWorld({ seed: 1, at: { laneId: lane.id, s: 20 } })
  expect(w.player).toMatchObject({ x: lane.start.x, speed: 0, heading: 0 })
  expect(w.player.y).toBeCloseTo(lane.start.y + 20)
})

it('走った距離が増える', () => {
  const w = createWorld({ seed: 1 })
  const y = w.player.y
  for (let i = 0; i < 300; i++) stepWorld(w, go({ throttle: w.player.speed < 7 ? 0.5 : 0 }))
  expect(w.distance).toBeCloseTo(w.player.y - y, 0)
  expect(w.distance).toBeGreaterThan(5)
})

it('車どうしの重なりを、向きも含めて判定する', () => {
  const a = createCar({ x: 0, y: 0 }, 0)
  expect(overlaps(a, createCar({ x: 1.6, y: 0 }, 0))).toBe(true)
  expect(overlaps(a, createCar({ x: 2.0, y: 0 }, 0))).toBe(false)
  expect(overlaps(a, createCar({ x: 2.0, y: 0 }, Math.PI / 2))).toBe(true)
  expect(overlaps(a, createCar({ x: 0, y: 4.3 }, 0))).toBe(false)
})

it('建物に当たると止まり、普通に道を走っている間は当たらない', () => {
  const w = createWorld({ seed: 1, at: { laneId: 'n00>n01', s: 20 } })
  for (let i = 0; i < 180; i++) stepWorld(w, go())
  expect(w.finding).toBeNull()
  const house = TOWN.buildings.find((b) => b.kind === 'house')!
  Object.assign(w.player, { x: house.x, y: house.y })
  stepWorld(w, go())
  expect(w.finding?.outcome).toEqual({ kind: 'crash', with: 'object' })
  expect(w.player.speed).toBe(0)
  const at = w.player.x
  stepWorld(w, go())
  expect(w.player.x).toBe(at)
})

it('路上駐車の車に当たる', () => {
  const lane = TOWN.lanes['n03>n04']
  const w = createWorld({ seed: 1, at: { laneId: lane.id, s: 10 } })
  for (let i = 0; i < 900 && !w.finding; i++) stepWorld(w, go({ throttle: w.player.speed < 7 ? 0.5 : 0 }))
  expect(w.finding?.outcome).toEqual({ kind: 'crash', with: 'car' })
})
