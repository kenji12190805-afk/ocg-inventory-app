import * as THREE from 'three'
import { nextRandom } from '../sim/rng'
import { colHalf, CORNER, CROSSWALK_WIDTH, lanePoint, leftOf, offset, rowHalf, SIDEWALK, XS, YS, type Building, type Lane, type Town, type Turn } from '../sim/town'
import type { Car, Vec } from '../sim/types'
import { buildSigns, roadTextTexture } from './signs'

/** 路面の矢印。進んでよい方向をまとめて描く。 */
function paintArrow(paint: Flat, l: Lane, s: number, turns: Turn[]): void {
  const shape = (points: [number, number][]) => paint.polygon(points.map(([ahead, left]) => offset(lanePoint(l, s), l.heading, ahead, left)))
  const straight = turns.includes('straight')
  shape([[0, -0.09], [0, 0.09], [straight ? 3.6 : 2.5, 0.09], [straight ? 3.6 : 2.5, -0.09]])
  if (straight) shape([[3.4, -0.4], [3.4, 0.4], [5, 0]])
  for (const [turn, side] of [['left', 1], ['right', -1]] as const) {
    if (!turns.includes(turn)) continue
    shape([[2.1, 0], [2.5, 0], [2.5, side * 0.6], [2.1, side * 0.6]])
    shape([[1.6, side * 0.55], [3.0, side * 0.55], [2.3, side * 1.15]])
  }
}

/** 同じ色の面をまとめて1つの形にする。描く回数を減らして、スマホでも軽くするため。 */
class Flat {
  private positions: number[] = []
  polygon(points: Vec[]): void {
    for (let i = 1; i < points.length - 1; i++) {
      for (const p of [points[0], points[i], points[i + 1]]) this.positions.push(p.x, 0, -p.y)
    }
  }
  rect(x0: number, y0: number, x1: number, y1: number): void {
    this.polygon([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }])
  }
  /** 進む向きに沿った帯。 */
  strip(at: Vec, heading: number, length: number, width: number): void {
    this.polygon([[0, -1], [0, 1], [1, 1], [1, -1]].map(([a, b]) => offset(at, heading, a * length, (b * width) / 2)))
  }
  /** 地面は下から順に重ね塗りする。奥行きの計算を使わないので、遠くでもちらつかない。 */
  mesh(color: number, order: number): THREE.Mesh {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, depthWrite: false })
    const mesh = new THREE.Mesh(g, m)
    mesh.renderOrder = order
    mesh.frustumCulled = false
    return mesh
  }
}

