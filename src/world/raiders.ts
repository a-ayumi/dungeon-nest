import * as THREE from 'three'
import { psx } from './psx'
import {
  AntNest,
  CHAMBER_LEVEL_MUL,
  CHAMBER_SPEC,
  NEST_D,
  POLICY_SPEC,
  grantChamberXp,
  sampleTunnelCurve,
  type Chamber,
  type DungeonPolicy,
  type HarvestPattern,
} from './antNest'
import type { LayerView } from './antNestMesh'
import {
  RAIDER_ROLE_SPEC,
  buildRaiderVisual,
  disposeRaiderVisual,
  type RaiderRole,
  type RaiderVisual,
} from './characters'

/**
 * 侵入者（4 種の小さめ 3D ピクセルキャラ）→ 部屋ごとの 10 パターン仕掛けで被弾・のけぞり →
 * 倒れて消滅しながら輝く「エネルギー玉（EnergyOrb）」＆浮遊ポップアップに変換されるシステム。
 */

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
  facing: 1 | -1
  waypoints: Waypoint[]
  stayTimer: number
  speed: number
  phase: number
  visual: RaiderVisual
  hitFlash: number
  /** > 0 の間は倒れ演出中（終了後に消滅） */
  dyingTimer: number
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

export interface PopupHint {
  x: number
  y: number
  z: number
  layer: 0 | 1
  text: string
  color: string
  big?: boolean
}

export interface HarvestEvent {
  pattern: HarvestPattern
  roomName: string
  raiderName: string
  defeated: boolean
  leveledUp: boolean
  roomLevel: number
  energy: number
  gold: number
  message: string
  popups: PopupHint[]
}

const FLASH_COLOR = new THREE.Color('#fff4e0')
const DIE_COLOR = new THREE.Color('#d8a6ff')
const TMP_COLOR = new THREE.Color()

export class RaiderSystem {
  readonly group = new THREE.Group()
  private readonly frontGroup = new THREE.Group()
  private readonly backGroup = new THREE.Group()

  readonly raiders: Raider[] = []
  private readonly orbs: EnergyOrb[] = []
  private readonly bursts: BurstFx[] = []
  private readonly sparks: SparkFx[] = []

  private nextId = 1
  private spawnTimer = 1.1
  private rng = 4242

  totalDefeated = 0
  totalEnergy = 0
  totalGold = 0
  totalLevelUps = 0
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

