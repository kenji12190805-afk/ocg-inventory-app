# 運転シミュレーター 第1版 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** スマホのブラウザで、日本準拠の町を運転席目線で走れる練習アプリを作る。練習2種と、事故・違反で終わる自由走行つき。

**Architecture:** 画面を持たない `sim/` が毎秒60回、状態（ただのデータ）を進める。`render/` と `ui/` はその状態を映すだけ。`World` は `structuredClone` できるので、やり直しと再生は過去の状態を保存しておくだけで済む。

**Tech Stack:** TypeScript 6、Vite 8、Three.js 0.188、Vitest。UIは素のDOM（Reactなし）。

**Spec:** `docs/superpowers/specs/2026-12-30-driving-sim-design.md`（調査資料は `docs/driving-sim/research.md`）

## Global Constraints

- 全部 `driving-sim/` の中で完結。`app/` と `data-pipeline/` は触らない。
- 右ハンドル、左側通行、km/h表示。画面の文字は日本語。スマホ横持ち。
- 実在の場所や店名、他人の標識イラストは使わない。標識は標識令の図をもとに自分で描く。
- `src/sim/` から three と DOM を import しない。乱数は `world.rng` だけを使い、`Math.random` は禁止。
- 外部通信なし。保存は端末内だけ。
- ミスの文章は叱らない。事実1つと、次の一手1つ。
- 座標：m単位、xが東、yが北。`heading` はラジアンで0が北、時計回りが正。前は `(sin h, cos h)`、右は `(cos h, -sin h)`。three では `(x, 高さ, -y)`、`rotation.y = -heading`。
- 速度は内部で m/s。1ステップは `DT = 1/60`。
- 乾いた道の摩擦係数は 0.80。飛び出しの距離計算だけは安全側の 0.75 と反応1.5秒。

## Review Focus

1. 途中で画面を消す・別アプリに移る → 一時停止し、戻っても車が瞬間移動しない（Task 3）
2. ハンドルとペダルの同時押し、指が枠外へ滑る、着信で操作が切れる → 離した扱いになり、アクセルが入りっぱなしにならない（Task 3）
3. 青で交差点に入り、中にいる間に赤になる → 信号無視にしない（Task 4）
4. 道の真ん中で停車し続ける → 他の車は手前で止まって待ち、ぶつからない（Task 6）
5. 保存が使えないブラウザ → 遊べて、ベストが残らないだけ（Task 8）

## ファイル構成

| ファイル（`driving-sim/src/`） | 役割 |
|---|---|
| `sim/types.ts` | 共通の型 |
| `sim/rng.ts` | 種つき乱数 |
| `sim/vehicle.ts` | 自車の動き、停止距離 |
| `sim/town.ts` | 道、車線、停止線、標識、建物のデータ |
| `sim/signals.ts` | 信号の切り替わり |
| `sim/traffic.ts` | まわりの車 |
| `sim/people.ts` | 歩行者と自転車、飛び出し |
| `sim/rules.ts` | 事故と違反の判定 |
| `sim/world.ts` | 全部をまとめて1歩進める |
| `sim/history.ts` | 直近の状態の保存 |
| `game/session.ts` | モードの進行 |
| `game/messages.ts` | 日本語の文章 |
| `game/best.ts` | 自己ベストの保存 |
| `render/scene.ts` `render/signs.ts` `render/mirrors.ts` | 3D、標識の絵、ミラー |
| `ui/controls.ts` `ui/hud.ts` `ui/screens.ts` | 操作、走行中の表示、メニューと結果 |
| `main.ts` | 起動と毎コマの処理 |

テストは `driving-sim/tests/`、組み立て用は `driving-sim/scripts/inline.mjs`。

---

### Task 1: 土台と自車の動き

**Files:** Create `driving-sim/{package.json,tsconfig.json,vite.config.ts,index.html,.gitignore}`, `src/sim/{types,rng,vehicle}.ts`; Test `tests/vehicle.test.ts`

**Interfaces — Produces:**

