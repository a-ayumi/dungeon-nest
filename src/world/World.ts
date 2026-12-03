import * as THREE from 'three'
import { fxU } from './fx'
import { eraOf, eraStep, ERA_NAME, type Era } from './eras'
import { DioramaLook } from './diorama'
import {
  DungeonGrid,
  GRID_D,
  GRID_W,
  ROOM_NAME,
  cellToWorld,
  type CellKind,
  type Policy,
} from './dungeonGrid'
import { DungeonMesh, type CutMode } from './dungeonMesh'
import { createSurface, type SurfaceState } from './surface'
import {
  animateActor,
  buildAdventurerRig,
  buildGoblinRig,
  buildSlimeRig,
  pathToWaypoints,
  type Actor,
  type ActorKind,
} from './workers'

/**
 * DUNGEON NEST の世界統括クラス。
 * - `update(dt)` は描画なしで何度でも回せる（早送りテスト対応）
 * - 地上（PULSAR そのままの森＋勝手に育つ城）＋ 地下（アリの巣断面ダンジョン）を一体化
 * - 人間が変えるのは「方針（policy）」のみ。ちび魔物ワーカーたちが自律的に掘り・運び・城を育てる
 */

export interface WorldSnapshot {
  time: number
  gold: number
  dp: number
  policy: Policy
  era: Era
  eraName: string
  castleRooms: number
  castleProgress: number
  openCells: number
  rooms: number
  workers: number
  adventurers: number
  digCount: number
  visits: number
  lastLog: string
  cutMode: CutMode
  highQuality: boolean
}

const GOBLIN_NAMES = ['ゴブタ', 'ホリマル', 'ツルハ', 'コンタ', 'ノミ助']
const SLIME_NAMES = ['プルン', 'ミント', 'モチコ', 'ドロリ', 'シズク']
const ADV_NAMES = ['アレン', 'リナ', 'ガルド', 'ミオ']

/** 城が 1 部屋増えるのに必要な資材スコア */
const CASTLE_MATS_PER_ROOM = 3

export class World {
  readonly scene = new THREE.Scene()
  readonly sun: THREE.DirectionalLight
  readonly hemi: THREE.HemisphereLight
  readonly fillLight: THREE.DirectionalLight
  readonly diorama = new DioramaLook()
  readonly grid = new DungeonGrid(2026)
  readonly surface: SurfaceState
  readonly dungeonMesh = new DungeonMesh()

  private readonly actorGroup = new THREE.Group()
  private readonly torchLights: THREE.PointLight[] = []

  readonly actors: Actor[] = []
  private nextActorId = 1
  private lightTimer = 0
  private advSpawnTimer = 4

  // シミュレーション状態
  simTime = 0
  gold = 25
  dp = 15
  policy: Policy = 'dig'
  castleRooms = 1
  castleMats = 0
  digCount = 0
  visits = 0
  lastLog = 'ちび魔物たちが地下を掘り始めました…'

  // カメラ＆画質状態
  highQuality = true
  camZoom = 1.05
  readonly camTarget = new THREE.Vector3(0, -1.6, 0)

  constructor() {
    this.sun = new THREE.DirectionalLight('#fff2d6', 1.15)
    this.sun.position.set(-14, 24, 14)
    this.scene.add(this.sun)
    this.scene.add(this.sun.target)

    this.hemi = new THREE.HemisphereLight('#cde2ff', '#7d624a', 0.95)
    this.scene.add(this.hemi)

    // 地下断面をカメラ正面からやさしく照らすフィルライト（影なし）
    this.fillLight = new THREE.DirectionalLight('#ffe4c2', 0.58)
    this.fillLight.castShadow = false
    this.scene.add(this.fillLight)
    this.scene.add(this.fillLight.target)

    this.surface = createSurface(this.currentEra(), this.castleRooms)
    this.scene.add(this.surface.group)
    this.scene.add(this.dungeonMesh.group)
    this.scene.add(this.actorGroup)

    // 動的ポイントライト（高画質 6 灯 / 低画質 2 灯：松明・コア・温泉に自動で割り当て）
    for (let i = 0; i < 6; i++) {
      const pl = new THREE.PointLight(0xffaa44, 0, 8.5, 1.5)
      this.scene.add(pl)
      this.torchLights.push(pl)
    }

    // 初期ワーカー：ほりゴブリン 3 匹 + はこびスライム 2 匹 + 冒険者 1 人
    const cx = Math.floor(GRID_W / 2)
    const cz = Math.floor(GRID_D / 2)
    this.spawnActor('goblin', cx, 0, cz)
    this.spawnActor('goblin', cx - 1, 1, cz + 1)
    this.spawnActor('goblin', cx + 1, 1, cz + 1)
    this.spawnActor('slime', cx - 1, 0, cz)
    this.spawnActor('slime', cx + 1, 0, cz)
    this.spawnSurfaceAdventurer()

    this.dungeonMesh.sync(this.grid, this.diorama.dir)
    this.updateTorchLights(0)
  }

