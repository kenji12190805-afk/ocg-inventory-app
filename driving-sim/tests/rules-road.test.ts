import { describe, expect, it } from 'vitest'
import { lanePoint, TOWN } from '../src/sim/town'
import type { Blinker } from '../src/sim/types'
import { stepWorld } from '../src/sim/world'
import { at, beforeLine, follow, input, offence, wait, waitLight } from './helpers'

const always = (b: Blinker) => () => b
const L = (id: string) => TOWN.lanes[id]
const line = (id: string) => L(id).stopLineS

describe('速度', () => {
  const run = (kmh: number, seconds: number, w = at('n00>n10', 5)) => {
    const from = 5 + w.distance
    follow(w, ['n00>n10'], { kmh, from, to: from + (kmh / 3.6) * seconds })
    return w
  }
  it('30の道で40.1km/hは即アウト', () => {
    const w = run(40.1, 0.1)
    expect(offence(w)).toBe('speeding')
    expect(w.finding!.evidence).toEqual({ speedKmh: 40, limitKmh: 30 })
  })
  it('35km/hは2.9秒までに戻せばセーフ、3秒続くとアウト', () => {
    const w = run(35, 2.9)
    run(29, 1, w)
    expect(offence(w)).toBeNull()
    expect(offence(run(35, 3.2))).toBe('speeding')
  })
  it('片側2車線の道なら50km/hで走れる', () => {
    const w = at('n30>n31', 5)
    follow(w, ['n30>n31'], { kmh: 50, from: 5, to: 60 })
    expect(offence(w)).toBeNull()
  })
})

describe('信号', () => {
  const id = 'n10>n11'
  const go = (w: ReturnType<typeof at>, meters: number, kmh: number) =>
    follow(w, [id], { kmh, from: line(id) - meters - 2, to: line(id) + 3 })

  it('赤で停止線を越えるとアウト', () => {
    const w = beforeLine(id, 10)
    waitLight(w, 'n11', 0, 'red')
    go(w, 10, 20)
    expect(offence(w)).toBe('redLight')
  })
  it('赤の停止線で待っていればセーフ', () => {
    const w = beforeLine(id, 1)
    waitLight(w, 'n11', 0, 'red')
    wait(w, 20)
    expect(offence(w)).toBeNull()
  })
  it('止まれる距離で黄になったのに進むとアウト', () => {
    const w = beforeLine(id, 38)
    waitLight(w, 'n11', 0, 'yellow')
    go(w, 38, 40)
    expect(offence(w)).toBe('redLight')
  })
  it('止まりきれない距離の黄なら、そのまま進んでセーフ', () => {
    const w = beforeLine(id, 20)
    waitLight(w, 'n11', 0, 'yellow')
    go(w, 20, 40)
    expect(offence(w)).toBeNull()
  })
  it('50km/hで止まりきれない黄でも、赤になる前に通り抜けられる', () => {
    const two = 'n32>n33'
    const w = beforeLine(two, 45)
    waitLight(w, 'n33', 0, 'yellow')
    follow(w, [two], { kmh: 50, from: line(two) - 47, to: line(two) + 3 })
    expect(offence(w)).toBeNull()
  })
  it('青で入ったあと、交差点の中で赤になってもセーフ', () => {
    const w = beforeLine(id, 2)
    waitLight(w, 'n11', 0, 'green')
    go(w, 2, 10)
    wait(w, 30)
    follow(w, [id, 'n11>n12'], { from: line(id) + 1, to: 5 })
    expect(offence(w)).toBeNull()
  })
})

describe('一時停止', () => {
  const id = 'n20>n21'
  const pass = (w: ReturnType<typeof at>, from: number, kmh: number) => follow(w, [id], { kmh, from, to: L(id).length })

  it('3km/hで通過するとアウト', () => {
    const w = beforeLine(id, 6)
    pass(w, line(id) - 8, 3)
    expect(offence(w)).toBe('noStop')
    expect(w.finding!.evidence.speedKmh).toBe(3)
  })
  it('停止線の2m手前で止まってから進めばセーフ', () => {
    const w = beforeLine(id, 2)
    wait(w, 1)
    pass(w, line(id) - 4, 10)
    expect(offence(w)).toBeNull()
  })
  it('5m手前で止まっただけだとアウト', () => {
    const w = beforeLine(id, 5)
    wait(w, 1)
    pass(w, line(id) - 7, 10)
    expect(offence(w)).toBe('noStop')
  })
})

describe('走る場所', () => {
  const drive = (id: string, shift: number, seconds: number, from = 20) => {
    const w = at(id, from)
    follow(w, [id], { kmh: 20, from, to: from + (20 / 3.6) * seconds, shift })
    return w
  }
  it('右側を2.1秒走るとアウト、1.5秒で戻ればセーフ', () => {
    expect(offence(drive('n10>n11', -3, 2.1))).toBe('wrongSide')
    const w = drive('n10>n11', -3, 1.5)
    follow(w, ['n10>n11'], { from: 30, to: 45 })
    expect(offence(w)).toBeNull()
  })
  it('歩道に0.6秒乗るとアウト', () => {
    expect(offence(drive('n10>n11', 2, 0.6))).toBe('sidewalk')
  })
  it('止まっている車をよける間は、右側に出てもセーフ', () => {
    const l = L('n02>n12')
    expect(offence(drive(l.id, -1.75, 3.5, l.length * 0.45 - 12))).toBeNull()
    expect(offence(drive(l.id, -1.75, 3.5, 10))).toBe('wrongSide')
  })
  it('一方通行を逆に入るとアウト、正しい向きならセーフ', () => {
    const wrong = at('n24>n23', 40)
    const p = lanePoint(L('n22>n23'), L('n22>n23').length - 3)
    Object.assign(wrong.player, { ...p, heading: Math.PI, speed: 3 })
    stepWorld(wrong, input())
    expect(offence(wrong)).toBe('noEntry')
    const right = at('n22>n23', 3)
    follow(right, ['n22>n23'], { from: 3, to: 40 })
    expect(offence(right)).toBeNull()
  })
})