```ts
// types.ts
type Vec = { x: number; y: number }
type Blinker = 'left' | 'right' | null
type Car = Vec & { heading: number; speed: number; steer: number; length: number; width: number; blinker: Blinker; braking: boolean }
type Input = { steer: number /* -1左..1右 */; throttle: number /* 0..1 */; brake: number /* 0..1 */; blinker: Blinker }
// rng.ts  状態は数値1つ。使うたびに書き換える
function nextRandom(holder: { rng: number }): number   // 0以上1未満
// vehicle.ts
const DT = 1 / 60, G = 9.81, MU_DRY = 0.8
function createCar(at: Vec, heading: number): Car       // 長さ4.0、幅1.7
function stepCar(car: Car, input: Input, mu: number, dt: number): void
function stoppingDistance(speed: number, reaction: number, mu: number): number
```

決めた値：軸間距離2.5m、最大舵角0.6rad、最大加速2.5m/s²、クリープは7km/hまで0.8m/s²、最高速度100km/h。制動は `brake * mu * G`。向きの変化は `speed * tan(steer) / 2.5`、ただし横向きの加速度が `mu * G` を超えない。

- [ ] **Step 1: 失敗するテストを書く**

```ts
it('40km/hからのフル制動が計算値と5%以内')        // 期待値 v²/(2·G·0.8) = 7.87m
it('滑る路面(mu 0.09)では69.5m±5%')
it('ペダルを離すと約7km/hで進む')                // 10秒後 6〜7.5km/h
it('ハンドル右でheadingが増え、xが増える')        // 北向き発進
it('停止中はハンドルを切っても向きが変わらない')
it('ブレーキで後退しない')                        // speed >= 0
it('横加速度がmu*Gを超えない')                    // mu 0.3, 40km/h, steer 1
it('stoppingDistance(30km/h,1.5,0.75)は17.2±0.1、40km/hは25.1±0.1')
it('同じ種なら同じ乱数列')
```

- [ ] **Step 2:** `cd driving-sim && npm install && npx vitest run` → import失敗でFAIL
- [ ] **Step 3:** 上のシグネチャどおり実装。scripts は `dev`、`test`（`vitest run`）、`build`（`tsc --noEmit && vite build && node scripts/inline.mjs`。inline.mjs は Task 3）
- [ ] **Step 4:** `npx vitest run && npx tsc --noEmit` → 全部PASS
- [ ] **Step 5:** Commit `Add driving-sim vehicle model`

### Task 2: 町のデータ

**Files:** Create `src/sim/town.ts`; Test `tests/town.test.ts`

**Interfaces — Produces:**

```ts
type Control = 'signal' | 'stop' | 'none'
type Lane = { id: string; from: string; to: string; start: Vec; end: Vec; heading: number; length: number
  limitKmh: 30 | 40; arterial: boolean; control: Control; stopLineS: number; crosswalkS: number | null }
type Turn = 'left' | 'straight' | 'right'
type Connector = { id: string; from: string; to: string; turn: Turn; points: Vec[]; length: number }
type SignKind = 'stop' | 'limit40' | 'noEntry' | 'oneWay' | 'crosswalk' | 'school'
type Town = { nodes: Record<string, Vec>; lanes: Record<string, Lane>; connectors: Connector[]
  signs: { kind: SignKind; at: Vec; heading: number }[]; buildings: { x: number; y: number; w: number; h: number }[]
  parked: Car[]; oneWay: { from: string; to: string }[] }
const TOWN: Town
type Place = { kind: 'lane'; lane: Lane; s: number; lateral: number /* 道路中央から左が正 */ } | { kind: 'junction'; node: string } | { kind: 'off' }
function locate(town: Town, p: Vec, heading: number): Place   // 進む向きに近い車線を返す
```

決めた値：

