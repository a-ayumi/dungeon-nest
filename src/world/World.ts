import {
  AntNest,
  CHAMBER_SPEC,
  FLOOR_H,
  POLICY_SPEC,
  type DungeonPolicy,
  type HarvestPattern,
} from './antNest'
import { RaiderSystem, type PopupHint } from './raiders'
import { Renderer2D } from './renderer2d'
import {
  clearGameState,
  computeOfflineGain,
  loadGameState,
  saveGameState,
} from './save'

/**
 * 純 2D ピクセルアート地下ダンジョン統括クラス（単一断面・縦階層 B1F〜B5F）。
 * - 最初は B1F の 4 部屋・弱めの敵からゆっくりスタート
 * - 貯まったエネルギーで現在の解放階層内にゆっくり部屋が自動拡張
 * - 貯まったゴールド（G）を払って B2F → B3F → B4F → B5F を解放＆迷宮全体強化（Tier）
 */

/** B1F 初期部屋数 */
const BASE_CHAMBERS = 4

export interface WorldSnapshot {
  time: number
  seed: number
  policy: DungeonPolicy
  dungeonTier: number
  upgradeCost: number
  unlockedFloors: number
  floorLabel: string
  nextFloorLabel: string | null
  nextFloorCost: number | null
  energy: number
  expandCost: number
  gold: number
  defeated: number
  levelUps: number
  activeRaiders: number
  chambers: number
  tunnels: number
  patternCounts: Record<HarvestPattern, number>
  lastLog: string
  highQuality: boolean
}

export class World {
  readonly nest = new AntNest(2026)
  readonly raiders = new RaiderSystem()
  readonly renderer2d = new Renderer2D()

  private readonly pendingPopups: PopupHint[] = []
  private spentEnergy = 0
  private saveTimer = 8.0

  policy: DungeonPolicy = 'balanced'
  dungeonTier = 1
  simTime = 0
  lastLog = 'B1F（4部屋）からスタート！G を貯めて下の階層を解放しよう'

  highQuality = true
  camX = 0
  camY = -9.2
  camZoom = 1.0

  constructor() {
    this.restoreSaveIfAny()
    this.renderer2d.sync(this.nest)
    this.raiders.spawnRaider(this.nest)
  }

  get energy() {
    return Math.max(0, this.raiders.totalEnergy - this.spentEnergy)
  }

  /** 部屋が増えるごとに必要エネルギーがゆっくり増える（序盤から急激に増えすぎない） */
  expandCost(): number {
    return 180 + Math.max(0, this.nest.chambers.length - BASE_CHAMBERS) * 35
  }

  upgradeCost(): number {
    return Math.round(160 * Math.pow(1.65, this.dungeonTier - 1))
  }

  /** ゴールド（G）を払って次の地下階層（B2F〜B5F）を解放！ */
  unlockNextFloor(): boolean {
    const next = this.nest.nextFloorSpec()
    if (!next) {
      this.lastLog = 'すでに最下層（B5F）まで解放済みです！'
      return false
    }
    if (this.raiders.totalGold < next.unlockCost) {
      this.lastLog = `${next.label}解放にはあと ${next.unlockCost - this.raiders.totalGold}G 必要です（現在 ${this.raiders.totalGold}G）`
      return false
    }
    this.raiders.totalGold -= next.unlockCost
    const unlocked = this.nest.unlockNextFloor(this.policy)
    if (!unlocked) return false
    this.renderer2d.sync(this.nest)
    this.renderer2d.pulseCore(1.4)
    this.saveNow()
    this.lastLog = `${unlocked.floorSpec.label}「${unlocked.floorSpec.name}」を解放！岩盤が割れ迷宮が下へ伸びました！`
    return true
  }

  /** 貯まったゴールド（G）で迷宮の仕掛け全体を強化（ダメージ・回収 +25% ずつ上昇） */
  upgradeDungeon(): boolean {
    const cost = this.upgradeCost()
    if (this.raiders.totalGold < cost) {
      this.lastLog = `強化にはあと ${cost - this.raiders.totalGold}G 必要です（現在 ${this.raiders.totalGold}G）`
      return false
    }
    this.raiders.totalGold -= cost
    this.dungeonTier++
    this.renderer2d.pulseCore(1.2)
    this.saveNow()
    this.lastLog = `迷宮を Tier.${this.dungeonTier} に強化！（全仕掛け威力＆回収 +${(this.dungeonTier - 1) * 25}%）`
    return true
  }

  private restoreSaveIfAny() {
    const saved = loadGameState()
    if (!saved) return
    this.policy = saved.policy
    this.dungeonTier = saved.dungeonTier
    this.nest.regenerate(saved.seed)
    for (let f = 1; f < saved.unlockedFloors; f++) {
      this.nest.unlockNextFloor(saved.policy)
    }
    const baseAfterFloors = this.nest.chambers.length
    const toDig = Math.max(0, saved.extraChambers - Math.max(0, baseAfterFloors - BASE_CHAMBERS))
    for (let i = 0; i < toDig; i++) {
      this.nest.expandOne(saved.policy)
    }
    this.raiders.totalGold = saved.gold
    this.raiders.totalEnergy = saved.totalEnergy
    this.spentEnergy = saved.spentEnergy
    this.raiders.totalDefeated = saved.totalDefeated

    const offline = computeOfflineGain(saved.savedAt, this.dungeonTier, this.nest.chambers.length)
    if (offline) {
      this.raiders.totalDefeated += offline.defeated
      this.raiders.totalEnergy += offline.energy
      this.raiders.totalGold += offline.gold
      const mins = Math.max(1, Math.round(offline.elapsedSec / 60))
      this.lastLog = `おかえりなさい！留守の ${mins} 分で ${offline.defeated} 人撃退（+${offline.energy}E / +${offline.gold}G）`
    } else {
      this.lastLog = `前回の迷宮（${this.nest.currentFloorSpec().label} / Tier.${this.dungeonTier}）を復元しました！`
    }
  }

