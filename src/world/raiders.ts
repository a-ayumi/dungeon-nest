import * as THREE from 'three'
import { psx } from './psx'
import {
  AntNest,
  CHAMBER_SPEC,
  NEST_D,
  POLICY_SPEC,
  sampleTunnelCurve,
  type Chamber,
  type DungeonPolicy,
  type HarvestPattern,
} from './antNest'
import type { LayerView } from './antNestMesh'

/**
 * 侵入者（探検者）→ 部屋ごとの多彩な仕掛け（罠・溶岩・毒・スライム沼・魔方陣・宝箱・結晶吸収・温泉・商業・守護者）で
 * 撃退／搾取 → 火花/霧エフェクト＆輝く「エネルギー玉（EnergyOrb）」がダンジョンコアへ吸い込まれるシステム。
 */

export type RaiderRole = 'warrior' | 'rogue' | 'mage'

interface Waypoint {
  x: number
  y: number
}

export interface Raider {
  id: number
  name: string
  role: RaiderRole
  layer: 0 | 1
  chamberId: number
  visited: Set<string>
  hp: number
  maxHp: number
  x: number
  y: number
  waypoints: Waypoint[]
  stayTimer: number
  speed: number
  phase: number
  root: THREE.Group
  hpBar: THREE.Mesh
  hitFlash: number
}

interface EnergyOrb {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  tx: number
  ty: number
  tz: number
  age: number
  energy: number
  mesh: THREE.Mesh
  layer: 0 | 1
}

interface BurstFx {
  x: number
  y: number
  z: number
  age: number
  maxAge: number
  mesh: THREE.Mesh
  layer: 0 | 1
}

interface SparkFx {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  age: number
  maxAge: number
  mesh: THREE.Mesh
}

export interface HarvestEvent {
  pattern: HarvestPattern
  roomName: string
  raiderName: string
  defeated: boolean
  energy: number
  gold: number
  message: string
}

const ROLE_SPEC: Record<RaiderRole, { label: string; cloak: string; hp: number; speed: number; reward: number }> = {
  warrior: { label: '戦士', cloak: '#c44a42', hp: 85, speed: 1.55, reward: 32 },
  rogue: { label: '盗賊', cloak: '#4d9868', hp: 62, speed: 1.95, reward: 26 },
  mage: { label: '魔導士', cloak: '#5278c4', hp: 68, speed: 1.65, reward: 38 },
}

export class RaiderSystem {
  readonly group = new THREE.Group()
  private readonly frontGroup = new THREE.Group()
  private readonly backGroup = new THREE.Group()

  readonly raiders: Raider[] = []
  private readonly orbs: EnergyOrb[] = []
  private readonly bursts: BurstFx[] = []
  private readonly sparks: SparkFx[] = []

  private nextId = 1
  private spawnTimer = 1.4
  private rng = 4242

  totalDefeated = 0
  totalEnergy = 0
  totalGold = 0
  readonly patternCounts: Record<HarvestPattern, number> = {
    physical: 0,
    burn: 0,
    poison: 0,
    dissolve: 0,
    magic: 0,
    lure: 0,
    drain: 0,
    soothe: 0,
    trade: 0,
    boss: 0,
    none: 0,
  }

  private readonly orbGeo = new THREE.OctahedronGeometry(0.11, 0)
  private readonly burstGeo = new THREE.RingGeometry(0.14, 0.34, 8)
  private readonly sparkGeo = new THREE.BoxGeometry(0.065, 0.065, 0.065)
  private readonly hpBgMat = psx(new THREE.MeshBasicMaterial({ color: '#1b1416' }))
  private readonly hpFgMat = psx(new THREE.MeshBasicMaterial({ color: '#ff645c' }))
  private readonly lanternMat = psx(new THREE.MeshBasicMaterial({ color: '#ffde7a' }))
  private readonly darkMat = psx(new THREE.MeshLambertMaterial({ color: '#2b242a', flatShading: true }))