- 交点は x = 0,150,300,450,600 と y = 0,100,200,300,400 の25個。名前は `n{列}{行}`（左下が `n00`）。隣同士を全部つなぐ。
- **大通り**は x=150,450 と y=100,300。片側3.0m、中央線あり、40km/h標識。残りは**生活道路**で全幅5.0m、中央線なし、標識なし、30km/h。両方に歩道2.5m。
- 大通り同士の4交点は信号。生活道路から大通りに入る所と、`n22` の東西方向は一時停止。残りは標識なし（左方優先）。
- `n22→n23` は北向きの一方通行。逆側に進入禁止の標識。
- 信号の交点の四方と、学校前（`n21`-`n22` の中間）に横断歩道。学校は `n21`-`n22` の東側、公園は西側。
- 停止線は横断歩道の2m手前。横断歩道がなければ交差点の1m手前。
- 路上駐車は生活道路に6台。歩道に沿って左端に置き、横断歩道と交差点から10m以上離す。

- [ ] **Step 1: 失敗するテストを書く**

```ts
it('信号の交点はちょうど4つ')
it('中央線のない車線は30、大通りは40')
it('全車線から全車線へたどり着ける（行き止まりなし）')
it('n23→n22の車線が存在しない')
it('車線は道路中央の左側にある')                    // 北向き車線の x < 道路中央
it('locate: 車線の中央で lateral>0、右側にはみ出すと lateral<0')
it('建物は車道と歩道に重ならない')
it('Connectorの始点と終点が車線の端に0.01m以内で一致')
```

- [ ] **Step 2:** 実行してFAILを確認
- [ ] **Step 3:** 上の規則からデータを生成する関数で実装。手書きの座標表にしない。曲がる線は2次ベジェ曲線を12分割
- [ ] **Step 4:** 実行してPASS
- [ ] **Step 5:** Commit `Add Japanese-standard town layout`

### Task 3: 走れる画面（1回目のお試し）

**Files:** Create `src/render/{scene,signs,mirrors}.ts`, `src/ui/{controls,hud}.ts`, `src/sim/world.ts`, `src/main.ts`, `src/style.css`, `scripts/inline.mjs`; Test `tests/{controls,world}.test.ts`, `tests/e2e/smoke.mjs`

**Interfaces — Produces:**

```ts
// world.ts  以後のTaskで項目が増える
type World = { t: number; rng: number; player: Car; distance: number }
function createWorld(opts: { seed: number; at?: { laneId: string; s: number } }): World
function stepWorld(w: World, input: Input): void
function advance(w: World, input: () => Input, realSeconds: number): void  // 端数を持ち越す。1回の上限0.1秒
// controls.ts
type Look = 'left' | 'right' | null
class ControlState { pointerDown(id: number, part: Part, x: number, y: number): void
  pointerMove(id: number, x: number, y: number): void; pointerUp(id: number): void
  releaseAll(): void; update(dt: number): void; readonly input: Input; readonly look: Look }
type Part = 'wheel' | 'throttle' | 'brake' | 'blinkLeft' | 'blinkRight' | 'lookLeft' | 'lookRight'
// scene.ts
class Scene3D { constructor(canvas: HTMLCanvasElement, town: Town); draw(w: World, look: Look): void; resize(): void }
```

決めた値：目の位置は車の中心から右0.37m・高さ1.2m・前0.1m、視野は縦55度。「見る」は左右60度へ0.15秒で動く。ミラー3枚は低解像度で、毎コマ1枚ずつ順番に更新し、左右反転して表示。ハンドルは回した角度120度で最大、離すと0.4秒で戻る。合図は交差点を曲がり終えたら自動で消え、同じボタンをもう一度押しても消える。合図中は1分間に85回の速さで、メーターの緑の矢印と車体のランプが点滅し、カチカチ音が鳴る（音はWeb Audioで作り、消音ボタンあり）。画素の倍率は最大1.5。

- [ ] **Step 1: 失敗するテストを書く**

```ts
it('ハンドルとアクセルを別の指で同時に操作できる')
it('pointerUpでそのペダルだけ0に戻る')
it('releaseAllでハンドルとペダルが0になる')            // 着信、枠外、画面オフ。合図は残る
it('合図は同じボタンで消え、反対のボタンで切り替わり、曲がり終えると消える')
it('ペダルは下ほど強い')                            // 上端0.2、下端1.0
it('advanceに30秒を渡しても0.1秒分しか進まない')
it('同じ種と入力なら1000歩後の状態が一致')
```

