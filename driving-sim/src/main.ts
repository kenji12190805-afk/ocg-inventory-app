import { Scene3D } from './render/scene'
import { TOWN } from './sim/town'
import { advance, createWorld, type World } from './sim/world'
import { bindControls, ControlState } from './ui/controls'
import { Hud, mirrorSlots } from './ui/hud'
import { layoutStage } from './ui/stage'
import './style.css'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

function start(): void {
  const stage = el('stage')
  const controls = new ControlState()
  const hud = new Hud()
  let world: World = createWorld({ seed: Date.now() | 0 })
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
    scene.resize(size.width, size.height, mirrorSlots(size.width))
  }
  window.addEventListener('resize', resize)
  resize()
  bindControls(stage, controls)

  const show = (title: string, message: string, go: string | null) => {
    driving = false
    controls.releaseAll()
    el('title').textContent = title
    el('message').textContent = message
    el('tips').hidden = true
    el('go').hidden = go === null
    if (go) el('go').textContent = go
    el('again').hidden = false
    el('panel').hidden = false
  }
  const pause = () => {
    if (driving) show('ひとやすみ', '好きなときに戻ってきてね。', 'つづける')
  }
  const drive = () => {
    hud.unlockSound()
    el('panel').hidden = true
    el('hud').hidden = false
    driving = true
  }
  el('go').addEventListener('click', drive)
  el('again').addEventListener('click', () => {
    world = createWorld({ seed: Date.now() | 0 })
    controls.reset()
    drive()
  })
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
      hud.draw(world, controls, seconds)
      if (world.bumped) show('ぶつかっちゃった', '練習だから大丈夫。最初の場所から、もう一回いこう。', null)
    }
    scene.draw(world, controls.look, now)
  }
  requestAnimationFrame(frame)
}

start()
