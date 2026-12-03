/**
 * ランダム有機「アリの巣」ダンジョンジェネレーター（2 層スライス＋浅い短通路＋部屋連結対応）。
 *
 * - 手前層（layer 0）と奥の層（layer 1）の 2 層構造（縦に割って奥の層を覗ける！）
 * - 通路は「浅い角度・短い距離」で部屋どうしを繋ぐ
 * - 隣り合う部屋どうしが直接くっついて連なる（複合広間）ことも許容し、密度の高いアリの巣を作る
 * - 手前層と奥の層は「奥行き連絡口（Portal）」で繋がる
 */

export const NEST_W = 13.0
export const NEST_H = 16.0
/** 1 層あたりの奥行き厚み（2 層合わせて NEST_D * 2） */
export const NEST_D = 1.9

export type ChamberKind =
  | 'entrance'
  | 'inn'
  | 'shop'
  | 'onsen'
  | 'mushroom'
  | 'treasury'
  | 'trap'
  | 'crystal'
  | 'core'

export interface Chamber {
  id: number
  layer: 0 | 1
  x: number
  floorY: number
  rx: number
  ry: number
  kind: ChamberKind
  torch: boolean
  /** 奥の層（または手前層）へ抜ける奥行き連絡口があるか */
  hasPortal: boolean
  seed: number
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

export const CHAMBER_NAME: Record<ChamberKind, string> = {
  entrance: '入口の間',
  inn: '地下宿',
  shop: '売店',
  onsen: '地下温泉',
  mushroom: 'キノコ畑',
  treasury: '宝物庫',
  trap: '罠の巣穴',
  crystal: '結晶洞',
  core: 'ダンジョンコア',
}

/** 部屋・通路・角度の調整定数（ここだけ変えれば全体のバランスが 1 行で変わる） */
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
  /** 通路の半径（細くキュッと絞る） */
  tunnelMainR: 0.18,
  tunnelBranchRMin: 0.15,
  tunnelBranchRSpan: 0.04,
  tunnelShortcutR: 0.14,
  /** 浅い角度の短い通路：水平から最大 ±24°、距離 1.8〜3.0 */
  maxSlopeRad: 0.42, // 約 24°
  branchDistMin: 1.85,
  branchDistSpan: 1.25,
  /** 部屋どうしの重なり許容（0.76 未満だけ禁止 → 隣り合う部屋が自然にくっついて連なる！） */
  minCenterRatio: 0.76,
  /** トンネルと部屋のつなぎ目の丸み */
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

/** 1 層分（手前層 or 奥の層）のアリの巣 */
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
    // 短い通路なので曲げ幅も控えめにしてスッキリした浅いスロープにする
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

