/**
 * アリの巣ダンジョンの 3D グリッド構造と自動掘削ロジック。
 *
 * - 横幅 GRID_W × 奥行き GRID_D × 深さ GRID_FLOORS（0 = B1F 浅層 〜 3 = B4F 最深部）
 * - 1 セルのワールド寸法：CELL（横・奥）× FLOOR_H（階の高さ）
 * - プレイヤーの「方針（Policy）」に応じて、ちび魔物ワーカーが次に掘る場所と部屋の種類を自動で選ぶ
 */

export const GRID_W = 11
export const GRID_D = 11
export const GRID_FLOORS = 3
export const CELL = 1.65
export const FLOOR_H = 2.45
/** 地上ブロックの広さ（地下グリッドと同じ幅でぴったり乗る） */
export const BLOCK_SIZE = GRID_W * CELL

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
  gx: number
  gy: number // 0 = B1F, 1 = B2F, 2 = B3F
  gz: number
  kind: CellKind
  /** 掘削進度 0〜1（1 で完成） */
  digProgress: number
  /** 松明が付いているか */
  torch: boolean
  /** 部屋のバリエーション用の種 */
  seed: number
}

export interface DigTarget {
  gx: number
  gy: number
  gz: number
  nextKind: CellKind
}

export const ROOM_NAME: Record<CellKind, string> = {
  solid: '土壁',
  corridor: '通路',
  shaft: '縦穴',
  entrance: '入口ホール',
  inn: '地下宿',
  shop: '売店',
  onsen: '地下温泉',
  mushroom: 'キノコ畑',
  treasury: '宝物庫',
  trap: '罠部屋',
  core: 'ダンジョンコア',
}

/** セル座標 (gx, gy, gz) → ワールド座標（床面の中心） */
export function cellToWorld(gx: number, gy: number, gz: number): { x: number; y: number; z: number } {
  const halfX = (GRID_W - 1) / 2
  const halfZ = (GRID_D - 1) / 2
  return {
    x: (gx - halfX) * CELL,
    y: -(gy + 1) * FLOOR_H + 0.12,
    z: (gz - halfZ) * CELL,
  }
}

export class DungeonGrid {
  readonly cells: DungeonCell[] = []
  private rngState = 1337
  /** グリッドに変更があるたびに増える版番号（メッシュ再構築の合図） */
  version = 1

  constructor(seed = 1337) {
    this.rngState = seed
    for (let gy = 0; gy < GRID_FLOORS; gy++) {
      for (let gz = 0; gz < GRID_D; gz++) {
        for (let gx = 0; gx < GRID_W; gx++) {
          this.cells.push({
            gx,
            gy,
            gz,
            kind: 'solid',
            digProgress: 0,
            torch: false,
            seed: ((gx * 73856093) ^ (gy * 19349663) ^ (gz * 83492791)) >>> 0,
          })
        }
      }
    }
    this.initStarterNest()
  }

  private rand() {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0
    return this.rngState / 4294967296
  }

  inBounds(gx: number, gy: number, gz: number) {
    return gx >= 0 && gx < GRID_W && gy >= 0 && gy < GRID_FLOORS && gz >= 0 && gz < GRID_D
  }

  at(gx: number, gy: number, gz: number): DungeonCell | null {
    if (!this.inBounds(gx, gy, gz)) return null
    return this.cells[(gy * GRID_D + gz) * GRID_W + gx]
  }

  isOpen(gx: number, gy: number, gz: number): boolean {
    const c = this.at(gx, gy, gz)
    return !!c && c.kind !== 'solid'
  }

