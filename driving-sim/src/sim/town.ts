import { nextRandom } from './rng'
import type { Car, Vec } from './types'
import { createCar } from './vehicle'

export type Control = 'signal' | 'stop' | 'none'
export type Turn = 'left' | 'straight' | 'right'
export type SignKind = 'stop' | 'limit40' | 'limit50' | 'noEntry' | 'oneWay' | 'crosswalk' | 'school'

/** 1方向ぶんの車線。交差点の中は含まない。sは入口からの距離。 */
export type Lane = {
  id: string
  from: string
  to: string
  start: Vec
  end: Vec
  heading: number
  length: number
  limitKmh: 30 | 40 | 50
  arterial: boolean
  index: number // 同じ向きの車線を左から数えた番号
  count: number // 同じ向きの車線の数
  side: number // 道路の中央から車線の中心まで
  half: number // 車道の幅の半分
  control: Control
  stopLineS: number
  crosswalks: number[] // 横断歩道の中心のs。幅は3m
}
/** 交差点の中の通り道。 */
export type Connector = { id: string; from: string; to: string; turn: Turn; points: Vec[]; length: number }
export type Sign = { kind: SignKind; at: Vec; heading: number }
/** x,yは南西の角。 */
export type Rect = { x: number; y: number; w: number; h: number }
export type Building = Rect & { height: number; tint: number; kind: 'house' | 'school' }
export type Town = {
  nodes: Record<string, Vec>
  lanes: Record<string, Lane>
  connectors: Connector[]
  signs: Sign[]
  buildings: Building[]
  park: Rect
  parked: Car[]
  oneWay: { from: string; to: string }[]
}
/** lateralは道路の中央からの距離で、進む向きの左が正。 */
export type Place =
  | { kind: 'lane'; lane: Lane; s: number; lateral: number }
  | { kind: 'junction'; node: string }
  | { kind: 'off' }

export const XS = [0, 150, 300, 450, 600]
export const YS = [0, 100, 200, 300, 400]
export const SIDEWALK = 2.5
export const CROSSWALK_WIDTH = 3
/** 曲がり角の丸みの半径。 */
export const CORNER = 3.5

type RoadKind = 'local' | 'single' | 'double'
const COLS: RoadKind[] = ['local', 'single', 'local', 'double', 'local']
const ROWS: RoadKind[] = ['local', 'single', 'local', 'double', 'local']
/** sidesは道路の中央から各車線の中心まで。左の車線から順に並べる。 */
const ROAD: Record<RoadKind, { half: number; sides: number[]; limit: 30 | 40 | 50 }> = {
  local: { half: 2.5, sides: [1.25], limit: 30 }, // 全幅5.0m。中央線なし
  single: { half: 3.5, sides: [1.5], limit: 40 }, // 車線3.0m＋路肩0.5m
  double: { half: 6.5, sides: [4.5, 1.5], limit: 50 }, // 車線3.0m×2＋路肩0.5m
}
const arterialCol = (c: number) => COLS[c] !== 'local'
const arterialRow = (r: number) => ROWS[r] !== 'local'
export const colHalf = (c: number) => ROAD[COLS[c]].half
export const rowHalf = (r: number) => ROAD[ROWS[r]].half
const LOCAL = ROAD.local

const ONE_WAY = [{ from: 'n22', to: 'n23' }]
const SCHOOL_ROAD = ['n21>n22', 'n22>n21']

const name = (c: number, r: number) => `n${c}${r}`
const parse = (node: string) => ({ c: Number(node[1]), r: Number(node[2]) })
export const forward = (h: number): Vec => ({ x: Math.sin(h), y: Math.cos(h) })
export const leftOf = (h: number): Vec => ({ x: -Math.cos(h), y: Math.sin(h) })
export const offset = (p: Vec, h: number, ahead: number, toLeft: number): Vec => ({
  x: p.x + forward(h).x * ahead + leftOf(h).x * toLeft,
  y: p.y + forward(h).y * ahead + leftOf(h).y * toLeft,
})