- [ ] **Step 2:** 実行してFAIL
- [ ] **Step 3:** 実装。`pointercancel`、`lostpointercapture`、`visibilitychange`、`blur` で `releaseAll()`。隠れたら一時停止し「タップで再開」を出す。縦持ちのときは「横にしてね」を出す
- [ ] **Step 4:** `signs.ts` で6種類をcanvasに描く。止まれは赤い逆三角形に白文字「止まれ」と「STOP」、40は白地・赤ふち・青数字
- [ ] **Step 5:** `inline.mjs` でJSとCSSを埋め込み、`dist/driving-sim.html` 1ファイルにする。埋め込むJSの `</script` は `<\/script` に変える
- [ ] **Step 6:** `npm test` → PASS。`npm run build` → `dist/driving-sim.html` ができ、中に外部URLの読み込みがない
- [ ] **Step 7:** `smoke.mjs`（Playwright、844×390と667×375、タッチ有効）で、アクセルを3秒押すと速度が上がる、コンソールエラー0、操作部同士の重なり0を確認。スクリーンショットを目で見て、左側を走っていること、右ハンドル、標識の向きを確かめる
- [ ] **Step 8:** Commit `Add drivable first-person view`、プッシュ
- [ ] **Step 9: お試し①** 本人だけが見られるページとして公開し、リンクを渡して止まる。聞くこと：ハンドルの感じ、速度感、なめらかさ、酔わないか。返事をもとに値を直してから次へ

### Task 4: 信号と、道のルールの判定

**Files:** Create `src/sim/{signals,rules}.ts`; Modify `src/sim/world.ts`, `src/render/scene.ts`; Test `tests/{signals,rules-road}.test.ts`

**Interfaces — Produces:**

```ts
// signals.ts
type Light = 'green' | 'yellow' | 'red'
function lightFor(node: string, heading: number, t: number): Light   // 青20秒、黄3秒、全赤2秒。交点ごとに開始をずらす
// rules.ts
type Offence = 'speeding' | 'redLight' | 'noStop' | 'pedestrian' | 'wrongSide' | 'noEntry' | 'priority' | 'noBlinker'
type Outcome = { kind: 'crash'; with: 'car' | 'person' | 'bicycle' | 'object' } | { kind: 'offence'; offence: Offence }
type Finding = { outcome: Outcome; t: number; at: Vec; evidence: { speedKmh: number; limitKmh?: number } }
type RuleMemory = { overLimitFor: number; wrongSideFor: number; stoppedAtLine: string | null; yellowCouldStop: Record<string, boolean>; place: Place; lateBlinker: number; turnsWithoutLook: number }
function createRuleMemory(): RuleMemory
function checkRoadRules(w: World, before: Car, input: Input): Finding | null
function speedWarning(w: World): boolean
```

`World` に `memory: RuleMemory`、`finding: Finding | null` を足す。最初の `finding` が入ったら上書きしない。

決めた値：判定に使う速度は表示速度。完全停止は0.5km/h未満で、車の先端が停止線の手前3m以内。黄は、変わった瞬間に反応1.0秒・減速3.0m/s²で止まれたかを記録する。交差点内と、前方15m以内に左端の駐車車両があるときは、はみ出しを数えない。歩道への乗り入れが0.5秒続いたら `wrongSide`。合図の判定は、曲がり終えた時点で一度も出していなければ `noBlinker`、30m手前より遅ければ `lateBlinker` を足すだけ。

- [ ] **Step 1: 失敗するテストを書く**（違反になる例 / ならない例）

