import { expect, it } from 'vitest'
import { nextRandom } from '../src/sim/rng'
import type { Car, Input } from '../src/sim/types'
import { createCar, DT, G, MU_DRY, stepCar, stoppingDistance } from '../src/sim/vehicle'

const kmh = (v: number) => v / 3.6
const input = (over: Partial<Input> = {}): Input => ({ steer: 0, throttle: 0, brake: 0, blinker: null, ...over })

function carAt(speedKmh: number): Car {
  const car = createCar({ x: 0, y: 0 }, 0)
  car.speed = kmh(speedKmh)
  return car
}

function brakingDistance(speedKmh: number, mu: number): number {
  const car = carAt(speedKmh)
  while (car.speed > 0) stepCar(car, input({ brake: 1 }), mu, DT)
  return car.y
}

const run = (car: Car, i: Input, seconds: number, mu = MU_DRY) => {
  for (let n = 0; n < seconds / DT; n++) stepCar(car, i, mu, DT)
}

it('40km/hからのフル制動が計算値と5%以内', () => {
  const expected = kmh(40) ** 2 / (2 * G * 0.8)
  expect(Math.abs(brakingDistance(40, MU_DRY) / expected - 1)).toBeLessThan(0.05)
})

it('ブラックアイスバーンではJAF実測の69.5mに近い', () => {
  expect(Math.abs(brakingDistance(40, 0.09) / 69.5 - 1)).toBeLessThan(0.05)
})

it('ペダルを離すと約7km/hで進む', () => {
  const car = carAt(0)
  run(car, input(), 10)
  expect(car.speed * 3.6).toBeGreaterThan(6)
  expect(car.speed * 3.6).toBeLessThan(7.5)
})

it('走行中にペダルを離すと、ゆるやかに減速する', () => {
  const car = carAt(40)
  run(car, input(), 3)
  expect(car.speed * 3.6).toBeGreaterThan(28)
  expect(car.speed * 3.6).toBeLessThan(38)
})

it('アクセル全開でも100km/hを超えない', () => {
  const car = carAt(0)
  run(car, input({ throttle: 1 }), 60)
  expect(car.speed * 3.6).toBeLessThanOrEqual(100.001)
  expect(car.speed * 3.6).toBeGreaterThan(95)
})

it('北向きでハンドルを右に切ると、向きもxも増える', () => {
  const car = carAt(20)
  run(car, input({ steer: 1, throttle: 0.3 }), 1)
  expect(car.heading).toBeGreaterThan(0)
  expect(car.x).toBeGreaterThan(0)
})

it('停止中はハンドルを切っても向きが変わらない', () => {
  const car = carAt(0)
  run(car, input({ steer: 1, brake: 1 }), 1)
  expect(car.heading).toBe(0)
})

it('ブレーキを踏み続けても後ろへ進まない', () => {
  const car = carAt(10)
  run(car, input({ brake: 1 }), 5)
  expect(car.speed).toBe(0)
})

it('横向きの加速度が路面の限界を超えない', () => {
  const car = carAt(40)
  for (let n = 0; n < 60; n++) {
    const before = car.heading
    stepCar(car, input({ steer: 1, throttle: 0.2 }), 0.3, DT)
    expect((Math.abs(car.heading - before) / DT) * car.speed).toBeLessThanOrEqual(0.3 * G * 1.02)
  }
})

it('停止距離が設計書の値になる', () => {
  expect(stoppingDistance(kmh(30), 1.5, 0.75)).toBeCloseTo(17.2, 0)
  expect(stoppingDistance(kmh(40), 1.5, 0.75)).toBeCloseTo(25.1, 0)
})

it('同じ種なら同じ乱数列、違う種なら違う列になる', () => {
  const draw = (seed: number) => {
    const holder = { rng: seed }
    return Array.from({ length: 5 }, () => nextRandom(holder))
  }
  expect(draw(7)).toEqual(draw(7))
  expect(draw(7)).not.toEqual(draw(8))
  for (const v of draw(7)) expect(v >= 0 && v < 1).toBe(true)
})