const DIRECTIONS = [
  { dc: 0, dr: 1, heading: 0 },
  { dc: 1, dr: 0, heading: Math.PI / 2 },
  { dc: 0, dr: -1, heading: Math.PI },
  { dc: -1, dr: 0, heading: -Math.PI / 2 },
]

function buildLanes(): Record<string, Lane> {
  const lanes: Record<string, Lane> = {}
  for (let c = 0; c < XS.length; c++) {
    for (let r = 0; r < YS.length; r++) {
      for (const { dc, dr, heading } of DIRECTIONS) {
        const [c2, r2] = [c + dc, r + dr]
        if (XS[c2] === undefined || YS[r2] === undefined) continue
        const [from, to] = [name(c, r), name(c2, r2)]
        if (ONE_WAY.some((o) => o.from === to && o.to === from)) continue

        const vertical = dr !== 0
        const road = ROAD[vertical ? COLS[c] : ROWS[r]]
        const arterial = road !== LOCAL
        const margin = (cc: number, rr: number) => (vertical ? rowHalf(rr) : colHalf(cc)) + CORNER
        road.sides.forEach((side, index) => {
        const start = offset({ x: XS[c], y: YS[r] }, heading, margin(c, r), side)
        const end = offset({ x: XS[c2], y: YS[r2] }, heading, -margin(c2, r2), side)
        const length = Math.hypot(end.x - start.x, end.y - start.y)

        const isSignal = (cc: number, rr: number) => arterialCol(cc) && arterialRow(rr)
        const crossesArterial = vertical ? arterialRow(r2) : arterialCol(c2)
        const id = `${from}>${to}${index > 0 ? '#2' : ''}`
        const control: Control = isSignal(c2, r2)
          ? 'signal'
          : (!arterial && crossesArterial) || (to === 'n22' && !vertical)
            ? 'stop'
            : 'none'
        const crosswalks: number[] = []
        if (isSignal(c, r)) crosswalks.push(2)
        if (SCHOOL_ROAD.includes(id)) crosswalks.push(length / 2)
        if (isSignal(c2, r2)) crosswalks.push(length - 2)
        lanes[id] = {
          id, from, to, start, end, heading, length, arterial, control, crosswalks,
          index, side, count: road.sides.length, half: road.half,
          limitKmh: road.limit,
          stopLineS: isSignal(c2, r2) ? length - 5.5 : length - 1,
        }
        })
      }
    }
  }
  return lanes
}

function buildConnectors(lanes: Record<string, Lane>): Connector[] {
  const all = Object.values(lanes)
  const result: Connector[] = []
  for (const a of all) {
    for (const b of all) {
      if (a.to !== b.from || b.to === a.from) continue
      const d = Math.round(((b.heading - a.heading) / (Math.PI / 2) + 8) % 4)
      const turn: Turn = d === 0 ? 'straight' : d === 1 ? 'right' : 'left'
      // 直進は同じ車線、左折は左端から左端、右折は右端から右端
      const [i, j] = turn === 'left' ? [0, 0] : turn === 'right' ? [a.count - 1, b.count - 1] : [a.index, a.index]
      if (a.index !== i || b.index !== j) continue
      const points: Vec[] = []
      if (turn === 'straight') points.push(a.end, b.start)
      else {
        // 入る車線と出る車線の延長が交わる点を使った2次ベジェ曲線
        const f = forward(a.heading)
        const reach = (b.start.x - a.end.x) * f.x + (b.start.y - a.end.y) * f.y
        const corner = { x: a.end.x + f.x * reach, y: a.end.y + f.y * reach }
        for (let i = 0; i <= 12; i++) {
          const t = i / 12
          const [p, q, w] = [(1 - t) ** 2, 2 * t * (1 - t), t * t]
          points.push({ x: a.end.x * p + corner.x * q + b.start.x * w, y: a.end.y * p + corner.y * q + b.start.y * w })
        }
      }
      let length = 0
      for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
      result.push({ id: `${a.id}|${b.id}`, from: a.id, to: b.id, turn, points, length })
    }
  }
  return result
}

