import { hitsRect, overlaps } from './collide'
import { lightFor } from './signals'
import { locate, TOWN, type Lane, type Place } from './town'
import type { Car, Vec } from './types'
import { DT } from './vehicle'

export type Offence = 'speeding' | 'redLight' | 'noStop' | 'wrongSide' | 'sidewalk' | 'noEntry' | 'noBlinker' | 'wrongLane'
export type Outcome = { kind: 'crash'; with: 'car' | 'object' } | { kind: 'offence'; offence: Offence }
export type Finding = { outcome: Outcome; t: number; at: Vec; evidence: { speedKmh: number; limitKmh?: number } }

type Side = 'left' | 'right'
export type RuleMemory = {
  place: Place
  limitKmh: number
  overLimitFor: number
  wrongSideFor: number
  sidewalkFor: number
  stoppedAtLine: boolean
  yellowCouldStop: boolean | null // 黄に変わった瞬間、安全に止まれたか
  laneIndex: number
  approach: Lane | null // 交差点に入る前に走っていた車線
  /** 合図が見えたとき、交差点まで最大で何m残っていたか。出していなければnull。 */
  signalled: Record<Side, number | null>
  blinkerSince: Record<Side, number>
  blinkerLast: Record<Side, number>
  lateBlinkers: number
}

/** 停止線はボンネットに隠れて見えないので、先端が少し出ただけなら数えない。 */
const LINE_SLACK = 1
const STOP_ZONE = 3
const STOPPED_KMH = 0.5
const REACTION = 1
const GENTLE_BRAKE = 3
const EARLY_BLINKER = 30
const LANE_CHANGE_BLINKER = 3

const kmh = (c: Car) => c.speed * 3.6
/** メーターに出る数字。判定も同じ数字で行う。 */
export const shownKmh = (c: Car) => Math.round(kmh(c))
const roadOf = (l: Lane) => `${l.from}>${l.to}`
const onLane = (p: Place, heading: number) => (p.kind === 'lane' && Math.cos(p.lane.heading - heading) > 0.5 ? p : null)

export function createRuleMemory(player: Car): RuleMemory {
  const place = locate(TOWN, player, player.heading)
  const lane = place.kind === 'lane' ? place.lane : null
  return {
    place,
    limitKmh: lane?.limitKmh ?? 30,
    overLimitFor: 0,
    wrongSideFor: 0,
    sidewalkFor: 0,
    stoppedAtLine: false,
    yellowCouldStop: null,
    laneIndex: lane?.index ?? 0,
    approach: lane,
    signalled: { left: null, right: null },
    blinkerSince: { left: 0, right: 0 },
    blinkerLast: { left: -Infinity, right: -Infinity },
    lateBlinkers: 0,
  }
}

type State = { t: number; player: Car; memory: RuleMemory }

export function checkCrash(player: Car, others: Car[]): Outcome | null {
  // 遠いものは細かく調べない
  const near = (x: number, y: number, reach: number) => Math.abs(x - player.x) < reach && Math.abs(y - player.y) < reach
  const hits = (c: Car) => near(c.x, c.y, 6) && overlaps(player, c)
  if (TOWN.parked.some(hits) || others.some(hits)) return { kind: 'crash', with: 'car' }
  if (TOWN.buildings.some((b) => near(b.x + b.w / 2, b.y + b.h / 2, 3 + Math.max(b.w, b.h) / 2) && hitsRect(player, b))) return { kind: 'crash', with: 'object' }
  return null
}

/** 1歩進めた直後に呼ぶ。 */
export function checkRoadRules(w: State): Offence | null {
  const { player, memory: m } = w
  const before = m.place
  const place = (m.place = locate(TOWN, player, player.heading))
  const enteredRoad = place.kind === 'lane' && !(before.kind === 'lane' && roadOf(before.lane) === roadOf(place.lane))
  if (place.kind === 'lane') m.limitKmh = place.lane.limitKmh
  rememberBlinker(w)

  // 曲がり終えた瞬間の判定は、次の道の記録を始める前に済ませる
  const turned = enteredRoad ? checkTurn(w, before, place.lane) : null
  if (enteredRoad) {
    m.approach = place.lane
    m.laneIndex = place.lane.index
    m.signalled = { left: null, right: null }
    m.stoppedAtLine = false
    m.yellowCouldStop = null
  }
  return (
    turned ??
    checkNoEntry(player, place) ??
    checkStopLine(w, before) ??
    checkLaneChange(w) ??
    checkSpeed(w) ??
    checkPosition(w)
  )
}

function rememberBlinker(w: State): void {
  const { memory: m, player } = w
  const side = player.blinker
  if (!side) return
  if (w.t - m.blinkerLast[side] > 2 * DT) m.blinkerSince[side] = w.t
  m.blinkerLast[side] = w.t
  const left = m.place.kind === 'lane' ? m.place.lane.length - m.place.s : 0
  // 前の道を抜けきるまでは、その道の合図として数える
  if (m.place.kind === 'lane' && m.approach && roadOf(m.place.lane) !== roadOf(m.approach)) return
  m.signalled[side] = Math.max(m.signalled[side] ?? 0, left)
}

