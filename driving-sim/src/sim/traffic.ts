import { nextRandom } from './rng'
import { lightFor } from './signals'
import { forward, lanePoint, TOWN, type Connector, type Lane } from './town'
import type { Blinker, Car, Vec } from './types'
import { createCar, DT } from './vehicle'
import type { World } from './world'

/** 車線と交差点の通り道を、レールのようにたどる車。 */
export type Npc = Car & {
  id: number
  route: string[] // いまいる場所から先の、車線と通り道のid。交互に並ぶ
  s: number // いまいる場所の入口から、車の中心まで
  accel: number
  stopped: boolean // 一時停止を済ませた
  reserved: string | null // 通ってよいと決まった交差点の通り道
}

const THINK_EVERY = 6 // 判断は毎秒10回。動きは毎秒60回
const HALF_LENGTH = 2
const TIME_GAP = 2
const MIN_GAP = 2
const ACCEL = 1.5
const BRAKE = 2
const HARD_BRAKE = 8
const TURN_SPEED = { left: 3.5, straight: Infinity, right: 5 }
const BLINK_FROM = 40
const YIELD_SECONDS = 4
/** 自車を優先するときは、余裕を長めにとる。 */
const YIELD_SECONDS_PLAYER = 6
const MOVING = 0.5

// ---- 他の車が使う道 ----
// 路上駐車のある道は両方向とも通らない。自車はバックできないので、すれ違えずに詰まるのを防ぐため。
const connectorById = new Map(TOWN.connectors.map((c) => [c.id, c]))
const usable: Set<string> = (() => {
  const blocked = (l: Lane) =>
    TOWN.parked.some((c) => {
      const f = forward(l.heading)
      const [dx, dy] = [c.x - l.start.x, c.y - l.start.y]
      const ahead = dx * f.x + dy * f.y
      return ahead > 0 && ahead < l.length && Math.abs(dx * f.y - dy * f.x) < 5
    })
  const ids = new Set(Object.values(TOWN.lanes).filter((l) => !blocked(l)).map((l) => l.id))
  // 行き止まりになる車線を、なくなるまで取り除く
  for (let removed = true; removed; ) {
    removed = false
    for (const id of ids) {
      if (TOWN.connectors.some((c) => c.from === id && ids.has(c.to))) continue
      ids.delete(id)
      removed = true
    }
  }
  return ids
})()
export const usableLanes = (): string[] => [...usable]
const exits = new Map([...usable].map((id) => [id, TOWN.connectors.filter((c) => c.from === id && usable.has(c.to))]))
export const usableConnectors = (laneId: string): Connector[] => exits.get(laneId) ?? []

// ---- 進路が交わるか ----
const resample = (c: Connector): Vec[] => {
  const n = Math.ceil(c.length / 0.7)
  return Array.from({ length: n + 1 }, (_, i) => along(c, (c.length * i) / n))
}
function along(c: Connector, s: number): Vec {
  let left = s
  for (let i = 1; i < c.points.length; i++) {
    const [a, b] = [c.points[i - 1], c.points[i]]
    const l = Math.hypot(b.x - a.x, b.y - a.y)
    if (left <= l || i === c.points.length - 1) return { x: a.x + ((b.x - a.x) * left) / l, y: a.y + ((b.y - a.y) * left) / l }
    left -= l
  }
  return c.points[0]
}
const conflicts: Map<string, Set<string>> = (() => {
  const paths = new Map(TOWN.connectors.map((c) => [c.id, resample(c)]))
  const result = new Map(TOWN.connectors.map((c) => [c.id, new Set<string>()]))
  for (const a of TOWN.connectors) {
    for (const b of TOWN.connectors) {
      if (a.from === b.from || TOWN.lanes[a.from].to !== TOWN.lanes[b.from].to) continue
      if (paths.get(a.id)!.some((p) => paths.get(b.id)!.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 2.3))) result.get(a.id)!.add(b.id)
    }
  }
  return result
})()

// ---- 位置 ----
const lengthOf = (id: string) => TOWN.lanes[id]?.length ?? connectorById.get(id)!.length
const pointOf = (id: string, s: number): Vec => (TOWN.lanes[id] ? lanePoint(TOWN.lanes[id], s) : along(connectorById.get(id)!, s))

