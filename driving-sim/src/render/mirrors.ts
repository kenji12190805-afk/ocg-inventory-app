import * as THREE from 'three'

export type Slot = { x: number; y: number; w: number; h: number } // 画面の左上から、px

type Mirror = { camera: THREE.PerspectiveCamera; target: THREE.WebGLRenderTarget; glass: THREE.Mesh; frame: THREE.Mesh }

const deg = Math.PI / 180

/** ルームミラーと左右のドアミラー。1コマに1枚ずつ描き直して軽くする。 */
export class Mirrors {
  private overlay = new THREE.Scene()
  private view = new THREE.OrthographicCamera(0, 1, 0, 1, -1, 1)
  private list: Mirror[]
  private turn = 0

  /** carに取り付ける。車の前は-z。 */
  constructor(car: THREE.Object3D) {
    // 位置、首振り（左向きが正）、縦の視野、縦横比
    this.list = [
      this.add(car, [0, 1.3, -0.55], 0, 13, 4),
      this.add(car, [-0.98, 1.0, -0.65], 9, 22, 1.45),
      this.add(car, [0.98, 1.0, -0.65], -9, 22, 1.45),
    ]
  }

  private add(car: THREE.Object3D, at: [number, number, number], toLeft: number, fov: number, aspect: number): Mirror {
    const camera = new THREE.PerspectiveCamera(fov, aspect, 0.3, 260)
    camera.position.set(...at)
    // 後ろ向き。左のミラーは左後ろ、右のミラーは右後ろを映す
    camera.rotation.set(-2 * deg, Math.PI - toLeft * deg, 0, 'YXZ')
    car.add(camera)
    const height = aspect > 3 ? 96 : 144
    const target = new THREE.WebGLRenderTarget(Math.round(height * aspect), height, { samples: 2 })
    const map = target.texture
    // 鏡なので左右を反転して貼る
    const uv = new THREE.PlaneGeometry(1, 1)
    const u = uv.getAttribute('uv')
    for (let i = 0; i < u.count; i++) u.setX(i, 1 - u.getX(i))
    const glass = new THREE.Mesh(uv, new THREE.MeshBasicMaterial({ map, depthTest: false }))
    const frame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x15181a, depthTest: false }))
    glass.renderOrder = 1
    this.overlay.add(frame, glass)
    return { camera, target, glass, frame }
  }

  layout(width: number, height: number, slots: [Slot, Slot, Slot]): void {
    this.view.left = 0
    this.view.right = width
    this.view.top = height
    this.view.bottom = 0
    this.view.updateProjectionMatrix()
    slots.forEach((s, i) => {
      const { glass, frame, camera } = this.list[i]
      for (const [mesh, pad] of [[glass, 0], [frame, 5]] as const) {
        mesh.position.set(s.x + s.w / 2, height - s.y - s.h / 2, 0)
        mesh.scale.set(s.w + pad, s.h + pad, 1)
      }
      camera.aspect = s.w / s.h
      camera.updateProjectionMatrix()
    })
  }

  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    const m = this.list[this.turn]
    this.turn = (this.turn + 1) % this.list.length
    renderer.setRenderTarget(m.target)
    renderer.clear()
    renderer.render(scene, m.camera)
    renderer.setRenderTarget(null)
  }

  drawOverlay(renderer: THREE.WebGLRenderer): void {
    renderer.render(this.overlay, this.view)
  }
}
