import { nextRandom } from '../src/sim/rng'
import { lightFor } from '../src/sim/signals'
import { offset, TOWN, type Connector, type Lane } from '../src/sim/town'
import { mayEnter, usableConnectors } from '../src/sim/traffic'
import type { Input, Vec } from '../src/sim/types'
import type { World } from '../src/sim/world'

const TURN = 11 / 3.6
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/** 法令を守って、ハンドルとペダルだけで走る自動プレイヤー。 */
export class Autopilot {
  private random: { rng: number }
  private lane: Lane
  private next: Connector
  private inside = false
  private stopped = false
  private holding = false

  constructor(seed: number, laneId: string) {
    this.random = { rng: seed }
    this.lane = TOWN.lanes[laneId]
    this.next = this.pick()
  }

  private pick(): Connector {
    const options = usableConnectors(this.lane.id)
    return options[Math.floor(nextRandom(this.random) * options.length)]
  }

  private along = (l: Lane, p: Vec) => (p.x - l.start.x) * Math.sin(l.heading) + (p.y - l.start.y) * Math.cos(l.heading)

  drive(w: World): Input {
    const p = w.player
    const exit = TOWN.lanes[this.next.to]
    if (this.inside && this.along(exit, p) > 1 && Math.cos(exit.heading - p.heading) > 0.9) {
      this.lane = exit
      this.next = this.pick()
      this.inside = this.stopped = this.holding = false
    }
    const { lane, next } = this
    const s = this.along(lane, p)
    if (s > lane.length) this.inside = true

    const out = TOWN.lanes[next.to]
    const path = this.inside ? [...next.points, out.end] : [lane.start, ...next.points, out.end]
    const reach = 3 + p.speed * 0.5
    const goal = pointAhead(path, p, reach)
    const angle = Math.atan2(goal.x - p.x, goal.y - p.y) - p.heading
    const steer = clamp(Math.atan2(5 * Math.sin(angle), reach) / 0.6, -1, 1)

    let target = (Math.min(lane.limitKmh, out.limitKmh) - 2) / 3.6
    const turning = next.turn !== 'straight'
    const left = lane.length - s
    if (turning) target = Math.min(target, this.inside ? TURN : Math.sqrt(TURN ** 2 + 2 * 1.5 * Math.max(0, left - 2)))
    const line = lane.stopLineS - (s + 2)
    if (!this.inside && line > -0.9 && !this.free(w, line)) target = Math.min(target, Math.sqrt(4 * Math.max(0, line - 0.7)))
    if (p.speed < 0.1 && line < 2.5 && line > -0.9) this.stopped = true
    target = Math.min(target, this.behindLeader(w, path))

    const push = target - p.speed
    return {
      steer,
      throttle: clamp(push, 0, 0.6),
      brake: target < 0.3 ? 1 : clamp(-push, 0, 1),
      blinker: turning && (this.inside || left < 40) ? (next.turn as 'left' | 'right') : null,
    }
  }

  private free(w: World, line: number): boolean {
    const v = w.player.speed
    if (line > v * 1.5 + (v * v) / 4 + 3) return true // まだ決めなくてよい
    if (this.lane.control === 'stop' && !this.stopped) return false
    if (this.lane.control === 'signal') {
      const light = lightFor(this.lane.to, this.lane.heading, w.t)
      // 曲がるなら減速で時間がかかり、赤になりやすい。止まれるなら止まる
      const slow = this.next.turn !== 'straight' || v < 4
      // 黄で止まると一度決めたら、青になるまで変えない
      if (light === 'green') this.holding = false
      else if (light === 'red' || line > v + (v * v) / 6 || (slow && line > (v * v) / 7 + 0.2)) this.holding = true
      if (this.holding) return false
    }
    return mayEnter(w, { id: Infinity, connector: this.next })
  }

  /** 前にいる車の手前で止まれる速さ。 */
  private behindLeader(w: World, path: Vec[]): number {
    let slowest = Infinity
    const near = w.npcs.filter((n) => Math.hypot(n.x - w.player.x, n.y - w.player.y) < 50)
    for (let d = 2; d < 45 && near.length > 0; d += 1) {
      const at = pointAhead(path, w.player, d)
      for (const n of near) {
        const [dx, dy] = [at.x - n.x, at.y - n.y]
        const ahead = Math.abs(dx * Math.sin(n.heading) + dy * Math.cos(n.heading))
        const side = Math.abs(dx * Math.cos(n.heading) - dy * Math.sin(n.heading))
        if (ahead > 2.9 || side > 1.75) continue
        const same = Math.max(0, n.speed * Math.cos(n.heading - w.player.heading))
        slowest = Math.min(slowest, Math.sqrt(same ** 2 + 2 * 2.5 * Math.max(0, d - 2 - 2.5 - w.player.speed * 0.7)))
      }
    }
    return slowest
  }
}

/** 経路の上で、いまの位置からmetersだけ先の点。 */
function pointAhead(path: Vec[], from: Vec, meters: number): Vec {
  let best = { d: Infinity, i: 1, t: 0 }
  const size = (i: number) => Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y)
  for (let i = 1; i < path.length; i++) {
    const [a, b, l] = [path[i - 1], path[i], size(i)]
    if (l < 1e-6) continue
    const t = clamp(((from.x - a.x) * (b.x - a.x) + (from.y - a.y) * (b.y - a.y)) / l ** 2, 0, 1)
    const d = Math.hypot(a.x + (b.x - a.x) * t - from.x, a.y + (b.y - a.y) * t - from.y)
    if (d < best.d) best = { d, i, t }
  }
  let left = meters + best.t * size(best.i)
  for (let i = best.i; i < path.length; i++) {
    const l = size(i)
    if (left <= l && l > 1e-6) {
      const [a, b] = [path[i - 1], path[i]]
      return { x: a.x + ((b.x - a.x) * left) / l, y: a.y + ((b.y - a.y) * left) / l }
    }
    left -= l
  }
  const [a, b] = [path[path.length - 2], path[path.length - 1]]
  return offset(b, Math.atan2(b.x - a.x, b.y - a.y), left, 0)
}
