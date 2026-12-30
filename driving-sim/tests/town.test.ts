import { expect, it } from 'vitest'
import { locate, TOWN, type Lane } from '../src/sim/town'
import type { Vec } from '../src/sim/types'

const lanes = Object.values(TOWN.lanes)
const forward = (h: number): Vec => ({ x: Math.sin(h), y: Math.cos(h) })
const left = (h: number): Vec => ({ x: -Math.cos(h), y: Math.sin(h) })
const along = (l: Lane, s: number, toLeft = 0): Vec => ({
  x: l.start.x + forward(l.heading).x * s + left(l.heading).x * toLeft,
  y: l.start.y + forward(l.heading).y * s + left(l.heading).y * toLeft,
})
const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y)

it('交点は25個で、信号の交点はちょうど4つ', () => {
  expect(Object.keys(TOWN.nodes)).toHaveLength(25)
  const signals = new Set(lanes.filter((l) => l.control === 'signal').map((l) => l.to))
  expect([...signals].sort()).toEqual(['n11', 'n13', 'n31', 'n33'])
})

it('生活道路は30、大通りは40、片側2車線の大通りは50', () => {
  for (const l of lanes) expect(l.limitKmh).toBe(!l.arterial ? 30 : l.count === 2 ? 50 : 40)
  expect(TOWN.lanes['n30>n31'].limitKmh).toBe(50)
  expect(TOWN.lanes['n13>n23'].limitKmh).toBe(50)
  expect(TOWN.lanes['n01>n11'].limitKmh).toBe(40)
  expect(TOWN.lanes['n10>n11'].arterial).toBe(true)
  expect(TOWN.lanes['n00>n01'].arterial).toBe(false)
})

it('生活道路から大通りに入る所は一時停止、大通り側は止まらない', () => {
  expect(TOWN.lanes['n01>n11'].control).toBe('signal')
  expect(TOWN.lanes['n02>n12'].control).toBe('stop')
  expect(TOWN.lanes['n11>n12'].control).toBe('none')
  expect(TOWN.lanes['n12>n22'].control).toBe('stop')
  expect(TOWN.lanes['n21>n22'].control).toBe('none')
})

it('どの車線からどの車線へもたどり着ける', () => {
  const next = new Map<string, string[]>()
  for (const c of TOWN.connectors) next.set(c.from, [...(next.get(c.from) ?? []), c.to])
  for (const begin of lanes) {
    const seen = new Set([begin.id])
    const queue = [begin.id]
    while (queue.length) for (const n of next.get(queue.pop()!) ?? []) if (!seen.has(n)) seen.add(n), queue.push(n)
    expect(seen.size).toBe(lanes.length)
  }
})

it('一方通行の逆向きの車線は存在しない', () => {
  expect(TOWN.lanes['n22>n23']).toBeDefined()
  expect(TOWN.lanes['n23>n22']).toBeUndefined()
  expect(TOWN.signs.some((s) => s.kind === 'noEntry')).toBe(true)
})

it('車線は道路の左側にある', () => {
  expect(TOWN.lanes['n10>n11'].start.x).toBeLessThan(150) // 北向きは西側
  expect(TOWN.lanes['n11>n10'].start.x).toBeGreaterThan(150) // 南向きは東側
  expect(TOWN.lanes['n01>n11'].start.y).toBeGreaterThan(100) // 東向きは北側
})

it('locateが車線、はみ出し、交差点、道の外を見分ける', () => {
  for (const l of lanes) {
    const middle = locate(TOWN, along(l, l.length / 2), l.heading)
    if (middle.kind !== 'lane') throw new Error(`${l.id}: ${middle.kind}`)
    expect(middle.lane.id).toBe(l.id)
    expect(middle.s).toBeCloseTo(l.length / 2, 5)
    expect(middle.lateral).toBeGreaterThan(0)
  }
  const l = TOWN.lanes['n10>n11']
  const across = locate(TOWN, along(l, 40, -3), l.heading)
  expect(across.kind === 'lane' && across.lane.id === l.id && across.lateral < 0).toBe(true)
  expect(locate(TOWN, along(l, 40, 3), l.heading).kind).toBe('off') // 歩道
  expect(locate(TOWN, TOWN.nodes.n11, 0)).toEqual({ kind: 'junction', node: 'n11' })
  expect(locate(TOWN, { x: 75, y: 50 }, 0).kind).toBe('off')
  expect(locate(TOWN, { x: 0, y: -6 }, 0).kind).toBe('off') // 角の外側
})