function buildGround(town: Town): THREE.Group {
  const group = new THREE.Group()
  const [earth, park, walk, curb, road, paint] = Array.from({ length: 6 }, () => new Flat())
  earth.rect(-600, -600, 1200, 1000)
  const p = town.park
  park.rect(p.x, p.y, p.x + p.w, p.y + p.h)

  const roads = [
    ...XS.map((x, c) => ({ half: colHalf(c), box: (h: number) => [x - h, -h, x + h, 400 + h] as const })),
    ...YS.map((y, r) => ({ half: rowHalf(r), box: (h: number) => [-h, y - h, 600 + h, y + h] as const })),
  ]
  for (const { half, box } of roads) {
    walk.rect(...box(half + SIDEWALK))
    curb.rect(...box(half + 0.18))
  }
  XS.forEach((x, c) => YS.forEach((y, r) => {
    walk.rect(x - colHalf(c) - CORNER, y - rowHalf(r) - CORNER, x + colHalf(c) + CORNER, y + rowHalf(r) + CORNER)
  }))
  // 車道。交点から交点までの帯と、角の丸み
  XS.forEach((x, c) => road.rect(x - colHalf(c), -rowHalf(0), x + colHalf(c), 400 + rowHalf(4)))
  YS.forEach((y, r) => road.rect(-colHalf(0), y - rowHalf(r), 600 + colHalf(4), y + rowHalf(r)))
  XS.forEach((x, c) => YS.forEach((y, r) => {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      if (XS[c + sx] === undefined || YS[r + sy] === undefined) continue
      const corner = { x: x + sx * colHalf(c), y: y + sy * rowHalf(r) }
      const arc: Vec[] = [corner]
      for (let i = 0; i <= 8; i++) {
        const a = (i / 8) * (Math.PI / 2)
        arc.push({ x: corner.x + sx * CORNER * (1 - Math.sin(a)), y: corner.y + sy * CORNER * (1 - Math.cos(a)) })
      }
      road.polygon(arc)
      const edge = new Array<Vec>()
      for (const v of arc) edge.push({ x: v.x + sx * 0.18, y: v.y + sy * 0.18 })
      curb.polygon(edge)
    }
  }))

  for (const l of Object.values(town.lanes)) {
    const f = l.heading
    const laneToCenter = -l.side
    if (l.arterial) {
      // 路肩との境の白線
      if (l.index === 0) paint.strip(lanePoint(l, 0, 1.5), f, l.length, 0.15)
      // 中央線は片方の車線を描くときだけ。交差点の手前30mは実線
      if (l.from < l.to && l.count === 2) {
        if (l.index === 0) paint.strip(lanePoint(l, 0, laneToCenter), f, l.length, 0.2)
      } else if (l.from < l.to) {
        const solid = 30
        paint.strip(lanePoint(l, 0, laneToCenter), f, solid, 0.15)
        paint.strip(lanePoint(l, l.length - solid, laneToCenter), f, solid, 0.15)
        for (let s = solid + 5; s + 5 <= l.length - solid; s += 10) paint.strip(lanePoint(l, s, laneToCenter), f, 5, 0.15)
      }
    }
    if (l.count === 2) {
      // 車線の境。交差点の手前30mは実線にする
      if (l.index === 0) {
        paint.strip(lanePoint(l, l.stopLineS - 30, -1.5), f, 30, 0.15)
        for (let s = 5; s + 5 <= l.stopLineS - 30; s += 10) paint.strip(lanePoint(l, s, -1.5), f, 5, 0.15)
      }
      const turns = town.connectors.filter((c) => c.from === l.id).map((c) => c.turn)
      if (l.control === 'signal' || !turns.includes('straight')) for (const before of [9, 26]) paintArrow(paint, l, l.stopLineS - before, turns)
    }
    if (l.control !== 'none' && l.index === 0) {
      const width = l.half - 0.15
      paint.strip(lanePoint(l, l.stopLineS, laneToCenter + width / 2 + 0.1), f, 0.45, width)
    }
    const oneWay = town.oneWay.some((o) => `${o.from}>${o.to}` === l.id)
    if (l.index === 0 && (l.from < l.to || oneWay)) {
      const half = l.half
      for (const s of l.crosswalks) {
        for (let w = -half + 0.5; w <= half - 0.4; w += 0.9) {
          paint.strip(lanePoint(l, s - CROSSWALK_WIDTH / 2, laneToCenter + w), f, CROSSWALK_WIDTH, 0.45)
        }
      }
    }
    // 信号のない横断歩道の予告（ひし形）
    if (l.control !== 'signal' && l.crosswalks.length === 1 && Math.abs(l.crosswalks[0] - l.length / 2) < 1) {
      for (const before of [18, 30]) {
        const c = lanePoint(l, l.crosswalks[0] - before)
        const ring = [[2, 0], [0, 0.6], [-2, 0], [0, -0.6]].map(([a, b]) => offset(c, f, a, b))
        for (let i = 0; i < 4; i++) {
          const [a, b] = [ring[i], ring[(i + 1) % 4]]
          const inner = (v: Vec) => ({ x: c.x + (v.x - c.x) * 0.72, y: c.y + (v.y - c.y) * 0.72 })
          paint.polygon([a, b, inner(b), inner(a)])
        }
      }
      paint.strip(lanePoint(l, l.crosswalks[0] - 4, laneToCenter / 2 + 0.9), f, 0.45, 2.2)
    }
  }
  group.add(earth.mesh(0xb9b7a6, -20), park.mesh(0x86a865, -19), walk.mesh(0xb4b1ab, -18), curb.mesh(0xdedcd5, -17), road.mesh(0x5d6166, -16), paint.mesh(0xf3f3ee, -15))

  const words = new THREE.MeshBasicMaterial({ map: roadTextTexture(), transparent: true, depthTest: false, depthWrite: false })
  const word = new THREE.PlaneGeometry(1.5, 5)
  for (const l of Object.values(town.lanes)) {
    if (l.control !== 'stop') continue
    const mesh = new THREE.Mesh(word, words)
    const at = lanePoint(l, l.stopLineS - 4.5)
    mesh.position.set(at.x, 0, -at.y)
    mesh.rotation.set(-Math.PI / 2, 0, -l.heading)
    mesh.renderOrder = -14
    group.add(mesh)
  }
  return group
}

