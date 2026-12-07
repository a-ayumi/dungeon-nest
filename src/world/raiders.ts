import {
  AntNest,
  CHAMBER_LEVEL_MUL,
  CHAMBER_SPEC,
  GUARD_MUL,
  POLICY_SPEC,
  grantChamberXp,
  sampleTunnelCurve,
  type Chamber,
  type DungeonPolicy,
  type HarvestPattern,
} from './antNest'
import { RAIDER_ROLE_SPEC, type RaiderRole } from './sprites2d'

/**
 * 単一縦階層 2D 侵入者＆撃退ポイント化シミュレーション。
 *
 * - 最初は B1F のみなので「少なめ（最大 2 人・約 4.8 秒間隔）・弱め（HP 0.55 倍）」からスタート
 * - B2F → B5F と深い階層を解放するごとに侵入者の数・強さ・レア黄金勇者の出現率がステップアップ！
 */

interface Waypoint {
  x: number
  y: number
}

export interface Raider {
  id: number
  name: string
  role: RaiderRole
  chamberId: number
  visited: Set<number>
  hp: number
  maxHp: number
  x: number
  y: number
  facing: 1 | -1
  waypoints: Waypoint[]
  stayTimer: number
  speed: number
  phase: number
  hitFlash: number
  dyingTimer: number
}

export interface EnergyOrb {
  x: number
  y: number
  px: number
  py: number
  vx: number
  vy: number
  tx: number
  ty: number
  age: number
  energy: number
  color: string
}

export interface BurstFx {
  x: number
  y: number
  age: number
  maxAge: number
  color: string
}

export interface SparkFx {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  maxAge: number
  color: string
}

export interface PopupHint {
  x: number
  y: number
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

export class RaiderSystem {
  readonly raiders: Raider[] = []
  readonly orbs: EnergyOrb[] = []
  readonly bursts: BurstFx[] = []
  readonly sparks: SparkFx[] = []

  private nextId = 1
  private spawnTimer = 2.0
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

  private rand() {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0
    return this.rng / 4294967296
  }

  reset() {
    this.raiders.length = 0
    this.orbs.length = 0
    this.bursts.length = 0
    this.sparks.length = 0
    this.spawnTimer = 1.8
  }

  spawnRaider(nest: AntNest): Raider | null {
    const ent = nest.chambers[0]
    if (!ent) return null
    const fSpec = nest.currentFloorSpec()
    const baseRoles: RaiderRole[] = ['knight', 'rogue', 'mage', 'explorer']
    const rareChance = nest.unlockedFloors >= 2 ? 0.14 : 0.05
    const spawnRare = this.nextId > 4 && this.rand() < rareChance
    const role: RaiderRole = spawnRare ? 'goldHero' : baseRoles[Math.floor(this.rand() * baseRoles.length)]
    const spec = RAIDER_ROLE_SPEC[role]
    const scaledHp = Math.max(24, Math.round(spec.hp * fSpec.enemyHpMul))

    const raider: Raider = {
      id: this.nextId++,
      name: `${spec.label}#${this.nextId - 1}`,
      role,
      chamberId: ent.id,
      visited: new Set([ent.id]),
      hp: scaledHp,
      maxHp: scaledHp,
      x: ent.x,
      y: 0.45,
      facing: 1,
      waypoints: [
        { x: ent.x, y: ent.floorY + 0.55 },
        { x: ent.x, y: ent.floorY + 0.04 },
      ],
      stayTimer: 0.45,
      speed: spec.speed * (nest.unlockedFloors === 1 ? 0.9 : 1.0),
      phase: this.nextId * 1.9,
      hitFlash: 0,
      dyingTimer: 0,
    }
    this.raiders.push(raider)
    return raider
  }

  private spawnBurst(x: number, y: number, color: string) {
    this.bursts.push({ x, y: y + 0.32, age: 0, maxAge: 0.52, color })
  }

