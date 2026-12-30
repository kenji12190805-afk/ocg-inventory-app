import type { Finding, Offence } from '../sim/rules'
import type { SignKind } from '../sim/town'

export type Message = { title: string; fact: string; next: string; sign?: SignKind }

const offences: Record<Offence, (e: Finding['evidence']) => Message> = {
  speeding: (e) => ({
    title: '速度オーバー',
    fact: `制限${e.limitKmh}の道で、${e.speedKmh}km/h出ていたよ。`,
    next: 'メーターが赤くなったら、アクセルから指を離そう。',
    sign: e.limitKmh === 40 ? 'limit40' : e.limitKmh === 50 ? 'limit50' : undefined,
  }),
  redLight: (e) => ({
    title: '信号無視',
    fact: `青じゃないときに、${e.speedKmh}km/hで停止線を越えたよ。`,
    next: '黄色に変わって、無理なく止まれそうなら止まろう。',
  }),
  noStop: (e) => ({
    title: '一時不停止',
    fact: `停止線で、${e.speedKmh}km/h出ていたよ。`,
    next: '停止線のすぐ手前で、いったん0km/hにしよう。',
    sign: 'stop',
  }),
  wrongSide: () => ({
    title: '右側にはみ出し',
    fact: '道の右側を、2秒続けて走ったよ。',
    next: '中央より左に車を戻そう。迷ったら、まず減速で大丈夫。',
  }),
  sidewalk: () => ({
    title: '歩道に乗り上げ',
    fact: 'タイヤが歩道に乗ったよ。',
    next: '曲がる前に、もう少し速度を落としてみよう。',
  }),
  noEntry: () => ({
    title: '一方通行を逆に進入',
    fact: 'この道は、反対向きにしか走れないよ。',
    next: '赤い丸に白い横棒が見えたら、別の道へ。',
    sign: 'noEntry',
  }),
  noBlinker: () => ({
    title: '合図なし',
    fact: '動く側のウィンカーが出ていなかったよ。',
    next: '曲がるときは30m手前、車線を変えるときは3秒前に出そう。',
  }),
  wrongLane: () => ({
    title: '曲がる車線がちがう',
    fact: '曲がる側とは反対の車線から曲がったよ。',
    next: '右折は右の車線、左折は左の車線へ。早めに移っておこう。',
  }),
}

export function describe(f: Finding): Message {
  if (f.outcome.kind === 'offence') return offences[f.outcome.offence](f.evidence)
  const what = f.outcome.with === 'car' ? '止まっている車' : '建物'
  return {
    title: `${what}に接触`,
    fact: `${f.evidence.speedKmh}km/hで、${what}に当たったよ。`,
    next: f.outcome.with === 'car' ? '手前でいったん減速して、すき間を見てからよけよう。' : 'こわいと思ったら、ハンドルより先にブレーキ。',
  }
}
