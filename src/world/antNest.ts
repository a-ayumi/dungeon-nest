/**
 * ランダム有機「アリの巣」ダンジョンジェネレーター。
 *
 * 本物のアリの巣断面の特徴をそのまま構造化：
 * 1. 地表の小さなアリ塚入口から、くねくね曲がる細い主幹トンネルが斜め下へ伸びる
 * 2. 途中から左右斜め下に細い枝トンネルが分岐し、先に「床は平ら・天井はまるい楕円ドーム型」の小部屋（Chamber）がつく
 * 3. 小部屋は大きさ・高さ・位置がすべてランダム（グリッドに揃わない）
 * 4. 連続 SDF（Smooth-Min 合成）でトンネルと小部屋が自然な土の曲線で滑らかにつながる
 */

export const NEST_W = 13.0
export const NEST_H = 16.0
export const NEST_D = 2.0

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
  /** 部屋中心 X（-NEST_W/2 .. +NEST_W/2） */
  x: number
  /** 部屋の床の Y 座標（-NEST_H .. 0） */
  floorY: number
  /** 横半径 */
  rx: number
  /** 天井の高さ（ドーム高さ） */
  ry: number
  kind: ChamberKind
  torch: boolean
  seed: number
}

export interface Tunnel {
  fromId: number
  toId: number
  /** 2 次ベジェ曲線：p0 -> ctrl -> p1 */
  x0: number
  y0: number
  cx: number
  cy: number
  x1: number
  y1: number
  /** トンネル半径（部屋よりずっと細く 0.28〜0.36） */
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

function makeRng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** 2D バリューノイズ（土壁の自然な凸凹用） */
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

/** 滑らかな最小値（トンネルと小部屋のつなぎ目を丸く溶け込ませる） */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}

/** 点 (px, py) から線分 (ax, ay)-(bx, by) までの距離 */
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

/** 2 次ベジェ曲線を折れ線に分解（SDF 評価を高速かつ正確に） */
interface PolyTunnel {
  pts: [number, number][]
  r: number
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** 部屋と通路のメリハリ調整定数（ここだけ直せば全体の比率が変わる） */
export const NEST_TUNE = {
  entranceRx: 1.38,
  entranceRy: 1.18,
  spineRxMin: 1.55,
  spineRxSpan: 0.55,
  spineRyMin: 1.28,
  spineRySpan: 0.34,
  coreRx: 2.35,
  coreRy: 1.92,
  branchRxMin: 1.25,
  branchRxSpan: 0.62,
  branchRyMin: 1.12,
  branchRySpan: 0.36,
  /** 通路の半径（以前 0.26〜0.34 → 細く 0.15〜0.20 に絞って部屋との差をくっきり） */
  tunnelMainR: 0.19,
  tunnelBranchRMin: 0.16,
  tunnelBranchRSpan: 0.04,
  tunnelShortcutR: 0.15,
  /** トンネルと部屋のつなぎ目の丸み */
  sminChamber: 0.18,
  sminTunnel: 0.14,
} as const

export class AntNest {
  seed: number
  private rand: () => number
  readonly chambers: Chamber[] = []
  readonly tunnels: Tunnel[] = []
  private polyTunnels: PolyTunnel[] = []
  version = 1
  private nextId = 1

  constructor(seed = 2026) {
    this.seed = seed
    this.rand = makeRng(seed)
    this.generateInitial()
  }

  /** シードを変えて全く新しいランダムなアリの巣を作り直す */
  regenerate(newSeed: number) {
    this.seed = newSeed
    this.rand = makeRng(newSeed)
    this.chambers.length = 0
    this.tunnels.length = 0
    this.polyTunnels.length = 0
    this.nextId = 1
    this.generateInitial()
  }

