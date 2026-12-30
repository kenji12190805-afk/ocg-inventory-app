import { shownKmh, speedWarning } from '../sim/rules'
import type { World } from '../sim/world'
import type { Slot } from '../render/mirrors'
import type { ControlState } from './controls'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const BLINK_PERIOD = 60 / 85 // 1分間に85回

/** ミラーの場所を決め、同じ場所に目印の枠を置く。返す値は縮めたあとの画面上の位置。 */
export function mirrorSlots(stageWidth: number, scale: number): [Slot, Slot, Slot] {
  const width = stageWidth / scale
  const inner = Math.min(220, width * 0.28)
  const slots: [Slot, Slot, Slot] = [
    { x: (width - inner) / 2, y: 8, w: inner, h: inner / 4 },
    { x: 12, y: 50, w: 112, h: 76 },
    { x: width - 124, y: 50, w: 112, h: 76 },
  ]
  slots.forEach((s, i) => {
    const frame = el(['mirrorInner', 'mirrorLeft', 'mirrorRight'][i])
    if (frame) Object.assign(frame.style, { left: `${s.x}px`, top: `${s.y}px`, width: `${s.w}px`, height: `${s.h}px` })
  })
  return slots.map((s) => ({ x: s.x * scale, y: s.y * scale, w: s.w * scale, h: s.h * scale })) as [Slot, Slot, Slot]
}

export class Hud {
  private audio: AudioContext | null = null
  private muted = false
  private lit = false
  private blinkFor = 0
  private lateBlinkers = 0
  private hintFor = 0

  constructor() {
    el('mute').addEventListener('click', () => {
      this.muted = !this.muted
      el('mute').textContent = this.muted ? '音 切' : '音 入'
    })
  }

  /** 音は、画面に触れたときにしか始められない。 */
  unlockSound(): void {
    try {
      this.audio ??= new AudioContext()
      void this.audio.resume()
    } catch {
      this.audio = null // 音が使えない環境でも走れる
    }
  }

  draw(w: World, controls: ControlState, seconds: number): void {
    el('speed').textContent = String(shownKmh(w.player))
    el('limit').textContent = String(w.memory.limitKmh)
    el('meter').classList.toggle('over', speedWarning(w))
    this.drawHint(w.memory.lateBlinkers, seconds)
    el('time').textContent = `${Math.floor(w.t / 60)}:${String(Math.floor(w.t % 60)).padStart(2, '0')}`
    el('distance').textContent = w.distance < 1000 ? `${Math.floor(w.distance)}m` : `${(w.distance / 1000).toFixed(1)}km`

    const input = controls.input
    el('rim').style.transform = `rotate(${controls.wheelDegrees}deg)`
    el('wheel').setAttribute('aria-valuenow', String(Math.round(input.steer * 100)))
    for (const id of ['brake', 'throttle'] as const) {
      ;(el(id).firstElementChild as HTMLElement).style.transform = `scaleY(${input[id]})`
    }
    el('lookLeft').classList.toggle('on', controls.look === 'left')
    el('lookRight').classList.toggle('on', controls.look === 'right')
    this.drawBlinker(input.blinker, seconds)
  }

  /** 違反ではないけれど、覚えておくとよいことを数秒だけ出す。 */
  private drawHint(lateBlinkers: number, seconds: number): void {
    if (lateBlinkers > this.lateBlinkers) this.hintFor = 4
    this.lateBlinkers = lateBlinkers
    this.hintFor -= seconds
    el('hint').hidden = this.hintFor <= 0
  }

  private drawBlinker(side: 'left' | 'right' | null, seconds: number): void {
    this.blinkFor = side ? this.blinkFor + seconds : 0
    const lit = side !== null && this.blinkFor % BLINK_PERIOD < BLINK_PERIOD / 2
    if (lit !== this.lit && side) this.click(lit ? 1500 : 1150)
    this.lit = lit
    for (const s of ['left', 'right'] as const) {
      const button = el(s === 'left' ? 'blinkLeft' : 'blinkRight')
      button.classList.toggle('on', side === s)
      button.classList.toggle('lit', side === s && lit)
      button.setAttribute('aria-pressed', String(side === s))
    }
  }

  private click(pitch: number): void {
    if (!this.audio || this.muted) return
    const t = this.audio.currentTime
    const tone = this.audio.createOscillator()
    const volume = this.audio.createGain()
    tone.type = 'square'
    tone.frequency.value = pitch
    volume.gain.setValueAtTime(0.07, t)
    volume.gain.exponentialRampToValueAtTime(0.0001, t + 0.025)
    tone.connect(volume).connect(this.audio.destination)
    tone.start(t)
    tone.stop(t + 0.03)
  }
}