/** 車の中心からaheadだけ先（負なら後ろ）の点。 */
function routePoint(n: Npc, ahead: number): Vec {
  let s = n.s + ahead
  if (s < 0) {
    const c = connectorById.get(n.route[0])
    const from = c && TOWN.lanes[c.from]
    return from ? lanePoint(from, from.length + s) : lanePoint(TOWN.lanes[n.route[0]], s)
  }
  let i = 0
  while (i < n.route.length - 1 && s > lengthOf(n.route[i])) s -= lengthOf(n.route[i++])
  return pointOf(n.route[i], s)
}

function place(n: Npc): void {
  const [front, back, at] = [routePoint(n, 1.25), routePoint(n, -1.25), routePoint(n, 0)]
  n.x = at.x
  n.y = at.y
  n.heading = Math.atan2(front.x - back.x, front.y - back.y)
}

/** 先の行き先を、常に車線2本ぶん決めておく。 */
function extend(w: World, n: Npc): void {
  while (n.route.length < 5) {
    const last = n.route[n.route.length - 1]
    const c = connectorById.get(last)
    if (c) n.route.push(c.to)
    else {
      const options = usableConnectors(last)
      n.route.push(options[Math.floor(nextRandom(w) * options.length)].id)
    }
  }
}

export function spawnTraffic(w: World, count: number, at?: { laneId: string; s: number; speed: number }[]): void {
  const lanes = usableLanes()
  for (let i = 0; i < count; i++) {
    let spot = at?.[i]
    for (let tries = 0; !spot && tries < 500; tries++) {
      const lane = TOWN.lanes[lanes[Math.floor(nextRandom(w) * lanes.length)]]
      const s = 8 + nextRandom(w) * (lane.stopLineS - 24)
      const p = lanePoint(lane, s)
      const far = (o: Vec, meters: number) => Math.hypot(o.x - p.x, o.y - p.y) > meters
      if (far(w.player, 30) && w.npcs.every((n) => far(n, 14))) spot = { laneId: lane.id, s, speed: 5 }
    }
    if (!spot) return
    const lane = TOWN.lanes[spot.laneId]
    const npc: Npc = {
      ...createCar(lanePoint(lane, spot.s), lane.heading),
      id: w.npcs.length, route: [lane.id], s: spot.s, speed: spot.speed, accel: 0, stopped: false, reserved: null,
    }
    extend(w, npc)
    signalTurn(npc)
    w.npcs.push(npc)
  }
}

export function stepTraffic(w: World): void {
  const tick = Math.round(w.t / DT)
  for (const n of w.npcs) {
    if ((tick + n.id) % THINK_EVERY === 0) think(w, n)
    n.speed = Math.max(0, n.speed + n.accel * DT)
    n.s += n.speed * DT
    while (n.s > lengthOf(n.route[0])) {
      n.s -= lengthOf(n.route[0])
      n.route.shift()
      n.stopped = false
    }
    extend(w, n)
    signalTurn(n)
    place(n)
  }
}

function signalTurn(n: Npc): void {
  const lane = TOWN.lanes[n.route[0]] as Lane | undefined
  const { turn } = connectorById.get(lane ? n.route[1] : n.route[0])!
  const near = !lane || lane.length - n.s < BLINK_FROM
  n.blinker = near && turn !== 'straight' ? (turn as Blinker) : null
}

