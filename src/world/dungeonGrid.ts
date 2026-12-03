/**
 * スマホ縦長画面＆アリの巣観察ケース型の 3D ダンジョングリッド。
 *
 * - 奥行きを「1 層（z = 0 の立体スライス）」にすることで、3D の立体感を保ちながら
 *   前後の重なりゼロ・上下 5 階層（B1F〜B5F）の関係が一目でわかる構造にする。
 * - 横幅 GRID_W = 9 × 深さ GRID_FLOORS = 5（B1F 浅層 〜 B5F 最深部）
 * - 「細いトンネル（corridor / shaft）を伸ばし、その先に丸い小部屋（チェンバー）をくり抜く」
 *   アリの巣らしい自動拡張ロジック。
 */

export const GRID_W = 9
export const GRID_FLOORS = 5
export const CELL_W = 1.65
export const FLOOR_H = 2.05
/** アリの巣断面の奥行き厚み（手前 z = +NEST_DEPTH/2 がガラス断面、奥 z = -NEST_DEPTH/2 が奥壁） */
export const NEST_DEPTH = 2.1
/** 地上ブロックの横幅（地下アリの巣とぴったり揃う） */
export const BLOCK_W = GRID_W * CELL_W
/** 地上ブロックの奥行き（手前の断面エッジから奥へ PULSAR の森と城が広がる） */
export const BLOCK_D = 12.2
/** 断面の前端 Z 座標（地上と地下の前面エッジを揃える） */
export const FRONT_Z = NEST_DEPTH / 2

export type CellKind =
  | 'solid'
  | 'corridor'
  | 'shaft'
  | 'entrance'
  | 'inn'
  | 'shop'
  | 'onsen'
  | 'mushroom'
  | 'treasury'
  | 'trap'
  | 'core'

export type Policy = 'dig' | 'hospitality' | 'castle' | 'defense'

export interface DungeonCell {
  gx: number // 0 .. GRID_W - 1
  gy: number // 0 = B1F .. 4 = B5F
  kind: CellKind
  torch: boolean
  seed: number
}

export interface DigTarget {
  gx: number
  gy: number
  nextKind: CellKind
}

export const ROOM_NAME: Record<CellKind, string> = {
  solid: '土壁',
  corridor: 'よこ穴',
  shaft: 'たて穴',
  entrance: '入口ホール',
  inn: '地下宿',
  shop: '売店',
  onsen: '地下温泉',
  mushroom: 'キノコ畑',
  treasury: '宝物庫',
  trap: '罠の巣穴',
  core: 'ダンジョンコア',
}

/** セル座標 (gx, gy) → ワールド座標（巣穴の床面中心、z = 0） */
export function cellToWorld(gx: number, gy: number): { x: number; y: number; z: number } {
  const halfX = (GRID_W - 1) / 2
  return {
    x: (gx - halfX) * CELL_W,
    y: -(gy + 1) * FLOOR_H + 0.24,
    z: 0,
  }
}

export class DungeonGrid {
  readonly cells: DungeonCell[] = []
  private rngState = 2026
  version = 1

  constructor(seed = 2026) {
    this.rngState = seed
    for (let gy = 0; gy < GRID_FLOORS; gy++) {
      for (let gx = 0; gx < GRID_W; gx++) {
        this.cells.push({
          gx,
          gy,
          kind: 'solid',
          torch: false,
          seed: ((gx * 73856093) ^ (gy * 19349663) ^ 0x9e3779b9) >>> 0,
        })
      }
    }
    this.initStarterNest()
  }

  private rand() {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0
    return this.rngState / 4294967296
  }

  inBounds(gx: number, gy: number) {
    return gx >= 0 && gx < GRID_W && gy >= 0 && gy < GRID_FLOORS
  }

  at(gx: number, gy: number): DungeonCell | null {
    if (!this.inBounds(gx, gy)) return null
    return this.cells[gy * GRID_W + gx]
  }

  isOpen(gx: number, gy: number): boolean {
    const c = this.at(gx, gy)
    return !!c && c.kind !== 'solid'
  }

