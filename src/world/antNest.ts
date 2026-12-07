/**
 * 縦に掘り進む「階層解放型」有機アリの巣ダンジョンジェネレーター（単一断面・B1F〜B5F）。
 *
 * - 奥行き（手前/奥）を廃止し、1 枚の緻密な 2D 断面が下へ下へと伸びていく直感的な構造
 * - 最初は B1F のみ解放（4 部屋スタート）で、ゴールド（G）を払うと B2F → B3F → B4F → B5F が順に解放される
 * - 新しい階層を解放すると岩盤が割れ、ダンジョンコアがより深い最下層へと移動・成長する！
 */

export const NEST_W = 13.0
export const FLOOR_H = 4.0
export const MAX_FLOORS = 5
export const NEST_H = FLOOR_H * MAX_FLOORS // 20.0

export interface FloorSpec {
  floor: number
  label: string
  name: string
  unlockCost: number
  enemyHpMul: number
  maxRaiders: number
  spawnInterval: number
  maxChambers: number
  starterKind: ChamberKind
}

export const FLOOR_SPECS: FloorSpec[] = [
  { floor: 1, label: 'B1F', name: '赤土の浅層', unlockCost: 0, enemyHpMul: 0.55, maxRaiders: 2, spawnInterval: 4.8, maxChambers: 7, starterKind: 'trap' },
  { floor: 2, label: 'B2F', name: '粘土と苔の層', unlockCost: 120, enemyHpMul: 0.78, maxRaiders: 3, spawnInterval: 3.9, maxChambers: 8, starterKind: 'slime' },
  { floor: 3, label: 'B3F', name: '砂岩と結晶の層', unlockCost: 320, enemyHpMul: 1.05, maxRaiders: 4, spawnInterval: 3.2, maxChambers: 8, starterKind: 'crystal' },
  { floor: 4, label: 'B4F', name: '蒼岩と溶岩の層', unlockCost: 750, enemyHpMul: 1.38, maxRaiders: 5, spawnInterval: 2.7, maxChambers: 8, starterKind: 'lava' },
  { floor: 5, label: 'B5F', name: '深淵の玄武岩層', unlockCost: 1600, enemyHpMul: 1.75, maxRaiders: 6, spawnInterval: 2.3, maxChambers: 7, starterKind: 'boss' },
]

export type ChamberKind =
  | 'entrance'
  | 'inn'
  | 'shop'
  | 'onsen'
  | 'mushroom'
  | 'slime'
  | 'treasury'
  | 'trap'
  | 'lava'
  | 'crystal'
  | 'altar'
  | 'boss'
  | 'core'

export type HarvestPattern =
  | 'physical'
  | 'burn'
  | 'poison'
  | 'dissolve'
  | 'magic'
  | 'lure'
  | 'drain'
  | 'soothe'
  | 'trade'
  | 'boss'
  | 'none'

export type DungeonPolicy = 'balanced' | 'traps' | 'arcane' | 'hosp'

export interface PolicySpec {
  label: string
  desc: string
  boostPatterns: HarvestPattern[]
  shallowPool: ChamberKind[]
  midPool: ChamberKind[]
  deepPool: ChamberKind[]
}

export const POLICY_SPEC: Record<DungeonPolicy, PolicySpec> = {
  balanced: {
    label: 'バランス',
    desc: '全パターンをバランスよく拡張',
    boostPatterns: [],
    shallowPool: ['inn', 'shop', 'trap', 'mushroom', 'slime'],
    midPool: ['onsen', 'trap', 'slime', 'mushroom', 'treasury', 'crystal'],
    deepPool: ['lava', 'crystal', 'altar', 'boss', 'treasury', 'trap'],
  },
  traps: {
    label: '罠・溶岩',
    desc: '物理罠・溶岩・守護者で素早く撃退（+20%）',
    boostPatterns: ['physical', 'burn', 'boss', 'lure'],
    shallowPool: ['trap', 'treasury', 'trap', 'inn'],
    midPool: ['trap', 'lava', 'treasury', 'trap'],
    deepPool: ['lava', 'boss', 'trap', 'lava', 'treasury'],
  },
  arcane: {
    label: '毒・魔力',
    desc: '毒胞子・スライム・魔方陣・結晶で高エネルギー回収（+20%）',
    boostPatterns: ['poison', 'dissolve', 'magic', 'drain'],
    shallowPool: ['mushroom', 'slime', 'mushroom', 'onsen'],
    midPool: ['slime', 'crystal', 'mushroom', 'altar'],
    deepPool: ['altar', 'crystal', 'slime', 'altar', 'crystal'],
  },
  hosp: {
    label: 'おもてなし',
    desc: '温泉・宿・売店・宝物庫でゴールド＆まどろみ回収（+20%）',
    boostPatterns: ['soothe', 'trade', 'lure'],
    shallowPool: ['inn', 'shop', 'onsen', 'treasury'],
    midPool: ['onsen', 'treasury', 'shop', 'inn'],
    deepPool: ['onsen', 'treasury', 'crystal', 'altar'],
  },
}