  currentEra(): Era {
    return eraOf(eraStep(this.castleRooms), 'white')
  }

  setPolicy(p: Policy) {
    this.policy = p
    const labels: Record<Policy, string> = {
      dig: '方針：地下の掘削・拡張を優先！',
      hospitality: '方針：浅層のおもてなし（宿・売店・温泉）を強化！',
      castle: '方針：資材を運んで地上の城を育てる！',
      defense: '方針：中層〜深層の罠と防衛を厚く！',
    }
    this.lastLog = labels[p]
  }

  setCutMode(mode: CutMode) {
    this.dungeonMesh.cutMode = mode
    this.dungeonMesh.sync(this.grid, this.diorama.dir)
  }

  setQuality(high: boolean) {
    this.highQuality = high
    fxU.uHigh.value = high ? 1 : 0
  }

  /** デバッグ用：城の時代と部屋数を直接切り替える */
  setCastleForPreview(era: Era, rooms: number) {
    this.castleRooms = rooms
    this.surface.rebuildCastle(era, rooms)
  }

  private spawnActor(kind: ActorKind, gx: number, gy: number, gz: number): Actor {
    const rig = kind === 'goblin' ? buildGoblinRig() : kind === 'slime' ? buildSlimeRig() : buildAdventurerRig()
    const p = cellToWorld(gx, gy, gz)
    const pool = kind === 'goblin' ? GOBLIN_NAMES : kind === 'slime' ? SLIME_NAMES : ADV_NAMES
    const name = pool[(this.nextActorId - 1) % pool.length]
    const actor: Actor = {
      id: this.nextActorId++,
      name,
      kind,
      rig,
      loc: 'underground',
      gx,
      gy,
      gz,
      x: p.x,
      y: p.y,
      z: p.z,
      waypoints: [],
      state: 'idle',
      timer: 0.4 + (this.nextActorId % 3) * 0.35,
      carrying: 'none',
      digTarget: null,
      speed: kind === 'goblin' ? 1.55 : kind === 'slime' ? 1.3 : 1.45,
      phase: this.nextActorId * 1.7,
      facingY: 0,
    }
    animateActor(actor, this.simTime)
    this.actorGroup.add(rig.root)
    this.actors.push(actor)
    return actor
  }

  private spawnSurfaceAdventurer() {
    const rig = buildAdventurerRig()
    const x = 0
    const z = 7.4
    const y = this.surface.heightAt(x, z)
    const name = ADV_NAMES[(this.nextActorId - 1) % ADV_NAMES.length]
    const actor: Actor = {
      id: this.nextActorId++,
      name,
      kind: 'adventurer',
      rig,
      loc: 'surface',
      gx: Math.floor(GRID_W / 2),
      gy: 0,
      gz: Math.floor(GRID_D / 2),
      x,
      y,
      z,
      waypoints: [{ x: 0, y: this.surface.heightAt(0, 2.5), z: 2.5, loc: 'surface' }],
      state: 'visit',
      timer: 0,
      carrying: 'none',
      digTarget: null,
      speed: 1.45,
      phase: this.nextActorId * 1.3,
      facingY: Math.PI,
    }
    animateActor(actor, this.simTime)
    this.actorGroup.add(rig.root)
    this.actors.push(actor)
  }

  /** 描画と独立して進むシミュレーション更新（早送り可能） */
  update(dt: number) {
    const stepDt = Math.min(dt, 0.25)
    this.simTime += stepDt
    fxU.uTime.value = this.simTime

    for (let i = this.actors.length - 1; i >= 0; i--) {
      this.updateActor(this.actors[i], stepDt, i)
    }

    // 冒険者の来訪（最大 3 人まで滞在）
    const advCount = this.actors.filter((a) => a.kind === 'adventurer').length
    this.advSpawnTimer -= stepDt
    if (this.advSpawnTimer <= 0 && advCount < 3) {
      this.spawnSurfaceAdventurer()
      this.advSpawnTimer = this.policy === 'hospitality' ? 9 : 14
    }

    // 見た目アニメ
    this.surface.update(this.simTime)
    this.dungeonMesh.sync(this.grid, this.diorama.dir)
    this.dungeonMesh.update(this.simTime)

    this.lightTimer -= stepDt
    if (this.lightTimer <= 0) {
      this.lightTimer = 0.25
      this.updateTorchLights(this.simTime)
    }
  }

