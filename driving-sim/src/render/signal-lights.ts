import * as THREE from 'three'
import { lightFor, type Light } from '../sim/signals'
import { colHalf, CORNER, offset, rowHalf, XS, YS, type Town } from '../sim/town'

/** 日本の横型は、左から青、黄、赤。 */
const ORDER: Light[] = ['green', 'yellow', 'red']
const LIT = { green: new THREE.Color('#1fe0a0'), yellow: new THREE.Color('#ffc21a'), red: new THREE.Color('#ff3a2e') }
const UNLIT = { green: new THREE.Color('#12352b'), yellow: new THREE.Color('#3a300f'), red: new THREE.Color('#3a1512') }
const HEIGHT = 5.2
const LENS = 0.24 // 本物の約1.6倍。小さな画面で色を見分けられるように

type Head = { node: string; heading: number }

/** 交差点の向こう側の左に立つ信号機。 */
export class SignalLights {
  readonly group = new THREE.Group()
  private heads: Head[] = []
  private lenses: THREE.InstancedMesh

  constructor(town: Town) {
    const housings: THREE.Matrix4[] = []
    const lenses: THREE.Matrix4[] = []
    const poles: THREE.Matrix4[] = []
    const arms: THREE.Matrix4[] = []
    const seen = new Set<string>()
    for (const l of Object.values(town.lanes)) {
      if (l.control !== 'signal' || seen.has(`${l.from}>${l.to}`)) continue
      seen.add(`${l.from}>${l.to}`)
      this.heads.push({ node: l.to, heading: l.heading })
      const node = town.nodes[l.to]
      const [c, r] = [XS.indexOf(node.x), YS.indexOf(node.y)]
      const northSouth = Math.abs(Math.cos(l.heading)) > 0.5
      const far = (northSouth ? rowHalf(r) : colHalf(c)) + CORNER + 0.8
      const poleLeft = l.half + 0.7
      const headLeft = l.half / 2 + 0.3
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -l.heading)
      const put = (list: THREE.Matrix4[], left: number, height: number, near: number, scale = 1) => {
        const p = offset(node, l.heading, far - near, left)
        list.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, height, -p.y), q, new THREE.Vector3(scale, 1, 1)))
      }
      put(poles, poleLeft, HEIGHT / 2 + 0.2, 0)
      put(arms, (poleLeft + headLeft) / 2, HEIGHT + 0.1, 0, poleLeft - headLeft)
      put(housings, headLeft, HEIGHT, 0.12)
      ORDER.forEach((_, i) => put(lenses, headLeft + (1 - i) * 0.6, HEIGHT, 0.29))
    }
    const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, list: THREE.Matrix4[]) => {
      const mesh = new THREE.InstancedMesh(geometry, material, list.length)
      list.forEach((m, i) => mesh.setMatrixAt(i, m))
      mesh.frustumCulled = false
      this.group.add(mesh)
      return mesh
    }
    const steel = new THREE.MeshLambertMaterial({ color: 0xaeb4b8 })
    instanced(new THREE.CylinderGeometry(0.09, 0.12, HEIGHT + 0.4, 8), steel, poles)
    instanced(new THREE.BoxGeometry(1, 0.09, 0.09), steel, arms)
    instanced(new THREE.BoxGeometry(2.0, 0.66, 0.3), new THREE.MeshLambertMaterial({ color: 0x4d555a }), housings)
    this.lenses = instanced(new THREE.CircleGeometry(LENS, 20), new THREE.MeshBasicMaterial({ fog: false }), lenses)
    this.update(0)
  }

  update(t: number): void {
    this.heads.forEach((h, i) => {
      const now = lightFor(h.node, h.heading, t)
      ORDER.forEach((light, k) => this.lenses.setColorAt(i * 3 + k, (light === now ? LIT : UNLIT)[light]))
    })
    this.lenses.instanceColor!.needsUpdate = true
  }
}