const WALLS = [0xe9e2d3, 0xd8d3c8, 0xf0ece2, 0xc9b79c, 0xb8c0c4, 0xdcc9b0, 0xa98f78, 0xcfd6d2]
const ROOFS = [0x4b5560, 0x6d4a3e, 0x39424c, 0x7a5b48, 0x55606b]

function facadeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, 128, 128)
  g.fillStyle = 'rgba(0,0,0,.07)'
  for (let y = 0; y < 128; y += 16) g.fillRect(0, y, 128, 1.5)
  g.fillStyle = '#f7f7f5'
  g.fillRect(34, 30, 60, 56)
  g.fillStyle = '#5f7382'
  g.fillRect(38, 34, 25, 48)
  g.fillStyle = '#6d8291'
  g.fillRect(65, 34, 25, 48)
  g.fillStyle = 'rgba(0,0,0,.18)'
  g.fillRect(32, 87, 64, 4)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 2
  return t
}

function buildHouses(buildings: Building[]): THREE.Group {
  const wall = { p: [] as number[], n: [] as number[], uv: [] as number[], c: [] as number[] }
  const roof = { p: [] as number[], n: [] as number[], c: [] as number[] }
  const color = new THREE.Color()
  const quad = (to: typeof roof, pts: number[][], tint: THREE.Color, uv?: [number, number]) => {
    const [a, b, , d] = pts
    const normal = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2])
      .cross(new THREE.Vector3((d ?? pts[2])[0] - a[0], (d ?? pts[2])[1] - a[1], (d ?? pts[2])[2] - a[2]))
      .normalize()
    const order = pts.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]
    const corners = [[0, 0], [1, 0], [1, 1], [0, 1]]
    for (const i of order) {
      to.p.push(...pts[i])
      to.n.push(normal.x, normal.y, normal.z)
      to.c.push(tint.r, tint.g, tint.b)
      if (uv) wall.uv.push(corners[i][0] * uv[0], corners[i][1] * uv[1])
    }
  }
  for (const b of buildings) {
    const [x0, x1, z0, z1, h] = [b.x, b.x + b.w, -(b.y + b.h), -b.y, b.height]
    const pick = Math.floor(b.tint * 997)
    const wallColor = color.setHex(b.kind === 'school' ? 0xece6d6 : WALLS[pick % WALLS.length]).clone()
    const roofColor = color.setHex(b.kind === 'school' ? 0x9aa0a4 : ROOFS[pick % ROOFS.length]).clone()
    const rows = Math.max(1, Math.round(h / 3))
    const side = (ax: number, az: number, bx: number, bz: number) =>
      quad(wall, [[ax, 0, az], [bx, 0, bz], [bx, h, bz], [ax, h, az]], wallColor, [Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 3.4)), rows])
    side(x0, z1, x1, z1)
    side(x1, z1, x1, z0)
    side(x1, z0, x0, z0)
    side(x0, z0, x0, z1)
    const gable = b.kind === 'house' && h < 7
    if (!gable) {
      quad(roof, [[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], roofColor)
      continue
    }
    // 切妻屋根。長い辺に沿って棟を通し、軒を少し出す
    const e = 0.4
    const [a0, a1, c0, c1] = [x0 - e, x1 + e, z0 - e, z1 + e]
    const top = h + 1.9
    if (b.w >= b.h) {
      const m = (z0 + z1) / 2
      quad(roof, [[a0, h, c1], [a1, h, c1], [a1, top, m], [a0, top, m]], roofColor)
      quad(roof, [[a1, h, c0], [a0, h, c0], [a0, top, m], [a1, top, m]], roofColor)
      quad(roof, [[x1, h, z1], [x1, h, z0], [x1, top, m]], wallColor)
      quad(roof, [[x0, h, z0], [x0, h, z1], [x0, top, m]], wallColor)
    } else {
      const m = (x0 + x1) / 2
      quad(roof, [[a1, h, c1], [a1, h, c0], [m, top, c0], [m, top, c1]], roofColor)
      quad(roof, [[a0, h, c0], [a0, h, c1], [m, top, c1], [m, top, c0]], roofColor)
      quad(roof, [[x0, h, z1], [x1, h, z1], [m, top, z1]], wallColor)
      quad(roof, [[x1, h, z0], [x0, h, z0], [m, top, z0]], wallColor)
    }
  }
  const geometry = (d: typeof roof, uv?: number[]) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(d.p, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(d.n, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(d.c, 3))
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    return g
  }
  const group = new THREE.Group()
  group.add(
    new THREE.Mesh(geometry(wall, wall.uv), new THREE.MeshLambertMaterial({ map: facadeTexture(), vertexColors: true })),
    new THREE.Mesh(geometry(roof), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })),
  )
  return group
}