export interface ChamberSpec {
  name: string
  pattern: HarvestPattern
  dmg: number
  energy: number
  gold: number
  fxColor: string
  actionText: string
}

export const CHAMBER_SPEC: Record<ChamberKind, ChamberSpec> = {
  entrance: { name: '入口の間', pattern: 'none', dmg: 0, energy: 2, gold: 0, fxColor: '#ffd27a', actionText: '迷宮へ足を踏み入れた' },
  inn: { name: '地下宿', pattern: 'trade', dmg: 8, energy: 8, gold: 16, fxColor: '#ffbe6b', actionText: '宿で休む間に魔力をそっと搾取' },
  shop: { name: '迷宮売店', pattern: 'trade', dmg: 6, energy: 6, gold: 20, fxColor: '#ffd24c', actionText: 'ポーション販売で稼ぎを回収' },
  onsen: { name: 'まどろみ温泉', pattern: 'soothe', dmg: 14, energy: 16, gold: 14, fxColor: '#66f0e6', actionText: '温泉で油断させて魔力を吸収' },
  mushroom: { name: '毒キノコ畑', pattern: 'poison', dmg: 24, energy: 18, gold: 4, fxColor: '#76f0a8', actionText: '毒胞子で体力をじわじわ削った' },
  slime: { name: 'スライム沼', pattern: 'dissolve', dmg: 26, energy: 22, gold: 10, fxColor: '#66f06e', actionText: '粘液の沼で装備ごと魔力を溶解回収' },
  treasury: { name: '誘惑の宝物庫', pattern: 'lure', dmg: 28, energy: 20, gold: 14, fxColor: '#ffd24c', actionText: '宝箱トラップで欲張り侵入者を撃退' },
  trap: { name: '刃とトゲの罠', pattern: 'physical', dmg: 32, energy: 20, gold: 8, fxColor: '#ff665c', actionText: 'トゲと振り子刃で直撃ダメージ' },
  lava: { name: '灼熱の溶岩だまり', pattern: 'burn', dmg: 42, energy: 28, gold: 8, fxColor: '#ff7038', actionText: '噴き上がる溶岩で焼き払い熱エネルギー化' },
  crystal: { name: '魔力結晶洞', pattern: 'drain', dmg: 24, energy: 30, gold: 8, fxColor: '#7ceeff', actionText: '共鳴クリスタルで魔力を直接吸収' },
  altar: { name: '召喚の魔方陣', pattern: 'magic', dmg: 34, energy: 28, gold: 10, fxColor: '#c88cff', actionText: '魔方陣の術式で迎撃・魔力変換' },
  boss: { name: '守護者の間', pattern: 'boss', dmg: 52, energy: 40, gold: 24, fxColor: '#ff486a', actionText: '深層守護者の大剣が一閃・大量エネルギー放出' },
  core: { name: 'ダンジョンコア', pattern: 'magic', dmg: 36, energy: 32, gold: 12, fxColor: '#d8a6ff', actionText: 'コア防衛波で侵入者を返り討ち' },
}

