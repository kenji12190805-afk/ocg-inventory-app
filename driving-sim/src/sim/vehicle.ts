import type { Car, Input, Vec } from './types'

export const DT = 1 / 60
export const G = 9.81
export const MU_DRY = 0.8

const WHEELBASE = 2.5
const MAX_STEER = 0.6
const STEER_RATE = 1.8 // 前輪が動く速さ rad/s
const MAX_ACCEL = 2.5
const CREEP_ACCEL = 0.8
const CREEP_SPEED = 7 / 3.6
const COAST_DECEL = 0.6
const TOP_SPEED = 100 / 3.6

export function createCar(at: Vec, heading: number): Car {
  return { x: at.x, y: at.y, heading, speed: 0, steer: 0, length: 4.0, width: 1.7, blinker: null, braking: false }
}

export function stepCar(car: Car, input: Input, mu: number, dt: number): void {
  const grip = mu * G

  const target = input.steer * MAX_STEER
  const turn = STEER_RATE * dt
  car.steer += Math.max(-turn, Math.min(turn, target - car.steer))

  const before = car.speed
  car.speed = nextSpeed(car.speed, input, grip, dt)
  const travelled = ((before + car.speed) / 2) * dt

  // 自転車モデル。曲がる力が路面の限界を超えた分は曲がれず、外へふくらむ。
  let yawRate = (car.speed * Math.tan(car.steer)) / WHEELBASE
  if (car.speed > 0) {
    const limit = grip / car.speed
    yawRate = Math.max(-limit, Math.min(limit, yawRate))
  }
  const mid = car.heading + (yawRate * dt) / 2
  car.x += Math.sin(mid) * travelled
  car.y += Math.cos(mid) * travelled
  car.heading += yawRate * dt

  car.blinker = input.blinker
  car.braking = input.brake > 0
}

function nextSpeed(speed: number, input: Input, grip: number, dt: number): number {
  if (input.brake > 0) return Math.max(0, speed - input.brake * grip * dt)

  const drive = Math.min(input.throttle * MAX_ACCEL, grip)
  if (speed < CREEP_SPEED) return speed + Math.max(drive, Math.min(CREEP_ACCEL, grip)) * dt
  if (drive > 0) return Math.min(TOP_SPEED, speed + drive * dt)
  return Math.max(CREEP_SPEED, speed - Math.min(COAST_DECEL, grip) * dt)
}

/** 空走距離＋制動距離。speedはm/s、reactionは秒。 */
export function stoppingDistance(speed: number, reaction: number, mu: number): number {
  return speed * reaction + (speed * speed) / (2 * mu * G)
}
