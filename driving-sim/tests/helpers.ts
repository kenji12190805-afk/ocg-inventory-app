import { lightFor, type Light } from '../src/sim/signals'
import { lanePoint, TOWN } from '../src/sim/town'
import type { Blinker, Input, Vec } from '../src/sim/types'
import { DT } from '../src/sim/vehicle'
import { createWorld, stepWorld, type World } from '../src/sim/world'

export const input = (over: Partial<Input> = {}): Input => ({ steer: 0, throttle: 0, brake: 0, blinker: null, ...over })

export const at = (laneId: string, s: number): World => createWorld({ seed: 1, at: { laneId, s } })

/** 車の先端が停止線の手前metersになる位置から始める。 */
export const beforeLine = (laneId: string, meters: number): World => at(laneId, TOWN.lanes[laneId].stopLineS - meters - 2)

/** 次の1歩で、その向きの信号がその色に変わる時刻へ進める。 */
export function waitLight(w: World, node: string, heading: number, light: Light): void {
  while (lightFor(node, heading, w.t) === light) w.t += DT
  while (lightFor(node, heading, w.t + DT) !== light) w.t += DT
}

/** 車線をつないだ道のりを、決まった速さでなぞる。shiftは左へのずれ。signalは曲がり始めまでの残り距離から合図を決める。 */
export function follow(
  w: World,
  laneIds: string[],
  opts: { kmh?: number; from?: number; to?: number; shift?: number; blinker?: (left: number) => Blinker } = {},
): void {
  const points: Vec[] = []
  laneIds.forEach((id, i) => {
    const lane = TOWN.lanes[id]
    const last = i === laneIds.length - 1
    points.push(lanePoint(lane, i === 0 ? (opts.from ?? 0) : 0, opts.shift), lanePoint(lane, last ? (opts.to ?? lane.length) : lane.length, opts.shift))
    if (last) return
    const c = TOWN.connectors.find((x) => x.from === id && x.to === laneIds[i + 1])
    if (!c) throw new Error(`${id} から ${laneIds[i + 1]} へは行けない`)
    points.push(...c.points.slice(1, -1))
  })
  const turnAt = TOWN.lanes[laneIds[0]].length - (opts.from ?? 0)
  const speed = (opts.kmh ?? 20) / 3.6
  let done = 0
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    for (let d = 0; d < length; d += speed * DT) {
      const heading = Math.atan2(b.x - a.x, b.y - a.y)
      Object.assign(w.player, { x: a.x + ((b.x - a.x) * d) / length, y: a.y + ((b.y - a.y) * d) / length, heading, speed, steer: 0 })
      stepWorld(w, input({ blinker: opts.blinker?.(turnAt - done) ?? null }))
      done += speed * DT
      if (w.finding) return
    }
  }
}

/** その場で止まっている。 */
export function wait(w: World, seconds: number): void {
  for (let t = 0; t < seconds; t += DT) {
    w.player.speed = 0
    stepWorld(w, input({ brake: 1 }))
  }
}

export const offence = (w: World): string | null =>
  w.finding === null ? null : w.finding.outcome.kind === 'offence' ? w.finding.outcome.offence : 'crash'