function think(w: World, n: Npc): void {
  const lane = TOWN.lanes[n.route[0]] as Lane | undefined
  const connector = connectorById.get(lane ? n.route[1] : n.route[0])!
  const exit = TOWN.lanes[connector.to]
  const toEnd = lane ? lane.length - n.s : 0
  // 前の交差点を抜けきるまでは、予約を持ち続ける
  if (lane && n.reserved && n.reserved !== connector.id && n.s > HALF_LENGTH + 1.5) n.reserved = null

  let limit = ((lane ?? exit).limitKmh / 3.6) * 0.9
  const slowTo = (speed: number, distance: number, decel = BRAKE * 0.75) => {
    limit = Math.min(limit, Math.sqrt(speed ** 2 + 2 * decel * Math.max(0, distance)))
  }
  slowTo(TURN_SPEED[connector.turn], toEnd - 1)
  slowTo((exit.limitKmh / 3.6) * 0.9, toEnd)

  if (lane) {
    const line = lane.stopLineS - (n.s + HALF_LENGTH)
    if (line > 0 && line < 3 && n.speed < 0.1) n.stopped = true
    if (line > 0 && !permitted(w, n, lane, connector, line)) slowTo(0, line - 0.7)
  }

  let accel = n.speed > limit ? -(n.speed - limit) / 0.35 : ACCEL * (1 - (n.speed / Math.max(limit, 0.1)) ** 4)
  if (limit < 0.2) accel = -n.speed / 0.1
  const leader = obstacleAhead(w, n)
  if (leader) accel = Math.min(accel, follow(n.speed, leader.speed, leader.gap))
  n.accel = Math.max(-HARD_BRAKE, accel)
  n.braking = n.speed < 0.1 || n.accel < (n.braking ? -0.2 : -0.7)
}

/** 前の車に合わせた加減速（IDM）。 */
function follow(v: number, leader: number, gap: number): number {
  const closing = v - leader
  if (gap < 0.5 || (closing > 0 && closing ** 2 / (2 * HARD_BRAKE * 0.7) > gap - 1)) return -HARD_BRAKE
  const wanted = MIN_GAP + Math.max(0, v * TIME_GAP + (v * closing) / (2 * Math.sqrt(ACCEL * BRAKE)))
  return ACCEL * (1 - (wanted / gap) ** 2)
}

/** 自分の通り道の上にいる、いちばん近い車。 */
function obstacleAhead(w: World, n: Npc): { gap: number; speed: number } | null {
  const reach = 8 + n.speed * TIME_GAP + n.speed ** 2 / (2 * BRAKE)
  const near = [...w.npcs, w.player].filter((c) => c !== n && Math.hypot(c.x - n.x, c.y - n.y) < reach + 6)
  if (near.length === 0) return null
  const blocked = (d: number) => {
    const p = routePoint(n, HALF_LENGTH + d)
    return near.find((c) => {
      const [dx, dy] = [p.x - c.x, p.y - c.y]
      const [sin, cos] = [Math.sin(c.heading), Math.cos(c.heading)]
      return Math.abs(dx * sin + dy * cos) < c.length / 2 + 1 && Math.abs(dx * cos - dy * sin) < c.width / 2 + 1
    })
  }
  for (let d = 0; d < reach; d += 1.5) {
    let hit = blocked(d)
    if (!hit) continue
    let [clear, full] = [Math.max(0, d - 1.5), d]
    for (let i = 0; i < 4; i++) {
      const mid = (clear + full) / 2
      const h = blocked(mid)
      if (h) [full, hit] = [mid, h]
      else clear = mid
    }
    const [a, b] = [routePoint(n, HALF_LENGTH + full), routePoint(n, HALF_LENGTH + full + 0.5)]
    const heading = Math.atan2(b.x - a.x, b.y - a.y)
    // 触れるまでに1mの余白があるので、その分を足しておく
    return { gap: full + 0.7, speed: hit.speed * Math.cos(hit.heading - heading) }
  }
  return null
}

function permitted(w: World, n: Npc, lane: Lane, connector: Connector, line: number): boolean {
  const v = n.speed
  if (lane.control === 'signal') {
    const light = lightFor(lane.to, lane.heading, w.t)
    if (light === 'red' || (light === 'yellow' && line > v ** 2 / (2 * 3) + 0.3)) {
      if (n.reserved === connector.id) n.reserved = null
      return false
    }
  }
  if (n.reserved === connector.id) return true
  if (lane.control === 'stop' && !n.stopped) return false
  // まだ余裕をもって止まれる距離なら、決めるのは先でよい
  if (line > v + v ** 2 / (2 * BRAKE * 0.75) + 3) return true
  if (!mayEnter(w, { id: n.id, connector }) || !exitHasRoom(w, n, connector)) return false
  n.reserved = connector.id
  return true
}

// ---- 交差点に入ってよいか ----
type Rival = { id: number; lane: Lane; connectors: Connector[]; line: number; speed: number; inside: boolean }

