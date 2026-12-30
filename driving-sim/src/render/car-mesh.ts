import * as THREE from 'three'

export type CarKind = 'hatch' | 'sedan' | 'van'
export type CarMesh = { group: THREE.Group; brake: THREE.Mesh; left: THREE.Mesh; right: THREE.Mesh }

/** 横から見た形。zは前が負、yは高さ。車体と窓の帯を、横に押し出して作る。 */
const SHAPES: Record<CarKind, { body: [number, number][]; cabin: [number, number][]; roof: number }> = {
  hatch: {
    body: [[-1.98, 0.32], [-2.0, 0.72], [-1.85, 0.86], [-0.95, 1.0], [1.85, 1.02], [1.98, 0.9], [2.0, 0.32]],
    cabin: [[-1.0, 0.98], [-0.25, 1.48], [1.45, 1.5], [1.85, 1.0]],
    roof: 1.5,
  },
  sedan: {
    body: [[-1.98, 0.32], [-2.0, 0.68], [-1.8, 0.8], [-0.8, 0.94], [1.3, 0.98], [1.95, 0.94], [2.0, 0.32]],
    cabin: [[-0.85, 0.92], [-0.1, 1.4], [0.85, 1.42], [1.5, 0.97]],
    roof: 1.42,
  },
  van: {
    body: [[-1.98, 0.32], [-2.0, 0.85], [-1.8, 1.0], [-1.45, 1.06], [1.95, 1.08], [2.0, 0.32]],
    cabin: [[-1.5, 1.04], [-0.95, 1.72], [1.85, 1.76], [1.97, 1.06]],
    roof: 1.76,
  },
}

function extrude(points: [number, number][], width: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)))
  const depth = width - bevel * 2
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, steps: 1 })
  // 押し出しの向き（z）を車の横（x）へ、形の横（x）を車の前後（z）へ
  return g.translate(0, 0, -depth / 2).rotateY(-Math.PI / 2)
}

const lambert = (color: number) => new THREE.MeshLambertMaterial({ color })
const GLASS = lambert(0x26333c)
const DARK = lambert(0x1a1c1e)
const STEEL = lambert(0xb4babd)
const HEADLIGHT = new THREE.MeshBasicMaterial({ color: 0xf6f3e6 })
const PLATE = new THREE.MeshBasicMaterial({ color: 0xf5f5f0 })
export const TAIL_OFF = new THREE.MeshBasicMaterial({ color: 0x7a1414 })
export const TAIL_ON = new THREE.MeshBasicMaterial({ color: 0xff2a1f })
export const AMBER_OFF = new THREE.MeshBasicMaterial({ color: 0x9a6a2a })
export const AMBER_ON = new THREE.MeshBasicMaterial({ color: 0xffa51f })

type Parts = { body: THREE.BufferGeometry; cabin: THREE.BufferGeometry; roof: THREE.BufferGeometry }
const parts = new Map<CarKind, Parts>()
function shapesOf(kind: CarKind): Parts {
  let p = parts.get(kind)
  if (!p) {
    const { body, cabin } = SHAPES[kind]
    const [, front, back] = cabin
    p = {
      body: extrude(body, 1.7, 0.05),
      cabin: extrude(cabin, 1.46, 0.04),
      roof: new THREE.BoxGeometry(1.4, 0.06, back[0] - front[0] + 0.05).translate(0, (front[1] + back[1]) / 2 + 0.04, (front[0] + back[0]) / 2),
    }
    parts.set(kind, p)
  }
  return p
}
const SHADOW = new THREE.PlaneGeometry(2.0, 4.3).rotateX(-Math.PI / 2)
const SHADOW_MATERIAL = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthTest: false, depthWrite: false })

/** 同じ部品を左右や前後に並べて、1つの形にまとめる。 */
function boxes(list: [w: number, h: number, d: number, x: number, y: number, z: number][]): THREE.BufferGeometry {
  return merge(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)))
}
function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const [positions, normals]: [number[], number[]] = [[], []]
  for (const g of list.map((one) => one.toNonIndexed())) {
    positions.push(...g.getAttribute('position').array)
    normals.push(...g.getAttribute('normal').array)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return g
}
const wheels = (radius: number, width: number) =>
  merge([-0.77, 0.77].flatMap((x) => [-1.25, 1.25].map((z) => new THREE.CylinderGeometry(radius, radius, width, 16).rotateZ(Math.PI / 2).translate(x, 0.31, z))))
const [WHEELS, HUBS] = [wheels(0.31, 0.2), wheels(0.18, 0.21)]
const TAIL = boxes([[0.24, 0.16, 0.06, -0.68, 0.84, 2.04], [0.24, 0.16, 0.06, 0.68, 0.84, 2.04]])
const HEAD = boxes([[0.32, 0.13, 0.08, -0.62, 0.72, -2.03], [0.32, 0.13, 0.08, 0.62, 0.72, -2.03]])
const TRIM = boxes([[1.5, 0.14, 0.06, 0, 0.42, -2.05], [1.5, 0.14, 0.06, 0, 0.42, 2.05], [0.7, 0.1, 0.05, 0, 0.62, -2.05]])
const BLINK = (side: number) =>
  boxes([[0.12, 0.13, 0.09, side * 0.8, 0.72, -1.99], [0.14, 0.09, 0.07, side * 0.72, 0.71, 2.04], [0.05, 0.05, 0.12, side * 0.97, 1.0, -0.75]])
const [BLINK_LEFT, BLINK_RIGHT] = [BLINK(-1), BLINK(1)]
const MIRROR = boxes([[0.16, 0.12, 0.1, -0.9, 1.0, -0.7], [0.16, 0.12, 0.1, 0.9, 1.0, -0.7]])
const NUMBER = boxes([[0.36, 0.17, 0.02, 0, 0.6, 2.07], [0.36, 0.17, 0.02, 0, 0.45, -2.1]])

/** 前が-z。原点は車の中心の地面。 */
export function buildCar(color: number, kind: CarKind): CarMesh {
  const group = new THREE.Group()
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
    const mesh = new THREE.Mesh(g, m)
    group.add(mesh)
    return mesh
  }
  const paint = lambert(color)
  const { body, cabin, roof } = shapesOf(kind)
  add(body, paint)
  add(roof, paint)
  add(MIRROR, paint)
  add(cabin, GLASS)
  add(TRIM, DARK)
  add(HEAD, HEADLIGHT)
  add(NUMBER, PLATE)
  add(WHEELS, DARK)
  add(HUBS, STEEL)
  add(SHADOW, SHADOW_MATERIAL).renderOrder = -10
  return { group, brake: add(TAIL, TAIL_OFF), left: add(BLINK_LEFT, AMBER_OFF), right: add(BLINK_RIGHT, AMBER_OFF) }
}