  private readonly orbGeo = new THREE.OctahedronGeometry(0.115, 0)
  private readonly burstGeo = new THREE.RingGeometry(0.14, 0.34, 8)
  private readonly sparkGeo = new THREE.BoxGeometry(0.065, 0.065, 0.065)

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
    for (const r of this.raiders) disposeRaiderVisual(r.visual)
    for (const o of this.orbs) {
      o.mesh.removeFromParent()
      ;(o.mesh.material as THREE.Material).dispose()
    }
    for (const b of this.bursts) {
      b.mesh.removeFromParent()
      ;(b.mesh.material as THREE.Material).dispose()
    }
    for (const s of this.sparks) {
      s.mesh.removeFromParent()
      ;(s.mesh.material as THREE.Material).dispose()
    }
    this.raiders.length = 0
    this.orbs.length = 0
    this.bursts.length = 0
    this.sparks.length = 0
    this.spawnTimer = 0.9
  }

  spawnRaider(nest: AntNest) {
    const ent = nest.front.chambers[0]
    if (!ent) return
    const roles: RaiderRole[] = ['knight', 'rogue', 'mage', 'explorer']
    const role = roles[Math.floor(this.rand() * roles.length)]
    const spec = RAIDER_ROLE_SPEC[role]
    const visual = buildRaiderVisual(role)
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
      y: 0.42,
      facing: 1,
      waypoints: [
        { x: ent.x, y: ent.floorY + 0.55 },
        { x: ent.x, y: ent.floorY + 0.04 },
      ],
      stayTimer: 0.35,
      speed: spec.speed,
      phase: this.nextId * 1.9,
      visual,
      hitFlash: 0,
      dyingTimer: 0,
    }
    visual.root.position.set(raider.x, raider.y, z)
    this.frontGroup.add(visual.root)
    this.raiders.push(raider)
  }

  private spawnBurst(x: number, y: number, layer: 0 | 1, color: string) {
    const z = layer === 0 ? NEST_D * 0.66 : -NEST_D * 0.34
    const mat = psx(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, side: THREE.DoubleSide }))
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
    // 1. 侵入者の自動スポーン（常時 3〜4 人が迷宮内を探索中）
    this.spawnTimer -= dt
    const aliveCount = this.raiders.filter((r) => r.dyingTimer <= 0).length
    if (this.spawnTimer <= 0 && aliveCount < 4) {
      this.spawnRaider(nest)
      this.spawnTimer = 2.6 + this.rand() * 1.8
    }

    // 2. 侵入者の移動・被弾のけぞり・倒れ消滅・部屋ギミック発動
    const core = nest.coreChamber()
    for (let i = this.raiders.length - 1; i >= 0; i--) {
      const r = this.raiders[i]
      const z = r.layer === 0 ? NEST_D * 0.62 : -NEST_D * 0.38

      // 倒れアニメーション中（ばったり倒れて紫に光りながら消滅）
      if (r.dyingTimer > 0) {
        r.dyingTimer -= dt
        const p = 1 - Math.max(0, r.dyingTimer / 0.48)
        r.visual.bodyGroup.rotation.z = -r.facing * Math.min(1.48, p * 2.2)
        const s = Math.max(0.05, 1 - p * 0.85)
        r.visual.bodyGroup.scale.set(r.facing * s, s, s)
        r.visual.root.position.set(r.x, r.y + Math.sin(p * Math.PI) * 0.16, z)
        r.visual.hpBar.visible = false
        for (const m of r.visual.flashMaterials) {
          m.color.copy(DIE_COLOR)
        }
        if (r.dyingTimer <= 0) {
          disposeRaiderVisual(r.visual)
          this.raiders.splice(i, 1)
        }
        continue
      }

      if (r.hitFlash > 0) {
        r.hitFlash = Math.max(0, r.hitFlash - dt * 3.4)
        for (let mi = 0; mi < r.visual.flashMaterials.length; mi++) {
          TMP_COLOR.setHex(r.visual.baseColors[mi]).lerp(FLASH_COLOR, r.hitFlash)
          r.visual.flashMaterials[mi].color.copy(TMP_COLOR)
        }
      }

      if (r.waypoints.length > 0) {
        const wp = r.waypoints[0]
        const dx = wp.x - r.x
        const dy = wp.y - r.y
        if (Math.abs(dx) > 0.03) r.facing = dx >= 0 ? 1 : -1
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
            r.dyingTimer = 0.48
            continue
          }
          this.pickNextRoom(r, nest)
        }
      } else {
        this.pickNextRoom(r, nest)
      }

      const walkBob = r.waypoints.length > 0 ? Math.abs(Math.sin(t * 11 + r.phase)) * 0.075 : 0
      const hitHop = r.hitFlash > 0 ? Math.sin(r.hitFlash * Math.PI) * 0.16 : 0
      r.visual.root.position.set(r.x, r.y + walkBob + hitHop, z)
      r.visual.bodyGroup.scale.set(r.facing, 1, 1)
      r.visual.bodyGroup.rotation.z = r.hitFlash > 0 ? -r.facing * r.hitFlash * 0.35 : 0

      const hpRatio = Math.max(0.01, r.hp / r.maxHp)
      r.visual.hpBar.scale.x = hpRatio
      r.visual.hpBar.position.x = -(1 - hpRatio) * 0.19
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
        ;(b.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.92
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

    const lvMul = CHAMBER_LEVEL_MUL[ch.level]
    let dmg = Math.round(spec.dmg * lvMul)
    if (r.role === 'knight' && spec.pattern === 'physical') dmg = Math.round(dmg * 0.8)
    if (r.role === 'knight' && spec.pattern === 'dissolve') dmg = Math.round(dmg * 1.25)
    if (r.role === 'mage' && (spec.pattern === 'drain' || spec.pattern === 'boss')) dmg = Math.round(dmg * 1.25)
    if ((r.role === 'rogue' || r.role === 'explorer') && spec.pattern === 'lure') dmg = Math.round(dmg * 1.2)

    const boosted = POLICY_SPEC[policy].boostPatterns.includes(spec.pattern)
    const mul = (boosted ? 1.2 : 1.0) * lvMul
    const gainGold = Math.round(spec.gold * mul)
    const gainEnergy = Math.round(spec.energy * mul)

    r.hp = Math.max(0, r.hp - dmg)
    r.hitFlash = 1
    this.patternCounts[spec.pattern]++
    this.totalGold += gainGold
    this.spawnBurst(r.x, r.y, r.layer, spec.fxColor)
    this.spawnSparks(r.x, r.y, r.layer, spec.fxColor, highQuality ? 5 : 2)

    const defeated = r.hp <= 0
    const leveledUp = grantChamberXp(ch, defeated ? 2 : 1, defeated)
    if (leveledUp) this.totalLevelUps++

    const z = r.layer === 0 ? NEST_D * 0.72 : -NEST_D * 0.28
    const popups: PopupHint[] = []
    if (leveledUp) {
      popups.push({
        x: ch.x,
        y: ch.floorY + ch.ry * 0.85,
        z,
        layer: r.layer,
        text: `${spec.name} Lv.${ch.level}!`,
        color: '#ffe27a',
        big: true,
      })
    }

    if (defeated) {
      const roleSpec = RAIDER_ROLE_SPEC[r.role]
      const bonus = Math.round((roleSpec.reward + gainEnergy) * (boosted ? 1.15 : 1.0))
      this.totalGold += roleSpec.goldDrop
      this.totalDefeated++
      this.spawnOrbs(r.x, r.y, r.layer, core, 5, bonus, '#d8a6ff')
      this.spawnSparks(r.x, r.y, r.layer, '#d8a6ff', highQuality ? 8 : 3)
      popups.push({
        x: r.x,
        y: r.y + 0.85,
        z,
        layer: r.layer,
        text: `撃破 +${bonus}E`,
        color: '#e6b8ff',
        big: true,
      })
      onEvent({
        pattern: spec.pattern,
        roomName: spec.name,
        raiderName: r.name,
        defeated: true,
        leveledUp,
        roomLevel: ch.level,
        energy: bonus,
        gold: gainGold + roleSpec.goldDrop,
        message: `${r.name}を「${spec.name} Lv.${ch.level}」で撃退！（+${bonus}E / +${gainGold + roleSpec.goldDrop}G）`,
        popups,
      })
      return false
    }

    const partial = Math.round(gainEnergy * 0.5)
    if (partial > 0) {
      this.spawnOrbs(r.x, r.y, r.layer, core, 2, partial, spec.fxColor)
    }
    popups.push({
      x: r.x,
      y: r.y + 0.78,
      z,
      layer: r.layer,
      text: dmg > 0 ? `-${dmg} / +${partial}E` : `+${partial}E +${gainGold}G`,
      color: spec.fxColor,
    })
    onEvent({
      pattern: spec.pattern,
      roomName: spec.name,
      raiderName: r.name,
      defeated: false,
      leveledUp,
      roomLevel: ch.level,
      energy: partial,
      gold: gainGold,
      message: `${r.name}に「${spec.name} Lv.${ch.level}」発動：${spec.actionText}`,
      popups,
    })
    return true
  }

  private pickNextRoom(r: Raider, nest: AntNest) {
    const layer = nest.layers[r.layer]
    const cur = layer.chamberById(r.chamberId)
    if (!cur) return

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
        r.visual.root.removeFromParent()
        ;(otherIdx === 0 ? this.frontGroup : this.backGroup).add(r.visual.root)
        r.x = best.x
        r.y = best.floorY + 0.04
        r.stayTimer = 0.8
        return
      }
    }

    const nbs = layer.neighborsOf(r.chamberId)
    if (!nbs.length) {
      r.stayTimer = 1.0
      return
    }
    const unvisited = nbs.filter((n) => !r.visited.has(`${r.layer}:${n.chamber.id}`))
    const pool = unvisited.length ? unvisited : nbs
    pool.sort((a, b) => a.chamber.floorY - b.chamber.floorY + (this.rand() - 0.5) * 3.0)
    const pick = pool[0]

    r.chamberId = pick.chamber.id
    r.visited.add(`${r.layer}:${pick.chamber.id}`)
    r.waypoints = sampleTunnelCurve(pick.tunnel, pick.reverse, 7)
    r.waypoints.push({ x: pick.chamber.x, y: pick.chamber.floorY + 0.04 })
    r.stayTimer = 0.85
  }

  dispose() {
    this.reset()
    this.orbGeo.dispose()
    this.burstGeo.dispose()
    this.sparkGeo.dispose()
  }
}
