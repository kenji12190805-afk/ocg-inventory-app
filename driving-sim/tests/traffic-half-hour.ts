import { overlaps } from '../src/sim/collide'
import { lightFor } from '../src/sim/signals'
import { TOWN } from '../src/sim/town'
import { spawnTraffic, stepTraffic } from '../src/sim/traffic'
import { DT } from '../src/sim/vehicle'
import { createWorld, type World } from '../src/sim/world'

const isLane = (id: string) => TOWN.lanes[id] !== undefined
/** 自車を町の外に置いた、他の車だけの世界。 */
export function alone(seed: number, count = 12): World {
  const w = createWorld({ seed })
  w.player.x = -1000
  spawnTraffic(w, count)
  return w
}
export const hits = (w: World) => w.npcs.flatMap((a, i) => w.npcs.slice(i + 1).filter((b) => overlaps(a, b)).map((b) => `${a.id}と${b.id} ${w.t.toFixed(1)}秒`))

/** 12台だけで30分走らせて、おかしな動きを集める。 */
export function problemsInHalfHour(seed: number): string[] {
  const w = alone(seed)
  const still = new Map<number, number>()
  const stopped = new Map<number, boolean>()
  const problems: string[] = []
  let [turns, metres] = [0, 0]
  for (let i = 0; i < 30 * 60 * 60 && problems.length === 0; i++) {
    const before = w.npcs.map((n) => ({ id: n.route[0], s: n.s, next: n.route[1] }))
    w.t += DT
    stepTraffic(w)
    if (i % 6 === 0) problems.push(...hits(w))
    w.npcs.forEach((n, k) => {
      metres += n.speed * DT
      still.set(n.id, n.speed < 0.1 ? (still.get(n.id) ?? 0) + DT : 0)
      if (still.get(n.id)! >= 60) problems.push(`${n.id}が60秒動かない ${JSON.stringify(n)}`)
      const b = before[k]
      if (!isLane(b.id)) return
      const lane = TOWN.lanes[b.id]
      const [was, now] = [b.s + 2 - lane.stopLineS, (n.route[0] === b.id ? n.s : lane.length + 1) + 2 - lane.stopLineS]
      if (now > -3 && now < 0 && n.speed < 0.1) stopped.set(n.id, true)
      if (was < 0 && now >= 0) {
        if (lane.control === 'signal' && lightFor(lane.to, lane.heading, w.t) === 'red') problems.push(`${n.id}が赤で進んだ`)
        if (lane.control === 'stop' && !stopped.get(n.id)) problems.push(`${n.id}が止まらなかった`)
      }
      if (n.route[0] !== b.id) stopped.set(n.id, false)
      const { turn } = TOWN.connectors.find((c) => c.id === (isLane(n.route[0]) ? n.route[1] : n.route[0]))!
      const toEnd = isLane(n.route[0]) ? TOWN.lanes[n.route[0]].length - n.s : 0
      if (toEnd < 30 && n.blinker !== (turn === 'straight' ? null : turn)) problems.push(`${n.id}の合図がおかしい`)
      if (toEnd > 45 && n.blinker) problems.push(`${n.id}の合図が消えない`)
      if (n.route[0] !== b.id && turn !== 'straight') turns++
    })
  }
  if (turns < 100) problems.push(`曲がった回数が少ない ${turns}`)
  if (metres / 12 / (30 * 60) < 3) problems.push(`流れが遅い ${metres}`) // 平均で時速11km以上
  return problems
}