  saveNow() {
    saveGameState({
      v: 2,
      seed: this.nest.seed,
      policy: this.policy,
      unlockedFloors: this.nest.unlockedFloors,
      gold: this.raiders.totalGold,
      totalEnergy: this.raiders.totalEnergy,
      spentEnergy: this.spentEnergy,
      totalDefeated: this.raiders.totalDefeated,
      dungeonTier: this.dungeonTier,
      extraChambers: Math.max(0, this.nest.chambers.length - BASE_CHAMBERS),
      savedAt: Date.now(),
    })
  }

  clearSave() {
    clearGameState()
  }

  drainPopups(): PopupHint[] {
    if (!this.pendingPopups.length) return []
    return this.pendingPopups.splice(0, this.pendingPopups.length)
  }

  setPolicy(policy: DungeonPolicy) {
    this.policy = policy
    const spec = POLICY_SPEC[policy]
    this.lastLog = `方針を「${spec.label}」に変更：${spec.desc}`
    this.saveNow()
  }

  regenerate(seed?: number) {
    const nextSeed = seed ?? ((this.nest.seed * 1103515245 + 12345) >>> 0) % 999999
    this.nest.regenerate(nextSeed)
    this.renderer2d.sync(this.nest)
    this.raiders.reset()
    this.spentEnergy = 0
    this.dungeonTier = 1
    this.pendingPopups.length = 0
    this.raiders.spawnRaider(this.nest)
    this.saveNow()
    this.lastLog = `新しい迷宮を生成（#${nextSeed}・B1F 4部屋からスタート）`
  }

  digOnce(): boolean {
    const ch = this.nest.expandOne(this.policy)
    if (!ch) {
      const next = this.nest.nextFloorSpec()
      this.lastLog = next
        ? `現在の解放階層はいっぱいです！${next.label}を解放（${next.unlockCost}G）するとさらに掘れます`
        : '全階層いっぱいです（ランダムで新しい迷宮を作れます）'
      return false
    }
    this.renderer2d.sync(this.nest)
    this.saveNow()
    this.lastLog = `B${ch.floor}F に「${CHAMBER_SPEC[ch.kind].name}」を拡張！（計 ${this.nest.chambers.length} 部屋）`
    return true
  }

  setQuality(high: boolean) {
    this.highQuality = high
  }

  /** 解放済み階層の中心あたりを映すおすすめ Y 座標 */
  recommendedCamY(): number {
    return -Math.max(3.8, this.nest.unlockedFloors * FLOOR_H * 0.52)
  }

  update(dt: number) {
    const stepDt = Math.min(dt, 0.25)
    this.simTime += stepDt

    this.raiders.update(
      stepDt,
      this.nest,
      this.policy,
      this.dungeonTier,
      this.highQuality,
      (ev) => {
        this.lastLog = ev.message
        for (const p of ev.popups) {
          this.pendingPopups.push(p)
          if (this.pendingPopups.length > 14) this.pendingPopups.shift()
        }
      },
      () => {
        this.renderer2d.pulseCore(0.8)
      },
      (rare) => {
        this.lastLog = `★レア侵入者「${rare.name}」が地表から降りてきました！`
        this.pendingPopups.push({
          x: rare.x,
          y: -1.1,
          text: '★黄金勇者 出現!',
          color: '#ffe268',
          big: true,
        })
      },
    )

    const need = this.expandCost()
    if (this.energy >= need) {
      const ch = this.nest.expandOne(this.policy)
      if (ch) {
        this.spentEnergy += need
        this.renderer2d.sync(this.nest)
        this.lastLog = `エネルギー達成！B${ch.floor}F に「${CHAMBER_SPEC[ch.kind].name}」が自動拡張！`
      }
    }

    this.saveTimer -= stepDt
    if (this.saveTimer <= 0) {
      this.saveTimer = 10.0
      this.saveNow()
    }
  }

  render(canvas: HTMLCanvasElement, dt: number) {
    this.renderer2d.render(
      canvas,
      this.nest,
      this.raiders,
      this.simTime,
      dt,
      this.camX,
      this.camY,
      this.camZoom,
      this.highQuality,
    )
  }

  snapshot(): WorldSnapshot {
    const cur = this.nest.currentFloorSpec()
    const next = this.nest.nextFloorSpec()
    return {
      time: Math.round(this.simTime * 10) / 10,
      seed: this.nest.seed,
      policy: this.policy,
      dungeonTier: this.dungeonTier,
      upgradeCost: this.upgradeCost(),
      unlockedFloors: this.nest.unlockedFloors,
      floorLabel: cur.label,
      nextFloorLabel: next ? next.label : null,
      nextFloorCost: next ? next.unlockCost : null,
      energy: this.energy,
      expandCost: this.expandCost(),
      gold: this.raiders.totalGold,
      defeated: this.raiders.totalDefeated,
      levelUps: this.raiders.totalLevelUps,
      activeRaiders: this.raiders.raiders.length,
      chambers: this.nest.chambers.length,
      tunnels: this.nest.tunnels.length,
      patternCounts: { ...this.raiders.patternCounts },
      lastLog: this.lastLog,
      highQuality: this.highQuality,
    }
  }
}