function rivals(w: World, node: string, me: number): Rival[] {
  const list: Rival[] = []
  for (const n of w.npcs) {
    if (n.id === me) continue
    const c = connectorById.get(TOWN.lanes[n.route[0]] ? n.route[1] : n.route[0])!
    // 抜けきっていない車は、まだ交差点の中にいるとみなす
    for (const id of new Set([n.reserved, c.id])) {
      const own = id && connectorById.get(id)
      if (!own || TOWN.lanes[own.from].to !== node) continue
      const lane = TOWN.lanes[own.from]
      const line = n.route[0] === own.from ? lane.stopLineS - n.s - HALF_LENGTH : 0
      list.push({ id: n.id, lane, connectors: [own], line, speed: n.speed, inside: n.reserved === id })
    }
  }
  const player = me === Infinity ? null : playerRival(w, node)
  if (player) list.push(player)
  return list
}

/** 自車の行き先は、ウィンカーと走っている車線から読み取る。 */
function playerRival(w: World, node: string): Rival | null {
  const { place, approach: lane } = w.memory
  if (!lane || lane.to !== node) return null
  const inside = place.kind === 'junction' && place.node === node
  if (!inside && !(place.kind === 'lane' && place.lane.to === node && place.lane.from === lane.from)) return null
  const now = place.kind === 'lane' ? place.lane : lane
  const all = TOWN.connectors.filter((c) => c.from === now.id)
  const guess = all.filter((c) => c.turn === (w.player.blinker ?? 'straight'))
  const line = place.kind === 'lane' ? now.stopLineS - place.s - w.player.length / 2 : 0
  const entering = inside || line < 0 || (line < 3 && w.player.speed > 1 && now.control !== 'none')
  return { id: Infinity, lane: now, connectors: guess.length > 0 ? guess : all, line, speed: w.player.speed, inside: entering }
}

/** 予約した車がいればそれを待ち、優先される車が来ていれば譲る。 */
export function mayEnter(w: World, me: { id: number; connector: Connector }): boolean {
  const mine = me.connector
  const crossing = conflicts.get(mine.id)!
  const lane = TOWN.lanes[mine.from]
  for (const r of rivals(w, lane.to, me.id)) {
    const theirs = r.connectors.filter((c) => crossing.has(c.id))
    if (theirs.length === 0) continue
    if (r.inside) return false
    if (r.lane.control === 'signal' && lightFor(lane.to, r.lane.heading, w.t) === 'red') continue
    if (!theirs.some((c) => yieldsTo(mine, c))) continue
    if (r.speed > MOVING) {
      if (r.line / r.speed < (r.id === Infinity ? YIELD_SECONDS_PLAYER : YIELD_SECONDS)) return false
    } else if (r.line < 4 && r.id < me.id) return false // お互い止まって譲り合ったら、番号の小さい車から
  }
  return true
}

function yieldsTo(mine: Connector, theirs: Connector): boolean {
  const [a, b] = [TOWN.lanes[mine.from], TOWN.lanes[theirs.from]]
  if ((a.control === 'stop') !== (b.control === 'stop')) return a.control === 'stop'
  const facing = Math.cos(a.heading - b.heading)
  if (facing < -0.5) return mine.turn === 'right' && theirs.turn !== 'right'
  if (a.control === 'signal') return false // 交差する側は赤
  return Math.sin(b.heading - a.heading) > 0.5 // 左から来る車が優先
}

/** 交差点の中で立ち往生しないよう、出口に自分の車が入るだけの空きがあるか。 */
function exitHasRoom(w: World, n: Npc, connector: Connector): boolean {
  let need = 7
  for (const o of w.npcs) if (o.id !== n.id && o.reserved && o.route[0] !== connector.to && connectorById.get(o.reserved)!.to === connector.to) need += 6.5
  const exit = TOWN.lanes[connector.to]
  const f = forward(exit.heading)
  return [...w.npcs, w.player].every((c) => {
    if (c === n || c.speed > 3) return true
    const [dx, dy] = [c.x - exit.start.x, c.y - exit.start.y]
    const [ahead, side] = [dx * f.x + dy * f.y, Math.abs(dx * f.y - dy * f.x)]
    return side > 1.7 || ahead < -2 || ahead > exit.length || ahead - c.length / 2 > need
  })
}