  /**
   * 初期状態のアリの巣（段 B の見本として最初から見て楽しく、さらに自動で広がっていく構成）
   * - B1F（浅層）：入口ホール + 宿・売店・地下温泉が横穴でつながる
   * - 縦穴（shaft）で B2F へ降りる
   * - B2F（中層）：キノコ畑・宝物庫・罠部屋・仮コア部屋（やがて B3F へ深く伸びる）
   */
  private initStarterNest() {
    const cx = Math.floor(GRID_W / 2) // 5
    const cz = Math.floor(GRID_D / 2) // 5

    // B1F（浅層：おもてなしゾーン）
    this.carve(cx, 0, cz, 'entrance', true)
    this.carve(cx - 1, 0, cz, 'corridor', false)
    this.carve(cx - 2, 0, cz, 'inn', true)
    this.carve(cx + 1, 0, cz, 'corridor', false)
    this.carve(cx + 2, 0, cz, 'shop', true)
    this.carve(cx + 2, 0, cz + 1, 'onsen', true)
    this.carve(cx, 0, cz + 1, 'shaft', false)

    // B2F（中層：ダンジョン＆生態系ゾーン）
    this.carve(cx, 1, cz + 1, 'shaft', true)
    this.carve(cx - 1, 1, cz + 1, 'corridor', false)
    this.carve(cx - 2, 1, cz + 1, 'mushroom', true)
    this.carve(cx + 1, 1, cz + 1, 'corridor', false)
    this.carve(cx + 2, 1, cz + 1, 'trap', false)
    this.carve(cx + 2, 1, cz, 'treasury', true)
    this.carve(cx, 1, cz, 'core', true)
    this.carve(cx - 1, 1, cz, 'corridor', false)

    // B3F（深層への縦穴の芽を 1 つ）
    this.carve(cx - 2, 1, cz, 'shaft', false)
    this.carve(cx - 2, 2, cz, 'shaft', true)
    this.carve(cx - 1, 2, cz, 'corridor', false)
    this.carve(cx, 2, cz, 'treasury', true)
  }

  carve(gx: number, gy: number, gz: number, kind: CellKind, torch = false) {
    const c = this.at(gx, gy, gz)
    if (!c) return
    c.kind = kind
    c.digProgress = 1
    c.torch = torch
    // 下の階へ縦穴を掘ったときは、真上の通路もはしご付き縦穴にして必ず上下通行できるようにする
    if (kind === 'shaft' && gy > 0) {
      const above = this.at(gx, gy - 1, gz)
      if (above && above.kind === 'corridor') above.kind = 'shaft'
    }
    this.version++
  }

  /** 掘られている部屋・通路の数 */
  openCount() {
    let n = 0
    for (const c of this.cells) if (c.kind !== 'solid') n++
    return n
  }

  /** 施設・部屋（通路・縦穴以外）の数 */
  roomCount() {
    let n = 0
    for (const c of this.cells) {
      if (c.kind !== 'solid' && c.kind !== 'corridor' && c.kind !== 'shaft') n++
    }
    return n
  }

