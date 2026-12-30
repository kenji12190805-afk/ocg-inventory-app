import { expect, it } from 'vitest'
import { describe as explain } from '../src/game/messages'
import { History } from '../src/sim/history'
import { locate, TOWN } from '../src/sim/town'
import type { Finding, Offence } from '../src/sim/rules'
import { stepWorld, type World } from '../src/sim/world'
import { at, beforeLine, follow, input, offence } from './helpers'

const place = (w: World) => locate(TOWN, w.player, w.player.heading)

it('一時不停止のあと、15m以上手前から速度0でやり直せる', () => {
  const w = at('n20>n21', 40)
  const history = new History()
  for (let i = 0; i < 3000 && !w.finding; i++) {
    stepWorld(w, input({ throttle: w.player.speed < 7 ? 0.6 : 0.2 }))
    history.record(w)
  }
  expect(offence(w)).toBe('noStop')
  const again = history.rewind(w)
  expect(again.finding).toBeNull()
  expect(again.player.speed).toBe(0)
  expect(w.distance - again.distance).toBeGreaterThanOrEqual(15)
  expect(w.distance - again.distance).toBeLessThan(18)
  stepWorld(again, input())
  expect(again.finding).toBeNull()
})

it('曲がり方の違反は、交差点の手前の車線まで戻る', () => {
  const route = ['n12>n02', 'n02>n01']
  const w = at(route[0], 60)
  const history = new History()
  history.record(w)
  for (let to = 62; to < 135; to += 2) {
    follow(w, [route[0]], { from: to - 2, to })
    history.record(w)
  }
  follow(w, route, { from: 134, to: 10 })
  expect(offence(w)).toBe('noBlinker')
  const p = place(history.rewind(w))
  expect(p.kind === 'lane' && p.lane.id).toBe(route[0])
  expect(p.kind === 'lane' && p.lane.length - p.s).toBeGreaterThan(25)
})

it('すぐ違反しても、最初の位置から始められる', () => {
  const w = beforeLine('n20>n21', 3)
  const history = new History()
  history.record(w)
  follow(w, ['n20>n21'], { from: TOWN.lanes['n20>n21'].stopLineS - 5 })
  expect(offence(w)).toBe('noStop')
  expect(history.rewind(w).distance).toBe(0)
})

it('どの違反と事故にも、題と事実と次の一手がある', () => {
  const offences: Offence[] = ['speeding', 'redLight', 'noStop', 'wrongSide', 'sidewalk', 'noEntry', 'noBlinker', 'wrongLane']
  const outcomes: Finding['outcome'][] = [
    ...offences.map((o) => ({ kind: 'offence' as const, offence: o })),
    { kind: 'crash', with: 'car' }, { kind: 'crash', with: 'object' },
  ]
  const texts = outcomes.map((outcome) => explain({ outcome, t: 0, at: { x: 0, y: 0 }, evidence: { speedKmh: 6, limitKmh: 30 } }))
  for (const m of texts) for (const s of [m.title, m.fact, m.next]) expect(s.length).toBeGreaterThan(3)
  expect(new Set(texts.map((m) => m.title)).size).toBe(texts.length)
  expect(texts[2].fact).toContain('6km/h')
})
