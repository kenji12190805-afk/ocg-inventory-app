import { checkCrash, checkRoadRules, createRuleMemory, shownKmh, type Finding, type RuleMemory } from './rules'
import { lanePoint, TOWN } from './town'
import { spawnTraffic, stepTraffic, type Npc } from './traffic'
import type { Car, Input } from './types'
import { createCar, DT, MU_DRY, stepCar } from './vehicle'

/** structuredCloneで丸ごと複製できる、ただのデータ。 */
export type World = {
  t: number
  rng: number
  carry: number // まだ進めていない端数の秒
  player: Car
  npcs: Npc[] // まわりの車
  distance: number
  memory: RuleMemory
  finding: Finding | null // 最初の事故か違反。入ったら世界は止まる
}

const MAX_CATCH_UP = 0.1

export function createWorld(opts: { seed: number; at?: { laneId: string; s: number }; traffic?: number }): World {
  const { laneId, s } = opts.at ?? { laneId: 'n20>n21', s: 12 }
  const lane = TOWN.lanes[laneId]
  const player = createCar(lanePoint(lane, s), lane.heading)
  const w: World = {
    t: 0,
    rng: opts.seed,
    carry: 0,
    player,
    npcs: [],
    distance: 0,
    memory: createRuleMemory(player),
    finding: null,
  }
  spawnTraffic(w, opts.traffic ?? 0)
  return w
}

export function stepWorld(w: World, input: Input): void {
  if (w.finding) return
  w.t += DT
  stepCar(w.player, input, MU_DRY, DT)
  w.distance += w.player.speed * DT
  stepTraffic(w)

  const crash = checkCrash(w.player, w.npcs)
  const offence = crash ? null : checkRoadRules(w)
  if (!crash && !offence) return
  w.finding = {
    outcome: crash ?? { kind: 'offence', offence: offence! },
    t: w.t,
    at: { x: w.player.x, y: w.player.y },
    evidence: { speedKmh: shownKmh(w.player), limitKmh: w.memory.limitKmh },
  }
  w.player.speed = 0
}

/** 実際に過ぎた時間だけ進める。画面を離れていた間の分は捨てる。 */
export function advance(w: World, input: () => Input, realSeconds: number): void {
  w.carry += Math.min(realSeconds, MAX_CATCH_UP)
  while (w.carry >= DT) {
    w.carry -= DT
    stepWorld(w, input())
  }
}
