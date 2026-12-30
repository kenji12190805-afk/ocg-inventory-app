import { expect, it } from 'vitest'
import { lightFor } from '../src/sim/signals'

const [NORTH, EAST, SOUTH] = [0, Math.PI / 2, Math.PI]
const times = Array.from({ length: 2000 }, (_, i) => i / 10)

it('交差する2方向が同時に青や黄にならない', () => {
  for (const node of ['n11', 'n13', 'n31', 'n33']) {
    for (const t of times) expect([lightFor(node, NORTH, t), lightFor(node, EAST, t)]).toContain('red')
  }
})

it('向かい合う方向は同じ色になる', () => {
  for (const t of times) expect(lightFor('n11', NORTH, t)).toBe(lightFor('n11', SOUTH, t))
})

it('青20秒、黄4秒、赤の順に変わる', () => {
  const count = { green: 0, yellow: 0, red: 0 }
  for (let i = 0; i < 520; i++) count[lightFor('n11', NORTH, i / 10)]++
  expect(count).toEqual({ green: 200, yellow: 40, red: 280 })
  const next = { green: 'yellow', yellow: 'red', red: 'green' }
  for (const t of times) {
    const [a, b] = [lightFor('n11', NORTH, t), lightFor('n11', NORTH, t + 0.1)]
    if (a !== b) expect(b).toBe(next[a])
  }
})