function buildTrees(town: Town): THREE.Group {
  const holder = { rng: 77 }
  const p = town.park
  const spots: Vec[] = []
  for (let i = 0; i < 46; i++) {
    const alongEdge = i < 30
    spots.push({
      x: alongEdge ? (i % 2 ? p.x + p.w - 3 : p.x + 3) + nextRandom(holder) * 2 - 1 : p.x + 8 + nextRandom(holder) * (p.w - 16),
      y: alongEdge ? p.y + 3 + (Math.floor(i / 2) / 14) * (p.h - 6) : p.y + 8 + nextRandom(holder) * (p.h - 16),
    })
  }
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.2, 2.4, 6), new THREE.MeshLambertMaterial({ color: 0x76604c }), spots.length)
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.7, 1), new THREE.MeshLambertMaterial({ color: 0x5d8f47, flatShading: true }), spots.length)
  const m = new THREE.Matrix4()
  spots.forEach((s, i) => {
    const size = 0.8 + nextRandom(holder) * 0.6
    trunk.setMatrixAt(i, m.makeTranslation(s.x, 1.2, -s.y))
    crown.setMatrixAt(i, m.makeScale(size, size * 1.15, size).setPosition(s.x, 2.2 + size * 1.4, -s.y))
  })
  const group = new THREE.Group()
  group.add(trunk, crown)
  return group
}

