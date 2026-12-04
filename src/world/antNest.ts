/**
 * ランダム有機「アリの巣」ダンジョンジェネレーター（2 層構造＋浅い短通路＋部屋連結＋多彩な撃退パターン定義）。
 */

export const NEST_W = 13.0
export const NEST_H = 16.0
export const NEST_D = 1.9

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
  frontShallow: ChamberKind[]
  frontDeep: ChamberKind[]
  backPool: ChamberKind[]
}

export const POLICY_SPEC: Record<DungeonPolicy, PolicySpec> = {
  balanced: {
    label: 'バランス',
    desc: '全パターンをバランスよく拡張',
    boostPatterns: [],
    frontShallow: ['inn', 'shop', 'onsen', 'mushroom', 'slime', 'trap'],
    frontDeep: ['trap', 'lava', 'mushroom', 'slime', 'treasury', 'altar', 'crystal', 'boss'],
    backPool: ['altar', 'crystal', 'lava', 'slime', 'trap', 'boss', 'treasury'],
  },
  traps: {
    label: '罠・溶岩',
    desc: '物理罠・溶岩・守護者で素早く撃退（+20%）',
    boostPatterns: ['physical', 'burn', 'boss', 'lure'],
    frontShallow: ['trap', 'treasury', 'lava', 'trap', 'inn'],
    frontDeep: ['trap', 'lava', 'boss', 'treasury', 'trap', 'lava'],
    backPool: ['lava', 'boss', 'trap', 'treasury', 'lava', 'crystal'],
  },
  arcane: {
    label: '毒・魔力',
    desc: '毒胞子・スライム・魔方陣・結晶で高エネルギー回収（+20%）',
    boostPatterns: ['poison', 'dissolve', 'magic', 'drain'],
    frontShallow: ['mushroom', 'slime', 'crystal', 'onsen'],
    frontDeep: ['mushroom', 'slime', 'altar', 'crystal', 'altar', 'crystal'],
    backPool: ['altar', 'crystal', 'slime', 'mushroom', 'altar', 'crystal'],
  },
  hosp: {
    label: 'おもてなし',
    desc: '温泉・宿・売店・宝物庫でゴールド＆まどろみ回収（+20%）',
    boostPatterns: ['soothe', 'trade', 'lure'],
    frontShallow: ['onsen', 'inn', 'shop', 'onsen', 'treasury'],
    frontDeep: ['onsen', 'treasury', 'shop', 'inn', 'crystal', 'slime'],
    backPool: ['onsen', 'treasury', 'crystal', 'altar', 'onsen'],
  },
}

export interface ChamberSpec {
  name: string
  pattern: HarvestPattern
  /** 侵入者へのダメージ（0 = 戦闘なしのおもてなし搾取） */
  dmg: number
  /** 部屋を通過・滞在した時に吸い取るエネルギー */
  energy: number
  /** 部屋を通過・滞在した時に稼ぐゴールド */
  gold: number
  /** エフェクト色 */
  fxColor: string
  /** 撃退・搾取ログの動詞 */
  actionText: string
}