  private updateActor(a: Actor, dt: number, idx: number) {
    // 移動中
    if (a.waypoints.length > 0) {
      const wp = a.waypoints[0]
      const dx = wp.x - a.x
      const dy = wp.y - a.y
      const dz = wp.z - a.z
      const dist = Math.hypot(dx, dy, dz)
      const move = a.speed * dt
      if (dist <= move + 0.02) {
        a.x = wp.x
        a.y = wp.y
        a.z = wp.z
        if (wp.gx !== undefined) a.gx = wp.gx
        if (wp.gy !== undefined) a.gy = wp.gy
        if (wp.gz !== undefined) a.gz = wp.gz
        if (wp.loc) a.loc = wp.loc
        a.waypoints.shift()
      } else {
        a.x += (dx / dist) * move
        a.y += (dy / dist) * move
        a.z += (dz / dist) * move
        if (Math.hypot(dx, dz) > 0.01) a.facingY = Math.atan2(dx, dz)
        if (a.loc === 'surface' && wp.loc === 'surface') a.y = this.surface.heightAt(a.x, a.z)
      }
      animateActor(a, this.simTime)
      return
    }

    // 作業タイマー消化中
    if (a.timer > 0) {
      a.timer -= dt
      if (a.timer <= 0) this.onActionFinish(a, idx)
      animateActor(a, this.simTime)
      return
    }

    // 次の行動を考える（think）
    if (a.kind === 'goblin') this.thinkGoblin(a)
    else if (a.kind === 'slime') this.thinkSlime(a)
    else this.thinkAdventurer(a, idx)

    animateActor(a, this.simTime)
  }

  private sendBackUnderground(a: Actor) {
    const cx = Math.floor(GRID_W / 2)
    const cz = Math.floor(GRID_D / 2)
    const ent = cellToWorld(cx, 0, cz)
    a.waypoints = [
      { x: 0, y: this.surface.heightAt(0, 2.3), z: 2.3, loc: 'surface' },
      { x: ent.x, y: ent.y, z: ent.z, gx: cx, gy: 0, gz: cz, loc: 'underground' },
    ]
    a.state = 'walk'
  }

  private thinkGoblin(a: Actor) {
    // 資材を運んで地上の城へ届ける
    if (a.carrying === 'stone') {
      if (a.loc === 'underground') {
        const cx = Math.floor(GRID_W / 2)
        const cz = Math.floor(GRID_D / 2)
        if (a.gx !== cx || a.gy !== 0 || a.gz !== cz) {
          const path = this.grid.findPath(a, { gx: cx, gy: 0, gz: cz })
          if (path.length) {
            a.waypoints = pathToWaypoints(path)
            return
          }
        }
        // 入口から地上へ出て城の前まで運ぶ
        a.waypoints = [
          { x: 0, y: this.surface.heightAt(0, 2.3), z: 2.3, loc: 'surface' },
          { x: -0.9 + (a.id % 3) * 0.9, y: this.surface.heightAt(0, 0.5), z: 0.5, loc: 'surface' },
        ]
        a.state = 'carry'
        return
      }
      // 地上の城に到着！資材を納品
      a.carrying = 'none'
      this.deliverCastleMaterial(a.name)
      this.sendBackUnderground(a)
      return
    }

    if (a.loc === 'surface') {
      this.sendBackUnderground(a)
      return
    }

    // 掘削ターゲットを探して掘る！
    const target = this.grid.pickNextDigTarget(this.policy)
    if (target) {
      // 掘るマスの隣の開いているセルへ歩く
      const stand = this.findAdjacentOpen(target.gx, target.gy, target.gz)
      if (stand) {
        const path = this.grid.findPath(a, stand)
        if (path.length) {
          a.waypoints = pathToWaypoints(path)
          a.digTarget = target
          a.state = 'dig'
          a.timer = this.policy === 'dig' ? 2.2 : 3.2
          return
        }
      }
    }

    // 掘る場所がなければランダムな部屋を見回り
    const open = this.grid.openCells()
    const pick = open[Math.floor((this.simTime * 13 + a.id * 7) % open.length)]
    const path = this.grid.findPath(a, pick)
    a.waypoints = pathToWaypoints(path)
    a.state = 'idle'
    a.timer = 1.5
  }