```ts
speeding:  '30の道で40.1km/hは即アウト' / '35km/hを2.9秒、その後29km/hはセーフ' ; '35km/hが3秒続くとアウト'
redLight:  '赤で停止線を越える' ; '止まれる距離の黄で進む' / '止まれない距離の黄で進む' ; '青で入り、中で赤になる' ; '赤の停止線で待つ'
noStop:    '3km/hで通過' ; '停止線の5m手前で止まり、その後止まらず通過' / '2m手前で完全停止してから進む'
wrongSide: '右側を2.1秒' ; '歩道を0.6秒' / '1.5秒で戻る' ; '駐車車両をよける'
noEntry:   'n23からn22側へ入る' / 'n22からn23へ進む'
noBlinker: '合図なしで左折' / '合図ありで左折' ; '直進は合図なしでよい' ; '15m手前からの合図はlateBlinkerだけ増える'
it('最初の違反が後の違反で上書きされない')
it('交差する2方向が同時に青にならない')          // 0〜200秒を0.1秒刻み
```

- [ ] **Step 2:** FAIL確認 → **Step 3:** 実装、信号機を3Dに追加 → **Step 4:** `npm test` PASS
- [ ] **Step 5:** Commit `Add signals and road-rule checks`

### Task 5: 練習1（速度と一時停止）

**Files:** Create `src/game/{session,messages}.ts`, `src/ui/screens.ts`; Modify `src/main.ts`; Test `tests/session.test.ts`

**Interfaces — Produces:**

```ts
type Mode = 'practice1' | 'practice2' | 'free'
type Phase = 'menu' | 'driving' | 'paused' | 'coaching' | 'result' | 'cleared'
class Session { phase: Phase; mode: Mode; world: World; start(mode: Mode, seed: number): void
  tick(input: () => Input, seconds: number): void; pause(): void; resume(): void; retry(): void; quit(): void }
type Message = { title: string; fact: string; next: string; sign?: SignKind }
function describe(f: Finding): Message     // 全違反と全事故に専用の文がある
```

練習1は `n00→n01` から出発し、左折と右折を含む決まった道順（矢印で案内）で一時停止3か所と40の標識を通り、約800mで完走。違反すると `coaching` になり、文を出して15m手前から再開する。

- [ ] **Step 1: 失敗するテスト**：`違反でcoachingになりretryで15m手前・速度0から再開`、`完走でcleared`、`pause中は時間が進まない`、`8違反と4種の事故すべてでdescribeの3項目が空でない`、`一時不停止の文に実際の速度が入る`
- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS、`smoke.mjs` にメニューから練習1を始める確認を足す
- [ ] **Step 5:** Commit `Add practice mode with coaching`

### Task 6: まわりの車

**Files:** Create `src/sim/traffic.ts`; Modify `src/sim/world.ts`, `src/render/scene.ts`; Test `tests/traffic.test.ts`, `tests/helpers/autopilot.ts`

**Interfaces — Produces:**

```ts
type Npc = Car & { id: number; route: { kind: 'lane' | 'connector'; id: string }[]; s: number; hardBrakeForPlayer: boolean }
// World に npcs: Npc[] と reservations: Record<string, { connector: string; npc: number }[]> を追加
function spawnTraffic(w: World, count: number): void
function stepTraffic(w: World, dt: number): void
// tests/helpers/autopilot.ts  法令を守り、反応1.5秒で運転する自動プレイヤー
class Autopilot { constructor(seed: number); drive(w: World): Input }
```

決めた値：車間は IDM（目標2.0秒、最小2m、加速1.5、通常減速2.0、非常時8.0m/s²）、制限速度の0.9倍で走る。交差点は、進路が交わる車がいない・出口に7m以上の空きがある・優先側の車が4秒以内に来ない、を満たしたら予約して入る。標識なしの交差点は左から来る車を優先し、四方で待ち合いになったら番号の小さい車が先。自車は常に障害物として扱い、予測進路も優先車として数える。自車が前をふさいだら待つ。NPCも右左折の30m手前からウィンカーを出し、曲がり終えたら消す。ブレーキランプも点く。プレイヤーの優先妨害で4m/s²超の減速をした車は `hardBrakeForPlayer = true`。

- [ ] **Step 1: 失敗するテスト**

