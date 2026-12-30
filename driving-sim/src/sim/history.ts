import { createRuleMemory, type Finding } from './rules'
import { locate, TOWN } from './town'
import type { World } from './world'

const KEEP = 120 // 1mごとに1つ

/** 少し前の場面を覚えておき、間違えたところの手前からやり直せるようにする。 */
export class History {
  private past: World[] = []

  record(w: World): void {
    const last = this.past.at(-1)
    if (w.finding || (last && w.distance - last.distance < 1)) return
    this.past.push(structuredClone(w))
    if (this.past.length > KEEP) this.past.shift()
  }

  /** 手前の、車線の上にいた場面へ戻す。速度は0。 */
  rewind(w: World): World {
    const back = w.distance - metersBack(w.finding)
    const found = this.past.findLast((p) => p.distance <= back && isTidy(p, w.finding !== null && beforeTurn(w.finding)))
    const again = structuredClone(found ?? this.past[0] ?? w)
    this.past = this.past.filter((p) => p.distance <= again.distance)
    again.finding = null
    again.carry = 0
    again.player.speed = 0
    again.player.steer = 0
    again.player.blinker = null
    again.memory = { ...createRuleMemory(again.player), lateBlinkers: again.memory.lateBlinkers }
    return again
  }
}

const beforeTurn = (f: Finding) => f.outcome.kind === 'offence' && (f.outcome.offence === 'noBlinker' || f.outcome.offence === 'wrongLane')
const metersBack = (f: Finding | null) => (f && beforeTurn(f) ? 45 : 15)

function isTidy(w: World, needRoom: boolean): boolean {
  const { x, y, heading, width } = w.player
  const p = locate(TOWN, { x, y }, heading)
  if (p.kind !== 'lane' || Math.cos(p.lane.heading - heading) < 0.98) return false
  if (p.lateral < 0 || p.lateral + width / 2 > p.lane.half) return false
  return !needRoom || p.lane.length - p.s > 25
}