  /**
   * 初期状態のアリの巣（B1F〜B3F に有機的に枝分かれした巣穴。B4F〜B5F へさらに自動で伸びていく）
   */
  private initStarterNest() {
    const cx = Math.floor(GRID_W / 2) // 4

    // B1F（浅層：おもてなしゾーン）
    this.carve(cx, 0, 'entrance', true)
    this.carve(cx - 1, 0, 'corridor', false)
    this.carve(cx - 2, 0, 'inn', true)
    this.carve(cx + 1, 0, 'corridor', false)
    this.carve(cx + 2, 0, 'shop', true)
    this.carve(cx + 3, 0, 'onsen', true)

    // B1F → B2F への縦穴（左寄りにずらしてアリの巣らしいクネクネ動線）
    this.carve(cx - 1, 0, 'shaft', false)
    this.carve(cx - 1, 1, 'shaft', true)

    // B2F（中層：生態系＆宝＆罠）
    this.carve(cx - 2, 1, 'corridor', false)
    this.carve(cx - 3, 1, 'mushroom', true)
    this.carve(cx, 1, 'corridor', false)
    this.carve(cx + 1, 1, 'trap', false)
    this.carve(cx + 2, 1, 'treasury', true)

    // B2F → B3F への縦穴（右寄り）
    this.carve(cx + 1, 1, 'shaft', false)
    this.carve(cx + 1, 2, 'shaft', true)
    this.carve(cx, 2, 'corridor', false)
    this.carve(cx - 1, 2, 'core', true)
    this.carve(cx + 2, 2, 'trap', false)
  }

  carve(gx: number, gy: number, kind: CellKind, torch = false) {
    const c = this.at(gx, gy)
    if (!c) return
    c.kind = kind
    c.torch = torch
    if (kind === 'shaft' && gy > 0) {
      const above = this.at(gx, gy - 1)
      if (above && above.kind === 'corridor') above.kind = 'shaft'
    }
    this.version++
  }

  openCount() {
    let n = 0
    for (const c of this.cells) if (c.kind !== 'solid') n++
    return n
  }

  roomCount() {
    let n = 0
    for (const c of this.cells) {
      if (c.kind !== 'solid' && c.kind !== 'corridor' && c.kind !== 'shaft') n++
    }
    return n
  }

  openCells(): DungeonCell[] {
    return this.cells.filter((c) => c.kind !== 'solid')
  }

  /** 歩ける隣接セル（左右 + 縦穴による上下） */
  neighbors(gx: number, gy: number): DungeonCell[] {
    const cur = this.at(gx, gy)
    if (!cur || cur.kind === 'solid') return []
    const out: DungeonCell[] = []
    for (const dx of [-1, 1]) {
      const n = this.at(gx + dx, gy)
      if (n && n.kind !== 'solid') out.push(n)
    }
    // 縦穴（または上の階が縦穴で自分が縦穴）なら上下に移動可能
    if (cur.kind === 'shaft') {
      const up = this.at(gx, gy - 1)
      if (up && up.kind !== 'solid') out.push(up)
      const dn = this.at(gx, gy + 1)
      if (dn && dn.kind !== 'solid') out.push(dn)
    } else {
      const up = this.at(gx, gy - 1)
      if (up && up.kind === 'shaft') out.push(up)
      const dn = this.at(gx, gy + 1)
      if (dn && dn.kind === 'shaft') out.push(dn)
    }
    return out
  }

  /** BFS 最短経路探索 */
  findPath(from: { gx: number; gy: number }, to: { gx: number; gy: number }): DungeonCell[] {
    const start = this.at(from.gx, from.gy)
    const goal = this.at(to.gx, to.gy)
    if (!start || !goal || start.kind === 'solid' || goal.kind === 'solid') return []
    if (start === goal) return [start]
    const key = (c: DungeonCell) => `${c.gx},${c.gy}`
    const prev = new Map<string, DungeonCell>()
    const seen = new Set<string>([key(start)])
    const q: DungeonCell[] = [start]
    while (q.length) {
      const cur = q.shift()!
      for (const nb of this.neighbors(cur.gx, cur.gy)) {
        const k = key(nb)
        if (seen.has(k)) continue
        seen.add(k)
        prev.set(k, cur)
        if (nb === goal) {
          const path: DungeonCell[] = [goal]
          let p: DungeonCell | undefined = cur
          while (p && p !== start) {
            path.push(p)
            p = prev.get(key(p))
          }
          path.reverse()
          return path
        }
        q.push(nb)
      }
    }
    return []
  }

