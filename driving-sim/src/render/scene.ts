import * as THREE from 'three'
import type { Town } from '../sim/town'
import type { World } from '../sim/world'
import type { Look } from '../ui/controls'
import { Mirrors, type Slot } from './mirrors'
import { SignalLights } from './signal-lights'
import { TrafficMesh } from './traffic-mesh'
import { buildTownMesh, placeCar } from './town-mesh'

const SKY = 0xbfd9ea
const COCKPIT = 1 // 車内だけの層。ミラーには映さない
const LOOK_ANGLE = Math.PI / 3
const LOOK_SECONDS = 0.15
/** 右ハンドルの運転席。車の中心から右へ0.37m、高さ1.2m、前へ0.1m。 */
const EYE = { x: 0.37, y: 1.2, z: -0.1 }

export class Scene3D {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(55, 2, 0.1, 700)
  private car = new THREE.Group()
  private wheel = new THREE.Group()
  private mirrors: Mirrors
  private signals: SignalLights
  private traffic = new TrafficMesh()
  private look = 0
  private lastDraw = 0

  constructor(canvas: HTMLCanvasElement, town: Town) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.autoClear = false
    this.renderer.setClearColor(SKY)
    this.scene.background = skyTexture()
    this.scene.fog = new THREE.Fog(SKY, 90, 420)
    const sun = new THREE.DirectionalLight(0xfff3dc, 2.1)
    sun.position.set(-80, 120, 60)
    this.scene.add(new THREE.HemisphereLight(0xdfeefa, 0x8d8a7c, 2.0), sun, buildTownMesh(town), this.car)

    this.signals = new SignalLights(town)
    this.scene.add(this.signals.group, this.traffic.group)

    this.camera.position.set(EYE.x, EYE.y, EYE.z)
    this.camera.rotation.order = 'YXZ'
    this.camera.layers.enable(COCKPIT)
    this.car.add(this.camera, this.buildCockpit())
    this.mirrors = new Mirrors(this.car)
  }

  private buildCockpit(): THREE.Group {
    const group = new THREE.Group()
    const dark = new THREE.MeshLambertMaterial({ color: 0x2a2d30 })
    const darker = new THREE.MeshLambertMaterial({ color: 0x191b1d })
    const body = new THREE.MeshLambertMaterial({ color: 0xc8d3d8 })
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, tilt = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
      mesh.position.set(x, y, z)
      mesh.rotation.x = tilt
      group.add(mesh)
      return mesh
    }
    box(1.56, 0.12, 1.05, 0, 0.75, -1.48, body, 0.06) // ボンネット
    box(1.6, 0.3, 0.5, 0, 0.72, -0.78, dark) // ダッシュボード
    box(0.42, 0.08, 0.2, EYE.x, 0.89, -0.72, darker) // メーターのひさし
    for (const side of [-1, 1]) {
      const pillar = box(0.05, 0.95, 0.06, side * 0.74, 1.27, -0.62, darker, 0.62)
      pillar.rotation.z = side * 0.1
      box(0.08, 0.5, 2.0, side * 0.82, 0.7, 0.3, dark) // ドア
      box(0.08, 0.7, 0.14, side * 0.8, 1.2, 0.42, darker) // 後ろの柱
    }
    box(1.5, 0.06, 1.6, 0, 1.56, 0.25, dark) // 天井
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.016, 10, 40), darker)
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.035, 0.015), darker)
    const spokeDown = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.18, 0.015), darker)
    spokeDown.position.y = -0.09
    this.wheel.add(rim, spoke, spokeDown)
    const column = new THREE.Group()
    column.position.set(EYE.x, 0.83, -0.52)
    column.rotation.x = -0.35
    column.add(this.wheel)
    group.add(column)
    group.traverse((o) => o.layers.set(COCKPIT))
    return group
  }

  /** width, heightは横長の画面の大きさ（px）。 */
  resize(width: number, height: number, slots: [Slot, Slot, Slot]): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    this.renderer.setSize(width, height)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.mirrors.layout(width, height, slots)
  }

  draw(w: World, look: Look, now: number): void {
    const seconds = Math.min(0.1, (now - this.lastDraw) / 1000)
    this.lastDraw = now
    const target = look === 'left' ? 1 : look === 'right' ? -1 : 0
    const step = seconds / LOOK_SECONDS
    this.look += Math.max(-step, Math.min(step, target - this.look))

    placeCar(this.car, w.player)
    this.signals.update(w.t)
    this.traffic.update(w, seconds)
    this.wheel.rotation.z = -w.player.steer * 3.5
    this.camera.rotation.set(-0.07, this.look * LOOK_ANGLE, 0)
    this.scene.updateMatrixWorld()

    this.mirrors.draw(this.renderer, this.scene)
    this.renderer.clear()
    this.renderer.render(this.scene, this.camera)
    this.mirrors.drawOverlay(this.renderer)
  }
}

function skyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 4
  c.height = 256
  const g = c.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, '#6ea9d6')
  grad.addColorStop(0.5, '#bfd9ea')
  grad.addColorStop(1, '#bfd9ea')
  g.fillStyle = grad
  g.fillRect(0, 0, 4, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