```ts
it('12台だけで30分走って衝突0', 5つの種)
it('30分間、60秒以上動かない車が0台')              // 赤信号の待ちを含めても60秒未満
it('NPCは赤と一時停止を守る')
it('NPCは曲がる30m手前から正しい向きの合図を出し、直進では出さない')
it('道の真ん中に止まった自車へ、60秒間だれもぶつからない')
it('自車が40km/hから急停止しても追突されない')
it('Autopilotが30分走って事故も違反も0', 5つの種)
```

- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS。種ごとにテストを分けて並列に走らせ、全体を1分程度に収める
- [ ] **Step 5:** Commit `Add law-abiding traffic`

### Task 7: 歩行者と、相手がいるルール

**Files:** Create `src/sim/people.ts`; Modify `src/sim/{rules,world,traffic}.ts`, `src/render/scene.ts`; Test `tests/{people,rules-others}.test.ts`

**Interfaces — Produces:**

```ts
type Person = Vec & { id: number; kind: 'adult' | 'child' | 'bicycle'; heading: number; speed: number; state: 'walking' | 'waiting' | 'crossing' | 'darting'; crosswalk: string | null }
// World に people: Person[] を追加（人と自転車で合計最大10）
function spawnPeople(w: World, count: number): void
function stepPeople(w: World, dt: number): void
function checkOthers(w: World, before: Car): Finding | null   // 事故、pedestrian、priority
```

決めた値：歩く速さは大人1.3、子ども1.6、自転車3.5m/s。信号のある横断歩道では青だけ渡る。信号のない横断歩道では、近づく車が4秒以内なら端で待ち、車が止まるか、いなければ渡る。`pedestrian` は、横断中か端1m以内で待つ人がいる横断歩道へ、先に止まらず車の先端が入ったとき。衝突は、車は回転した長方形、人は半径0.3m、自転車は0.6mの円。

- [ ] **Step 1: 失敗するテスト**

```ts
pedestrian: '待つ人がいるのに通過' ; '渡っている人の前を通過' / '停止して渡り終わってから進む' ; '離れた歩道に人がいるだけ'
priority:   '右折で直進車に急ブレーキを踏ませる' ; '左から来る車の前に出る' / '十分な間隔で右折' ; '自車が優先のとき'
crash:      '車、人、自転車、建物それぞれに接触でcrash' / '30cm横を通過'
it('事故と違反が同じ瞬間なら事故を優先')
it('NPCだけの30分で、人との接触が0', 5つの種)
it('Autopilotが30分走って事故も違反も0', 5つの種)     // 人ありで再確認
```

- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS
- [ ] **Step 5:** Commit `Add pedestrians, crashes and right-of-way checks`

### Task 8: 自由走行とゲームオーバー（2回目のお試し）

**Files:** Create `src/game/best.ts`; Modify `src/game/{session,messages}.ts`, `src/ui/{hud,screens}.ts`; Test `tests/{free-drive,best}.test.ts`

**Interfaces — Produces:**

```ts
type Result = { finding: Finding; distance: number; seconds: number; best: number; isBest: boolean; advice: string[] }
// Session に result: Result | null を追加
function loadBest(store?: Storage): number        // 失敗したら0
function saveBest(meters: number, store?: Storage): void   // 例外を外へ出さない
```

車12台、人8人。出発点は種で変わる。速度の警告は速度表示を赤くして短い音を出す。結果画面はスペック4章の形で、`advice` は合図の遅れと、曲がる前に「見る」やミラー側の確認をしなかった回数を最大2行。最後に「そういう日もあるよ。」。

- [ ] **Step 1: 失敗するテスト**：`事故でresultになり以後は進まない`、`8違反それぞれでresultになる`、`1.8kmで1800と記録`、`ベスト更新でisBest`、`Storageが例外を投げてもloadBestは0で遊べる`、`出発時に周囲20m以内に車も人もいない（100の種）`
- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS、`smoke.mjs` で自由走行 → アクセル全開 → 結果画面 → もう一回、まで通す
- [ ] **Step 5:** Commit `Add free drive with game over`、プッシュ
- [ ] **Step 6: お試し②** 同じページを更新して止まる。聞くこと：難しさ、判定に納得できるか、台数、なめらかさ