export const lanePoint = (l: Lane, s: number, toLeftOfLane = 0): Vec => offset(l.start, l.heading, s, toLeftOfLane)

function buildSigns(lanes: Record<string, Lane>): Sign[] {
  const signs: Sign[] = []
  for (const l of Object.values(lanes)) {
    if (l.index > 0) continue
    const curb = l.half - l.side + 0.6
    const put = (kind: SignKind, s: number) => signs.push({ kind, at: lanePoint(l, s, curb), heading: l.heading })
    if (l.control === 'stop') put('stop', l.stopLineS)
    if (l.arterial) put(l.count === 2 ? 'limit50' : 'limit40', 14)
    if (SCHOOL_ROAD.includes(l.id)) {
      put('school', 12)
      put('crosswalk', l.length / 2 - 3)
    }
    if (ONE_WAY.some((o) => o.from === l.from && o.to === l.to)) {
      put('oneWay', 3)
      // 出口側では、逆から来る車に向けて両側に立てる
      const back = l.heading + Math.PI
      for (const side of [1, -1]) {
        const toLeft = side * (LOCAL.half + 0.6)
        signs.push({ kind: 'noEntry', at: offset({ x: XS[parse(l.to).c], y: l.end.y }, back, 1, toLeft), heading: back })
      }
    }
  }
  return signs
}

function buildBuildings(): { buildings: Building[]; park: Rect } {
  const holder = { rng: 20261230 }
  const random = (min: number, max: number) => min + nextRandom(holder) * (max - min)
  const buildings: Building[] = []
  let park: Rect = { x: 0, y: 0, w: 0, h: 0 }
  const house = (x: number, y: number, w: number, h: number) =>
    buildings.push({ x, y, w, h, height: random(3.2, 9), tint: nextRandom(holder), kind: 'house' })
  /** 道に面した一列。隙間が路地の切れ目になる。 */
  const row = (from: number, to: number, place: (at: number, size: number) => void) => {
    for (let at = from; ; ) {
      const size = random(8, 14)
      if (at + size > to) return
      place(at, size)
      at += size + random(1.5, 4)
    }
  }
  const DEPTH = 10
  for (let c = 0; c < XS.length - 1; c++) {
    for (let r = 0; r < YS.length - 1; r++) {
      const x0 = XS[c] + colHalf(c) + SIDEWALK + 0.5
      const x1 = XS[c + 1] - colHalf(c + 1) - SIDEWALK - 0.5
      const y0 = YS[r] + rowHalf(r) + SIDEWALK + 0.5
      const y1 = YS[r + 1] - rowHalf(r + 1) - SIDEWALK - 0.5
      if (c === 1 && r === 1) {
        park = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
        continue
      }
      if (c === 2 && r === 1) {
        buildings.push({ x: x0 + 45, y: y0 + 18, w: 16, h: y1 - y0 - 36, height: 11, tint: 0.5, kind: 'school' })
        continue
      }
      row(x0, x1, (x, w) => house(x, y0, w, DEPTH))
      row(x0, x1, (x, w) => house(x, y1 - DEPTH, w, DEPTH))
      row(y0 + DEPTH + 2, y1 - DEPTH - 2, (y, h) => house(x0, y, DEPTH, h))
      row(y0 + DEPTH + 2, y1 - DEPTH - 2, (y, h) => house(x1 - DEPTH, y, DEPTH, h))
    }
  }
  // 町の外側にも一列並べて、道の先が空っぽに見えないようにする
  const edge = LOCAL.half + SIDEWALK + 0.5
  row(-18, 618, (x, w) => house(x, -edge - DEPTH, w, DEPTH))
  row(-18, 618, (x, w) => house(x, 400 + edge, w, DEPTH))
  row(-edge + 1, 400 + edge - 1, (y, h) => house(-edge - DEPTH, y, DEPTH, h))
  row(-edge + 1, 400 + edge - 1, (y, h) => house(600 + edge, y, DEPTH, h))
  return { buildings, park }
}