export const CHAMBER_SPEC: Record<ChamberKind, ChamberSpec> = {
  entrance: { name: '入口の間', pattern: 'none', dmg: 0, energy: 2, gold: 0, fxColor: '#ffd27a', actionText: '迷宮へ足を踏み入れた' },
  inn: { name: '地下宿', pattern: 'trade', dmg: 8, energy: 8, gold: 16, fxColor: '#ffbe6b', actionText: '宿で休む間に魔力をそっと搾取' },
  shop: { name: '迷宮売店', pattern: 'trade', dmg: 6, energy: 6, gold: 20, fxColor: '#ffd24c', actionText: 'ポーション販売で稼ぎを回収' },
  onsen: { name: 'まどろみ温泉', pattern: 'soothe', dmg: 14, energy: 16, gold: 14, fxColor: '#66f0e6', actionText: '温泉で油断させて魔力を吸収' },
  mushroom: { name: '毒キノコ畑', pattern: 'poison', dmg: 26, energy: 18, gold: 4, fxColor: '#76f0a8', actionText: '毒胞子で体力をじわじわ削った' },
  slime: { name: 'スライム沼', pattern: 'dissolve', dmg: 28, energy: 24, gold: 10, fxColor: '#66f06e', actionText: '粘液の沼で装備ごと魔力を溶解回収' },
  treasury: { name: '誘惑の宝物庫', pattern: 'lure', dmg: 30, energy: 20, gold: 12, fxColor: '#ffd24c', actionText: '宝箱トラップで欲張り侵入者を撃退' },
  trap: { name: '刃とトゲの罠', pattern: 'physical', dmg: 38, energy: 22, gold: 6, fxColor: '#ff665c', actionText: 'トゲと振り子刃で直撃ダメージ' },
  lava: { name: '灼熱の溶岩だまり', pattern: 'burn', dmg: 42, energy: 28, gold: 6, fxColor: '#ff7038', actionText: '噴き上がる溶岩で焼き払い熱エネルギー化' },
  crystal: { name: '魔力結晶洞', pattern: 'drain', dmg: 24, energy: 30, gold: 6, fxColor: '#7ceeff', actionText: '共鳴クリスタルで魔力を直接吸収' },
  altar: { name: '召喚の魔方陣', pattern: 'magic', dmg: 34, energy: 28, gold: 8, fxColor: '#c88cff', actionText: '魔方陣の術式で迎撃・魔力変換' },
  boss: { name: '守護者の間', pattern: 'boss', dmg: 52, energy: 40, gold: 22, fxColor: '#ff486a', actionText: '深層守護者の大剣が一閃・大量エネルギー放出' },
  core: { name: 'ダンジョンコア', pattern: 'magic', dmg: 48, energy: 36, gold: 10, fxColor: '#d8a6ff', actionText: 'コア防衛波で侵入者を返り討ち' },
}

export const CHAMBER_LEVEL_MUL = [1, 1, 1.25, 1.55] as const

export interface Chamber {
  id: number
  layer: 0 | 1
  x: number
  floorY: number
  rx: number
  ry: number
  kind: ChamberKind
  torch: boolean
  hasPortal: boolean
  seed: number
  /** 部屋の熟練ランク（1〜3：撃退・稼働で自動ランクアップ） */
  level: 1 | 2 | 3
  xp: number
  kills: number
}

/** 部屋に経験値を加算し、ランクアップしたら true を返す */
export function grantChamberXp(ch: Chamber, amount: number, killed: boolean): boolean {
  ch.xp += amount
  if (killed) ch.kills++
  const prev = ch.level
  if (ch.xp >= 10) ch.level = 3
  else if (ch.xp >= 4) ch.level = 2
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
  entranceRx: 1.45,
  entranceRy: 1.18,
  spineRxMin: 1.55,
  spineRxSpan: 0.55,
  spineRyMin: 1.24,
  spineRySpan: 0.34,
  coreRx: 2.35,
  coreRy: 1.9,
  branchRxMin: 1.25,
  branchRxSpan: 0.62,
  branchRyMin: 1.1,
  branchRySpan: 0.36,
  tunnelMainR: 0.18,
  tunnelBranchRMin: 0.15,
  tunnelBranchRSpan: 0.04,
  tunnelShortcutR: 0.14,
  maxSlopeRad: 0.42,
  branchDistMin: 1.85,
  branchDistSpan: 1.25,
  minCenterRatio: 0.76,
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

/** 2 次ベジェ曲線上の点列を返す（侵入者がトンネルに沿って歩くため） */
export function sampleTunnelCurve(t: Tunnel, reverse: boolean, steps = 8): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []
  for (let i = 0; i <= steps; i++) {
    const u = reverse ? 1 - i / steps : i / steps
    const inv = 1 - u
    out.push({
      x: inv * inv * t.x0 + 2 * inv * u * t.cx + u * u * t.x1,
      y: inv * inv * t.y0 + 2 * inv * u * t.cy + u * u * t.y1 - 0.16,
    })
  }
  return out
}