  private thinkSlime(a: Actor) {
    const cx = Math.floor(GRID_W / 2)
    const cz = Math.floor(GRID_D / 2)
    if (a.carrying === 'gold') {
      if (a.loc === 'underground') {
        if (a.gx !== cx || a.gy !== 0 || a.gz !== cz) {
          const path = this.grid.findPath(a, { gx: cx, gy: 0, gz: cz })
          if (path.length) {
            a.waypoints = pathToWaypoints(path)
            return
          }
        }
        a.waypoints = [
          { x: 0, y: this.surface.heightAt(0, 2.3), z: 2.3, loc: 'surface' },
          { x: 0.6, y: this.surface.heightAt(0.6, 0.7), z: 0.7, loc: 'surface' },
        ]
        a.state = 'carry'
        return
      }
      // 城へ稼ぎを納品！
      a.carrying = 'none'
      const bonus = this.policy === 'hospitality' ? 12 : 8
      this.gold += bonus
      this.dp += 5
      if (this.policy === 'castle') this.deliverCastleMaterial(a.name)
      this.sendBackUnderground(a)
      return
    }

    if (a.loc === 'surface') {
      this.sendBackUnderground(a)
      return
    }

    // 宝物庫・キノコ畑・温泉・売店を回って資源を回収
    const targets = this.grid
      .openCells()
      .filter((c) => c.kind === 'treasury' || c.kind === 'mushroom' || c.kind === 'onsen' || c.kind === 'shop')
    if (targets.length) {
      const pick = targets[Math.floor((this.simTime * 7 + a.id * 5) % targets.length)]
      const path = this.grid.findPath(a, pick)
      if (path.length) {
        a.waypoints = pathToWaypoints(path)
        a.state = 'carry'
        a.timer = 1.6
        return
      }
    }
    a.timer = 1.2
  }

  private thinkAdventurer(a: Actor, idx: number) {
    const cx = Math.floor(GRID_W / 2)
    const cz = Math.floor(GRID_D / 2)
    if (a.loc === 'surface') {
      if (a.carrying === 'gold') {
        // 満足して森の奥へ帰還！
        this.actorGroup.remove(a.rig.root)
        this.actors.splice(idx, 1)
        return
      }
      // 地上入口から地下エントランスへ入る
      const ent = cellToWorld(cx, 0, cz)
      a.waypoints = [{ x: ent.x, y: ent.y, z: ent.z, gx: cx, gy: 0, gz: cz, loc: 'underground' }]
      a.state = 'visit'
      a.timer = 0.8
      return
    }

    if (a.carrying === 'none') {
      // 地下の施設（宿・売店・温泉・宝物庫・コア）を 1 つ巡ってお金を落とす！
      const rooms = this.grid
        .openCells()
        .filter((c) => c.kind !== 'corridor' && c.kind !== 'shaft' && c.kind !== 'entrance')
      if (rooms.length) {
        const pick = rooms[Math.floor((this.simTime * 11 + a.id * 3) % rooms.length)]
        const path = this.grid.findPath(a, pick)
        if (path.length) {
          a.waypoints = pathToWaypoints(path)
          a.state = 'visit'
          a.timer = 2.0
          return
        }
      }
    }

    // 探索完了 → 入口から地上へ帰還
    if (a.gx !== cx || a.gy !== 0 || a.gz !== cz) {
      const path = this.grid.findPath(a, { gx: cx, gy: 0, gz: cz })
      if (path.length) {
        a.waypoints = pathToWaypoints(path)
        return
      }
    }
    a.waypoints = [
      { x: 0, y: this.surface.heightAt(0, 2.3), z: 2.3, loc: 'surface' },
      { x: 0, y: this.surface.heightAt(0, 7.6), z: 7.6, loc: 'surface' },
    ]
    a.state = 'visit'
  }