  /** 歩ける隣接セル（同階 4 方向 + 縦穴による上下） */
  neighbors(gx: number, gy: number, gz: number): DungeonCell[] {
    const cur = this.at(gx, gy, gz)
    if (!cur || cur.kind === 'solid') return []
    const out: DungeonCell[] = []
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = this.at(gx + dx, gy, gz + dz)
      if (n && n.kind !== 'solid') out.push(n)
    }
    if (cur.kind === 'shaft') {
      const up = this.at(gx, gy - 1, gz)
      if (up && up.kind === 'shaft') out.push(up)
      const dn = this.at(gx, gy + 1, gz)
      if (dn && dn.kind === 'shaft') out.push(dn)
    }
    return out
  }

  /** BFS で 2 セル間の最短経路を返す */
  findPath(
    from: { gx: number; gy: number; gz: number },
    to: { gx: number; gy: number; gz: number },
  ): DungeonCell[] {
    const start = this.at(from.gx, from.gy, from.gz)
    const goal = this.at(to.gx, to.gy, to.gz)
    if (!start || !goal || start.kind === 'solid' || goal.kind === 'solid') return []
    if (start === goal) return [start]
    const key = (c: DungeonCell) => `${c.gx},${c.gy},${c.gz}`
    const prev = new Map<string, DungeonCell>()
    const seen = new Set<string>([key(start)])
    const q: DungeonCell[] = [start]
    while (q.length) {
      const cur = q.shift()!
      for (const nb of this.neighbors(cur.gx, cur.gy, cur.gz)) {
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

  /** 掘られているセル一覧 */
  openCells(): DungeonCell[] {
    return this.cells.filter((c) => c.kind !== 'solid')
  }

  /** 方針に応じて次に自動で掘る「未掘削セル」を 1 つ選ぶ（アリの巣のように枝分かれして広がる） */
  pickNextDigTarget(policy: Policy): DigTarget | null {
    const candidates: { cell: DungeonCell; score: number; nextKind: CellKind }[] = []

    for (const c of this.cells) {
      if (c.kind !== 'solid') continue
      // 外周 1 マスは外枠の土壁として残しやすくする（ただし奥行きと幅に余裕をもたせる）
      if (c.gx === 0 || c.gx === GRID_W - 1 || c.gz === 0 || c.gz === GRID_D - 1) continue

      let adjOpen = 0
      let adjRoom = 0
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const n = this.at(c.gx + dx, c.gy, c.gz + dz)
        if (n && n.kind !== 'solid') {
          adjOpen++
          if (n.kind !== 'corridor' && n.kind !== 'shaft') adjRoom++
        }
      }
      const above = this.at(c.gx, c.gy - 1, c.gz)
      const canShaftDown = !!above && (above.kind === 'corridor' || above.kind === 'shaft') && adjOpen === 0

      if (adjOpen === 0 && !canShaftDown) continue
      // 部屋が団子状に全部つながりすぎないよう、隣接開通が 1〜2 の枝先を優先（アリの巣らしい分岐）
      if (adjOpen >= 3) continue

      let score = adjOpen === 1 ? 3.2 : 1.1
      // 方針による階層の好み
      if (policy === 'hospitality' && c.gy === 0) score += 2.8
      if (policy === 'defense' && c.gy >= 1) score += 2.4
      if (policy === 'dig' && c.gy >= 1) score += 1.6
      if (canShaftDown) score += policy === 'dig' ? 1.8 : 0.7

      const nextKind = this.chooseRoomKind(c, adjRoom, canShaftDown, policy)
      score += this.rand() * 1.5
      candidates.push({ cell: c, score, nextKind })
    }

    if (!candidates.length) return null
    candidates.sort((a, b) => b.score - a.score)
    const pick = candidates[0]
    return { gx: pick.cell.gx, gy: pick.cell.gy, gz: pick.cell.gz, nextKind: pick.nextKind }
  }

  private chooseRoomKind(c: DungeonCell, adjRoom: number, canShaftDown: boolean, policy: Policy): CellKind {
    if (canShaftDown) return 'shaft'
    // 部屋の隣は通路を挟むとアリの巣らしいメリハリが出る
    if (adjRoom > 0 && this.rand() < 0.62) return 'corridor'
    if (c.gy === 0) {
      // 浅層はおもてなし施設が出やすい
      if (policy === 'hospitality') {
        const pool: CellKind[] = ['inn', 'shop', 'onsen', 'onsen', 'corridor']
        return pool[Math.floor(this.rand() * pool.length)]
      }
      const pool: CellKind[] = ['corridor', 'inn', 'shop', 'onsen', 'mushroom']
      return pool[Math.floor(this.rand() * pool.length)]
    }
    if (c.gy === 1) {
      if (policy === 'defense') {
        const pool: CellKind[] = ['trap', 'trap', 'treasury', 'corridor']
        return pool[Math.floor(this.rand() * pool.length)]
      }
      const pool: CellKind[] = ['corridor', 'mushroom', 'treasury', 'trap', 'onsen']
      return pool[Math.floor(this.rand() * pool.length)]
    }
    // 最深部（B3F）
    const pool: CellKind[] = ['corridor', 'treasury', 'trap', 'mushroom']
    return pool[Math.floor(this.rand() * pool.length)]
  }
}