function checkTurn(w: State, before: Place, to: Lane): Offence | null {
  const m = w.memory
  const from = m.approach
  if (before.kind !== 'junction' || !from || from.to !== to.from) return null
  const quarter = Math.round(((to.heading - from.heading) / (Math.PI / 2) + 8) % 4) % 4
  if (quarter === 0) return null
  const side: Side = quarter === 3 ? 'left' : 'right'
  if (from.count > 1 && m.laneIndex !== (side === 'left' ? 0 : from.count - 1)) return 'wrongLane'
  if (armCount(from.to) === 2) return null // 道が曲がっているだけ
  const signalled = m.signalled[side]
  if (signalled === null) return 'noBlinker'
  if (signalled < EARLY_BLINKER) m.lateBlinkers++
  return null
}

const armCount = (node: string) => {
  const arms = new Set<string>()
  for (const l of Object.values(TOWN.lanes)) {
    if (l.from === node) arms.add(l.to)
    if (l.to === node) arms.add(l.from)
  }
  return arms.size
}

function checkNoEntry(player: Car, place: Place): Offence | null {
  if (place.kind !== 'lane') return null
  const oneWay = TOWN.oneWay.some((o) => o.from === place.lane.from && o.to === place.lane.to)
  return oneWay && Math.cos(place.lane.heading - player.heading) < -0.5 ? 'noEntry' : null
}

function checkStopLine(w: State, before: Place): Offence | null {
  const { player, memory: m, t } = w
  const was = onLane(before, player.heading)
  if (!was || was.lane.control === 'none') return null
  const lane = was.lane
  const now = onLane(m.place, player.heading)
  const front = (s: number) => s + player.length / 2 - lane.stopLineS
  const ahead = front(now ? now.s : lane.length)

  if (lane.control === 'signal') {
    const light = lightFor(lane.to, lane.heading, t)
    if (light === 'yellow' && lightFor(lane.to, lane.heading, t - DT) === 'green') {
      const v = player.speed
      m.yellowCouldStop = -ahead > v * REACTION + v ** 2 / (2 * GENTLE_BRAKE)
    }
  } else if (ahead >= -STOP_ZONE && ahead < LINE_SLACK && kmh(player) < STOPPED_KMH) {
    m.stoppedAtLine = true
  }

  if (!(front(was.s) < LINE_SLACK && ahead >= LINE_SLACK)) return null
  if (lane.control === 'stop') return m.stoppedAtLine ? null : 'noStop'
  const light = lightFor(lane.to, lane.heading, t)
  return light === 'red' || (light === 'yellow' && m.yellowCouldStop) ? 'redLight' : null
}

function checkLaneChange(w: State): Offence | null {
  const { memory: m, t } = w
  const now = onLane(m.place, w.player.heading)
  if (!now || now.lane.count < 2) return null
  // 曲がり終えてすぐの間は、どちらの車線に落ち着くかを待つ
  if (now.s < 12) {
    m.laneIndex = now.lane.index
    return null
  }
  const border = now.lane.side + (now.lane.index === 0 ? -1.5 : 1.5)
  if (now.lane.index === m.laneIndex || Math.abs(now.lateral - border) < 0.3) return null
  const side: Side = now.lane.index > m.laneIndex ? 'right' : 'left'
  m.laneIndex = now.lane.index
  if (t - m.blinkerLast[side] > LANE_CHANGE_BLINKER) return 'noBlinker'
  if (m.blinkerLast[side] - m.blinkerSince[side] < LANE_CHANGE_BLINKER - 0.5) m.lateBlinkers++
  return null
}

function checkSpeed(w: State): Offence | null {
  const { memory: m, player } = w
  const over = shownKmh(player) - m.limitKmh
  m.overLimitFor = over > 0 ? m.overLimitFor + DT : 0
  return over >= 10 || m.overLimitFor >= 3 ? 'speeding' : null
}

function checkPosition(w: State): Offence | null {
  const { memory: m, player } = w
  const p = m.place
  const now = onLane(p, player.heading)
  const onSidewalk = p.kind === 'off' || (now !== null && Math.abs(now.lateral) + player.width / 2 > now.lane.half + 0.3)
  m.sidewalkFor = onSidewalk && player.speed > 0 ? m.sidewalkFor + DT : 0
  if (m.sidewalkFor >= 0.5) return 'sidewalk'

  const oneWay = now !== null && TOWN.oneWay.some((o) => o.from === now.lane.from && o.to === now.lane.to)
  // 中央線のある道は車体が線を踏み越えたら、ない道は車の中心が右半分に入ったら
  const across = now !== null && !oneWay && now.lateral < (now.lane.arterial ? player.width / 2 - 0.3 : -0.2)
  m.wrongSideFor = across && player.speed > 0 && !passingParked(player) ? m.wrongSideFor + DT : 0
  return m.wrongSideFor >= 2 ? 'wrongSide' : null
}

/** 左端に止まった車をよけている間か。 */
function passingParked(player: Car): boolean {
  const [fx, fy] = [Math.sin(player.heading), Math.cos(player.heading)]
  return TOWN.parked.some((c) => {
    const [dx, dy] = [c.x - player.x, c.y - player.y]
    const ahead = dx * fx + dy * fy
    const toLeft = -dx * fy + dy * fx
    return ahead > -10 && ahead < 15 && toLeft > 0 && toLeft < 5
  })
}

export function speedWarning(w: State): boolean {
  return shownKmh(w.player) > w.memory.limitKmh
}