  private onActionFinish(a: Actor, _idx: number) {
    if (a.kind === 'goblin' && a.state === 'dig' && a.digTarget) {
      const t = a.digTarget
      const cell = this.grid.at(t.gx, t.gy, t.gz)
      if (cell && cell.kind === 'solid') {
        const kind = t.nextKind as CellKind
        const torch = kind !== 'corridor' && (this.digCount % 2 === 0)
        this.grid.carve(t.gx, t.gy, t.gz, kind, torch)
        this.digCount++
        this.dp += 10
        this.lastLog = `${a.name}が B${t.gy + 1}F に「${ROOM_NAME[kind]}」を掘りました！`
        // 掘った石を地上の城へ運ぶ（castle 方針なら毎回、通常は 2 回に 1 回）
        if (this.policy === 'castle' || this.digCount % 2 === 0) {
          a.carrying = 'stone'
        }
      }
      a.digTarget = null
      a.state = 'idle'
    } else if (a.kind === 'slime' && a.state === 'carry') {
      a.carrying = 'gold'
      a.state = 'idle'
    } else if (a.kind === 'adventurer' && a.state === 'visit' && a.loc === 'underground') {
      const cur = this.grid.at(a.gx, a.gy, a.gz)
      if (cur && cur.kind !== 'entrance' && cur.kind !== 'corridor' && cur.kind !== 'shaft') {
        const gGain = cur.kind === 'onsen' || cur.kind === 'inn' || cur.kind === 'shop' ? 18 : 10
        const dpGain = cur.kind === 'trap' || cur.kind === 'core' || cur.kind === 'treasury' ? 16 : 8
        this.gold += gGain
        this.dp += dpGain
        this.visits++
        a.carrying = 'gold'
        this.lastLog = `冒険者${a.name}が「${ROOM_NAME[cur.kind]}」を満喫！（+${gGain}G / +${dpGain}DP）`
      }
    }
  }

  private deliverCastleMaterial(workerName: string) {
    this.castleMats++
    this.gold += 6
    if (this.castleMats >= CASTLE_MATS_PER_ROOM) {
      this.castleMats = 0
      const prevEra = this.currentEra()
      this.castleRooms = Math.min(18, this.castleRooms + 1)
      const nextEra = this.currentEra()
      this.surface.rebuildCastle(nextEra, this.castleRooms)
      if (nextEra !== prevEra) {
        this.lastLog = `地上の城が「${ERA_NAME[nextEra]}」に発展しました！`
      } else {
        this.lastLog = `${workerName}が資材を運び、地上の城が立派に！（部屋 ${this.castleRooms}）`
      }
    }
  }

  private findAdjacentOpen(gx: number, gy: number, gz: number) {
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = this.grid.at(gx + dx, gy, gz + dz)
      if (n && n.kind !== 'solid') return n
    }
    const up = this.grid.at(gx, gy - 1, gz)
    if (up && up.kind !== 'solid') return up
    return null
  }

  private updateTorchLights(t: number) {
    const maxLights = this.highQuality ? 6 : 2
    const spots = [...this.dungeonMesh.torchSpots]
    spots.sort((a, b) => {
      const da = (a.x - this.camTarget.x) ** 2 + (a.y - this.camTarget.y) ** 2 + (a.z - this.camTarget.z) ** 2
      const db = (b.x - this.camTarget.x) ** 2 + (b.y - this.camTarget.y) ** 2 + (b.z - this.camTarget.z) ** 2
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
    this.dungeonMesh.sync(this.grid, this.diorama.dir)
    // カメラ側から地下断面をやさしく照らす
    this.fillLight.target.position.set(0, -3.2, 0)
    this.fillLight.position.set(this.diorama.dir.x * 24, -1.5, this.diorama.dir.z * 24)
    this.fillLight.target.updateMatrixWorld()
    this.diorama.render(renderer, this.scene, this.sun, this.hemi, {
      dt,
      time: this.simTime,
      focus: this.camTarget,
      span: 18,
      shadows: this.highQuality,
      shadowRes: this.highQuality ? 1024 : 512,
      sky: ['#78b4e4', '#e2eed2'],
      night: 0,
      haze: '#d4e2c8',
    })
  }

  snapshot(): WorldSnapshot {
    const era = this.currentEra()
    return {
      time: Math.round(this.simTime * 10) / 10,
      gold: this.gold,
      dp: this.dp,
      policy: this.policy,
      era,
      eraName: ERA_NAME[era],
      castleRooms: this.castleRooms,
      castleProgress: this.castleMats / CASTLE_MATS_PER_ROOM,
      openCells: this.grid.openCount(),
      rooms: this.grid.roomCount(),
      workers: this.actors.filter((a) => a.kind !== 'adventurer').length,
      adventurers: this.actors.filter((a) => a.kind === 'adventurer').length,
      digCount: this.digCount,
      visits: this.visits,
      lastLog: this.lastLog,
      cutMode: this.dungeonMesh.cutMode,
      highQuality: this.highQuality,
    }
  }

  dispose() {
    this.surface.dispose()
    this.dungeonMesh.dispose()
    this.diorama.dispose()
  }
}
