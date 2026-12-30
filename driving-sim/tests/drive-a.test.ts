import { expect, it } from 'vitest'
import { driveHalfHour } from './drive-half-hour'
import { problemsInHalfHour } from './traffic-half-hour'

// 種ごとにファイルを分けて、並列で走らせる
it.each([1,2])('法令を守る自動運転が、他の車の中を30分走って事故も違反も0（種%i）', (seed) => {
  expect(driveHalfHour(seed)).toEqual({ finding: null, stuck: false, far: true })
}, 60_000)

it.each([1, 2])('他の車だけで30分、衝突も立ち往生もなく、信号と一時停止と合図を守る（種%i）', (seed) => {
  expect(problemsInHalfHour(seed)).toEqual([])
}, 60_000)
