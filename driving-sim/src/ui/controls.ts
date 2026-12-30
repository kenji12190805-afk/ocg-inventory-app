import type { Blinker, Input } from '../sim/types'
import { hudScale, toStage } from './stage'

export type Look = 'left' | 'right' | null
export type Part = 'wheel' | 'throttle' | 'brake' | 'blinkLeft' | 'blinkRight' | 'lookLeft' | 'lookRight'

const FULL_LOCK = (120 * Math.PI) / 180
const CURVE = 1.6 // 1より大きいほど、中央付近がおだやかになる
const RETURN_PER_SECOND = 1 / 0.4
const SLIP_OFF = 0.35 // 部品の大きさの何割はみ出したら離したとみなすか
const TURN_DONE = 1.2 // 約70度

type Pointer = { part: Part; x: number; y: number }

const angleOf = (x: number, y: number) => Math.atan2(x - 0.5, 0.5 - y) // 真上が0、時計回り
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/** 指の状態から運転の入力を作る。位置は部品の中の割合（0〜1）で受け取る。 */
export class ControlState {
  private pointers = new Map<number, Pointer>()
  private wheelAngle = 0
  private blinker: Blinker = null
  private heading = 0
  private blinkerHeading = 0

  pointerDown(id: number, part: Part, x: number, y: number): void {
    this.pointers.set(id, { part, x, y })
    if (part === 'blinkLeft') this.toggleBlinker('left')
    if (part === 'blinkRight') this.toggleBlinker('right')
  }

  pointerMove(id: number, x: number, y: number): void {
    const p = this.pointers.get(id)
    if (!p) return
    // 中心のすぐ近くは角度が暴れるので数えない
    if (p.part === 'wheel' && Math.hypot(x - 0.5, y - 0.5) > 0.1) {
      this.wheelAngle = clamp(this.wheelAngle + wrap(angleOf(x, y) - angleOf(p.x, p.y)), -FULL_LOCK, FULL_LOCK)
    } else if (p.part === 'wheel') return
    p.x = x
    p.y = y
  }

  pointerUp(id: number): void {
    this.pointers.delete(id)
  }

  releaseAll(): void {
    this.pointers.clear()
    this.wheelAngle = 0
  }

  reset(): void {
    this.releaseAll()
    this.blinker = null
  }

  update(dt: number, heading: number): void {
    this.heading = heading
    if (!this.holding('wheel')) {
      const back = FULL_LOCK * RETURN_PER_SECOND * dt
      this.wheelAngle = Math.abs(this.wheelAngle) <= back ? 0 : this.wheelAngle - Math.sign(this.wheelAngle) * back
    }
    const turned = wrap(heading - this.blinkerHeading)
    const wheelBack = Math.abs(this.input.steer) < 0.25
    if (wheelBack && ((this.blinker === 'left' && turned < -TURN_DONE) || (this.blinker === 'right' && turned > TURN_DONE))) {
      this.blinker = null
    }
  }

  get wheelDegrees(): number {
    return (this.wheelAngle * 180) / Math.PI
  }

  get input(): Input {
    const turned = this.wheelAngle / FULL_LOCK
    return {
      steer: Math.sign(turned) * Math.abs(turned) ** CURVE,
      throttle: this.pedal('throttle'),
      brake: this.pedal('brake'),
      blinker: this.blinker,
    }
  }

  get look(): Look {
    return this.holding('lookLeft') ? 'left' : this.holding('lookRight') ? 'right' : null
  }

  holding(part: Part): boolean {
    return [...this.pointers.values()].some((p) => p.part === part)
  }

  private toggleBlinker(side: 'left' | 'right'): void {
    this.blinker = this.blinker === side ? null : side
    this.blinkerHeading = this.heading
  }

  private pedal(part: Part): number {
    let force = 0
    for (const p of this.pointers.values()) {
      if (p.part !== part) continue
      const outside = Math.max(-p.x, p.x - 1, -p.y, p.y - 1)
      if (outside <= SLIP_OFF) force = Math.max(force, 0.2 + 0.8 * clamp(p.y, 0, 1))
    }
    return force
  }
}

/** data-part のついた部品に触れた指を、ControlStateへ流す。 */
export function bindControls(stage: HTMLElement, state: ControlState): void {
  const active = new Map<number, HTMLElement>()
  const inside = (el: HTMLElement, e: PointerEvent) => {
    const p = toStage(e.clientX, e.clientY, window.innerWidth, window.innerHeight)
    let [left, top] = [0, 0]
    for (let n: HTMLElement | null = el; n && n !== stage; n = n.offsetParent as HTMLElement | null) {
      left += n.offsetLeft
      top += n.offsetTop
    }
    const k = hudScale(stage.offsetWidth, stage.offsetHeight)
    return [(p.x / k - left) / el.offsetWidth, (p.y / k - top) / el.offsetHeight] as const
  }
  stage.addEventListener('pointerdown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-part]')
    if (!el) return
    e.preventDefault()
    active.set(e.pointerId, el)
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      // 触れた直後に指が離れていると失敗する。直後のpointerupで片づくので問題ない
    }
    state.pointerDown(e.pointerId, el.dataset.part as Part, ...inside(el, e))
  })
  stage.addEventListener('pointermove', (e) => {
    const el = active.get(e.pointerId)
    if (el) state.pointerMove(e.pointerId, ...inside(el, e))
  })
  const end = (e: PointerEvent) => {
    active.delete(e.pointerId)
    state.pointerUp(e.pointerId)
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) stage.addEventListener(type, end)
  stage.addEventListener('contextmenu', (e) => e.preventDefault())
}
