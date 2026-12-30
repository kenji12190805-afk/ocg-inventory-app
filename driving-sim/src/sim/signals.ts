export type Light = 'green' | 'yellow' | 'red'

const GREEN = 20
/** 50km/hで止まりきれない車が、赤になる前に通り抜けられる長さ。 */
const YELLOW = 4
const ALL_RED = 2
const HALF = GREEN + YELLOW + ALL_RED

/** 交差点ごとに変わる時刻をずらす。 */
const START: Record<string, number> = { n11: 0, n13: 14, n31: 27, n33: 40 }

/** headingの向きに進む車から見た信号の色。 */
export function lightFor(node: string, heading: number, t: number): Light {
  const northSouth = Math.abs(Math.cos(heading)) > 0.5
  const phase = (((t + (START[node] ?? 0) + (northSouth ? 0 : HALF)) % (2 * HALF)) + 2 * HALF) % (2 * HALF)
  return phase < GREEN ? 'green' : phase < GREEN + YELLOW ? 'yellow' : 'red'
}