  private generateInitial() {
    // 1. 地表直下の「入口の間」＋地表への細い入口縦穴
    const entX = (this.rand() - 0.5) * 1.4
    const ent = this.addChamber(entX, -2.05, NEST_TUNE.entranceRx, NEST_TUNE.entranceRy, 'entrance', true)
    // 地表のアリ塚（y = +0.25）から入口の間へのくねった細い入口トンネル
    this.addTunnel(0, ent.id, entX + (this.rand() - 0.5) * 0.5, 0.35, entX, ent.floorY + 0.45, NEST_TUNE.tunnelMainR)

    // 2. 主幹トンネルを斜めジグザグに深層まで伸ばしながら、ゆったり大きな部屋を配置
    let cur = ent
    let side = this.rand() < 0.5 ? -1 : 1
    const spineDepths = [-4.4, -7.2, -10.1, -13.1]
    const spineKinds: ChamberKind[] = ['inn', 'mushroom', 'treasury', 'core']

    for (let i = 0; i < spineDepths.length; i++) {
      const targetY = spineDepths[i] + (this.rand() - 0.5) * 0.65
      const stepX = side * (2.3 + this.rand() * 2.2)
      let nx = cur.x + stepX
      const isCore = spineKinds[i] === 'core'
      const rx = isCore ? NEST_TUNE.coreRx : NEST_TUNE.spineRxMin + this.rand() * NEST_TUNE.spineRxSpan
      const ry = isCore ? NEST_TUNE.coreRy : NEST_TUNE.spineRyMin + this.rand() * NEST_TUNE.spineRySpan
      const margin = rx + 0.6
      if (nx < -NEST_W / 2 + margin) {
        nx = -NEST_W / 2 + margin + this.rand() * 0.9
        side = 1
      } else if (nx > NEST_W / 2 - margin) {
        nx = NEST_W / 2 - margin - this.rand() * 0.9
        side = -1
      } else {
        side = -side
      }
      const next = this.addChamber(nx, targetY, rx, ry, spineKinds[i], true)
      this.addTunnel(cur.id, next.id, cur.x, cur.floorY + 0.32, next.x, next.floorY + 0.32, NEST_TUNE.tunnelMainR)
      cur = next
    }

    // 3. 最初の枝分かれ部屋を 4 つ追加
    for (let i = 0; i < 4; i++) {
      this.expandOne()
    }
    this.version++
  }

