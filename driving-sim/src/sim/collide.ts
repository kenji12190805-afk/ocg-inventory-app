import type { Rect } from './town'
import type { Car, Vec } from './types'

type Box = { center: Vec; axes: [Vec, Vec]; half: [number, number] }

const carBox = (c: Car): Box => ({
  center: c,
  axes: [
    { x: Math.sin(c.heading), y: Math.cos(c.heading) },
    { x: Math.cos(c.heading), y: -Math.sin(c.heading) },
  ],
  half: [c.length / 2, c.width / 2],
})
const rectBox = (r: Rect): Box => ({
  center: { x: r.x + r.w / 2, y: r.y + r.h / 2 },
  axes: [{ x: 1, y: 0 }, { x: 0, y: 1 }],
  half: [r.w / 2, r.h / 2],
})

/** 回転した長方形どうしの重なり（分離軸定理）。 */
function boxesOverlap(a: Box, b: Box): boolean {
  const d = { x: b.center.x - a.center.x, y: b.center.y - a.center.y }
  const reach = (box: Box, axis: Vec) =>
    box.half[0] * Math.abs(box.axes[0].x * axis.x + box.axes[0].y * axis.y) +
    box.half[1] * Math.abs(box.axes[1].x * axis.x + box.axes[1].y * axis.y)
  return [...a.axes, ...b.axes].every((axis) => Math.abs(d.x * axis.x + d.y * axis.y) < reach(a, axis) + reach(b, axis))
}

export const overlaps = (a: Car, b: Car): boolean => boxesOverlap(carBox(a), carBox(b))
export const hitsRect = (car: Car, rect: Rect): boolean => boxesOverlap(carBox(car), rectBox(rect))
