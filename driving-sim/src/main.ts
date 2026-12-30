import { describe } from './game/messages'
import { Scene3D } from './render/scene'
import { signImage } from './render/signs'
import { History } from './sim/history'
import { TOWN, type SignKind } from './sim/town'
import { advance, createWorld, type World } from './sim/world'
import { bindControls, ControlState } from './ui/controls'
import { Hud, mirrorSlots } from './ui/hud'
import { layoutStage } from './ui/stage'
import './style.css'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

const STARTS = { local: { laneId: 'n20>n21', s: 12 }, wide: { laneId: 'n30>n31', s: 12 } }
const CARS = 12
type Choice = { label: string; run: () => void }

function start(): void {
  const stage = el('stage')
  const controls = new ControlState()
  const hud = new Hud()
  let from = STARTS.local
  let world: World = createWorld({ seed: Date.now() | 0, at: from, traffic: CARS })
  let history = new History()
  let driving = false

  let scene: Scene3D
  try {
    scene = new Scene3D(el<HTMLCanvasElement>('view'), TOWN)
  } catch {
    el('message').textContent = 'このブラウザでは3Dの画面を出せないみたい。別のブラウザで開いてみてね。'
    el('tips').hidden = true
    el('actions').hidden = true
    return
  }

  const resize = () => {
    const size = layoutStage(stage)
    scene.resize(size.width, size.height, mirrorSlots(size.width, size.scale))
  }
  window.addEventListener('resize', resize)
  resize()
  bindControls(stage, controls)

  const drive = () => {
    hud.unlockSound()
    el('panel').hidden = true
    el('hud').hidden = false
    driving = true
  }
  const fresh = (at: typeof from): Choice['run'] => () => {
    from = at
    world = createWorld({ seed: Date.now() | 0, at, traffic: CARS })
    history = new History()
    controls.reset()
    drive()
  }

  let choices: [Choice, Choice] = [
    { label: '住宅街から走る', run: fresh(STARTS.local) },
    { label: '2車線の大通りから', run: fresh(STARTS.wide) },
  ]
  el('go').addEventListener('click', () => choices[0].run())
  el('go2').addEventListener('click', () => choices[1].run())

  const show = (title: string, message: string, advice: string, sign: SignKind | undefined, next: typeof choices) => {
    driving = false
    controls.releaseAll()
    choices = next
    el('title').textContent = title
    el('message').textContent = message
    el('advice').textContent = advice
    el('advice').hidden = advice === ''
    el('tips').hidden = true
    el('go').textContent = next[0].label
    el('go2').textContent = next[1].label
    el('sign').hidden = !sign
    el('panel').classList.toggle('withSign', Boolean(sign))
    if (sign) {
      const g = el<HTMLCanvasElement>('sign').getContext('2d')!
      g.clearRect(0, 0, 256, 256)
      g.drawImage(signImage(sign), 0, 0)
    }
    el('panel').hidden = false
  }
  const other = () =>
    from === STARTS.local ? { label: '2車線の大通りから', run: fresh(STARTS.wide) } : { label: '住宅街から', run: fresh(STARTS.local) }

  const pause = () => {
    if (driving) show('ひとやすみ', '好きなときに戻ってきてね。', '', undefined, [{ label: 'つづける', run: drive }, other()])
  }
  const coach = () => {
    const m = describe(world.finding!)
    const retry = () => {
      world = history.rewind(world)
      controls.reset()
      drive()
    }
    show(m.title, m.fact, m.next, m.sign, [{ label: '少し手前からもう一回', run: retry }, { label: '最初の場所から', run: fresh(from) }])
  }
  el('menu').addEventListener('click', pause)
  window.addEventListener('blur', pause)
  document.addEventListener('visibilitychange', () => document.hidden && pause())

  let last = performance.now()
  const frame = (now: number) => {
    requestAnimationFrame(frame)
    const seconds = Math.min(0.1, Math.max(0, (now - last) / 1000))
    last = now
    if (driving) {
      controls.update(seconds, world.player.heading)
      advance(world, () => controls.input, seconds)
      history.record(world)
      hud.draw(world, controls, seconds)
      if (world.finding) coach()
    }
    scene.draw(world, controls.look, now)
  }
  requestAnimationFrame(frame)
}

start()