/** 生活道路の電柱と電線。 */
function buildPoles(town: Town): THREE.Group {
  const spots: { at: Vec; heading: number; next: Vec | null }[] = []
  for (const l of Object.values(town.lanes)) {
    if (l.arterial || l.from > l.to) continue
    const edge = l.half - l.side + SIDEWALK - 0.3
    const at = (s: number) => lanePoint(l, s, edge)
    const gap = 28
    for (let s = 9; s < l.length - 6; s += gap) spots.push({ at: at(s), heading: l.heading, next: s + gap < l.length - 6 ? at(s + gap) : null })
  }
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.17, 9, 7), new THREE.MeshLambertMaterial({ color: 0xa5a39d }), spots.length)
  const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(1.7, 0.1, 0.1), new THREE.MeshLambertMaterial({ color: 0x8c8a85 }), spots.length)
  const wires: number[] = []
  const [m, q, one] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)]
  const up = new THREE.Vector3(0, 1, 0)
  spots.forEach((s, i) => {
    q.setFromAxisAngle(up, -s.heading)
    pole.setMatrixAt(i, m.makeTranslation(s.at.x, 4.5, -s.at.y))
    arm.setMatrixAt(i, m.compose(new THREE.Vector3(s.at.x, 8.4, -s.at.y), q, one))
    if (!s.next) return
    const l = leftOf(s.heading)
    for (const side of [-0.75, 0, 0.75]) {
      let last: number[] | null = null
      for (let k = 0; k <= 6; k++) {
        const t = k / 6
        const v = [s.at.x + (s.next.x - s.at.x) * t + l.x * side, 8.5 - 4 * 0.45 * t * (1 - t), -(s.at.y + (s.next.y - s.at.y) * t + l.y * side)]
        if (last) wires.push(...last, ...v)
        last = v
      }
    }
  })
  const lines = new THREE.BufferGeometry()
  lines.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3))
  const group = new THREE.Group()
  group.add(pole, arm, new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x4a4d50 })))
  return group
}

/** 前が-z。原点は車の中心の地面。 */
export function buildCar(color: number): THREE.Group {
  const group = new THREE.Group()
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
    mesh.position.set(x, y, z)
    group.add(mesh)
  }
  const paint = new THREE.MeshLambertMaterial({ color })
  const glass = new THREE.MeshLambertMaterial({ color: 0x2c3a44 })
  const dark = new THREE.MeshLambertMaterial({ color: 0x1b1d1f })
  box(1.7, 0.62, 4.0, 0, 0.62, 0, paint)
  box(1.5, 0.56, 2.3, 0, 1.18, 0.25, glass)
  box(1.44, 0.07, 2.1, 0, 1.48, 0.25, paint)
  box(1.72, 0.16, 0.1, 0, 0.42, -1.97, dark)
  box(1.72, 0.16, 0.1, 0, 0.42, 1.97, dark)
  for (const x of [-0.62, 0.62]) {
    box(0.34, 0.16, 0.05, x, 0.74, -2.0, new THREE.MeshBasicMaterial({ color: 0xf4f1e2 }))
    box(0.3, 0.18, 0.05, x, 0.78, 2.0, new THREE.MeshBasicMaterial({ color: 0xa01b1b }))
  }
  box(0.36, 0.17, 0.03, 0, 0.6, 2.01, new THREE.MeshBasicMaterial({ color: 0xf5f5f0 }))
  const wheel = new THREE.CylinderGeometry(0.31, 0.31, 0.2, 14).rotateZ(Math.PI / 2)
  for (const x of [-0.77, 0.77]) for (const z of [-1.25, 1.25]) {
    const m = new THREE.Mesh(wheel, dark)
    m.position.set(x, 0.31, z)
    group.add(m)
  }
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.0, 4.3).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthTest: false, depthWrite: false }),
  )
  shadow.renderOrder = -10
  group.add(shadow)
  return group
}

export function placeCar(mesh: THREE.Object3D, car: Car): void {
  mesh.position.set(car.x, 0, -car.y)
  mesh.rotation.y = -car.heading
}

export function buildTownMesh(town: Town): THREE.Group {
  const group = new THREE.Group()
  group.add(buildGround(town), buildHouses(town.buildings), buildTrees(town), buildPoles(town), buildSigns(town.signs))
  const colors = [0xe8e8e4, 0x9aa3a8, 0x2f4a6b, 0x8e2a2a, 0xd9c9a8, 0x34383b]
  town.parked.forEach((c, i) => {
    const mesh = buildCar(colors[i % colors.length])
    placeCar(mesh, c)
    group.add(mesh)
  })
  return group
}