  /** 方針に応じて次に掘る土ブロックを選ぶ（アリの巣らしく横穴→小部屋・ときどき下へ縦穴） */
  pickNextDigTarget(policy: Policy): DigTarget | null {
    const candidates: { cell: DungeonCell; score: number; nextKind: CellKind }[] = []

    for (const c of this.cells) {
      if (c.kind !== 'solid') continue
      const left = this.at(c.gx - 1, c.gy)
      const right = this.at(c.gx + 1, c.gy)
      const above = this.at(c.gx, c.gy - 1)
      const below = this.at(c.gx, c.gy + 1)

      const horizOpen = (left && left.kind !== 'solid' ? 1 : 0) + (right && right.kind !== 'solid' ? 1 : 0)
      const canShaftDown =
        !!above &&
        (above.kind === 'corridor' || above.kind === 'shaft') &&
        horizOpen === 0 &&
        !(left && left.kind === 'shaft') &&
        !(right && right.kind === 'shaft')

      if (horizOpen === 0 && !canShaftDown) continue
      // すでに左右がつながった所は優先度を下げ、枝先を伸ばす
      if (horizOpen === 2 && this.rand() < 0.7) continue
      // 真上も真下も部屋だと土の層が薄くなるので少し避ける
      const vertRooms = (above && above.kind !== 'solid' ? 1 : 0) + (below && below.kind !== 'solid' ? 1 : 0)

      let score = horizOpen === 1 ? 3.2 : 1.5
      if (canShaftDown) score += policy === 'dig' ? 3.0 : 1.6
      if (vertRooms >= 2) score -= 1.2
      // 方針による階層の好み
      if (policy === 'hospitality' && c.gy <= 1) score += 2.6
      if (policy === 'defense' && c.gy >= 2) score += 2.5
      if (policy === 'dig' && c.gy >= 2) score += 2.2

      const adjRoom =
        (left && left.kind !== 'solid' && left.kind !== 'corridor' && left.kind !== 'shaft') ||
        (right && right.kind !== 'solid' && right.kind !== 'corridor' && right.kind !== 'shaft')

      const nextKind = this.chooseRoomKind(c, !!adjRoom, canShaftDown, policy)
      score += this.rand() * 1.4
      candidates.push({ cell: c, score, nextKind })
    }

    if (!candidates.length) return null
    candidates.sort((a, b) => b.score - a.score)
    const pick = candidates[0]
    return { gx: pick.cell.gx, gy: pick.cell.gy, nextKind: pick.nextKind }
  }

  private chooseRoomKind(c: DungeonCell, adjRoom: boolean, canShaftDown: boolean, policy: Policy): CellKind {
    if (canShaftDown) return 'shaft'
    // 部屋の隣は細い横穴を挟みやすくすると、丸い小部屋が連なるアリの巣シルエットになる！
    if (adjRoom && this.rand() < 0.65) return 'corridor'

    if (c.gy === 0) {
      const pool: CellKind[] =
        policy === 'hospitality'
          ? ['inn', 'shop', 'onsen', 'onsen']
          : ['inn', 'shop', 'onsen', 'corridor']
      return pool[Math.floor(this.rand() * pool.length)]
    }
    if (c.gy === 1) {
      const pool: CellKind[] =
        policy === 'hospitality'
          ? ['onsen', 'mushroom', 'inn', 'treasury']
          : policy === 'defense'
            ? ['trap', 'trap', 'treasury', 'corridor']
            : ['mushroom', 'treasury', 'trap', 'onsen', 'corridor']
      return pool[Math.floor(this.rand() * pool.length)]
    }
    // 深層（B3F〜B5F）
    const pool: CellKind[] =
      policy === 'defense'
        ? ['trap', 'trap', 'treasury', 'mushroom']
        : ['treasury', 'mushroom', 'trap', 'onsen', 'corridor']
    return pool[Math.floor(this.rand() * pool.length)]
  }
}