  /**
   * 既存の部屋から「浅い角度・短い距離」で新しい部屋を 1 つ掘り広げる。
   * 部屋と部屋が直接くっついて連なるのも OK！
   */
  expandOne(): Chamber | null {
    if (this.chambers.length >= 22) return null

    let best: { parent: Chamber; x: number; floorY: number; rx: number; ry: number; score: number } | null = null

    for (let tries = 0; tries < 240; tries++) {
      const parent = this.chambers[Math.floor(this.rand() * this.chambers.length)]
      // 左右方向へ「浅い角度（±24°）」で短く伸ばす
      const dir = this.rand() < 0.5 ? 1 : -1
      const slope = (this.rand() - 0.56) * 2 * NEST_TUNE.maxSlopeRad
      const rx = NEST_TUNE.branchRxMin + this.rand() * NEST_TUNE.branchRxSpan
      const ry = NEST_TUNE.branchRyMin + this.rand() * NEST_TUNE.branchRySpan
      // 部屋どうしがくっついたり、短い通路で繋がる距離（中心間距離 = 半径和の 0.85〜1.35 倍）
      const baseSpan = (parent.rx + rx) * (0.85 + this.rand() * 0.52)
      const dist = Math.max(NEST_TUNE.branchDistMin, Math.min(baseSpan, NEST_TUNE.branchDistMin + NEST_TUNE.branchDistSpan + 0.8))

      const nx = parent.x + dir * Math.cos(slope) * dist
      const ny = parent.floorY + Math.sin(slope) * dist

      if (nx - rx < -NEST_W / 2 + 0.4 || nx + rx > NEST_W / 2 - 0.4) continue
      if (ny + ry > -0.9 || ny < -NEST_H + 0.65) continue

      // 部屋と部屋が直接くっつくのは OK（中心が深く重なりすぎるのだけ防ぐ）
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

      // ほどよく近接（くっつく〜短い通路）している候補を高評価
      const score = (minRatio < 1.35 ? 2.0 : 1.0) + minRatio * 0.4 + this.rand() * 0.9
      if (!best || score > best.score) {
        best = { parent, x: nx, floorY: ny, rx, ry, score }
      }
    }

    if (!best) return null

    const kind = this.pickKindByDepth(best.floorY)
    const torch = this.rand() < 0.65
    const ch = this.addChamber(best.x, best.floorY, best.rx, best.ry, kind, torch)

    // 部屋どうしが少し離れているときは細い短通路で繋ぐ（すでにくっついていれば不要でも軽く繋いで確実に開通）
    const tr = NEST_TUNE.tunnelBranchRMin + this.rand() * NEST_TUNE.tunnelBranchRSpan
    this.addTunnel(best.parent.id, ch.id, best.parent.x, best.parent.floorY + 0.28, ch.x, ch.floorY + 0.28, tr)

    // すぐ近くに別の部屋があれば浅い角度の短い抜け道で繋ぐ
    if (this.rand() < 0.45) {
      let nearest: Chamber | null = null
      let bestD = 3.8
      for (const o of this.chambers) {
        if (o.id === ch.id || o.id === best.parent.id) continue
        const dx = Math.abs(o.x - ch.x)
        const dy = Math.abs(o.floorY - ch.floorY)
        const d = Math.hypot(dx, dy)
        // 角度が浅い（傾き 0.65 以下）近隣だけ結ぶ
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

  private pickKindByDepth(floorY: number): ChamberKind {
    if (this.layerIndex === 1) {
      // 奥の層は秘密の温泉・宝物庫・結晶洞・キノコ畑が多め
      if (floorY > -5.5) {
        const pool: ChamberKind[] = ['onsen', 'inn', 'mushroom', 'shop']
        return pool[Math.floor(this.rand() * pool.length)]
      }
      const pool: ChamberKind[] = ['treasury', 'crystal', 'onsen', 'trap', 'mushroom']
      return pool[Math.floor(this.rand() * pool.length)]
    }
    if (floorY > -4.8) {
      const pool: ChamberKind[] = ['inn', 'shop', 'onsen', 'mushroom']
      return pool[Math.floor(this.rand() * pool.length)]
    }
    if (floorY > -9.8) {
      const pool: ChamberKind[] = ['mushroom', 'treasury', 'trap', 'onsen', 'crystal']
      return pool[Math.floor(this.rand() * pool.length)]
    }
    const pool: ChamberKind[] = ['crystal', 'treasury', 'trap', 'mushroom']
    return pool[Math.floor(this.rand() * pool.length)]
  }

  /** 連続 SDF（負 = 掘られた穴、正 = 土壁） */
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

/** 手前層（0）＋奥の層（1）の 2 層をまとめて管理するアリの巣 */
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

  totalChambers() {
    return this.front.chambers.length + this.back.chambers.length
  }

  totalTunnels() {
    return this.front.tunnels.length + this.back.tunnels.length
  }

  regenerate(newSeed: number) {
    this.seed = newSeed
    this.rand = makeRng(newSeed)
    this.front.reset(this.rand)
    this.back.reset(this.rand)
    this.nextExpandLayer = 0
    this.generateInitial()
  }

  private generateInitial() {
    // --- 1. 手前層（Layer 0）：緩い段差で横に連なりながら下へ降りるアリの巣 ---
    const entX = (this.rand() - 0.5) * 1.6
    const ent = this.front.addChamber(entX, -2.0, NEST_TUNE.entranceRx, NEST_TUNE.entranceRy, 'entrance', true, false)
    this.front.addTunnel(0, ent.id, entX + (this.rand() - 0.5) * 0.35, 0.35, entX, ent.floorY + 0.45, NEST_TUNE.tunnelMainR)

    // 浅い角度の短い階段状スロープで 5 段（左右に短く振りながら緩やかに降りる）
    let cur = ent
    let dir = this.rand() < 0.5 ? -1 : 1
    const frontKinds: ChamberKind[] = ['inn', 'shop', 'mushroom', 'treasury', 'onsen', 'trap']
    for (let i = 0; i < frontKinds.length; i++) {
      const rx = NEST_TUNE.spineRxMin + this.rand() * NEST_TUNE.spineRxSpan
      const ry = NEST_TUNE.spineRyMin + this.rand() * NEST_TUNE.spineRySpan
      // 横へ短く移動しつつ、Y は浅い角度で 1.4〜1.9 だけ下がる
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

    // 手前層に横連結の枝部屋を 4 つ追加
    for (let i = 0; i < 4; i++) this.front.expandOne()

    // --- 2. 奥の層（Layer 1）：手前層の連絡口（Portal）の裏から広がる秘密の奥ダンジョン！ ---
    const portalHosts = this.front.chambers.filter((c) => c.hasPortal)
    const backAnchors: Chamber[] = []
    const backStarterKinds: ChamberKind[] = ['onsen', 'treasury', 'crystal']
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

    // 奥の層の最深部に巨大な「ダンジョンコア広間」を配置し、最寄りの奥部屋から浅い短通路で繋ぐ
    const coreX = (this.rand() - 0.5) * 4.2
    const coreY = -13.6 + (this.rand() - 0.5) * 0.7
    const core = this.back.addChamber(coreX, coreY, NEST_TUNE.coreRx, NEST_TUNE.coreRy, 'core', true, false)
    if (backAnchors.length) {
      const last = backAnchors[backAnchors.length - 1]
      // 中継部屋を 1 つ挟んで浅い角度の短い通路にする
      const midX = (last.x + core.x) * 0.5 + (this.rand() < 0.5 ? -1.4 : 1.4)
      const clampedMidX = Math.max(-NEST_W / 2 + 1.9, Math.min(NEST_W / 2 - 1.9, midX))
      const midY = (last.floorY + core.floorY) * 0.5
      const mid = this.back.addChamber(clampedMidX, midY, 1.5, 1.25, 'crystal', true, false)
      this.back.addTunnel(last.id, mid.id, last.x, last.floorY + 0.28, mid.x, mid.floorY + 0.28, NEST_TUNE.tunnelMainR)
      this.back.addTunnel(mid.id, core.id, mid.x, mid.floorY + 0.28, core.x, core.floorY + 0.28, NEST_TUNE.tunnelMainR)
    }

    // 奥の層のアンカーどうしは、急な縦穴にならないよう左右にずれた中継部屋を挟んで浅い角度で結ぶ
    for (let i = 0; i < backAnchors.length - 1; i++) {
      const a = backAnchors[i]
      const b = backAnchors[i + 1]
      const dy = Math.abs(b.floorY - a.floorY)
      const dx = Math.abs(b.x - a.x)
      if (dy > 1.6 && dx < dy * 1.4) {
        const shift = (a.x > 0 ? -1 : 1) * (2.6 + this.rand() * 0.8)
        const mx = Math.max(-NEST_W / 2 + 1.8, Math.min(NEST_W / 2 - 1.8, (a.x + b.x) * 0.5 + shift))
        const my = (a.floorY + b.floorY) * 0.5
        const relay = this.back.addChamber(mx, my, 1.4, 1.18, 'mushroom', true, false)
        this.back.addTunnel(a.id, relay.id, a.x, a.floorY + 0.28, relay.x, relay.floorY + 0.28, NEST_TUNE.tunnelMainR)
        this.back.addTunnel(relay.id, b.id, relay.x, relay.floorY + 0.28, b.x, b.floorY + 0.28, NEST_TUNE.tunnelMainR)
      } else {
        this.back.addTunnel(a.id, b.id, a.x, a.floorY + 0.28, b.x, b.floorY + 0.28, NEST_TUNE.tunnelMainR)
      }
    }
    for (let i = 0; i < 4; i++) this.back.expandOne()

    this.version++
  }

  /** 手前層・奥の層を交互に（または指定層を）1 部屋掘り広げる */
  expandOne(layerIdx?: 0 | 1): Chamber | null {
    const target = layerIdx ?? this.nextExpandLayer
    let ch = this.layers[target].expandOne()
    if (!ch && layerIdx === undefined) {
      const other: 0 | 1 = target === 0 ? 1 : 0
      ch = this.layers[other].expandOne()
    }
    if (layerIdx === undefined) this.nextExpandLayer = this.nextExpandLayer === 0 ? 1 : 0
    if (ch) this.version++
    return ch
  }
}