  constructor() {
    this.group.add(this.backGroup)
    this.group.add(this.frontGroup)
  }

  private rand() {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0
    return this.rng / 4294967296
  }

  setLayerView(view: LayerView) {
    this.frontGroup.visible = view === 'front'
    this.backGroup.visible = true
  }

  reset() {
    for (const r of this.raiders) r.root.removeFromParent()
    for (const o of this.orbs) o.mesh.removeFromParent()
    for (const b of this.bursts) b.mesh.removeFromParent()
    for (const s of this.sparks) s.mesh.removeFromParent()
    this.raiders.length = 0
    this.orbs.length = 0
    this.bursts.length = 0
    this.sparks.length = 0
    this.spawnTimer = 1.0
  }

  /** 極小のフード＆マント＋手元ランタンのシルエット探検者（地下の主役を邪魔しないサイズ） */
  private buildRaiderMesh(role: RaiderRole): { root: THREE.Group; hpBar: THREE.Mesh } {
    const spec = ROLE_SPEC[role]
    const root = new THREE.Group()
    const cloakMat = psx(new THREE.MeshLambertMaterial({ color: spec.cloak, flatShading: true }))

    // マントの体（小さな円錐）
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.38, 6), cloakMat)
    body.position.set(0, 0.2, 0)
    root.add(body)

    // フードの頭
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 1), this.darkMat)
    head.position.set(0, 0.44, 0)
    root.add(head)
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.16, 6), cloakMat)
    hood.position.set(0, 0.5, -0.02)
    root.add(hood)

    // 手元の小さなランタン灯り（暗い巣穴の中で動きがよく見える！）
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.07), this.lanternMat)
    lamp.position.set(0.15, 0.28, 0.1)
    lamp.userData.noShadow = true
    root.add(lamp)

    // 頭上の極小 HP バー
    const hpBg = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.06), this.hpBgMat)
    hpBg.position.set(0, 0.72, 0.06)
    hpBg.userData.noShadow = true
    root.add(hpBg)
    const hpBar = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.04), this.hpFgMat)
    hpBar.position.set(0, 0.72, 0.07)
    hpBar.userData.noShadow = true
    root.add(hpBar)

    return { root, hpBar }
  }

  spawnRaider(nest: AntNest) {
    const ent = nest.front.chambers[0]
    if (!ent) return
    const roles: RaiderRole[] = ['warrior', 'rogue', 'mage']
    const role = roles[Math.floor(this.rand() * roles.length)]
    const spec = ROLE_SPEC[role]
    const { root, hpBar } = this.buildRaiderMesh(role)
    const z = NEST_D * 0.62
    const raider: Raider = {
      id: this.nextId++,
      name: `${spec.label}#${this.nextId - 1}`,
      role,
      layer: 0,
      chamberId: ent.id,
      visited: new Set([`0:${ent.id}`]),
      hp: spec.hp,
      maxHp: spec.hp,
      x: ent.x,
      y: 0.2,
      waypoints: [{ x: ent.x, y: ent.floorY + 0.04 }],
      stayTimer: 0.4,
      speed: spec.speed,
      phase: this.nextId * 1.9,
      root,
      hpBar,
      hitFlash: 0,
    }
    root.position.set(raider.x, raider.y, z)
    this.frontGroup.add(root)
    this.raiders.push(raider)
  }

  private spawnBurst(x: number, y: number, layer: 0 | 1, color: string) {
    const z = layer === 0 ? NEST_D * 0.66 : -NEST_D * 0.34
    const mat = psx(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide }))
    const mesh = new THREE.Mesh(this.burstGeo, mat)
    mesh.position.set(x, y + 0.3, z)
    mesh.userData.noShadow = true
    ;(layer === 0 ? this.frontGroup : this.backGroup).add(mesh)
    this.bursts.push({ x, y: y + 0.3, z, age: 0, maxAge: 0.55, mesh, layer })
  }

  private spawnSparks(x: number, y: number, layer: 0 | 1, color: string, count: number) {
    const z = layer === 0 ? NEST_D * 0.68 : -NEST_D * 0.32
    const target = layer === 0 ? this.frontGroup : this.backGroup
    for (let i = 0; i < count; i++) {
      const mat = psx(new THREE.MeshBasicMaterial({ color }))
      const mesh = new THREE.Mesh(this.sparkGeo, mat)
      mesh.position.set(x, y + 0.34, z)
      mesh.userData.noShadow = true
      target.add(mesh)
      const ang = (i / count) * Math.PI * 2 + this.rand() * 0.7
      const spd = 1.2 + this.rand() * 1.4
      this.sparks.push({
        x,
        y: y + 0.34,
        z,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd + 0.9,
        age: 0,
        maxAge: 0.42 + this.rand() * 0.2,
        mesh,
      })
    }
  }

  private spawnOrbs(x: number, y: number, layer: 0 | 1, core: Chamber, count: number, totalEnergy: number, color: string) {
    const z = layer === 0 ? NEST_D * 0.68 : -NEST_D * 0.32
    const tz = -NEST_D * 0.5
    const perOrb = Math.max(1, Math.round(totalEnergy / count))
    for (let i = 0; i < count; i++) {
      const mat = psx(new THREE.MeshBasicMaterial({ color }))
      const mesh = new THREE.Mesh(this.orbGeo, mat)
      mesh.position.set(x, y + 0.35, z)
      mesh.userData.noShadow = true
      ;(layer === 0 ? this.frontGroup : this.backGroup).add(mesh)
      const ang = (i / count) * Math.PI * 2 + this.rand() * 0.6
      this.orbs.push({
        x,
        y: y + 0.35,
        z,
        vx: Math.cos(ang) * (1.2 + this.rand() * 0.9),
        vy: Math.sin(ang) * (1.1 + this.rand() * 0.8) + 0.8,
        tx: core.x,
        ty: core.floorY + 1.0,
        tz,
        age: 0,
        energy: perOrb,
        mesh,
        layer,
      })
    }
  }

  update(
    dt: number,
    t: number,
    nest: AntNest,
    policy: DungeonPolicy,
    highQuality: boolean,
    onEvent: (ev: HarvestEvent) => void,
    onOrbAbsorbed?: () => void,
  ) {
    // 1. 侵入者の自動スポーン（常時 2〜3 人が迷宮内を探索中）
    this.spawnTimer -= dt
    if (this.spawnTimer <= 0 && this.raiders.length < 3) {
      this.spawnRaider(nest)
      this.spawnTimer = 3.2 + this.rand() * 2.2
    }

    // 2. 侵入者の移動・部屋ギミック発動・撃退判定
    const core = nest.coreChamber()
    for (let i = this.raiders.length - 1; i >= 0; i--) {
      const r = this.raiders[i]
      if (r.hitFlash > 0) r.hitFlash = Math.max(0, r.hitFlash - dt * 4)

      if (r.waypoints.length > 0) {
        const wp = r.waypoints[0]
        const dx = wp.x - r.x
        const dy = wp.y - r.y
        const dist = Math.hypot(dx, dy)
        const step = r.speed * dt
        if (dist <= step + 0.02) {
          r.x = wp.x
          r.y = wp.y
          r.waypoints.shift()
        } else {
          r.x += (dx / dist) * step
          r.y += (dy / dist) * step
        }
      } else if (r.stayTimer > 0) {
        r.stayTimer -= dt
        if (r.stayTimer <= 0) {
          const alive = this.triggerRoomGimmick(r, nest, core, policy, highQuality, onEvent)
          if (!alive) {
            r.root.removeFromParent()
            this.raiders.splice(i, 1)
            continue
          }
          this.pickNextRoom(r, nest)
        }
      } else {
        this.pickNextRoom(r, nest)
      }

      const z = r.layer === 0 ? NEST_D * 0.62 : -NEST_D * 0.38
      const bob = r.waypoints.length > 0 ? Math.abs(Math.sin(t * 10 + r.phase)) * 0.07 : 0
      r.root.position.set(r.x, r.y + bob, z)
      const hpRatio = Math.max(0.01, r.hp / r.maxHp)
      r.hpBar.scale.x = hpRatio
      r.hpBar.position.x = -(1 - hpRatio) * 0.19
    }

    // 3. エネルギー玉がダンジョンコアへ吸い込まれるアニメーション
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i]
      o.age += dt
      const pull = Math.min(18, 4.5 + o.age * 16)
      const dx = o.tx - o.x
      const dy = o.ty - o.y
      const dist = Math.hypot(dx, dy) || 0.01
      o.vx += (dx / dist) * pull * dt
      o.vy += (dy / dist) * pull * dt
      o.vx *= Math.max(0, 1 - dt * 2.4)
      o.vy *= Math.max(0, 1 - dt * 2.4)
      o.x += o.vx * dt
      o.y += o.vy * dt
      o.mesh.position.set(o.x, o.y, o.z)
      o.mesh.rotation.y = t * 5 + i
      if (dist < 0.45 || o.age > 3.2) {
        this.totalEnergy += o.energy
        onOrbAbsorbed?.()
        o.mesh.removeFromParent()
        ;(o.mesh.material as THREE.Material).dispose()
        this.orbs.splice(i, 1)
      }
    }

    // 4. ギミック発動リングエフェクト
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i]
      b.age += dt
      const p = b.age / b.maxAge
      if (p >= 1) {
        b.mesh.removeFromParent()
        ;(b.mesh.material as THREE.Material).dispose()
        this.bursts.splice(i, 1)
      } else {
        b.mesh.scale.setScalar(0.6 + p * 2.1)
        ;(b.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.9
      }
    }

    // 5. 火花・飛沫パーティクル
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]
      s.age += dt
      const p = s.age / s.maxAge
      if (p >= 1) {
        s.mesh.removeFromParent()
        ;(s.mesh.material as THREE.Material).dispose()
        this.sparks.splice(i, 1)
      } else {
        s.vy -= 4.2 * dt
        s.x += s.vx * dt
        s.y += s.vy * dt
        s.mesh.position.set(s.x, s.y, s.z)
        s.mesh.scale.setScalar(1 - p * 0.85)
      }
    }
  }

  private triggerRoomGimmick(
    r: Raider,
    nest: AntNest,
    core: Chamber,
    policy: DungeonPolicy,
    highQuality: boolean,
    onEvent: (ev: HarvestEvent) => void,
  ): boolean {
    const layer = nest.layers[r.layer]
    const ch = layer.chamberById(r.chamberId)
    if (!ch) return true
    const spec = CHAMBER_SPEC[ch.kind]
    if (spec.pattern === 'none') return true

    // 部屋固有ダメージ（侵入者のタイプによる相性バリエーション）
    let dmg = spec.dmg
    if (r.role === 'warrior' && spec.pattern === 'physical') dmg = Math.round(dmg * 0.82)
    if (r.role === 'warrior' && spec.pattern === 'dissolve') dmg = Math.round(dmg * 1.2)
    if (r.role === 'mage' && (spec.pattern === 'drain' || spec.pattern === 'boss')) dmg = Math.round(dmg * 1.25)
    if (r.role === 'rogue' && spec.pattern === 'lure') dmg = Math.round(dmg * 1.2)

    // 現在の方針に合致する部屋ならエネルギー・ゴールド +20% ボーナス！
    const boosted = POLICY_SPEC[policy].boostPatterns.includes(spec.pattern)
    const mul = boosted ? 1.2 : 1.0
    const gainGold = Math.round(spec.gold * mul)
    const gainEnergy = Math.round(spec.energy * mul)

    r.hp = Math.max(0, r.hp - dmg)
    r.hitFlash = 1
    this.patternCounts[spec.pattern]++
    this.totalGold += gainGold
    this.spawnBurst(r.x, r.y, r.layer, spec.fxColor)
    this.spawnSparks(r.x, r.y, r.layer, spec.fxColor, highQuality ? 5 : 2)

    const defeated = r.hp <= 0
    if (defeated) {
      const bonus = Math.round((ROLE_SPEC[r.role].reward + gainEnergy) * (boosted ? 1.15 : 1.0))
      this.totalDefeated++
      this.spawnOrbs(r.x, r.y, r.layer, core, 4, bonus, '#d8a6ff')
      this.spawnSparks(r.x, r.y, r.layer, '#d8a6ff', highQuality ? 7 : 3)
      onEvent({
        pattern: spec.pattern,
        roomName: spec.name,
        raiderName: r.name,
        defeated: true,
        energy: bonus,
        gold: gainGold,
        message: `${r.name}を「${spec.name}」で撃退！（${spec.actionText} / +${bonus}E）`,
      })
      return false
    }

    // まだ生きているときも部屋から少しずつエネルギー玉を吸い上げる！
    if (gainEnergy > 0) {
      const partial = Math.round(gainEnergy * 0.5)
      this.spawnOrbs(r.x, r.y, r.layer, core, 2, partial, spec.fxColor)
      onEvent({
        pattern: spec.pattern,
        roomName: spec.name,
        raiderName: r.name,
        defeated: false,
        energy: partial,
        gold: gainGold,
        message: `${r.name}に「${spec.name}」発動：${spec.actionText}`,
      })
    }
    return true
  }

  private pickNextRoom(r: Raider, nest: AntNest) {
    const layer = nest.layers[r.layer]
    const cur = layer.chamberById(r.chamberId)
    if (!cur) return

    // 連絡アーチ口（Portal）がある部屋なら 45% で手前層⇄奥の層へ移動！
    if (cur.hasPortal && this.rand() < 0.45) {
      const otherIdx: 0 | 1 = r.layer === 0 ? 1 : 0
      const otherLayer = nest.layers[otherIdx]
      let best: Chamber | null = null
      let bestD = Infinity
      for (const c of otherLayer.chambers) {
        if (!c.hasPortal) continue
        const d = Math.hypot(c.x - cur.x, c.floorY - cur.floorY)
        if (d < bestD) {
          bestD = d
          best = c
        }
      }
      if (best && !r.visited.has(`${otherIdx}:${best.id}`)) {
        r.layer = otherIdx
        r.chamberId = best.id
        r.visited.add(`${otherIdx}:${best.id}`)
        r.root.removeFromParent()
        ;(otherIdx === 0 ? this.frontGroup : this.backGroup).add(r.root)
        r.x = best.x
        r.y = best.floorY + 0.04
        r.stayTimer = 0.85
        return
      }
    }

    const nbs = layer.neighborsOf(r.chamberId)
    if (!nbs.length) {
      r.stayTimer = 1.0
      return
    }
    // 未訪問かつより深い部屋を優先して奥へ進む
    const unvisited = nbs.filter((n) => !r.visited.has(`${r.layer}:${n.chamber.id}`))
    const pool = unvisited.length ? unvisited : nbs
    pool.sort((a, b) => a.chamber.floorY - b.chamber.floorY + (this.rand() - 0.5) * 3.0)
    const pick = pool[0]

    r.chamberId = pick.chamber.id
    r.visited.add(`${r.layer}:${pick.chamber.id}`)
    r.waypoints = sampleTunnelCurve(pick.tunnel, pick.reverse, 7)
    r.waypoints.push({ x: pick.chamber.x, y: pick.chamber.floorY + 0.04 })
    r.stayTimer = 0.9
  }

  dispose() {
    this.reset()
    this.orbGeo.dispose()
    this.burstGeo.dispose()
    this.sparkGeo.dispose()
  }
}
