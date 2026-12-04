import * as THREE from 'three'
import { fxU } from './fx'
import { DioramaLook } from './diorama'
import {
  AntNest,
  CHAMBER_SPEC,
  NEST_H,
  POLICY_SPEC,
  type DungeonPolicy,
  type HarvestPattern,
} from './antNest'
import { AntNestMesh, type LayerView } from './antNestMesh'
import { RaiderSystem, type PopupHint } from './raiders'

/**
 * 地下ダンジョン統括クラス：
 * - 2 層アリの巣（手前層 / 奥の層・縦割りなし）
 * - 方針切替（バランス / 罠・溶岩 / 毒・魔力 / おもてなし）で拡張される部屋と回収ボーナスを誘導
 * - 侵入者（4 種の小さめ 3D ピクセルキャラ）→ 10 パターンの仕掛けで被弾・倒れ → 浮遊ポップアップ＆エネルギー玉がコアへ吸い込まれ自動拡張！
 */

/** 自動で 1 部屋掘り広がるのに必要なエネルギー */
export const ENERGY_TO_EXPAND = 75

export interface WorldSnapshot {
  time: number
  seed: number
  policy: DungeonPolicy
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
  readonly scene = new THREE.Scene()
  readonly sun: THREE.DirectionalLight
  readonly hemi: THREE.HemisphereLight
  readonly fillLight: THREE.DirectionalLight
  readonly diorama = new DioramaLook()
  readonly nest = new AntNest(2026)
  readonly nestMesh = new AntNestMesh()
  readonly raiders = new RaiderSystem()

  private readonly torchLights: THREE.PointLight[] = []
  private readonly pendingPopups: PopupHint[] = []
  private lightTimer = 0
  private spentEnergy = 0

  policy: DungeonPolicy = 'balanced'
  simTime = 0
  lastLog = '侵入者が迷宮へ入ってきました…方針を選んでエネルギーを集めよう！'

  highQuality = true
  camZoom = 1.0
  readonly camTarget = new THREE.Vector3(0, -NEST_H * 0.49, 0)

  constructor() {
    this.diorama.half = 9.8

    this.sun = new THREE.DirectionalLight('#fff2d6', 1.1)
    this.sun.position.set(-12, 22, 18)
    this.scene.add(this.sun)
    this.scene.add(this.sun.target)

    this.hemi = new THREE.HemisphereLight('#d6e6ff', '#7d5f46', 0.95)
    this.scene.add(this.hemi)

    this.fillLight = new THREE.DirectionalLight('#ffe6c8', 0.64)
    this.fillLight.castShadow = false
    this.scene.add(this.fillLight)
    this.scene.add(this.fillLight.target)

    this.scene.add(this.nestMesh.group)
    this.scene.add(this.raiders.group)

    for (let i = 0; i < 6; i++) {
      const pl = new THREE.PointLight(0xffb24c, 0, 7.5, 1.5)
      this.scene.add(pl)
      this.torchLights.push(pl)
    }

    this.nestMesh.sync(this.nest)
    this.raiders.setLayerView('front')
    this.raiders.spawnRaider(this.nest)
    this.updateTorchLights(0)
  }

  get energy() {
    return Math.max(0, this.raiders.totalEnergy - this.spentEnergy)
  }

  drainPopups(): PopupHint[] {
    if (!this.pendingPopups.length) return []
    return this.pendingPopups.splice(0, this.pendingPopups.length)
  }

  setPolicy(policy: DungeonPolicy) {
    this.policy = policy
    const spec = POLICY_SPEC[policy]
    this.lastLog = `方針を「${spec.label}」に変更：${spec.desc}`
  }

  setLayerView(view: LayerView) {
    this.nestMesh.setLayerView(view)
    this.raiders.setLayerView(view)
    this.updateTorchLights(this.simTime)
    this.lastLog =
      view === 'front'
        ? '手前層を表示中（奥壁のアーチから奥の層へ続いています）'
        : '奥の層を表示中（最深部のダンジョンコアがエネルギーを集めています）'
  }

  regenerate(seed?: number) {
    const nextSeed = seed ?? ((this.nest.seed * 1103515245 + 12345) >>> 0) % 999999
    this.nest.regenerate(nextSeed, this.policy)
    this.nestMesh.sync(this.nest)
    this.raiders.reset()
    this.pendingPopups.length = 0
    this.raiders.spawnRaider(this.nest)
    this.updateTorchLights(this.simTime)
    this.lastLog = `新しい迷宮を生成（#${nextSeed}・方針：${POLICY_SPEC[this.policy].label}）`
  }