export const MAX_CHAMBER_LEVEL = 5
export const CHAMBER_LEVEL_MUL: readonly number[] = [1, 1, 1.3, 1.65, 2.05, 2.5]
/** 直接 LvUP コスト（Lv.1→2, 2→3, 3→4, 4→5） */
export const CHAMBER_UPGRADE_COST: readonly number[] = [0, 45, 90, 170, 310, 0]
/** 番人倍率（0:なし / 1:番人配置 / 2:熟練番人） */
export const GUARD_MUL: readonly number[] = [1, 1.25, 1.55]
/** 番人配置・熟練コスト（0→1, 1→2） */
export const GUARD_UPGRADE_COST: readonly number[] = [70, 150, 0]

export interface RemodelOption {
  kind: ChamberKind
  label: string
  cost: number
  tag: string
}

export const REMODEL_OPTIONS: RemodelOption[] = [
  { kind: 'trap', label: '罠', cost: 60, tag: '火力' },
  { kind: 'inn', label: '地下宿', cost: 60, tag: 'G稼ぎ' },
  { kind: 'shop', label: '売店', cost: 60, tag: 'G特化' },
  { kind: 'mushroom', label: '毒茸', cost: 70, tag: '毒E' },
  { kind: 'slime', label: 'スライム', cost: 75, tag: '溶解' },
  { kind: 'onsen', label: '温泉', cost: 90, tag: '癒し' },
  { kind: 'treasury', label: '宝物庫', cost: 95, tag: '誘惑G' },
  { kind: 'lava', label: '溶岩', cost: 110, tag: '高火力' },
  { kind: 'crystal', label: '結晶洞', cost: 110, tag: 'E特化' },
  { kind: 'altar', label: '魔方陣', cost: 120, tag: '魔力' },
  { kind: 'boss', label: '守護者', cost: 140, tag: '最強' },
]

export interface Chamber {
  id: number
  floor: number
  x: number
  floorY: number
  rx: number
  ry: number
  kind: ChamberKind
  torch: boolean
  seed: number
  level: 1 | 2 | 3 | 4 | 5
  guardLevel: 0 | 1 | 2
  xp: number
  kills: number
}

export function grantChamberXp(ch: Chamber, amount: number, killed: boolean): boolean {
  ch.xp += amount
  if (killed) ch.kills++
  const prev = ch.level
  // 自動熟練は Lv.3 まで（Lv.4〜5 はタップ直接投資で育成！）
  if (ch.level < 3) {
    if (ch.xp >= 12) ch.level = 3
    else if (ch.xp >= 5 && ch.level < 2) ch.level = 2
  }
  return ch.level > prev
}

export interface Tunnel {
  fromId: number
  toId: number
  x0: number
  y0: number
  cx: number
  cy: number
  x1: number
  y1: number
  r: number
}

export const NEST_TUNE = {
  entranceRx: 1.42,
  entranceRy: 1.12,
  coreRx: 1.95,
  coreRy: 1.52,
  branchRxMin: 1.25,
  branchRxSpan: 0.52,
  branchRyMin: 1.05,
  branchRySpan: 0.28,
  tunnelMainR: 0.17,
  tunnelBranchRMin: 0.14,
  tunnelBranchRSpan: 0.04,
  tunnelShortcutR: 0.13,
  maxSlopeRad: 0.44,
  branchDistMin: 1.9,
  branchDistSpan: 1.25,
  minCenterRatio: 0.82,
  sminChamber: 0.2,
  sminTunnel: 0.14,
} as const

function makeRng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

export function noise2(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const h = (a: number, b: number) => {
    const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123
    return v - Math.floor(v)
  }
  const a = h(ix, iy)
  const b = h(ix + 1, iy)
  const c = h(ix, iy + 1)
  const d = h(ix + 1, iy + 1)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}

function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax
  const vy = by - ay
  const wx = px - ax
  const wy = py - ay
  const len2 = vx * vx + vy * vy || 1e-6
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2))
  const dx = px - (ax + vx * t)
  const dy = py - (ay + vy * t)
  return Math.hypot(dx, dy)
}

interface PolyTunnel {
  pts: [number, number][]
  r: number
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export function sampleTunnelCurve(t: Tunnel, reverse: boolean, steps = 8): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = []
  for (let i = 0; i <= steps; i++) {
    const rawU = i / steps
    const u = reverse ? 1 - rawU : rawU
    const inv = 1 - u
    pts.push({
      x: inv * inv * t.x0 + 2 * inv * u * t.cx + u * u * t.x1,
      y: inv * inv * t.y0 + 2 * inv * u * t.cy + u * u * t.y1,
    })
  }
  return pts
}