function buildParked(lanes: Record<string, Lane>): Car[] {
  return ['n02>n12', 'n32>n42', 'n20>n30', 'n34>n24', 'n03>n04', 'n42>n41'].map((id) => {
    const l = lanes[id]
    const toLeft = LOCAL.half - 0.1 - 0.85 - LOCAL.sides[0]
    return createCar(lanePoint(l, l.length * 0.45, toLeft), l.heading)
  })
}

function buildTown(): Town {
  const nodes: Record<string, Vec> = {}
  XS.forEach((x, c) => YS.forEach((y, r) => (nodes[name(c, r)] = { x, y })))
  const lanes = buildLanes()
  return {
    nodes, lanes,
    connectors: buildConnectors(lanes),
    signs: buildSigns(lanes),
    ...buildBuildings(),
    parked: buildParked(lanes),
    oneWay: ONE_WAY,
  }
}

export const TOWN: Town = buildTown()

const nearest = (values: number[], v: number) =>
  values.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(values[best] - v) ? i : best), 0)

/** その場所が道のどこかを返す。向かい合う車線があるときは、進む向きに近いほうを選ぶ。 */
export function locate(town: Town, p: Vec, heading: number): Place {
  const [c, r] = [nearest(XS, p.x), nearest(YS, p.y)]
  const [dx, dy] = [p.x - XS[c], p.y - YS[r]]
  const [hx, hy] = [colHalf(c), rowHalf(r)]

  if (Math.abs(dx) <= hx + CORNER && Math.abs(dy) <= hy + CORNER) {
    return onJunction(c, r, dx, dy) ? { kind: 'junction', node: name(c, r) } : { kind: 'off' }
  }

  const vertical = Math.abs(dx) <= hx
  if (!vertical && Math.abs(dy) > hy) return { kind: 'off' }
  const low = vertical ? YS.findLastIndex((y) => y <= p.y) : XS.findLastIndex((x) => x <= p.x)
  const [a, b] = vertical ? [name(c, low), name(c, low + 1)] : [name(low, r), name(low + 1, r)]
  const roads = [`${a}>${b}`, `${b}>${a}`].filter((id) => town.lanes[id] !== undefined)
  if (roads.length === 0) return { kind: 'off' }
  const road = roads.reduce((x, y) => (Math.cos(town.lanes[y].heading - heading) > Math.cos(town.lanes[x].heading - heading) ? y : x))
  let lane = town.lanes[road]
  const f = forward(lane.heading)
  const l = leftOf(lane.heading)
  const lateral = dx * (vertical ? l.x : 0) + dy * (vertical ? 0 : l.y)
  const right = town.lanes[`${road}#2`]
  if (right && lateral < (lane.side + right.side) / 2) lane = right
  return {
    kind: 'lane',
    lane,
    s: (p.x - lane.start.x) * f.x + (p.y - lane.start.y) * f.y,
    lateral,
  }
}

function onJunction(c: number, r: number, dx: number, dy: number): boolean {
  const [ux, uy] = [Math.abs(dx) - colHalf(c), Math.abs(dy) - rowHalf(r)]
  const armX = XS[c + Math.sign(dx)] !== undefined
  const armY = YS[r + Math.sign(dy)] !== undefined
  if (ux <= 0 && uy <= 0) return true
  if (ux <= 0) return armY
  if (uy <= 0) return armX
  return armX && armY && Math.hypot(CORNER - ux, CORNER - uy) >= CORNER
}