  digOnce(forceLayer?: 0 | 1): boolean {
    const targetLayer: 0 | 1 | undefined =
      forceLayer ?? (this.nestMesh.layerView === 'front' ? 0 : 1)
    const ch = this.nest.expandOne(targetLayer, this.policy)
    if (!ch) {
      this.lastLog = '両層ともいっぱいです（ランダムで新しい迷宮を作れます）'
      return false
    }
    this.nestMesh.sync(this.nest)
    this.updateTorchLights(this.simTime)
    const layerLabel = ch.layer === 0 ? '手前層' : '奥の層'
    this.lastLog = `方針「${POLICY_SPEC[this.policy].label}」で${layerLabel}に「${CHAMBER_SPEC[ch.kind].name}」を拡張！（計 ${this.nest.totalChambers()} 部屋）`
    return true
  }

  setQuality(high: boolean) {
    this.highQuality = high
    fxU.uHigh.value = high ? 1 : 0
  }

  update(dt: number) {
    const stepDt = Math.min(dt, 0.25)
    this.simTime += stepDt
    fxU.uTime.value = this.simTime

    this.raiders.update(
      stepDt,
      this.simTime,
      this.nest,
      this.policy,
      this.highQuality,
      (ev) => {
        this.lastLog = ev.message
        for (const p of ev.popups) {
          this.pendingPopups.push(p)
          if (this.pendingPopups.length > 14) this.pendingPopups.shift()
        }
      },
      () => {
        this.nestMesh.pulseCore(0.75)
      },
    )

    // 侵入者を倒して得たエネルギーが貯まると、現在の方針に沿って自動で新しい部屋が掘り広がる！
    if (this.energy >= ENERGY_TO_EXPAND) {
      const ch = this.nest.expandOne(undefined, this.policy)
      if (ch) {
        this.spentEnergy += ENERGY_TO_EXPAND
        this.nestMesh.sync(this.nest)
        const layerLabel = ch.layer === 0 ? '手前層' : '奥の層'
        this.lastLog = `エネルギー達成！${layerLabel}に「${CHAMBER_SPEC[ch.kind].name}」が自動拡張！`
      }
    }

    this.nestMesh.sync(this.nest)
    this.nestMesh.update(this.simTime, stepDt)

    this.lightTimer -= stepDt
    if (this.lightTimer <= 0) {
      this.lightTimer = 0.16
      this.updateTorchLights(this.simTime)
    }
  }

  private updateTorchLights(t: number) {
    const maxLights = this.highQuality ? 6 : 2
    const wantLayer: 0 | 1 = this.nestMesh.layerView === 'front' ? 0 : 1
    const spots = this.nestMesh.torchSpots.filter((s) => s.layer === wantLayer)
    spots.sort((a, b) => {
      const da = (a.x - this.camTarget.x) ** 2 + (a.y - this.camTarget.y) ** 2
      const db = (b.x - this.camTarget.x) ** 2 + (b.y - this.camTarget.y) ** 2
      return da - db
    })
    const coreBoost = 1 + this.nestMesh.corePulse * 0.65
    for (let i = 0; i < this.torchLights.length; i++) {
      const pl = this.torchLights[i]
      const sp = i < maxLights ? spots[i] : undefined
      if (!sp) {
        pl.intensity = 0
        continue
      }
      pl.position.set(sp.x, sp.y, sp.z)
      pl.color.setHex(sp.color)
      const pulseMul = sp.color === 0xc48cff && sp.intensity > 3.0 ? coreBoost : 1.0
      pl.intensity = sp.intensity * pulseMul * (0.9 + 0.14 * Math.sin(t * 7.5 + i * 2.1))
    }
  }

  render(renderer: THREE.WebGLRenderer, dt: number) {
    this.diorama.aim(this.camTarget, this.camZoom)
    this.nestMesh.sync(this.nest)
    this.fillLight.target.position.set(0, -NEST_H * 0.5, 0)
    this.fillLight.position.set(this.diorama.dir.x * 14 + 3, -NEST_H * 0.35, 22)
    this.fillLight.target.updateMatrixWorld()
    this.diorama.render(renderer, this.scene, this.sun, this.hemi, {
      dt,
      time: this.simTime,
      focus: this.camTarget,
      span: 18,
      shadows: false,
      shadowRes: 512,
      sky: ['#6fa6d4', '#cfe0c4'],
      night: 0,
      haze: '#c8d6be',
    })
  }

  snapshot(): WorldSnapshot {
    return {
      time: Math.round(this.simTime * 10) / 10,
      seed: this.nest.seed,
      policy: this.policy,
      energy: this.energy,
      gold: this.raiders.totalGold,
      defeated: this.raiders.totalDefeated,
      levelUps: this.raiders.totalLevelUps,
      activeRaiders: this.raiders.raiders.length,
      frontChambers: this.nest.front.chambers.length,
      backChambers: this.nest.back.chambers.length,
      chambers: this.nest.totalChambers(),
      tunnels: this.nest.totalTunnels(),
      layerView: this.nestMesh.layerView,
      patternCounts: { ...this.raiders.patternCounts },
      lastLog: this.lastLog,
      highQuality: this.highQuality,
    }
  }

  dispose() {
    this.raiders.dispose()
    this.nestMesh.dispose()
    this.diorama.dispose()
  }
}