describe('合図', () => {
  const left = ['n01>n02', 'n02>n12'] // 右折
  const route = ['n12>n02', 'n02>n01'] // 左折
  it('合図なしで曲がるとアウト、直進はなくてよい', () => {
    for (const r of [left, route]) {
      const w = at(r[0], 40)
      follow(w, r, { from: 40, to: 10 })
      expect(offence(w)).toBe('noBlinker')
    }
    const straight = at('n01>n02', 40)
    follow(straight, ['n01>n02', 'n02>n03'], { from: 40, to: 10 })
    expect(offence(straight)).toBeNull()
  })
  it('反対の合図ではだめ', () => {
    const w = at(route[0], 40)
    follow(w, route, { from: 40, to: 10, blinker: always('right') })
    expect(offence(w)).toBe('noBlinker')
  })
  it('30m手前から出せばセーフ、15m手前からは遅い合図として数えるだけ', () => {
    const early = at(route[0], 40)
    follow(early, route, { from: 40, to: 10, blinker: (d) => (d < 35 ? 'left' : null) })
    expect([offence(early), early.memory.lateBlinkers]).toEqual([null, 0])
    const late = at(route[0], 40)
    follow(late, route, { from: 40, to: 10, blinker: (d) => (d < 15 ? 'left' : null) })
    expect([offence(late), late.memory.lateBlinkers]).toEqual([null, 1])
  })
  it('道が曲がっているだけの町のすみは、合図なしでよい', () => {
    const w = at('n01>n00', 60)
    follow(w, ['n01>n00', 'n00>n10'], { from: 60, to: 10 })
    expect(offence(w)).toBeNull()
  })
})

describe('片側2車線', () => {
  /** 左の車線から右の車線へ、横にずれていく。 */
  const change = (blinker: Blinker, waitSeconds: number) => {
    const w = at('n31>n32', 20)
    const [a, b] = [L('n31>n32'), L('n31>n32#2')]
    follow(w, [a.id], { from: 20, to: 20 + (20 / 3.6) * waitSeconds, blinker: always(blinker) })
    let s = 20 + (20 / 3.6) * waitSeconds
    for (let i = 0; i < 180 && !w.finding; i++, s += 20 / 3.6 / 60) {
      const [p, q, k] = [lanePoint(a, s), lanePoint(b, s), i / 180]
      Object.assign(w.player, { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, heading: 0, speed: 20 / 3.6 })
      stepWorld(w, input({ blinker }))
    }
    return w
  }
  it('合図なしの車線変更はアウト、右の合図を出せばセーフ', () => {
    expect(offence(change(null, 1))).toBe('noBlinker')
    expect(offence(change('left', 3))).toBe('noBlinker')
    const w = change('right', 3)
    expect([offence(w), w.memory.lateBlinkers]).toEqual([null, 0])
  })
  it('境の線の上でふらついても、車線変更とは数えない', () => {
    const w = at('n31>n32', 20)
    for (let i = 0; i < 100; i++) {
      Object.assign(w.player, { ...lanePoint(L('n31>n32'), 25, -1.5 + (i % 2 ? 0.2 : -0.2)), heading: 0, speed: 3 })
      stepWorld(w, input())
    }
    expect(offence(w)).toBeNull()
  })
  it('右の車線からの右折はセーフ、左の車線からの右折はアウト', () => {
    const good = at('n31>n32#2', 40)
    follow(good, ['n31>n32#2', 'n32>n42'], { from: 40, to: 10, blinker: always('right') })
    expect(offence(good)).toBeNull()

    const bad = at('n31>n32', L('n31>n32').length - 3)
    const [from, to] = [L('n31>n32'), L('n32>n42')]
    follow(bad, ['n31>n32'], { from: from.length - 3, blinker: always('right') })
    Object.assign(bad.player, { x: TOWN.nodes.n32.x, y: TOWN.nodes.n32.y })
    stepWorld(bad, input({ blinker: 'right' }))
    Object.assign(bad.player, { ...lanePoint(to, 2), heading: to.heading })
    stepWorld(bad, input({ blinker: 'right' }))
    expect(offence(bad)).toBe('wrongLane')
  })
})

it('最初の違反が後の違反で上書きされず、時間も止まる', () => {
  const w = at('n00>n10', 5)
  follow(w, ['n00>n10'], { kmh: 45, from: 5, to: 10 })
  const first = structuredClone(w)
  w.player.speed = 30
  for (let i = 0; i < 60; i++) stepWorld(w, input({ throttle: 1 }))
  expect(w.finding).toEqual(first.finding)
  expect(w.t).toBe(first.t)
})
