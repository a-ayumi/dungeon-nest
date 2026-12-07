import {
  AntNest,
  CHAMBER_LEVEL_MUL,
  CHAMBER_SPEC,
  CHAMBER_UPGRADE_COST,
  FLOOR_H,
  GUARD_MUL,
  GUARD_UPGRADE_COST,
  MAX_CHAMBER_LEVEL,
  POLICY_SPEC,
  REMODEL_OPTIONS,
  type Chamber,
  type ChamberKind,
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
 * 純 2D ピクセルアート地下ダンジョン統括クラス（単一断面・縦階層 B1F〜B5F＋部屋経営）。
 * - 最初は B1F の 4 部屋・弱めの敵からゆっくりスタート
 * - 好きな部屋をタップして直接強化（Lv.1〜5）・番人配置（Lv.0〜2）・別の部屋へ改装が可能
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
  selectedChamberId: number | null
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
  selectedChamberId: number | null = null
  lastLog = 'B1F（4部屋）からスタート！部屋をタップして強化・改装しよう'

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

  selectedChamber(): Chamber | null {
    if (this.selectedChamberId === null) return null
    return this.nest.chamberById(this.selectedChamberId) ?? null
  }

  selectChamber(id: number | null): Chamber | null {
    const ch = id !== null ? (this.nest.chamberById(id) ?? null) : null
    this.selectedChamberId = ch ? ch.id : null
    this.renderer2d.selectedChamberId = this.selectedChamberId
    return ch
  }

  hitTestChamber(sx: number, sy: number): Chamber | null {
    const { wx, wy } = this.renderer2d.screenToWorld(sx, sy)
    return this.nest.chamberAt(wx, wy)
  }

  /** 指定部屋の直接 LvUP（Lv.1〜5） */
  upgradeChamber(id: number): boolean {
    const ch = this.nest.chamberById(id)
    if (!ch || ch.kind === 'entrance') return false
    if (ch.level >= MAX_CHAMBER_LEVEL) {
      this.lastLog = `「${CHAMBER_SPEC[ch.kind].name}」はすでに最大 Lv.${MAX_CHAMBER_LEVEL} です`
      return false
    }
    const cost = CHAMBER_UPGRADE_COST[ch.level]
    if (this.raiders.totalGold < cost) {
      this.lastLog = `部屋強化にはあと ${cost - this.raiders.totalGold}G 必要です`
      return false
    }
    this.raiders.totalGold -= cost
    ch.level = (ch.level + 1) as 1 | 2 | 3 | 4 | 5
    this.raiders.spawnRoomFx(ch.x, ch.floorY + 0.6, '#ffe268')
    this.pendingPopups.push({
      x: ch.x,
      y: ch.floorY + ch.ry * 0.72,
      text: `★Lv.${ch.level} 強化!`,
      color: '#ffe878',
      big: true,
    })
    this.saveNow()
    const pct = Math.round(CHAMBER_LEVEL_MUL[ch.level] * GUARD_MUL[ch.guardLevel] * 100)
    this.lastLog = `B${ch.floor}F「${CHAMBER_SPEC[ch.kind].name}」を Lv.${ch.level} に強化！（倍率 ${pct}%）`
    return true
  }

  /** 指定部屋へ番人を配置 / 熟練化（guardLevel 0→1→2） */
  assignGuard(id: number): boolean {
    const ch = this.nest.chamberById(id)
    if (!ch || ch.kind === 'entrance' || ch.kind === 'core') return false
    if (ch.guardLevel >= 2) {
      this.lastLog = `「${CHAMBER_SPEC[ch.kind].name}」の番人はすでに熟練 Lv.2 です`
      return false
    }
    const cost = GUARD_UPGRADE_COST[ch.guardLevel]
    if (this.raiders.totalGold < cost) {
      this.lastLog = `番人配置にはあと ${cost - this.raiders.totalGold}G 必要です`
      return false
    }
    this.raiders.totalGold -= cost
    ch.guardLevel = (ch.guardLevel + 1) as 0 | 1 | 2
    this.raiders.spawnRoomFx(ch.x - ch.rx * 0.4, ch.floorY + 0.5, ch.guardLevel === 2 ? '#ffe066' : '#7effd4')
    this.pendingPopups.push({
      x: ch.x,
      y: ch.floorY + ch.ry * 0.72,
      text: ch.guardLevel === 2 ? '♛熟練番人!' : '番人配置!',
      color: ch.guardLevel === 2 ? '#ffe268' : '#7effd4',
      big: true,
    })
    this.saveNow()
    this.lastLog =
      ch.guardLevel === 2
        ? `B${ch.floor}F「${CHAMBER_SPEC[ch.kind].name}」の番人が熟練 Lv.2 に昇格！（効果 +55%）`
        : `B${ch.floor}F「${CHAMBER_SPEC[ch.kind].name}」に番人を配置！（効果 +25%）`
    return true
  }

  /** 指定部屋を別の種類に改装する */
  remodelChamber(id: number, kind: ChamberKind): boolean {
    const ch = this.nest.chamberById(id)
    if (!ch || ch.kind === 'entrance' || ch.kind === 'core' || ch.kind === kind) return false
    const opt = REMODEL_OPTIONS.find((o) => o.kind === kind)
    if (!opt) return false
    if (this.raiders.totalGold < opt.cost) {
      this.lastLog = `「${opt.label}」への改装にはあと ${opt.cost - this.raiders.totalGold}G 必要です`
      return false
    }
    this.raiders.totalGold -= opt.cost
    const updated = this.nest.remodelChamber(id, kind)
    if (!updated) return false
    this.renderer2d.sync(this.nest)
    this.raiders.spawnRoomFx(updated.x, updated.floorY + 0.6, CHAMBER_SPEC[kind].fxColor)
    this.pendingPopups.push({
      x: updated.x,
      y: updated.floorY + updated.ry * 0.72,
      text: `改装: ${CHAMBER_SPEC[kind].name}!`,
      color: CHAMBER_SPEC[kind].fxColor,
      big: true,
    })
    this.saveNow()
    this.lastLog = `B${updated.floor}F の部屋を「${CHAMBER_SPEC[kind].name}」に改装しました！`
    return true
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
    for (const mod of saved.chamberMods) {
      const ch = this.nest.chamberById(mod.id)
      if (!ch) continue
      if (ch.kind !== 'entrance' && ch.kind !== 'core' && mod.kind !== 'entrance' && mod.kind !== 'core') {
        ch.kind = mod.kind
      }
      ch.level = mod.level
      ch.guardLevel = mod.guardLevel
    }
    this.nest.version++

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
      v: 3,
      seed: this.nest.seed,
      policy: this.policy,
      unlockedFloors: this.nest.unlockedFloors,
      gold: this.raiders.totalGold,
      totalEnergy: this.raiders.totalEnergy,
      spentEnergy: this.spentEnergy,
      totalDefeated: this.raiders.totalDefeated,
      dungeonTier: this.dungeonTier,
      extraChambers: Math.max(0, this.nest.chambers.length - BASE_CHAMBERS),
      chamberMods: this.nest.chambers.map((c) => ({
        id: c.id,
        kind: c.kind,
        level: c.level,
        guardLevel: c.guardLevel,
      })),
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
    this.selectChamber(null)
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
      selectedChamberId: this.selectedChamberId,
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