### Task 9: 飛び出しと練習2

**Files:** Modify `src/sim/{people,world}.ts`, `src/game/{session,messages}.ts`, `src/render/scene.ts`; Test `tests/darting.test.ts`

**Interfaces — Produces:**

```ts
type OmenKind = 'ball' | 'feetUnderCar' | 'wallGap'
type Dart = { omen: OmenKind; laneId: string; s: number; state: 'omen' | 'darting' | 'nothing' | 'done'; person: Person['kind'] }
// World に darts: Dart[] を追加
function planDart(w: World): Dart | null
function triggerDistance(limitKmh: number): number   // ceil(stoppingDistance(limit, 1.5, 0.75))
```

決めた値：予兆は40m以上手前から見える。飛び出すのは、車の先端から `triggerDistance` に達した瞬間（30で18m、40で26m）。25%は何も起きない。すぐ前後20m以内にNPCがいるとき、または交差点の30m以内では起こさない。自由走行では平均60〜90秒に1回。練習2は学校と公園のまわりを約600m走り、4回の予兆のうち3回飛び出す。制限速度を超えていて当たったときは、守っていたら止まれた距離を文に入れる。

- [ ] **Step 1: 失敗するテスト**

```ts
it('triggerDistance: 30→18、40→26')
it('Autopilotが飛び出し1000回で接触0')
it('飛び出しの1秒以上前に必ず予兆が見えている')
it('場所と時刻が種ごとに変わる')
it('40回の予兆のうち、何も起きない回が5〜15回')
it('練習2を完走できる')
```

- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS → **Step 5:** Commit `Add pop-out hazards and practice 2`

### Task 10: 再生、この場面を練習、仕上げ

**Files:** Create `src/sim/history.ts`, `driving-sim/README.md`; Modify `src/game/session.ts`, `src/ui/screens.ts`, `src/render/scene.ts`; Test `tests/history.test.ts`

**Interfaces — Produces:**

```ts
class History { record(w: World): void; at(secondsAgo: number): World | null; last(seconds: number): World[] }  // 毎秒10回、8秒分
// Session に practiceScene(): void を追加
```

「この場面を練習」は8秒前の状態を複製し、`finding` と `memory` を初期化して再開する。8秒前がなければ出発時から。この間はゲームオーバーにせず `coaching` になり、ベストには記録しない。再生は直前5秒を上から見た2D図で、自車、他の車、人、停止線、信号の色を描く。

- [ ] **Step 1: 失敗するテスト**：`8秒より古い状態は捨てる`、`保存した状態は後の変化に影響されない`、`practiceSceneで違反してもresultにならない`、`開始3秒の事故でも練習できる`、`practiceSceneの距離はベストに入らない`
- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS
- [ ] **Step 5:** `npm test`、`npm run build`、`smoke.mjs` を全部通し、スクリーンショットで全画面を確認。README に遊び方、開発コマンド、「実車の練習や講習の代わりにはなりません。判定は実際の取り締まり基準とは違います」を書き、同じ一文をメニューにも出す
- [ ] **Step 6:** Commit `Add replay, scene practice and README`、プッシュ、ページを更新

---

## 設計書との対応

| 設計書 | Task |
|---|---|
| 練習1／練習2／自由走行 | 5／9／8 |
| 画面と操作、ミラー | 3 |
| 町、信号、標識 | 2、3、4 |
| まわりの車と人 | 6、7 |
| 事故と違反8種 | 4（速度、信号、一時停止、右側、進入禁止、合図）、7（歩行者、優先、事故） |
| 結果画面、再生、場面の練習 | 8、10 |
| 飛び出しの約束 | 9 |
| 完成の条件 | 1（制動5%）、4と7（違反の例）、6（30分）、9（1000回）、3と8（画面、実機） |
