export type Vec = { x: number; y: number }
export type Blinker = 'left' | 'right' | null

/** 位置は車の中心。headingは0が北、時計回りが正。speedはm/s。steerは前輪の角度（右が正）。 */
export type Car = Vec & {
  heading: number
  speed: number
  steer: number
  length: number
  width: number
  blinker: Blinker
  braking: boolean
}

/** steerは-1（左いっぱい）〜1（右いっぱい）。ペダルは0〜1。 */
export type Input = { steer: number; throttle: number; brake: number; blinker: Blinker }