it('曲がる道は車線の端どうしをつなぎ、道路からはみ出さない', () => {
  for (const c of TOWN.connectors) {
    expect(distance(c.points[0], TOWN.lanes[c.from].end)).toBeLessThan(0.01)
    expect(distance(c.points.at(-1)!, TOWN.lanes[c.to].start)).toBeLessThan(0.01)
    for (const p of c.points.slice(1, -1)) expect(locate(TOWN, p, 0).kind, c.id).toBe('junction')
  }
})

it('左折・直進・右折の向きが正しい', () => {
  const turn = (from: string, to: string) => TOWN.connectors.find((c) => c.from === from && c.to === to)?.turn
  expect(turn('n10>n11', 'n11>n01')).toBe('left')
  expect(turn('n10>n11', 'n11>n12')).toBe('straight')
  expect(turn('n10>n11', 'n11>n21')).toBe('right')
})

it('建物は車道と歩道に重ならない', () => {
  expect(TOWN.buildings.length).toBeGreaterThan(80)
  // 車道＋歩道を長方形にして、重なりを調べる
  const edge = (line: number, single: number, double: number) => (line === double ? 6.5 : line === single ? 3.5 : 2.5) + 2.5
  const roads = [
    ...[0, 150, 300, 450, 600].map((x) => ({ x, e: edge(x, 150, 450) })).map(({ x, e }) => [x - e, -5, x + e, 405]),
    ...[0, 100, 200, 300, 400].map((y) => ({ y, e: edge(y, 100, 300) })).map(({ y, e }) => [-5, y - e, 605, y + e]),
  ]
  for (const b of TOWN.buildings) {
    for (const [x0, y0, x1, y1] of roads) {
      expect(b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0).toBe(false)
    }
  }
})

it('停止線は横断歩道の2m手前にある', () => {
  const l = TOWN.lanes['n10>n11']
  expect(l.crosswalks.at(-1)! - 1.5 - l.stopLineS).toBeCloseTo(2)
  expect(TOWN.lanes['n21>n22'].crosswalks.some((s) => Math.abs(s - TOWN.lanes['n21>n22'].length / 2) < 1)).toBe(true)
})

it('路上駐車は6台で、車道の左端にあり、交差点と横断歩道から10m以上離れている', () => {
  expect(TOWN.parked).toHaveLength(6)
  for (const car of TOWN.parked) {
    const place = locate(TOWN, car, car.heading)
    if (place.kind !== 'lane') throw new Error(place.kind)
    expect(place.lane.arterial).toBe(false)
    expect(place.lateral + car.width / 2).toBeGreaterThan(2.2)
    expect(place.lateral + car.width / 2).toBeLessThanOrEqual(2.5)
    expect(place.s).toBeGreaterThan(12)
    expect(place.lane.length - place.s).toBeGreaterThan(12)
    for (const s of place.lane.crosswalks) expect(Math.abs(place.s - s)).toBeGreaterThan(13.5)
  }
})

it('片側2車線の道は、左の車線が外側、右の車線が中央寄りにある', () => {
  const [l, right] = [TOWN.lanes['n30>n31'], TOWN.lanes['n30>n31#2']]
  expect([l.index, right.index, l.count]).toEqual([0, 1, 2])
  expect(l.start.x).toBeCloseTo(450 - 4.5)
  expect(right.start.x).toBeCloseTo(450 - 1.5)
  for (const lane of [l, right]) {
    const place = locate(TOWN, along(lane, 40), lane.heading)
    expect(place.kind === 'lane' && place.lane.id).toBe(lane.id)
  }
  const across = locate(TOWN, along(right, 40, -3), l.heading)
  expect(across.kind === 'lane' && across.lane.id === right.id && across.lateral < 0).toBe(true)
})

it('左折は左の車線から左の車線へ、右折は右の車線から右の車線へ', () => {
  for (const c of TOWN.connectors) {
    const [a, b] = [TOWN.lanes[c.from], TOWN.lanes[c.to]]
    if (c.turn === 'left') expect([a.index, b.index]).toEqual([0, 0])
    if (c.turn === 'right') expect([a.index, b.index]).toEqual([a.count - 1, b.count - 1])
    if (c.turn === 'straight') expect(a.index).toBe(b.index)
  }
})
