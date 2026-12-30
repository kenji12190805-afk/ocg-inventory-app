import { hitsRect, overlaps } from './collide'
import { lanePoint, TOWN } from './town'
import type { Car, Input } from './types'
import { createCar, DT, MU_DRY, stepCar } from './vehicle'

/** structuredCloneで丸ごと複製できる、ただのデータ。 */
export type World = {
  t: number
  rng: number
  carry: number // まだ進めていない端数の秒
  player: Car
  distance: number
  bumped: boolean
}

const MAX_CATCH_UP = 0.1

export function createWorld(opts: { seed: number; at?: { laneId: string; s: number } }): World {
  const { laneId, s } = opts.at ?? { laneId: 'n20>n21', s: 12 }
  const lane = TOWN.lanes[laneId]
  return {
    t: 0,
    rng: opts.seed,
    carry: 0,
    player: createCar(lanePoint(lane, s), lane.heading),
    distance: 0,
    bumped: false,
  }
}

export function stepWorld(w: World, input: Input): void {
  w.t += DT
  if (w.bumped) return
  stepCar(w.player, input, MU_DRY, DT)
  w.distance += w.player.speed * DT
  if (TOWN.buildings.some((b) => hitsRect(w.player, b)) || TOWN.parked.some((c) => overlaps(w.player, c))) {
    w.bumped = true
    w.player.speed = 0
  }
}

/** 実際に過ぎた時間だけ進める。画面を離れていた間の分は捨てる。 */
export function advance(w: World, input: () => Input, realSeconds: number): void {
  w.carry += Math.min(realSeconds, MAX_CATCH_UP)
  while (w.carry >= DT) {
    w.carry -= DT
    stepWorld(w, input())
  }
}
