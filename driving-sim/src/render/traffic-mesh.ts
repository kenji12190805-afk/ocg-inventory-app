import * as THREE from 'three'
import type { World } from '../sim/world'
import { AMBER_OFF, AMBER_ON, buildCar, TAIL_OFF, TAIL_ON, type CarKind, type CarMesh } from './car-mesh'
import { placeCar } from './town-mesh'

// 日本でよく見る色を多めに
const COLORS = [0xf1f1ee, 0xf1f1ee, 0x1f2123, 0xb9bec2, 0x2c4c7c, 0x8f2626, 0x6f777c, 0xcdb98c, 0x35586b, 0xf1f1ee, 0x4a3f3a, 0x9db7c4]
const KINDS: CarKind[] = ['hatch', 'van', 'sedan', 'hatch', 'van']
const BLINK_PERIOD = 60 / 85

/** まわりの車。ブレーキランプとウィンカーも光る。 */
export class TrafficMesh {
  readonly group = new THREE.Group()
  private cars: CarMesh[] = []
  private clock = 0

  update(w: World, seconds: number): void {
    this.clock += seconds
    while (this.cars.length < w.npcs.length) {
      const i = this.cars.length
      const car = buildCar(COLORS[i % COLORS.length], KINDS[i % KINDS.length])
      this.cars.push(car)
      this.group.add(car.group)
    }
    this.cars.forEach((car, i) => {
      const n = w.npcs[i]
      car.group.visible = n !== undefined
      if (!n) return
      placeCar(car.group, n)
      car.brake.material = n.braking ? TAIL_ON : TAIL_OFF
      // 車ごとに点滅の拍をずらす
      const lit = (this.clock + i * 0.19) % BLINK_PERIOD < BLINK_PERIOD / 2
      car.left.material = lit && n.blinker === 'left' ? AMBER_ON : AMBER_OFF
      car.right.material = lit && n.blinker === 'right' ? AMBER_ON : AMBER_OFF
    })
  }
}
