import * as THREE from 'three'
import { fxU } from './fx'
import { DioramaLook } from './diorama'
import { AntNest, CHAMBER_SPEC, NEST_H, type HarvestPattern } from './antNest'
import { AntNestMesh, type LayerView } from './antNestMesh'
import { RaiderSystem } from './raiders'

/**
 * 地下ダンジョン統括クラス：
 * - 2 層アリの巣（手前層 / 奥の層・縦割りなし）
 * - 侵入者 → 多彩な部屋の仕掛けで撃退／搾取 → エネルギー玉がコアへ吸い込まれる → 貯まったエネルギーで自動拡張！
 */

/** 自動で 1 部屋掘り広がるのに必要なエネルギー */
export const ENERGY_TO_EXPAND = 75

export interface WorldSnapshot {
  time: number
  seed: number
  energy: number
  gold: number
  defeated: number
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
  private lightTimer = 0
  private spentEnergy = 0

  simTime = 0
  lastLog = '侵入者が迷宮へ入ってきました…罠や仕掛けでエネルギーを集めよう！'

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
    this.nest.regenerate(nextSeed)
    this.nestMesh.sync(this.nest)
    this.raiders.reset()
    this.raiders.spawnRaider(this.nest)
    this.updateTorchLights(this.simTime)
    this.lastLog = `新しい迷宮を生成（#${nextSeed}・表${this.nest.front.chambers.length} / 奥${this.nest.back.chambers.length}部屋）`
  }

  digOnce(forceLayer?: 0 | 1): boolean {
    const targetLayer: 0 | 1 | undefined =
      forceLayer ?? (this.nestMesh.layerView === 'front' ? 0 : 1)
    const ch = this.nest.expandOne(targetLayer)
    if (!ch) {
      this.lastLog = '両層ともいっぱいです（ランダムで新しい迷宮を作れます）'
      return false
    }
    this.nestMesh.sync(this.nest)
    this.updateTorchLights(this.simTime)
    const layerLabel = ch.layer === 0 ? '手前層' : '奥の層'
    this.lastLog = `エネルギーで${layerLabel}に「${CHAMBER_SPEC[ch.kind].name}」を拡張！（計 ${this.nest.totalChambers()} 部屋）`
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

    this.raiders.update(stepDt, this.simTime, this.nest, (ev) => {
      this.lastLog = ev.message
    })

    // 侵入者を倒して得たエネルギーが貯まると、自動で新しい部屋が掘り広がる！
    if (this.energy >= ENERGY_TO_EXPAND) {
      const ch = this.nest.expandOne()
      if (ch) {
        this.spentEnergy += ENERGY_TO_EXPAND
        this.nestMesh.sync(this.nest)
        const layerLabel = ch.layer === 0 ? '手前層' : '奥の層'
        this.lastLog = `集めたエネルギーで${layerLabel}に「${CHAMBER_SPEC[ch.kind].name}」が自動拡張！`
      }
    }

    this.nestMesh.sync(this.nest)
    this.nestMesh.update(this.simTime)

    this.lightTimer -= stepDt
    if (this.lightTimer <= 0) {
      this.lightTimer = 0.2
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
    for (let i = 0; i < this.torchLights.length; i++) {
      const pl = this.torchLights[i]
      const sp = i < maxLights ? spots[i] : undefined
      if (!sp) {
        pl.intensity = 0
        continue
      }
      pl.position.set(sp.x, sp.y, sp.z)
      pl.color.setHex(sp.color)
      pl.intensity = sp.intensity * (0.9 + 0.14 * Math.sin(t * 7.5 + i * 2.1))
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
      energy: this.energy,
      gold: this.raiders.totalGold,
      defeated: this.raiders.totalDefeated,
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
