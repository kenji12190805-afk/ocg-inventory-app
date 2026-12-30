import { usableLanes } from '../src/sim/traffic'
import { createWorld, stepWorld } from '../src/sim/world'
import { Autopilot } from './autopilot'

export function driveHalfHour(seed: number) {
  const lanes = usableLanes()
  const laneId = lanes[(seed * 7) % lanes.length]
  const w = createWorld({ seed, at: { laneId, s: 12 }, traffic: 12 })
  const pilot = new Autopilot(seed, laneId)
  let [still, stuck] = [0, false]
  for (let i = 0; i < 30 * 60 * 60 && !w.finding && !stuck; i++) {
    stepWorld(w, pilot.drive(w))
    still = w.player.speed < 0.1 ? still + 1 : 0
    stuck = still > 90 * 60
  }
  const where = { t: w.t, at: w.player, near: w.npcs.filter((n) => Math.hypot(n.x - w.player.x, n.y - w.player.y) < 25) }
  return { finding: w.finding && { ...w.finding, where }, stuck: stuck && where, far: w.distance > 5000 || w.distance }
}
