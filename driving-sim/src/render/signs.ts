import * as THREE from 'three'
import type { Sign, SignKind } from '../sim/town'

const RED = '#d7000f'
const BLUE = '#0a50a1'
const JA = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans CJK JP","Noto Sans JP","Yu Gothic",sans-serif'
const SIZE = 256

type Ctx = CanvasRenderingContext2D

/** 角を丸めた多角形の道筋を作る。 */
function rounded(g: Ctx, points: [number, number][], radius: number): void {
  g.beginPath()
  const n = points.length
  const first = [(points[0][0] + points[n - 1][0]) / 2, (points[0][1] + points[n - 1][1]) / 2] as const
  g.moveTo(...first)
  points.forEach((p, i) => g.arcTo(...p, ...points[(i + 1) % n], radius))
  g.closePath()
}

function text(g: Ctx, s: string, x: number, y: number, size: number, color: string, width?: number): void {
  g.fillStyle = color
  g.font = `900 ${size}px ${JA}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(s, x, y, width)
}

function person(g: Ctx, x: number, y: number, h: number, step: number): void {
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.lineWidth = h * 0.13
  g.beginPath()
  g.arc(x, y - h * 0.9, h * 0.1, 0, 7)
  g.fill()
  g.beginPath()
  g.moveTo(x, y - h * 0.7)
  g.lineTo(x, y - h * 0.38)
  g.lineTo(x - step, y)
  g.moveTo(x, y - h * 0.38)
  g.lineTo(x + step, y)
  g.moveTo(x - step, y - h * 0.45)
  g.lineTo(x, y - h * 0.68)
  g.lineTo(x + step, y - h * 0.45)
  g.stroke()
}

function limit(g: Ctx, speed: string): void {
  g.beginPath()
  g.arc(128, 128, 122, 0, 7)
  g.fillStyle = '#fff'
  g.fill()
  g.beginPath()
  g.arc(128, 128, 104, 0, 7)
  g.lineWidth = 27
  g.strokeStyle = RED
  g.stroke()
  text(g, speed, 128, 134, 122, BLUE)
}

const draw: Record<SignKind, (g: Ctx) => void> = {
  stop(g) {
    const triangle: [number, number][] = [[4, 18], [252, 18], [128, 238]]
    rounded(g, triangle, 16)
    g.fillStyle = RED
    g.fill()
    rounded(g, [[20, 27], [236, 27], [128, 219]], 12)
    g.strokeStyle = '#fff'
    g.lineWidth = 6
    g.stroke()
    text(g, '止まれ', 128, 78, 56, '#fff', 150)
    text(g, 'STOP', 128, 128, 32, '#fff')
  },
  limit40: (g) => limit(g, '40'),
  limit50: (g) => limit(g, '50'),
  noEntry(g) {
    g.beginPath()
    g.arc(128, 128, 122, 0, 7)
    g.fillStyle = '#fff'
    g.fill()
    g.beginPath()
    g.arc(128, 128, 116, 0, 7)
    g.fillStyle = RED
    g.fill()
    g.fillStyle = '#fff'
    g.fillRect(34, 106, 188, 44)
  },
  oneWay(g) {
    rounded(g, [[66, 6], [190, 6], [190, 250], [66, 250]], 12)
    g.fillStyle = BLUE
    g.fill()
    g.fillStyle = '#fff'
    g.beginPath()
    g.moveTo(128, 30)
    g.lineTo(174, 98)
    g.lineTo(145, 98)
    g.lineTo(145, 226)
    g.lineTo(111, 226)
    g.lineTo(111, 98)
    g.lineTo(82, 98)
    g.fill()
  },
  crosswalk(g) {
    rounded(g, [[128, 4], [250, 92], [214, 248], [42, 248], [6, 92]], 12)
    g.fillStyle = BLUE
    g.fill()
    g.beginPath()
    g.moveTo(128, 44)
    g.lineTo(212, 208)
    g.lineTo(44, 208)
    g.fillStyle = '#fff'
    g.fill()
    g.fillStyle = g.strokeStyle = '#111'
    person(g, 128, 184, 96, 18)
    for (let x = 74; x < 190; x += 24) g.fillRect(x, 190, 13, 12)
  },
  school(g) {
    rounded(g, [[128, 2], [254, 128], [128, 254], [2, 128]], 14)
    g.fillStyle = '#ffcc00'
    g.fill()
    rounded(g, [[128, 16], [240, 128], [128, 240], [16, 128]], 10)
    g.strokeStyle = '#111'
    g.lineWidth = 6
    g.stroke()
    g.fillStyle = g.strokeStyle = '#111'
    person(g, 100, 188, 116, 19)
    person(g, 160, 188, 92, 16)
  },
}

/** 標識の表の絵。結果の画面でも使う。 */
export function signImage(kind: SignKind): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  draw[kind](canvas.getContext('2d')!)
  return canvas
}

function texture(kind: SignKind, back: boolean): THREE.CanvasTexture {
  const canvas = signImage(kind)
  const g = canvas.getContext('2d')!
  if (back) {
    g.globalCompositeOperation = 'source-in'
    g.fillStyle = '#8b9096'
    g.fillRect(0, 0, SIZE, SIZE)
  }
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/** 本物の約1.4倍（標識令で認められている拡大の範囲）。小さな画面で読めるようにするため。 */
const WIDTH: Record<SignKind, number> = { stop: 1.12, limit40: 0.84, limit50: 0.84, noEntry: 0.84, oneWay: 1.0, crosswalk: 0.95, school: 1.0 }

export function buildSigns(signs: Sign[]): THREE.Group {
  const group = new THREE.Group()
  const materials = new Map<string, THREE.Material>()
  const material = (kind: SignKind, back: boolean) => {
    const key = `${kind}${back}`
    if (!materials.has(key)) materials.set(key, new THREE.MeshLambertMaterial({ map: texture(kind, back), alphaTest: 0.5, emissive: 0x333333 }))
    return materials.get(key)!
  }
  const pole = new THREE.CylinderGeometry(0.04, 0.04, 2.9, 6)
  const poleMaterial = new THREE.MeshLambertMaterial({ color: 0xc9cdd1 })
  for (const s of signs) {
    const one = new THREE.Group()
    const plate = new THREE.PlaneGeometry(WIDTH[s.kind], WIDTH[s.kind])
    const front = new THREE.Mesh(plate, material(s.kind, false))
    front.position.set(0, 2.5, 0.06)
    const back = new THREE.Mesh(plate, material(s.kind, true))
    back.position.set(0, 2.5, 0.05)
    back.rotation.y = Math.PI
    const post = new THREE.Mesh(pole, poleMaterial)
    post.position.y = 1.45
    one.add(front, back, post)
    one.position.set(s.at.x, 0, -s.at.y)
    one.rotation.y = -s.heading
    one.updateMatrixWorld(true)
    group.add(one)
  }
  return group
}

/** 路面に書く「止まれ」。遠くから読めるよう縦に長い。 */
export function roadTextTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 384
  const g = canvas.getContext('2d')!
  ;['止', 'ま', 'れ'].forEach((c, i) => text(g, c, 64, 66 + i * 126, 116, '#f3f3ee'))
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}