  private spawnSparks(x: number, y: number, color: string, count: number) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + this.rand() * 0.7
      const spd = 1.2 + this.rand() * 1.5
      this.sparks.push({
        x,
        y: y + 0.34,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd + 0.9,
        age: 0,
        maxAge: 0.42 + this.rand() * 0.22,
        color,
      })
    }
  }

  private spawnOrbs(x: number, y: number, core: Chamber, count: number, totalEnergy: number, color: string) {
    const perOrb = Math.max(1, Math.round(totalEnergy / count))
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + this.rand() * 0.6
      this.orbs.push({
        x,
        y: y + 0.35,
        px: x,
        py: y + 0.35,
        vx: Math.cos(ang) * (1.2 + this.rand() * 0.9),
        vy: Math.sin(ang) * (1.1 + this.rand() * 0.8) + 0.85,
        tx: core.x,
        ty: core.floorY + 0.9,
        age: 0,
        energy: perOrb,
        color,
      })
    }
  }

  update(
    dt: number,
    nest: AntNest,
    policy: DungeonPolicy,
    dungeonTier: number,
    highQuality: boolean,
    onEvent: (ev: HarvestEvent) => void,
    onOrbAbsorbed?: () => void,
    onRareSpawn?: (r: Raider) => void,
  ) {
    // 1. 解放階層に応じたペースで侵入者をスポーン（B1F は最大 2 人・ゆっくり）
    const fSpec = nest.currentFloorSpec()
    this.spawnTimer -= dt
    const aliveCount = this.raiders.filter((r) => r.dyingTimer <= 0).length
    if (this.spawnTimer <= 0 && aliveCount < fSpec.maxRaiders) {
      const spawned = this.spawnRaider(nest)
      if (spawned && spawned.role === 'goldHero') onRareSpawn?.(spawned)
      this.spawnTimer = fSpec.spawnInterval * (0.8 + this.rand() * 0.4)
    }

    // 2. 侵入者の移動・被弾フラッシュ・倒れ消滅・部屋ギミック発動
    const core = nest.coreChamber()
    for (let i = this.raiders.length - 1; i >= 0; i--) {
      const r = this.raiders[i]
      if (r.dyingTimer > 0) {
        r.dyingTimer -= dt
        if (r.dyingTimer <= 0) this.raiders.splice(i, 1)
        continue
      }

      if (r.hitFlash > 0) r.hitFlash = Math.max(0, r.hitFlash - dt * 3.4)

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
          const alive = this.triggerRoomGimmick(r, nest, core, policy, dungeonTier, highQuality, onEvent)
          if (!alive) {
            r.dyingTimer = 0.52
            continue
          }
          this.pickNextRoom(r, nest)
        }
      } else {
        this.pickNextRoom(r, nest)
      }
    }

    // 3. エネルギー玉がダンジョンコアへ吸い込まれるアニメーション
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i]
      o.age += dt
      o.px = o.x
      o.py = o.y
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
      if (dist < 0.45 || o.age > 3.2) {
        this.totalEnergy += o.energy
        onOrbAbsorbed?.()
        this.orbs.splice(i, 1)
      }
    }

    // 4. 衝撃リング
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i]
      b.age += dt
      if (b.age >= b.maxAge) this.bursts.splice(i, 1)
    }

    // 5. 火花・飛沫
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]
      s.age += dt
      if (s.age >= s.maxAge) {
        this.sparks.splice(i, 1)
      } else {
        s.vy -= 4.2 * dt
        s.x += s.vx * dt
        s.y += s.vy * dt
      }
    }
  }

  /** 部屋の強化・番人配置・改装時にキラキラエフェクトを出す */
  spawnRoomFx(x: number, y: number, color: string) {
    this.spawnBurst(x, y, color)
    this.spawnSparks(x, y, color, 8)
  }

  private triggerRoomGimmick(
    r: Raider,
    nest: AntNest,
    core: Chamber,
    policy: DungeonPolicy,
    dungeonTier: number,
    highQuality: boolean,
    onEvent: (ev: HarvestEvent) => void,
  ): boolean {
    const ch = nest.chamberById(r.chamberId)
    if (!ch) return true
    const spec = CHAMBER_SPEC[ch.kind]
    if (spec.pattern === 'none') return true

    const tierMul = 1 + (Math.max(1, dungeonTier) - 1) * 0.25
    const guardMul = GUARD_MUL[ch.guardLevel] ?? 1
    const lvMul = (CHAMBER_LEVEL_MUL[ch.level] ?? 1) * tierMul * guardMul
    let dmg = Math.round(spec.dmg * lvMul)
    if ((r.role === 'knight' || r.role === 'goldHero') && spec.pattern === 'physical') dmg = Math.round(dmg * 0.82)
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
    this.spawnBurst(r.x, r.y, spec.fxColor)
    this.spawnSparks(r.x, r.y, spec.fxColor, highQuality ? 6 : 2)

    const defeated = r.hp <= 0
    const leveledUp = grantChamberXp(ch, defeated ? 2 : 1, defeated)
    if (leveledUp) this.totalLevelUps++

    const popups: PopupHint[] = []
    if (leveledUp) {
      popups.push({
        x: ch.x,
        y: ch.floorY + ch.ry * 0.88,
        text: `${spec.name} Lv.${ch.level}!`,
        color: '#ffe27a',
        big: true,
      })
    }

    if (defeated) {
      const roleSpec = RAIDER_ROLE_SPEC[r.role]
      const isRare = Boolean(roleSpec.isRare)
      const floorBonus = 1 + (nest.unlockedFloors - 1) * 0.2
      const bonus = Math.round((roleSpec.reward * 0.65 + gainEnergy * 0.65) * floorBonus * (boosted ? 1.15 : 1.0))
      const dropGold = Math.round(roleSpec.goldDrop * floorBonus * tierMul)
      this.totalGold += dropGold
      this.totalDefeated++
      this.spawnOrbs(r.x, r.y, core, isRare ? 7 : 4, bonus, isRare ? '#ffe066' : '#e4b2ff')
      this.spawnSparks(r.x, r.y, isRare ? '#ffe066' : '#e4b2ff', highQuality ? (isRare ? 12 : 8) : 3)
      popups.push({
        x: r.x,
        y: r.y + 0.88,
        text: isRare ? `★黄金撃破 +${bonus}E +${dropGold}G` : `撃破 +${bonus}E`,
        color: isRare ? '#ffe268' : '#e6b8ff',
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
        gold: gainGold + dropGold,
        message: isRare
          ? `★レア「${r.name}」を「${spec.name}」で撃退！（+${bonus}E / +${gainGold + dropGold}G）`
          : `${r.name}を「${spec.name} Lv.${ch.level}」で撃退！（+${bonus}E / +${gainGold + dropGold}G）`,
        popups,
      })
      return false
    }

    const partial = Math.round(gainEnergy * 0.4)
    if (partial > 0) {
      this.spawnOrbs(r.x, r.y, core, 2, partial, spec.fxColor)
    }
    popups.push({
      x: r.x,
      y: r.y + 0.78,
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
    const nbs = nest.neighborsOf(r.chamberId)
    if (!nbs.length) {
      r.stayTimer = 1.0
      return
    }
    const unvisited = nbs.filter((n) => !r.visited.has(n.chamber.id))
    const pool = unvisited.length ? unvisited : nbs
    pool.sort((a, b) => a.chamber.floorY - b.chamber.floorY + (this.rand() - 0.5) * 3.0)
    const pick = pool[0]

    r.chamberId = pick.chamber.id
    r.visited.add(pick.chamber.id)
    r.waypoints = sampleTunnelCurve(pick.tunnel, pick.reverse, 7)
    r.waypoints.push({ x: pick.chamber.x, y: pick.chamber.floorY + 0.04 })
    r.stayTimer = 0.95
  }
}
