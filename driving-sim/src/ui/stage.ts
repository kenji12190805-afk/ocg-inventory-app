/** 縦持ちのときは画面全体を90度回して横長に使う。画面の回転がロックされていても遊べるようにするため。 */
export const isRotated = (width: number, height: number) => height > width

/** ブラウザ上の指の位置を、横長の画面の中の位置に直す。 */
export function toStage(clientX: number, clientY: number, width: number, height: number): { x: number; y: number } {
  return isRotated(width, height) ? { x: clientY, y: width - clientX } : { x: clientX, y: clientY }
}

/** 操作部は、この広さで重ならないように並べてある。これより狭い画面では、並びのまま全体を縮める。 */
const ROOM = { width: 667, height: 340 }
export const hudScale = (width: number, height: number) => Math.min(1, width / ROOM.width, height / ROOM.height)

export function layoutStage(stage: HTMLElement): { width: number; height: number; scale: number } {
  const [w, h] = [window.innerWidth, window.innerHeight]
  const rotated = isRotated(w, h)
  const size = rotated ? { width: h, height: w } : { width: w, height: h }
  stage.style.width = `${size.width}px`
  stage.style.height = `${size.height}px`
  stage.style.transform = rotated ? `translateX(${w}px) rotate(90deg)` : ''
  const scale = hudScale(size.width, size.height)
  stage.style.setProperty('--scale', String(scale))
  return { ...size, scale }
}