export class AntLayer {
  readonly chambers: Chamber[] = []
  readonly tunnels: Tunnel[] = []
  private polyTunnels: PolyTunnel[] = []
  private nextId = 1

  constructor(
    readonly layerIndex: 0 | 1,
    private rand: () => number,
  ) {}

  reset(rand: () => number) {
    this.rand = rand
    this.chambers.length = 0
    this.tunnels.length = 0
    this.polyTunnels.length = 0
    this.nextId = 1
  }

  chamberById(id: number): Chamber | undefined {
    return this.chambers.find((c) => c.id === id)
  }

  /** 指定部屋からトンネルで繋がっている隣接部屋一覧 */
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

  addChamber(
    x: number,
    floorY: number,
    rx: number,
    ry: number,
    kind: ChamberKind,
    torch: boolean,
    hasPortal = false,
  ): Chamber {
    const c: Chamber = {
      id: this.nextId++,
      layer: this.layerIndex,
      x,
      floorY,
      rx,
      ry,
      kind,
      torch,
      hasPortal,
      seed: Math.floor(this.rand() * 1e7),
      level: 1,
      xp: 0,
      kills: 0,
    }
    this.chambers.push(c)
    return c
  }

  addTunnel(fromId: number, toId: number, x0: number, y0: number, x1: number, y1: number, r: number) {
    const mx = (x0 + x1) * 0.5
    const my = (y0 + y1) * 0.5
    const dx = x1 - x0
    const dy = y1 - y0
    const len = Math.hypot(dx, dy) || 1
    const nx = -dy / len
    const ny = dx / len
    const bend = (this.rand() - 0.5) * Math.min(0.65, len * 0.24)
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

  expandOne(policy: DungeonPolicy = 'balanced'): Chamber | null {
    if (this.chambers.length >= 22) return null

    let best: { parent: Chamber; x: number; floorY: number; rx: number; ry: number; score: number } | null = null

    for (let tries = 0; tries < 240; tries++) {
      const parent = this.chambers[Math.floor(this.rand() * this.chambers.length)]
      const dir = this.rand() < 0.5 ? 1 : -1
      const slope = (this.rand() - 0.56) * 2 * NEST_TUNE.maxSlopeRad
      const rx = NEST_TUNE.branchRxMin + this.rand() * NEST_TUNE.branchRxSpan
      const ry = NEST_TUNE.branchRyMin + this.rand() * NEST_TUNE.branchRySpan
      const baseSpan = (parent.rx + rx) * (0.85 + this.rand() * 0.52)
      const dist = Math.max(NEST_TUNE.branchDistMin, Math.min(baseSpan, NEST_TUNE.branchDistMin + NEST_TUNE.branchDistSpan + 0.8))

      const nx = parent.x + dir * Math.cos(slope) * dist
      const ny = parent.floorY + Math.sin(slope) * dist

      if (nx - rx < -NEST_W / 2 + 0.4 || nx + rx > NEST_W / 2 - 0.4) continue
      if (ny + ry > -0.9 || ny < -NEST_H + 0.65) continue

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

      const score = (minRatio < 1.35 ? 2.0 : 1.0) + minRatio * 0.4 + this.rand() * 0.9
      if (!best || score > best.score) {
        best = { parent, x: nx, floorY: ny, rx, ry, score }
      }
    }

    if (!best) return null

    const kind = this.pickKindByPolicy(best.floorY, policy)
    const torch = this.rand() < 0.72
    const ch = this.addChamber(best.x, best.floorY, best.rx, best.ry, kind, torch)

    const tr = NEST_TUNE.tunnelBranchRMin + this.rand() * NEST_TUNE.tunnelBranchRSpan
    this.addTunnel(best.parent.id, ch.id, best.parent.x, best.parent.floorY + 0.28, ch.x, ch.floorY + 0.28, tr)

    if (this.rand() < 0.45) {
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
        this.addTunnel(ch.id, nearest.id, ch.x, ch.floorY + 0.28, nearest.x, nearest.floorY + 0.28, NEST_TUNE.tunnelShortcutR)
      }
    }

    return ch
  }

