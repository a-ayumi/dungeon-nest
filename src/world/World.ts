import * as THREE from 'three'
import { fxU } from './fx'
import { DioramaLook } from './diorama'
import { AntNest, CHAMBER_NAME, NEST_H } from './antNest'
import { AntNestMesh, type SliceMode } from './antNestMesh'

/**
 * 地下アリの巣特化版の World（2 層スライス：手前層 / 縦割り / 奥の層）。
 */

export interface WorldSnapshot {
  time: number
  seed: number
  frontChambers: number
  backChambers: number
  chambers: number
  tunnels: number
  sliceMode: SliceMode
  autoDig: boolean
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

  private readonly torchLights: THREE.PointLight[] = []
  private lightTimer = 0
  private digTimer = 6.5

  simTime = 0
  autoDig = true
  lastLog = '地下 2 層のアリの巣が広がっています（縦割りで奥の層を覗けます）'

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

    for (let i = 0; i < 6; i++) {
      const pl = new THREE.PointLight(0xffb24c, 0, 7.5, 1.5)
      this.scene.add(pl)
      this.torchLights.push(pl)
    }

    this.nestMesh.sync(this.nest)
    this.updateTorchLights(0)
  }

  setSliceMode(mode: SliceMode) {
    this.nestMesh.setSliceMode(mode)
    this.updateTorchLights(this.simTime)
    const labels: Record<SliceMode, string> = {
      front: '手前層を表示中（奥壁のアーチから奥の層へ続いています）',
      split: '縦割り表示：左＝奥の層 / 右＝手前層',
      back: '奥の層を表示中（手前層を割って奥の迷宮を覗いています）',
    }
    this.lastLog = labels[mode]
  }

  regenerate(seed?: number) {
    const nextSeed = seed ?? ((this.nest.seed * 1103515245 + 12345) >>> 0) % 999999
    this.nest.regenerate(nextSeed)
    this.nestMesh.sync(this.nest)
    this.updateTorchLights(this.simTime)
    this.digTimer = 6.5
    this.lastLog = `新しい 2 層アリの巣を生成（#${nextSeed}・表${this.nest.front.chambers.length} / 奥${this.nest.back.chambers.length}部屋）`
  }

  digOnce(): boolean {
    const targetLayer: 0 | 1 | undefined =
      this.nestMesh.sliceMode === 'front' ? 0 : this.nestMesh.sliceMode === 'back' ? 1 : undefined
    const ch = this.nest.expandOne(targetLayer)
    if (!ch) {
      this.lastLog = '両層ともいっぱいです（ランダムで新しい巣を作れます）'
      return false
    }
    this.nestMesh.sync(this.nest)
    this.updateTorchLights(this.simTime)
    const layerLabel = ch.layer === 0 ? '手前層' : '奥の層'
    this.lastLog = `${layerLabel}に「${CHAMBER_NAME[ch.kind]}」が広がりました！（計 ${this.nest.totalChambers()} 部屋）`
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

    if (this.autoDig) {
      this.digTimer -= stepDt
      if (this.digTimer <= 0) {
        this.digTimer = 7.0
        this.digOnce()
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
    const mode = this.nestMesh.sliceMode
    const spots = this.nestMesh.torchSpots.filter((s) => {
      if (mode === 'front') return s.layer === 0
      if (mode === 'back') return s.layer === 1
      return s.x < 0 ? s.layer === 1 : s.layer === 0
    })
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
      frontChambers: this.nest.front.chambers.length,
      backChambers: this.nest.back.chambers.length,
      chambers: this.nest.totalChambers(),
      tunnels: this.nest.totalTunnels(),
      sliceMode: this.nestMesh.sliceMode,
      autoDig: this.autoDig,
      lastLog: this.lastLog,
      highQuality: this.highQuality,
    }
  }

  dispose() {
    this.nestMesh.dispose()
    this.diorama.dispose()
  }
}