export function floorOfY(floorY: number): number {
  return Math.max(1, Math.min(MAX_FLOORS, Math.floor(-floorY / FLOOR_H) + 1))
}

/** 縦に伸びる単一断面アリの巣（B1F〜B5F 階層解放式） */
export class AntNest {
  seed: number
  private rand: () => number
  readonly chambers: Chamber[] = []
  readonly tunnels: Tunnel[] = []
  private readonly polyTunnels: PolyTunnel[] = []
  private nextId = 1

  unlockedFloors = 1
  version = 1

  constructor(seed = 2026) {
    this.seed = seed
    this.rand = makeRng(seed)
    this.generateInitial()
  }

  chamberById(id: number): Chamber | undefined {
    return this.chambers.find((c) => c.id === id)
  }

  neighborsOf(chamberId: number): { chamber: Chamber; tunnel: Tunnel; reverse: boolean }[] {
    const res: { chamber: Chamber; tunnel: Tunnel; reverse: boolean }[] = []
    for (const t of this.tunnels) {
      if (t.fromId === chamberId && t.toId > 0) {
        const ch = this.chamberById(t.toId)
        if (ch) res.push({ chamber: ch, tunnel: t, reverse: false })
      } else if (t.toId === chamberId && t.fromId > 0) {
        const ch = this.chamberById(t.fromId)
        if (ch) res.push({ chamber: ch, tunnel: t, reverse: true })
      }
    }
    return res
  }

  coreChamber(): Chamber {
    return this.chambers.find((c) => c.kind === 'core') ?? this.chambers[this.chambers.length - 1] ?? this.chambers[0]
  }

  unlockedDepthY(): number {
    return -this.unlockedFloors * FLOOR_H
  }

  chambersOnFloor(floor: number): number {
    return this.chambers.filter((c) => c.floor === floor).length
  }

  maxChambersUnlocked(): number {
    let sum = 0
    for (let f = 0; f < this.unlockedFloors; f++) sum += FLOOR_SPECS[f].maxChambers
    return sum
  }

  nextFloorSpec(): FloorSpec | null {
    return this.unlockedFloors < MAX_FLOORS ? FLOOR_SPECS[this.unlockedFloors] : null
  }

  currentFloorSpec(): FloorSpec {
    return FLOOR_SPECS[Math.max(0, Math.min(MAX_FLOORS - 1, this.unlockedFloors - 1))]
  }

  regenerate(newSeed: number) {
    this.seed = newSeed
    this.rand = makeRng(newSeed)
    this.chambers.length = 0
    this.tunnels.length = 0
    this.polyTunnels.length = 0
    this.nextId = 1
    this.unlockedFloors = 1
    this.generateInitial()
  }

  /** タップ座標 (wx, wy) に最も近い部屋をヒットテスト */
  chamberAt(wx: number, wy: number): Chamber | null {
    let best: Chamber | null = null
    let bestD = Infinity
    for (const c of this.chambers) {
      const cy = c.floorY + c.ry * 0.48
      const dx = (wx - c.x) / (c.rx * 1.15)
      const dy = (wy - cy) / (c.ry * 0.85)
      const d = dx * dx + dy * dy
      if (d <= 1.2 && d < bestD) {
        bestD = d
        best = c
      }
    }
    return best
  }

  /** 指定した部屋を別の種類へ改装する（入口・コアは改装不可） */
  remodelChamber(id: number, newKind: ChamberKind): Chamber | null {
    const ch = this.chamberById(id)
    if (!ch || ch.kind === 'entrance' || ch.kind === 'core' || ch.kind === newKind) return null
    if (newKind === 'entrance' || newKind === 'core') return null
    ch.kind = newKind
    ch.level = Math.max(1, ch.level - 1) as 1 | 2 | 3 | 4 | 5
    ch.xp = 0
    this.version++
    return ch
  }