  private pickKindByPolicy(floorY: number, policy: DungeonPolicy): ChamberKind {
    const spec = POLICY_SPEC[policy]
    if (this.layerIndex === 1) {
      const pool = spec.backPool
      return pool[Math.floor(this.rand() * pool.length)]
    }
    const pool = floorY > -5.6 ? spec.frontShallow : spec.frontDeep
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

    const n = (noise2(x * 1.8 + 3.1 + this.layerIndex * 11, y * 1.8 - 2.4) - 0.5) * 0.08 + (noise2(x * 4.1, y * 4.1) - 0.5) * 0.03
    return d + n
  }
}

export class AntNest {
  seed: number
  private rand: () => number
  readonly layers: [AntLayer, AntLayer]
  version = 1
  private nextExpandLayer: 0 | 1 = 0

  constructor(seed = 2026) {
    this.seed = seed
    this.rand = makeRng(seed)
    this.layers = [new AntLayer(0, this.rand), new AntLayer(1, this.rand)]
    this.generateInitial()
  }

  get front() {
    return this.layers[0]
  }
  get back() {
    return this.layers[1]
  }

  coreChamber(): Chamber {
    return this.back.chambers.find((c) => c.kind === 'core') ?? this.back.chambers[0] ?? this.front.chambers[0]
  }

  totalChambers() {
    return this.front.chambers.length + this.back.chambers.length
  }

  totalTunnels() {
    return this.front.tunnels.length + this.back.tunnels.length
  }

  regenerate(newSeed: number, policy: DungeonPolicy = 'balanced') {
    this.seed = newSeed
    this.rand = makeRng(newSeed)
    this.front.reset(this.rand)
    this.back.reset(this.rand)
    this.nextExpandLayer = 0
    this.generateInitial(policy)
  }

