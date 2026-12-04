import {
  AntNest,
  CHAMBER_SPEC,
  NEST_H,
  POLICY_SPEC,
  type DungeonPolicy,
  type HarvestPattern,
} from './antNest'
import { RaiderSystem, type PopupHint } from './raiders'
import { Renderer2D, type LayerView } from './renderer2d'
import {
  clearGameState,
  computeOfflineGain,
  loadGameState,
  saveGameState,
} from './save'

/**
 * 純 2D ピクセルアート地下ダンジョン統括クラス（Three.js 非依存）。
 * - 2 層アリの巣（手前層 / 奥の層）＋ 4 方針 ＋ 自動セーブ＆オフライン進行
 * - 4 種＋レア黄金勇者のドット絵侵入者 → 10 パターンの部屋仕掛け → 浮遊ポップアップ＆エネルギー玉 → コア鼓動＆自動拡張
 * - 貯まったゴールド（G）でダンジョン全体を強化（dungeonTier）可能！
 */

/** 自動で 1 部屋掘り広がるのに必要なエネルギー */
export const ENERGY_TO_EXPAND = 75
/** 初期部屋数（手前 11 + 奥 11） */
const BASE_CHAMBERS = 22

export interface WorldSnapshot {
  time: number
  seed: number
  policy: DungeonPolicy
  dungeonTier: number
  upgradeCost: number
  energy: number
  gold: number
  defeated: number
  levelUps: number
  activeRaiders: number
  frontChambers: number
  backChambers: number
  chambers: number
  tunnels: number
  layerView: LayerView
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
  lastLog = '侵入者が迷宮へ入ってきました…方針を選んでエネルギーを集めよう！'

  highQuality = true
  camX = 0
  camY = -NEST_H * 0.48
  camZoom = 1.0

  constructor() {
    this.restoreSaveIfAny()
    this.renderer2d.sync(this.nest)
    this.raiders.spawnRaider(this.nest)
  }

  get energy() {
    return Math.max(0, this.raiders.totalEnergy - this.spentEnergy)
  }

  upgradeCost(): number {
    return Math.round(160 * Math.pow(1.65, this.dungeonTier - 1))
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
    this.nest.regenerate(saved.seed, saved.policy)
    for (let i = 0; i < saved.extraChambers; i++) {
      this.nest.expandOne(undefined, saved.policy)
    }
    this.renderer2d.layerView = saved.layerView
    this.raiders.totalGold = saved.gold
    this.raiders.totalEnergy = saved.totalEnergy
    this.spentEnergy = saved.spentEnergy
    this.raiders.totalDefeated = saved.totalDefeated

    const offline = computeOfflineGain(saved.savedAt, this.dungeonTier, this.nest.totalChambers())
    if (offline) {
      this.raiders.totalDefeated += offline.defeated
      this.raiders.totalEnergy += offline.energy
      this.raiders.totalGold += offline.gold
      const mins = Math.max(1, Math.round(offline.elapsedSec / 60))
      this.lastLog = `おかえりなさい！留守の ${mins} 分で ${offline.defeated} 人撃退（+${offline.energy}E / +${offline.gold}G）`
    } else {
      this.lastLog = `前回の迷宮（#${saved.seed} / Tier.${this.dungeonTier}）を復元しました！`
    }
  }

  saveNow() {
    saveGameState({
      v: 1,
      seed: this.nest.seed,
      policy: this.policy,
      layerView: this.renderer2d.layerView,
      gold: this.raiders.totalGold,
      totalEnergy: this.raiders.totalEnergy,
      spentEnergy: this.spentEnergy,
      totalDefeated: this.raiders.totalDefeated,
      dungeonTier: this.dungeonTier,
      extraChambers: Math.max(0, this.nest.totalChambers() - BASE_CHAMBERS),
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

  setLayerView(view: LayerView) {
    this.renderer2d.layerView = view
    this.lastLog =
      view === 'front'
        ? '手前層を表示中（奥壁の石門から奥の層へ続いています）'
        : '奥の層を表示中（最深部のダンジョンコアがエネルギーを集めています）'
  }

  regenerate(seed?: number) {
    const nextSeed = seed ?? ((this.nest.seed * 1103515245 + 12345) >>> 0) % 999999
    this.nest.regenerate(nextSeed, this.policy)
    this.renderer2d.sync(this.nest)
    this.raiders.reset()
    this.pendingPopups.length = 0
    this.raiders.spawnRaider(this.nest)
    this.saveNow()
    this.lastLog = `新しい迷宮を生成（#${nextSeed}・方針：${POLICY_SPEC[this.policy].label}）`
  }

  digOnce(forceLayer?: 0 | 1): boolean {
    const targetLayer: 0 | 1 | undefined =
      forceLayer ?? (this.renderer2d.layerView === 'front' ? 0 : 1)
    const ch = this.nest.expandOne(targetLayer, this.policy)
    if (!ch) {
      this.lastLog = '両層ともいっぱいです（ランダムで新しい迷宮を作れます）'
      return false
    }
    this.renderer2d.sync(this.nest)
    this.saveNow()
    const layerLabel = ch.layer === 0 ? '手前層' : '奥の層'
    this.lastLog = `方針「${POLICY_SPEC[this.policy].label}」で${layerLabel}に「${CHAMBER_SPEC[ch.kind].name}」を拡張！（計 ${this.nest.totalChambers()} 部屋）`
    return true
  }

  setQuality(high: boolean) {
    this.highQuality = high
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
          layer: 0,
          text: '★黄金勇者 出現!',
          color: '#ffe268',
          big: true,
        })
      },
    )

    if (this.energy >= ENERGY_TO_EXPAND) {
      const ch = this.nest.expandOne(undefined, this.policy)
      if (ch) {
        this.spentEnergy += ENERGY_TO_EXPAND
        this.renderer2d.sync(this.nest)
        const layerLabel = ch.layer === 0 ? '手前層' : '奥の層'
        this.lastLog = `エネルギー達成！${layerLabel}に「${CHAMBER_SPEC[ch.kind].name}」が自動拡張！`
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
    return {
      time: Math.round(this.simTime * 10) / 10,
      seed: this.nest.seed,
      policy: this.policy,
      dungeonTier: this.dungeonTier,
      upgradeCost: this.upgradeCost(),
      energy: this.energy,
      gold: this.raiders.totalGold,
      defeated: this.raiders.totalDefeated,
      levelUps: this.raiders.totalLevelUps,
      activeRaiders: this.raiders.raiders.length,
      frontChambers: this.nest.front.chambers.length,
      backChambers: this.nest.back.chambers.length,
      chambers: this.nest.totalChambers(),
      tunnels: this.nest.totalTunnels(),
      layerView: this.renderer2d.layerView,
      patternCounts: { ...this.raiders.patternCounts },
      lastLog: this.lastLog,
      highQuality: this.highQuality,
    }
  }
}