  private addChamber(x: number, floorY: number, rx: number, ry: number, kind: ChamberKind, torch: boolean): Chamber {
    const c: Chamber = {
      id: this.nextId++,
      floor: floorOfY(floorY),
      x,
      floorY,
      rx,
      ry,
      kind,
      torch,
      seed: Math.floor(this.rand() * 1e7),
      level: 1,
      guardLevel: 0,
      xp: 0,
      kills: 0,
    }
    this.chambers.push(c)
    return c
  }

  private addTunnel(fromId: number, toId: number, x0: number, y0: number, x1: number, y1: number, r: number) {
    const mx = (x0 + x1) * 0.5
    const my = (y0 + y1) * 0.5
    const dx = x1 - x0
    const dy = y1 - y0
    const len = Math.hypot(dx, dy) || 1
    const nx = -dy / len
    const ny = dx / len
    const bend = (this.rand() - 0.5) * Math.min(0.6, len * 0.22)
    const t: Tunnel = {
      fromId,
      toId,
      x0,
      y0,
      cx: mx + nx * bend,
      cy: my + ny * bend,
      x1,
      y1,
      r,
    }
    this.tunnels.push(t)
    this.polyTunnels.push(this.bakePolyTunnel(t))
  }

  private bakePolyTunnel(t: Tunnel): PolyTunnel {
    const segs = 8
    const pts: [number, number][] = []
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (let i = 0; i <= segs; i++) {
      const u = i / segs
      const inv = 1 - u
      const x = inv * inv * t.x0 + 2 * inv * u * t.cx + u * u * t.x1
      const y = inv * inv * t.y0 + 2 * inv * u * t.cy + u * u * t.y1
      pts.push([x, y])
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    return {
      pts,
      r: t.r,
      minX: minX - t.r - 0.4,
      maxX: maxX + t.r + 0.4,
      minY: minY - t.r - 0.4,
      maxY: maxY + t.r + 0.4,
    }
  }

  /** 最初は B1F のみ・4 部屋（入口・地下宿・罠・ダンジョンコア）からゆったりスタート！ */
  private generateInitial() {
    const entX = (this.rand() - 0.5) * 1.4
    const ent = this.addChamber(entX, -1.75, NEST_TUNE.entranceRx, NEST_TUNE.entranceRy, 'entrance', true)
    this.addTunnel(0, ent.id, entX + (this.rand() - 0.5) * 0.25, 0.35, entX, ent.floorY + 0.42, NEST_TUNE.tunnelMainR)

    const side = this.rand() < 0.5 ? -1 : 1
    const innX = Math.max(-NEST_W / 2 + 1.9, Math.min(NEST_W / 2 - 1.9, ent.x + side * (2.8 + this.rand() * 0.7)))
    const inn = this.addChamber(innX, -2.55, 1.45, 1.15, 'inn', true)
    this.addTunnel(ent.id, inn.id, ent.x, ent.floorY + 0.26, inn.x, inn.floorY + 0.26, NEST_TUNE.tunnelMainR)

    const trapX = Math.max(-NEST_W / 2 + 1.9, Math.min(NEST_W / 2 - 1.9, ent.x - side * (2.7 + this.rand() * 0.7)))
    const trap = this.addChamber(trapX, -2.75, 1.5, 1.18, 'trap', true)
    this.addTunnel(ent.id, trap.id, ent.x, ent.floorY + 0.26, trap.x, trap.floorY + 0.26, NEST_TUNE.tunnelMainR)

    const coreX = (this.rand() - 0.5) * 1.8
    const core = this.addChamber(coreX, -3.55, 1.7, 1.32, 'core', true)
    this.addTunnel(trap.id, core.id, trap.x, trap.floorY + 0.26, core.x, core.floorY + 0.26, NEST_TUNE.tunnelMainR)

    this.version++
  }

  /**
   * 次の階層（B2F → B3F → B4F → B5F）を解放！
   * 既存コアをその層の象徴部屋へ改装し、岩盤をぶち抜いて新階層へ 2 部屋＋新コアを掘り広げる。
   */
  unlockNextFloor(policy: DungeonPolicy = 'balanced'): { floorSpec: FloorSpec; newCore: Chamber } | null {
    if (this.unlockedFloors >= MAX_FLOORS) return null
    const oldCore = this.coreChamber()
    const nextFloor = this.unlockedFloors + 1
    this.unlockedFloors = nextFloor
    const spec = FLOOR_SPECS[nextFloor - 1]

    // 旧コアを豪華な部屋へ模様替え（B1F旧コア→宝物庫、B2F→温泉、B3F→魔方陣、B4F→守護者）
    const convertKinds: ChamberKind[] = ['treasury', 'onsen', 'altar', 'boss']
    if (oldCore && oldCore.kind === 'core') {
      oldCore.kind = convertKinds[(nextFloor - 2) % convertKinds.length]
    }

    const yTop = -(nextFloor - 1) * FLOOR_H
    const yBot = -nextFloor * FLOOR_H

    // 1 部屋目：新階層の入口部屋（旧コアから斜め下に接続）
    const dir = oldCore.x > 0 ? -1 : 1
    const midX = Math.max(-NEST_W / 2 + 2.0, Math.min(NEST_W / 2 - 2.0, oldCore.x + dir * (2.6 + this.rand() * 1.1)))
    const midY = yTop - 1.65 - this.rand() * 0.45
    const starterKind = policy === 'balanced' ? spec.starterKind : this.pickKindByFloor(nextFloor, policy)
    const starter = this.addChamber(midX, midY, 1.55, 1.22, starterKind, true)
    this.addTunnel(oldCore.id, starter.id, oldCore.x, oldCore.floorY + 0.26, starter.x, starter.floorY + 0.26, NEST_TUNE.tunnelMainR)

    // 2 部屋目：新しい最深部のダンジョンコア広間！
    const coreX = Math.max(-NEST_W / 2 + 2.3, Math.min(NEST_W / 2 - 2.3, -midX * 0.6 + (this.rand() - 0.5) * 1.6))
    const coreY = yBot + 0.55 + this.rand() * 0.25
    const coreRx = nextFloor === MAX_FLOORS ? 2.25 : NEST_TUNE.coreRx
    const coreRy = nextFloor === MAX_FLOORS ? 1.72 : NEST_TUNE.coreRy
    const newCore = this.addChamber(coreX, coreY, coreRx, coreRy, 'core', true)
    this.addTunnel(starter.id, newCore.id, starter.x, starter.floorY + 0.26, newCore.x, newCore.floorY + 0.26, NEST_TUNE.tunnelMainR)

    this.version++
    return { floorSpec: spec, newCore }
  }

  /** 解放済みの階層の中で、空きのある層へ 1 部屋を掘り広げる */
  expandOne(policy: DungeonPolicy = 'balanced'): Chamber | null {
    if (this.chambers.length >= this.maxChambersUnlocked()) return null

    const minFloorY = this.unlockedDepthY() + 0.52
    let best: { parent: Chamber; x: number; floorY: number; rx: number; ry: number; score: number } | null = null

    for (let tries = 0; tries < 260; tries++) {
      // より深い解放済み階層を少し優先しつつ候補を選ぶ
      const parent = this.chambers[Math.floor(this.rand() * this.chambers.length)]
      const dir = this.rand() < 0.5 ? 1 : -1
      const slope = (this.rand() - 0.52) * 2 * NEST_TUNE.maxSlopeRad
      const rx = NEST_TUNE.branchRxMin + this.rand() * NEST_TUNE.branchRxSpan
      const ry = NEST_TUNE.branchRyMin + this.rand() * NEST_TUNE.branchRySpan
      const baseSpan = (parent.rx + rx) * (0.9 + this.rand() * 0.52)
      const dist = Math.max(NEST_TUNE.branchDistMin, Math.min(baseSpan, NEST_TUNE.branchDistMin + NEST_TUNE.branchDistSpan + 0.8))

      const nx = parent.x + dir * Math.cos(slope) * dist
      const ny = parent.floorY + Math.sin(slope) * dist

      if (nx - rx < -NEST_W / 2 + 0.45 || nx + rx > NEST_W / 2 - 0.45) continue
      if (ny + ry > -0.85 || ny < minFloorY) continue

      const f = floorOfY(ny)
      if (f > this.unlockedFloors) continue
      if (this.chambersOnFloor(f) >= FLOOR_SPECS[f - 1].maxChambers) continue

      let tooDeep = false
      let minRatio = Infinity
      for (const other of this.chambers) {
        const dx = (nx - other.x) / (rx + other.rx)
        const dy = (ny + ry * 0.45 - (other.floorY + other.ry * 0.45)) / (ry + other.ry)
        const ratio = Math.hypot(dx, dy)
        if (ratio < NEST_TUNE.minCenterRatio) {
          tooDeep = true
          break
        }
        if (ratio < minRatio) minRatio = ratio
      }
      if (tooDeep) continue

      // 下の解放済み層ほど少し高スコアにして自然に下に広がるように
      const depthBonus = f === this.unlockedFloors ? 1.2 : 0.4
      const score = depthBonus + (minRatio < 1.38 ? 1.5 : 0.8) + this.rand() * 0.9
      if (!best || score > best.score) {
        best = { parent, x: nx, floorY: ny, rx, ry, score }
      }
    }

    if (!best) return null

    const floor = floorOfY(best.floorY)
    const kind = this.pickKindByFloor(floor, policy)
    const torch = this.rand() < 0.75
    const ch = this.addChamber(best.x, best.floorY, best.rx, best.ry, kind, torch)

    const tr = NEST_TUNE.tunnelBranchRMin + this.rand() * NEST_TUNE.tunnelBranchRSpan
    this.addTunnel(best.parent.id, ch.id, best.parent.x, best.parent.floorY + 0.26, ch.x, ch.floorY + 0.26, tr)

    if (this.rand() < 0.4) {
      let nearest: Chamber | null = null
      let bestD = 3.8
      for (const o of this.chambers) {
        if (o.id === ch.id || o.id === best.parent.id) continue
        const dx = Math.abs(o.x - ch.x)
        const dy = Math.abs(o.floorY - ch.floorY)
        const d = Math.hypot(dx, dy)
        if (d < bestD && dy / Math.max(0.4, dx) < 0.65) {
          bestD = d
          nearest = o
        }
      }
      if (nearest) {
        this.addTunnel(ch.id, nearest.id, ch.x, ch.floorY + 0.26, nearest.x, nearest.floorY + 0.26, NEST_TUNE.tunnelShortcutR)
      }
    }

    this.version++
    return ch
  }

  private pickKindByFloor(floor: number, policy: DungeonPolicy): ChamberKind {
    const spec = POLICY_SPEC[policy]
    const pool = floor <= 1 ? spec.shallowPool : floor <= 3 ? spec.midPool : spec.deepPool
    return pool[Math.floor(this.rand() * pool.length)]
  }

  sampleField(x: number, y: number): number {
    let d = 999

    for (const c of this.chambers) {
      if (Math.abs(x - c.x) > c.rx + 1.0) continue
      if (y < c.floorY - 1.0 || y > c.floorY + c.ry + 1.0) continue

      const dx = (x - c.x) / c.rx
      const midY = c.floorY + c.ry * 0.22
      const dy = y >= midY ? (y - midY) / (c.ry * 0.78) : (y - midY) / (c.ry * 0.32)
      let cd = (Math.hypot(dx, dy) - 1.0) * Math.min(c.rx, c.ry * 0.72)
      const floorCut = c.floorY - y
      cd = Math.max(cd, floorCut)
      d = smin(d, cd, NEST_TUNE.sminChamber)
    }

    for (const pt of this.polyTunnels) {
      if (x < pt.minX || x > pt.maxX || y < pt.minY || y > pt.maxY) continue
      let td = 999
      for (let i = 0; i < pt.pts.length - 1; i++) {
        const segD = distSeg(x, y, pt.pts[i][0], pt.pts[i][1], pt.pts[i + 1][0], pt.pts[i + 1][1]) - pt.r
        if (segD < td) td = segD
      }
      d = smin(d, td, NEST_TUNE.sminTunnel)
    }

    const n = (noise2(x * 1.8 + 3.1, y * 1.8 - 2.4) - 0.5) * 0.08 + (noise2(x * 4.1, y * 4.1) - 0.5) * 0.03
    return d + n
  }
}