  private generateInitial(policy: DungeonPolicy = 'balanced') {
    const entX = (this.rand() - 0.5) * 1.6
    const ent = this.front.addChamber(entX, -2.0, NEST_TUNE.entranceRx, NEST_TUNE.entranceRy, 'entrance', true, false)
    this.front.addTunnel(0, ent.id, entX + (this.rand() - 0.5) * 0.35, 0.35, entX, ent.floorY + 0.45, NEST_TUNE.tunnelMainR)

    let cur = ent
    let dir = this.rand() < 0.5 ? -1 : 1
    // 最初から溶岩・スライム沼・結晶洞・罠・温泉・魔方陣が揃うように配置！
    const frontKinds: ChamberKind[] = ['inn', 'trap', 'slime', 'crystal', 'lava', 'treasury']
    for (let i = 0; i < frontKinds.length; i++) {
      const rx = NEST_TUNE.spineRxMin + this.rand() * NEST_TUNE.spineRxSpan
      const ry = NEST_TUNE.spineRyMin + this.rand() * NEST_TUNE.spineRySpan
      let nx = cur.x + dir * (2.4 + this.rand() * 1.2)
      const margin = rx + 0.5
      if (nx < -NEST_W / 2 + margin) {
        dir = 1
        nx = cur.x + dir * (2.4 + this.rand() * 1.1)
      } else if (nx > NEST_W / 2 - margin) {
        dir = -1
        nx = cur.x + dir * (2.4 + this.rand() * 1.1)
      } else if (this.rand() < 0.42) {
        dir = -dir
      }
      nx = Math.max(-NEST_W / 2 + margin, Math.min(NEST_W / 2 - margin, nx))
      const ny = cur.floorY - (1.45 + this.rand() * 0.45)
      if (ny < -NEST_H + 0.9) break
      const portal = i === 1 || i === 3 || i === 5
      const next = this.front.addChamber(nx, ny, rx, ry, frontKinds[i], true, portal)
      this.front.addTunnel(cur.id, next.id, cur.x, cur.floorY + 0.28, next.x, next.floorY + 0.28, NEST_TUNE.tunnelMainR)
      cur = next
    }

    for (let i = 0; i < 4; i++) this.front.expandOne(policy)

    // 奥の層（Layer 1）：連絡口の裏から広がる秘密の深層ダンジョン＋守護者の間＋巨大コア広間
    const portalHosts = this.front.chambers.filter((c) => c.hasPortal)
    const backAnchors: Chamber[] = []
    const backStarterKinds: ChamberKind[] = ['onsen', 'altar', 'boss']
    portalHosts.forEach((host, idx) => {
      const rx = NEST_TUNE.spineRxMin + this.rand() * 0.45
      const ry = NEST_TUNE.spineRyMin + this.rand() * 0.3
      const ch = this.back.addChamber(
        host.x + (this.rand() - 0.5) * 0.4,
        host.floorY,
        rx,
        ry,
        backStarterKinds[idx % backStarterKinds.length],
        true,
        true,
      )
      backAnchors.push(ch)
    })

    const coreX = (this.rand() - 0.5) * 4.2
    const coreY = -13.6 + (this.rand() - 0.5) * 0.7
    const core = this.back.addChamber(coreX, coreY, NEST_TUNE.coreRx, NEST_TUNE.coreRy, 'core', true, false)
    if (backAnchors.length) {
      const last = backAnchors[backAnchors.length - 1]
      const midX = (last.x + core.x) * 0.5 + (this.rand() < 0.5 ? -1.4 : 1.4)
      const clampedMidX = Math.max(-NEST_W / 2 + 1.9, Math.min(NEST_W / 2 - 1.9, midX))
      const midY = (last.floorY + core.floorY) * 0.5
      const mid = this.back.addChamber(clampedMidX, midY, 1.5, 1.25, 'crystal', true, false)
      this.back.addTunnel(last.id, mid.id, last.x, last.floorY + 0.28, mid.x, mid.floorY + 0.28, NEST_TUNE.tunnelMainR)
      this.back.addTunnel(mid.id, core.id, mid.x, mid.floorY + 0.28, core.x, core.floorY + 0.28, NEST_TUNE.tunnelMainR)
    }

    for (let i = 0; i < backAnchors.length - 1; i++) {
      const a = backAnchors[i]
      const b = backAnchors[i + 1]
      const dy = Math.abs(b.floorY - a.floorY)
      const dx = Math.abs(b.x - a.x)
      if (dy > 1.6 && dx < dy * 1.4) {
        const shift = (a.x > 0 ? -1 : 1) * (2.6 + this.rand() * 0.8)
        const mx = Math.max(-NEST_W / 2 + 1.8, Math.min(NEST_W / 2 - 1.8, (a.x + b.x) * 0.5 + shift))
        const my = (a.floorY + b.floorY) * 0.5
        const relay = this.back.addChamber(mx, my, 1.4, 1.18, 'lava', true, false)
        this.back.addTunnel(a.id, relay.id, a.x, a.floorY + 0.28, relay.x, relay.floorY + 0.28, NEST_TUNE.tunnelMainR)
        this.back.addTunnel(relay.id, b.id, relay.x, relay.floorY + 0.28, b.x, b.floorY + 0.28, NEST_TUNE.tunnelMainR)
      } else {
        this.back.addTunnel(a.id, b.id, a.x, a.floorY + 0.28, b.x, b.floorY + 0.28, NEST_TUNE.tunnelMainR)
      }
    }
    for (let i = 0; i < 4; i++) this.back.expandOne(policy)

    this.version++
  }

  expandOne(layerIdx?: 0 | 1, policy: DungeonPolicy = 'balanced'): Chamber | null {
    const target = layerIdx ?? this.nextExpandLayer
    let ch = this.layers[target].expandOne(policy)
    if (!ch && layerIdx === undefined) {
      const other: 0 | 1 = target === 0 ? 1 : 0
      ch = this.layers[other].expandOne(policy)
    }
    if (layerIdx === undefined) this.nextExpandLayer = this.nextExpandLayer === 0 ? 1 : 0
    if (ch) this.version++
    return ch
  }
}
