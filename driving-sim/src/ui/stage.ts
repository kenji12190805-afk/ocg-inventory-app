/** 縦持ちのときは画面全体を90度回して横長に使う。画面の回転がロックされていても遊べるようにするため。 */
export const isRotated = (width: number, height: number) => height > width

/** ブラウザ上の指の位置を、横長の画面の中の位置に直す。 */
export function toStage(clientX: number, clientY: number, width: number, height: number): { x: number; y: number } {
  return isRotated(width, height) ? { x: clientY, y: width - clientX } : { x: clientX, y: clientY }
}

export function layoutStage(stage: HTMLElement): { width: number; height: number } {
  const [w, h] = [window.innerWidth, window.innerHeight]
  const rotated = isRotated(w, h)
  const size = rotated ? { width: h, height: w } : { width: w, height: h }
  stage.style.width = `${size.width}px`
  stage.style.height = `${size.height}px`
  stage.style.transform = rotated ? `translateX(${w}px) rotate(90deg)` : ''
  return size
}
