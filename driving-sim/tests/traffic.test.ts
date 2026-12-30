import { expect, it } from 'vitest'
import { TOWN } from '../src/sim/town'
import { spawnTraffic } from '../src/sim/traffic'
import { createWorld, stepWorld, type World } from '../src/sim/world'
import { alone, hits } from './traffic-half-hour'
import { follow, input, wait } from './helpers'

it('同じ種なら、まったく同じ動きになる', () => {
  const run = () => {
    const w = alone(9)
    for (let i = 0; i < 1200; i++) stepWorld(w, input())
    return w.npcs
  }
  expect(run()).toEqual(run())
})

it('出発のとき、自車の25m以内に車がいない', () => {
  for (let seed = 0; seed < 100; seed++) {
    const w = createWorld({ seed, traffic: 12 })
    expect(w.npcs).toHaveLength(12)
    for (const n of w.npcs) expect(Math.hypot(n.x - w.player.x, n.y - w.player.y)).toBeGreaterThan(25)
    expect(hits(w)).toEqual([])
  }
})

it('道の真ん中に止まった自車に、60秒間だれもぶつからない', () => {
  for (const laneId of ['n10>n11', 'n31>n32', 'n11>n12', 'n13>n23#2']) {
    const w = createWorld({ seed: 3, at: { laneId, s: 50 }, traffic: 12 })
    w.player.x -= 0.4
    wait(w, 60)
    expect(w.finding).toBeNull()
  }
})

/** 自車の後ろに1台だけ置く。 */
function tailgated(laneId: string, s: number, behind: number, speed: number): World {
  const w = createWorld({ seed: 1, at: { laneId, s } })
  spawnTraffic(w, 1, [{ laneId, s: s - behind, speed }])
  return w
}

it('自車が急に止まっても、追突されない', () => {
  const w = tailgated('n30>n31', 40, 24, 11)
  w.player.speed = 40 / 3.6
  for (let i = 0; i < 600; i++) stepWorld(w, input(w.player.speed > 0 ? { brake: 1 } : { brake: 1 }))
  expect(w.finding).toBeNull()
  expect(w.npcs[0].speed).toBeLessThan(0.2)
  expect(w.npcs[0].braking).toBe(true)
})

it('他の車に当たると事故になる', () => {
  const w = createWorld({ seed: 1, at: { laneId: 'n10>n11', s: 20 } })
  spawnTraffic(w, 1, [{ laneId: 'n10>n11', s: 40, speed: 0 }])
  follow(w, ['n10>n11'], { kmh: 40, from: 20, to: 60 })
  expect(w.finding?.outcome).toEqual({ kind: 'crash', with: 'car' })
})

it('優先道路を走る自車の前に、脇道の車が飛び出さない', () => {
  for (let from = 5; from < 60; from += 5) {
    const w = createWorld({ seed: 1, at: { laneId: 'n11>n12', s: from } })
    spawnTraffic(w, 1, [{ laneId: 'n22>n12', s: TOWN.lanes['n22>n12'].stopLineS - 3, speed: 0 }])
    follow(w, ['n11>n12', 'n12>n13'], { kmh: 38, from, to: 60 })
    expect(w.finding).toBeNull()
  }
})