  private addChamber(x: number, floorY: number, rx: number, ry: number, kind: ChamberKind, torch: boolean): Chamber {
    const c: Chamber = {
      id: this.nextId++,
      x,
      floorY,
      rx,
      ry,
      kind,
      torch,
      seed: Math.floor(this.rand() * 1e7),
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
    // 法線方向へくねっと曲げて自然なアリの巣カーブを作る
    const nx = -dy / len
    const ny = dx / len
    const bend = (this.rand() - 0.5) * Math.min(2.2, len * 0.55)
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
    const segs = 10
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
    return { pts, r: t.r, minX: minX - t.r - 0.5, maxX: maxX + t.r + 0.5, minY: minY - t.r - 0.5, maxY: maxY + t.r + 0.5 }
  }

  /**
   * 既存の部屋から空きスペースを探して、細い枝トンネル＋丸い小部屋を 1 つ掘り広げる！
   * （最大 26 部屋まで有機的に枝分かれして広がる）
   */
  expandOne(): Chamber | null {
    if (this.chambers.length >= 26) return null

    let best: { parent: Chamber; x: number; floorY: number; rx: number; ry: number; score: number } | null = null

    for (let tries = 0; tries < 220; tries++) {
      const parent = this.chambers[Math.floor(this.rand() * this.chambers.length)]
      // 斜め横〜斜め下へランダムな角度・距離で枝を伸ばす（たまに斜め上へも）
      const angle = (this.rand() < 0.5 ? 0 : Math.PI) + (this.rand() - 0.45) * 1.6
      const dist = 2.5 + this.rand() * 2.8
      const nx = parent.x + Math.cos(angle) * dist
      const ny = parent.floorY + Math.sin(angle) * (dist * 0.72) + (this.rand() - 0.5) * 0.8
      const rx = NEST_TUNE.branchRxMin + this.rand() * NEST_TUNE.branchRxSpan
      const ry = NEST_TUNE.branchRyMin + this.rand() * NEST_TUNE.branchRySpan

      // 外枠に近すぎないか
      if (nx - rx < -NEST_W / 2 + 0.45 || nx + rx > NEST_W / 2 - 0.45) continue
      if (ny + ry > -0.85 || ny < -NEST_H + 0.65) continue

      // 他の部屋と重ならないか（土壁の厚みを最低 0.36 マス確保）
      let tooClose = false
      let minDist = Infinity
      for (const other of this.chambers) {
        const dx = (nx - other.x) / (rx + other.rx + 0.36)
        const dy = (ny + ry * 0.45 - (other.floorY + other.ry * 0.45)) / (ry + other.ry + 0.34)
        const d = Math.hypot(dx, dy)
        if (d < 1.0) {
          tooClose = true
          break
        }
        if (d < minDist) minDist = d
      }
      if (tooClose) continue

      // 広がりのバランスが良い候補ほど高スコア
      const score = minDist * 1.2 + this.rand() * 0.8
      if (!best || score > best.score) {
        best = { parent, x: nx, floorY: ny, rx, ry, score }
      }
    }

    if (!best) return null

    const kind = this.pickKindByDepth(best.floorY)
    const torch = this.rand() < 0.65
    const ch = this.addChamber(best.x, best.floorY, best.rx, best.ry, kind, torch)
    const tr = NEST_TUNE.tunnelBranchRMin + this.rand() * NEST_TUNE.tunnelBranchRSpan
    this.addTunnel(best.parent.id, ch.id, best.parent.x, best.parent.floorY + 0.32, ch.x, ch.floorY + 0.32, tr)

    // ときどき近くの別ブランチにも細い抜け道トンネルを繋いで「アリの巣ネットワーク感」を出す
    if (this.rand() < 0.34) {
      let nearest: Chamber | null = null
      let bestD = 4.8
      for (const o of this.chambers) {
        if (o.id === ch.id || o.id === best.parent.id) continue
        const d = Math.hypot(o.x - ch.x, o.floorY - ch.floorY)
        if (d < bestD) {
          bestD = d
          nearest = o
        }
      }
      if (nearest) {
        this.addTunnel(ch.id, nearest.id, ch.x, ch.floorY + 0.32, nearest.x, nearest.floorY + 0.32, NEST_TUNE.tunnelShortcutR)
      }
    }

    this.version++
    return ch
  }

  private pickKindByDepth(floorY: number): ChamberKind {
    if (floorY > -4.6) {
      const pool: ChamberKind[] = ['inn', 'shop', 'onsen', 'mushroom']
      return pool[Math.floor(this.rand() * pool.length)]
    }
    if (floorY > -9.6) {
      const pool: ChamberKind[] = ['mushroom', 'treasury', 'trap', 'onsen', 'crystal']
      return pool[Math.floor(this.rand() * pool.length)]
    }
    const pool: ChamberKind[] = ['crystal', 'treasury', 'trap', 'mushroom']
    return pool[Math.floor(this.rand() * pool.length)]
  }

  /**
   * 連続 SDF：負 = 掘られた空間（穴）、0 = 穴の輪郭、正 = 土壁
   * - 小部屋は「床は平ら・天井はまるい楕円アーチ」
   * - 細いトンネルと大きな小部屋を控えめな smin で滑らかにつなぐ
   */
  sampleField(x: number, y: number): number {
    let d = 999

    // 1. 小部屋（平らな床＋丸いドーム天井）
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

    // 2. くねくね曲がる細いトンネル
    for (const pt of this.polyTunnels) {
      if (x < pt.minX || x > pt.maxX || y < pt.minY || y > pt.maxY) continue
      let td = 999
      for (let i = 0; i < pt.pts.length - 1; i++) {
        const segD = distSeg(x, y, pt.pts[i][0], pt.pts[i][1], pt.pts[i + 1][0], pt.pts[i + 1][1]) - pt.r
        if (segD < td) td = segD
      }
      d = smin(d, td, NEST_TUNE.sminTunnel)
    }

    // 3. 手掘りの土っぽい微細なゆらぎ（細いトンネルが途切れないよう控えめに）
    const n = (noise2(x * 1.8 + 3.1, y * 1.8 - 2.4) - 0.5) * 0.085 + (noise2(x * 4.1, y * 4.1) - 0.5) * 0.035
    return d + n
  }
}
