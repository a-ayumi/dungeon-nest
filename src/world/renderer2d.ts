import {
  AntNest,
  FLOOR_H,
  FLOOR_SPECS,
  MAX_FLOORS,
  NEST_H,
  NEST_W,
  noise2,
  type Chamber,
} from './antNest'
import type { RaiderSystem } from './raiders'
import {
  drawPixelSprite,
  getDecorSprites,
  getRaiderSprites,
  getResidentSprites,
} from './sprites2d'

/**
 * 2D ピクセルアート・クラフト版レンダラー（単一断面・縦階層 B1F〜B5F 解放対応）。
 *
 * 取り入れた 2D ピクセルアート設計原則：
 * 1. Hue-Shifted 5 階調ランプ（ハイライトは暖色寄り、影は寒色・紫/藍寄り）
 * 2. フラット面＋境界だけの狭いディザ帯（全面ノイズを排し、塊＝クラスターで岩肌を描く）
 * 3. SDF 法線による断面ベベル（床のフチは明るいハイライトリップ、天井のフチは深い影）
 * 4. 岩盤ひび割れ・化石（アンモナイト/頭骨）・鉱脈・蜘蛛の巣・吊り鎖・ツタ・水滴の細かい書き込み
 * 5. ぼやけない 3 段階クオンタイズ（段付き）ピクセルライティング
 * 6. 遠景山脈＋中景の丘（稼ぎで育つ城）＋前景のドット絵木・看板・松明の 3 層地表パノラマ
 * 7. 未解放階層の封印岩盤オーバーレイ＋境界ライン＋南京錠ドットアイコン
 */

export const PPU = 20
export const SURFACE_PX = 54
export const WORLD_PX_W = Math.round(NEST_W * PPU) // 260
export const WORLD_PX_H = SURFACE_PX + Math.round(NEST_H * PPU) // 454

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
]

type RGB = [number, number, number]
/** Hue-Shifted 5 階調ランプ [0:ハイライト(暖), 1:明, 2:中, 3:暗, 4:最暗影(寒)] */
const STRATA_RAMPS: [RGB, RGB, RGB, RGB, RGB][] = [
  // 0: 浅層赤土（黄土ハイライト → 紫茶影）
  [
    [198, 150, 96],
    [168, 118, 76],
    [142, 95, 64],
    [110, 72, 54],
    [76, 48, 44],
  ],
  // 1: 粘土層
  [
    [176, 128, 84],
    [148, 98, 66],
    [124, 80, 56],
    [94, 60, 48],
    [64, 41, 40],
  ],
  // 2: 濃茶頁岩層
  [
    [152, 110, 82],
    [124, 85, 65],
    [102, 68, 56],
    [78, 52, 49],
    [54, 36, 42],
  ],
  // 3: 砂岩・紫岩層
  [
    [134, 112, 102],
    [108, 86, 82],
    [88, 70, 72],
    [66, 53, 60],
    [46, 38, 49],
  ],
  // 4: 蒼岩層（水色ハイライト → 深藍影）
  [
    [112, 124, 148],
    [88, 96, 120],
    [70, 76, 100],
    [52, 56, 78],
    [36, 38, 58],
  ],
  // 5: 深層玄武岩（紫青ハイライト → 漆黒藍影）
  [
    [92, 90, 124],
    [70, 68, 98],
    [54, 52, 78],
    [40, 38, 60],
    [28, 25, 44],
  ],
]

const CAVE_BACK_RAMP: [RGB, RGB, RGB][] = [
  [[74, 50, 36], [56, 38, 30], [38, 26, 26]],
  [[64, 44, 34], [48, 33, 28], [34, 23, 24]],
  [[56, 40, 36], [42, 30, 30], [30, 21, 24]],
  [[48, 40, 46], [36, 30, 38], [26, 22, 30]],
  [[40, 44, 60], [30, 33, 48], [22, 23, 36]],
  [[34, 32, 50], [25, 23, 40], [18, 16, 30]],
]

function hash2(x: number, y: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return v - Math.floor(v)
}

function strataAt(wx: number, wy: number): number {
  const wave =
    Math.sin(wx * 0.42 + 0.7) * 0.4 +
    Math.sin(wx * 0.95 - 1.2) * 0.16 +
    (noise2(wx * 0.5, wy * 0.5) - 0.5) * 0.5
  const depth = Math.max(0, -(wy + wave))
  return Math.min(5.99, (depth / NEST_H) * 6.0)
}

/** 岩の塊（ボロノイ風セルクラスター）を計算：全面ノイズではなく手描き風の岩板を作る */
function rockCluster(px: number, py: number, cell = 7): { id: number; edge: number; topLit: boolean } {
  const gx = Math.floor(px / cell)
  const gy = Math.floor(py / cell)
  let bestD = 999
  let secondD = 999
  let bestId = 0
  let bestDy = 0
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = gx + ox
      const cy = gy + oy
      const jx = (cx + 0.2 + hash2(cx * 1.3, cy * 2.1) * 0.6) * cell
      const jy = (cy + 0.2 + hash2(cx * 2.7, cy * 1.7) * 0.6) * cell
      const dx = px - jx
      const dy = py - jy
      const d = Math.hypot(dx, dy)
      if (d < bestD) {
        secondD = bestD
        bestD = d
        bestId = hash2(cx * 5.1, cy * 3.7)
        bestDy = dy
      } else if (d < secondD) {
        secondD = d
      }
    }
  }
  return { id: bestId, edge: secondD - bestD, topLit: bestDy < -0.8 }
}

/** 極小 3x5 ピクセルフォント（左端の B1F〜B5F 階層ラベル用） */
const MINI_GLYPHS: Record<string, string[]> = {
  B: ['110', '101', '110', '101', '110'],
  F: ['111', '100', '110', '100', '100'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['110', '001', '010', '100', '111'],
  '3': ['110', '001', '010', '001', '110'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '110', '001', '110'],
}

function drawMiniText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  ctx.fillStyle = color
  let cx = x
  for (const ch of text) {
    const g = MINI_GLYPHS[ch]
    if (g) {
      for (let r = 0; r < g.length; r++) {
        for (let c = 0; c < g[r].length; c++) {
          if (g[r][c] === '1') ctx.fillRect(cx + c, y + r, 1, 1)
        }
      }
    }
    cx += 4
  }
}

export class Renderer2D {
  private readonly frameCanvas: HTMLCanvasElement
  private readonly fctx: CanvasRenderingContext2D
  private readonly terrainCache: HTMLCanvasElement
  private lastVersion = -1

  corePulse = 0
  selectedChamberId: number | null = null

  private lastScale = 1
  private lastOffX = 0
  private lastOffY = 0

  constructor() {
    this.frameCanvas = document.createElement('canvas')
    this.frameCanvas.width = WORLD_PX_W
    this.frameCanvas.height = WORLD_PX_H
    this.fctx = this.frameCanvas.getContext('2d')!
    this.fctx.imageSmoothingEnabled = false

    this.terrainCache = document.createElement('canvas')
    this.terrainCache.width = WORLD_PX_W
    this.terrainCache.height = WORLD_PX_H
  }

  wxToPx(wx: number): number {
    return (wx + NEST_W / 2) * PPU
  }

  wyToPy(wy: number): number {
    return SURFACE_PX - wy * PPU
  }

  worldToScreen(wx: number, wy: number): { sx: number; sy: number } {
    const px = this.wxToPx(wx)
    const py = this.wyToPy(wy)
    return {
      sx: this.lastOffX + px * this.lastScale,
      sy: this.lastOffY + py * this.lastScale,
    }
  }

  screenToWorld(sx: number, sy: number): { wx: number; wy: number } {
    const px = (sx - this.lastOffX) / Math.max(0.01, this.lastScale)
    const py = (sy - this.lastOffY) / Math.max(0.01, this.lastScale)
    return {
      wx: px / PPU - NEST_W / 2,
      wy: (SURFACE_PX - py) / PPU,
    }
  }

  pulseCore(amount = 0.8) {
    this.corePulse = Math.min(1.6, this.corePulse + amount)
  }

  sync(nest: AntNest) {
    if (nest.version === this.lastVersion) return
    this.bakeTerrain(nest, this.terrainCache)
    this.lastVersion = nest.version
  }

  /** ベストプラクティス全面適用：Hue-Shift 5 階調・岩クラスター・法線ベベル・化石・ひび割れ・階層封印をプリベイク */
  private bakeTerrain(nest: AntNest, canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    const img = ctx.createImageData(WORLD_PX_W, WORLD_PX_H)
    const data = img.data

    // 事前サンプリング用 SDF バッファ（法線ベベル計算を高速化）
    const sdf = new Float32Array(WORLD_PX_W * WORLD_PX_H)
    for (let py = SURFACE_PX - 4; py < WORLD_PX_H; py++) {
      const wy = (SURFACE_PX - py) / PPU
      for (let px = 0; px < WORLD_PX_W; px++) {
        const wx = px / PPU - NEST_W / 2
        sdf[py * WORLD_PX_W + px] = nest.sampleField(wx, wy)
      }
    }

    // 1. 遠景山脈・中景丘・草皮・Hue-Shifted 地層＋岩クラスター＋法線ベベル（空は動的昼夜サイクルで描画するため透過）
    for (let py = 0; py < WORLD_PX_H; py++) {
      const wy = (SURFACE_PX - py) / PPU
      for (let px = 0; px < WORLD_PX_W; px++) {
        const wx = px / PPU - NEST_W / 2
        const idx = (py * WORLD_PX_W + px) * 4
        const bayer = BAYER4[py & 3][px & 3] / 16

        const grassTopY = SURFACE_PX - 2 + Math.round(Math.sin(wx * 0.65) * 1.4)

        // 地表より上（遠景山脈＋中景の丘のみベイク、空は透過）
        if (py < grassTopY) {
          const mtnH = 15 + Math.sin(px * 0.045 + 0.6) * 7 + Math.sin(px * 0.11) * 4
          const hillH = 8 + Math.sin(px * 0.06 - 1.2) * 3.5
          if (py >= grassTopY - hillH) {
            const top = py < grassTopY - hillH + 2
            data[idx] = top ? 92 : 66
            data[idx + 1] = top ? 142 : 108
            data[idx + 2] = top ? 82 : 74
            data[idx + 3] = 255
          } else if (py >= grassTopY - mtnH) {
            const snow = py < grassTopY - mtnH + 2 && mtnH > 20
            data[idx] = snow ? 196 : 86
            data[idx + 1] = snow ? 212 : 106
            data[idx + 2] = snow ? 228 : 142
            data[idx + 3] = 255
          }
          continue
        }

        // 表面の草皮（5px 厚・上端ハイライト＋下端垂れ影）
        if (py < grassTopY + 5) {
          const dy = py - grassTopY
          const hang = hash2(px >> 1, 1.7) > 0.55 ? 5 : 3
          if (dy < hang) {
            const col: RGB =
              dy === 0
                ? [144, 202, 86] // 暖色黄緑ハイライト
                : dy === 1
                  ? [102, 166, 68]
                  : dy === 2
                    ? [74, 132, 56]
                    : [50, 94, 48] // 寒色深緑影
            data[idx] = col[0]
            data[idx + 1] = col[1]
            data[idx + 2] = col[2]
            data[idx + 3] = 255
            continue
          }
        }

        const d = sdf[py * WORLD_PX_W + px]
        const sIdx = strataAt(wx, wy)
        const s0 = Math.min(5, Math.floor(sIdx))
        const s1 = Math.min(5, s0 + 1)
        const frac = sIdx - s0
        // ベストプラクティス：地層境界の細い帯（frac > 0.78）だけディザし、それ以外はフラットな面を保つ！
        const si = frac > 0.78 && (frac - 0.78) / 0.22 > bayer ? s1 : s0

        if (d >= 0) {
          const ramp = STRATA_RAMPS[si]
          // 1px くっきり暗色アウトライン（穴の縁）
          if (d < 0.052) {
            data[idx] = 22
            data[idx + 1] = 16
            data[idx + 2] = 22
            data[idx + 3] = 255
            continue
          }

          let tone = 2 // 基本は中調子
          // SDF 法線で断面ベベル（床リップ＝ハイライト、天井＝深い影）
          if (d < 0.24) {
            const pxL = Math.max(0, px - 1)
            const pxR = Math.min(WORLD_PX_W - 1, px + 1)
            const pyU = Math.max(SURFACE_PX - 4, py - 1)
            const pyD = Math.min(WORLD_PX_H - 1, py + 1)
            const gx = sdf[py * WORLD_PX_W + pxR] - sdf[py * WORLD_PX_W + pxL]
            const gy = sdf[pyD * WORLD_PX_W + px] - sdf[pyU * WORLD_PX_W + px]
            const len = Math.hypot(gx, gy) || 1
            const ny = gy / len // > 0 なら上側に空気（床リップ！）、< 0 なら下側に空気（天井！）
            if (ny > 0.35) {
              // 床リップ：暖色ハイライトで立体感くっきり！
              tone = d < 0.13 ? 0 : 1
            } else if (ny < -0.3) {
              // 天井の張り出し：深い寒色影
              tone = d < 0.14 ? 4 : 3
            } else {
              tone = d < 0.13 ? 3 : 2
            }
          } else {
            // 岩盤クラスター（手描き風の岩塊ファセット＋ひび割れ目地）
            const cl = rockCluster(px, py, si >= 3 ? 8 : 7)
            if (cl.edge < 0.85) {
              tone = 3 // 岩塊どうしの暗い割れ目
            } else if (cl.topLit && cl.id > 0.52) {
              tone = 1 // 岩塊の左上ハイライト面
            } else if (cl.id < 0.26) {
              tone = 3 // 濃い岩塊
            } else {
              tone = 2
            }
          }

          // 外枠ビネット
          if (px < 3 || px >= WORLD_PX_W - 3 || py >= WORLD_PX_H - 3) {
            tone = Math.min(4, tone + 1)
          }

          const c = ramp[tone]
          data[idx] = c[0]
          data[idx + 1] = c[1]
          data[idx + 2] = c[2]
          data[idx + 3] = 255
        } else {
          // くり抜かれた洞窟・通路内部（3 階調の奥壁＋壁際 AO＋石積み目地）
          const backRamp = CAVE_BACK_RAMP[si]
          const ao = Math.min(1, -d / 0.36)
          let bTone = ao < 0.38 ? 2 : ao < 0.78 ? 1 : 0
          // 石積み・岩壁の目地パターン
          const brickY = py % 6
          const brickX = (px + ((py / 6) | 0) * 5) % 10
          if (ao > 0.45 && (brickY === 0 || brickX === 0)) {
            bTone = Math.min(2, bTone + 1)
          } else if (ao > 0.65 && brickY === 1 && brickX > 1 && brickX < 5 && hash2(px >> 2, py >> 2) > 0.68) {
            bTone = 0
          }
          const c = backRamp[bTone]
          data[idx] = c[0]
          data[idx + 1] = c[1]
          data[idx + 2] = c[2]
          data[idx + 3] = 255
        }
      }
    }
    ctx.putImageData(img, 0, 0)

    // 2. 地表の 3 層パノラマ（ドット絵オーク/松の木・草花・看板・アリ塚石門）
    this.drawSurfaceStatic(ctx, nest)

    // 3. 岩盤を走るひび割れ（フィッシャー）＆垂れ下がる木の根ネットワーク
    this.drawRootsAndCracks(ctx, nest)

    // 4. 土中の小石・化石スタンプ（アンモナイト・古代頭骨）・枝分かれ鉱脈クラスター
    this.drawSubsurfaceDetails(ctx, nest)

    // 5. 各部屋の静的建築・自然ディテール（石畳・アーチ柱・鍾乳石・苔・ツタ・蜘蛛の巣・吊り鎖）
    for (const ch of nest.chambers) {
      this.drawChamberStatic(ctx, ch)
    }

    // 6. 階層区切り・左端 B1F〜B5F ピクセルバッジ・未解放の封印岩盤
    this.drawFloorGuidesAndSeal(ctx, nest)
  }

  private drawFloorGuidesAndSeal(ctx: CanvasRenderingContext2D, nest: AntNest) {
    // 1. 未解放階層の暗い封印ベール＋境界の鉄鎖＆南京錠シール
    if (nest.unlockedFloors < MAX_FLOORS) {
      const sealY = Math.round(this.wyToPy(nest.unlockedDepthY()))
      ctx.fillStyle = 'rgba(14, 10, 20, 0.56)'
      ctx.fillRect(0, sealY, WORLD_PX_W, WORLD_PX_H - sealY)

      // 境界の封印バー（鉄板＋鋲＋黄金ルーン帯）
      ctx.fillStyle = '#140f18'
      ctx.fillRect(0, sealY - 2, WORLD_PX_W, 5)
      ctx.fillStyle = '#4a4256'
      ctx.fillRect(0, sealY - 1, WORLD_PX_W, 3)
      ctx.fillStyle = '#7e7492'
      for (let x = 4; x < WORLD_PX_W - 4; x += 12) {
        ctx.fillRect(x, sealY - 1, 6, 1)
      }
      ctx.fillStyle = '#e8b648'
      for (let x = 10; x < WORLD_PX_W - 10; x += 24) {
        ctx.fillRect(x, sealY, 2, 1)
      }

      // 中央のドット絵「黄金の南京錠」
      const lx = WORLD_PX_W >> 1
      const ly = sealY
      ctx.fillStyle = '#140f18'
      ctx.fillRect(lx - 6, ly - 5, 12, 11)
      // 錠前のツル
      ctx.fillStyle = '#d4d8e4'
      ctx.fillRect(lx - 3, ly - 4, 6, 1)
      ctx.fillRect(lx - 3, ly - 3, 1, 3)
      ctx.fillRect(lx + 2, ly - 3, 1, 3)
      // 錠前の本体（金）
      ctx.fillStyle = '#c88c24'
      ctx.fillRect(lx - 4, ly, 8, 5)
      ctx.fillStyle = '#ffe066'
      ctx.fillRect(lx - 3, ly, 6, 1)
      ctx.fillRect(lx - 3, ly + 1, 2, 3)
      // 鍵穴
      ctx.fillStyle = '#1c1218'
      ctx.fillRect(lx - 1, ly + 1, 2, 2)
      ctx.fillRect(lx, ly + 3, 1, 1)
    }

    // 2. 各階層の薄い区切り線＆左端の B1F〜B5F バッジ
    for (let f = 1; f <= MAX_FLOORS; f++) {
      const topY = Math.round(this.wyToPy(-(f - 1) * FLOOR_H))
      const unlocked = f <= nest.unlockedFloors
      if (f > 1 && unlocked) {
        // 解放済み階層どうしの控えめな点線区切り
        ctx.fillStyle = 'rgba(220, 200, 170, 0.16)'
        for (let x = 22; x < WORLD_PX_W - 6; x += 6) {
          ctx.fillRect(x, topY, 2, 1)
        }
      }
      // 左端バッジ（16x9px）
      const bx = 3
      const by = topY + 4
      ctx.fillStyle = unlocked ? 'rgba(22, 16, 20, 0.82)' : 'rgba(18, 14, 24, 0.72)'
      ctx.fillRect(bx, by, 16, 9)
      ctx.fillStyle = unlocked ? '#b8945a' : '#585068'
      ctx.fillRect(bx, by, 16, 1)
      ctx.fillRect(bx, by + 8, 16, 1)
      ctx.fillRect(bx, by, 1, 9)
      ctx.fillRect(bx + 15, by, 1, 9)
      drawMiniText(ctx, FLOOR_SPECS[f - 1].label, bx + 2, by + 2, unlocked ? '#ffe6a2' : '#7a7290')
    }
  }

  private drawSurfaceStatic(ctx: CanvasRenderingContext2D, nest: AntNest) {
    const decor = getDecorSprites()

    // 緻密な手打ちドット絵の木（オーク＋松）
    const ent = nest.chambers[0]
    const entPx = ent ? Math.round(this.wxToPx(ent.x)) : 130
    const trees: { x: number; kind: 'oak' | 'pine' }[] = [
      { x: 18, kind: 'pine' },
      { x: 38, kind: 'oak' },
      { x: 74, kind: 'pine' },
      { x: 214, kind: 'oak' },
      { x: 242, kind: 'pine' },
    ]
    for (const tr of trees) {
      if (Math.abs(tr.x - entPx) < 22) continue
      const sp = decor[tr.kind]
      const gy = SURFACE_PX - 2 + Math.round(Math.sin((tr.x / PPU - NEST_W / 2) * 0.65) * 1.4)
      ctx.drawImage(sp, tr.x - (sp.width >> 1), gy - sp.height + 1)
    }

    // 草むら＆赤・黄・白の野花
    for (let x = 4; x < WORLD_PX_W - 4; x += 5) {
      const h = hash2(x, 2.7)
      const gy = SURFACE_PX - 2 + Math.round(Math.sin((x / PPU - NEST_W / 2) * 0.65) * 1.4)
      ctx.fillStyle = h > 0.5 ? '#66aa44' : '#4a8436'
      ctx.fillRect(x, gy - 2, 1, 2)
      if (h > 0.78) {
        ctx.fillStyle = h > 0.9 ? '#ffd858' : h > 0.84 ? '#ff6c6c' : '#fff6e4'
        ctx.fillRect(x, gy - 3, 1, 1)
      }
    }

    // アリ塚＋石組み入口＋案内看板
    if (ent) {
      const ex = entPx
      const ey = SURFACE_PX - 1
      ctx.fillStyle = '#4c3020'
      ctx.fillRect(ex - 16, ey - 3, 32, 4)
      ctx.fillStyle = '#8e5e3a'
      ctx.fillRect(ex - 13, ey - 6, 26, 4)
      ctx.fillStyle = '#b48252'
      ctx.fillRect(ex - 10, ey - 9, 20, 4)
      // 入口の石枠＋暗い穴
      ctx.fillStyle = '#7e766e'
      ctx.fillRect(ex - 7, ey - 10, 14, 7)
      ctx.fillStyle = '#aba396'
      ctx.fillRect(ex - 6, ey - 10, 12, 1)
      ctx.fillStyle = '#161016'
      ctx.fillRect(ex - 5, ey - 8, 10, 6)
      // 脇の木の看板
      ctx.drawImage(decor.sign, ex + 15, ey - decor.sign.height + 1)
    }
  }

  private drawRootsAndCracks(ctx: CanvasRenderingContext2D, nest: AntNest) {
    // 枝分かれして垂れ下がる木の根っこ（2 色濃淡）
    const rootXs = [-5.4, -3.5, -1.8, 1.7, 3.6, 5.3]
    for (let i = 0; i < rootXs.length; i++) {
      let rx = Math.round(this.wxToPx(rootXs[i]))
      const ry = SURFACE_PX + 2
      const len = 26 + Math.round(hash2(i, 9.1) * 30)
      for (let s = 0; s < len; s++) {
        if (s % 4 === 0) rx += hash2(i, s) > 0.5 ? 1 : -1
        ctx.fillStyle = '#2c1a12'
        ctx.fillRect(rx - 1, ry + s, 1, 1)
        ctx.fillStyle = s < len * 0.45 ? '#6e4628' : '#4a2e1a'
        ctx.fillRect(rx, ry + s, s < len * 0.4 ? 2 : 1, 1)
        if (s === 10 || s === 20 || s === 30) {
          const dir = s === 20 ? -1 : 1
          for (let b = 0; b < 8; b++) {
            ctx.fillStyle = '#4a2e1a'
            ctx.fillRect(rx + dir * b, ry + s + Math.floor(b * 0.55), 1, 1)
          }
        }
      }
    }

    // 岩盤の細いひび割れ（フィッシャー）
    for (let i = 0; i < 22; i++) {
      const h1 = hash2(i * 4.3, 1.9)
      const h2 = hash2(i * 6.1, 7.3)
      const wx = (h1 - 0.5) * (NEST_W - 1.4)
      const wy = -2.0 - h2 * (NEST_H - 3.0)
      if (nest.sampleField(wx, wy) < 0.45) continue
      let cx = Math.round(this.wxToPx(wx))
      let cy = Math.round(this.wyToPy(wy))
      const dir = h1 > 0.5 ? 1 : -1
      ctx.fillStyle = '#241a22'
      for (let s = 0; s < 10; s++) {
        ctx.fillRect(cx, cy, 1, 1)
        cx += dir
        if (s % 2 === 0) cy += hash2(i, s) > 0.35 ? 1 : -1
      }
    }
  }

  private drawSubsurfaceDetails(ctx: CanvasRenderingContext2D, nest: AntNest) {
    const decor = getDecorSprites()

    // 化石（アンモナイト・古代頭骨）を土中に散らす
    for (let i = 0; i < 14; i++) {
      const h1 = hash2(i * 7.1, 3.3)
      const h2 = hash2(i * 2.9, 5.7)
      const wx = (h1 - 0.5) * (NEST_W - 1.4)
      const wy = -2.2 - h2 * (NEST_H - 3.4)
      if (nest.sampleField(wx, wy) < 0.52) continue
      const px = Math.round(this.wxToPx(wx))
      const py = Math.round(this.wyToPy(wy))
      const sp = i % 2 === 0 ? decor.ammonite : decor.skull
      ctx.save()
      ctx.globalAlpha = 0.78
      ctx.drawImage(sp, px - (sp.width >> 1), py - (sp.height >> 1))
      ctx.restore()
    }

    // 小石クラスター＋深層の枝分かれ鉱脈（シアン・ゴールド・アメジスト）
    for (let i = 0; i < 56; i++) {
      const h1 = hash2(i * 3.1, 4.7)
      const h2 = hash2(i * 5.7, 8.3)
      const wx = (h1 - 0.5) * (NEST_W - 1.1)
      const wy = -1.2 - h2 * (NEST_H - 2.0)
      if (nest.sampleField(wx, wy) < 0.36) continue
      const px = Math.round(this.wxToPx(wx))
      const py = Math.round(this.wyToPy(wy))
      if (wy > -9.2) {
        // 3 階調の丸い小石クラスター
        ctx.fillStyle = '#2e2424'
        ctx.fillRect(px - 2, py - 1, 6, 4)
        ctx.fillStyle = '#857a6e'
        ctx.fillRect(px - 1, py - 1, 4, 3)
        ctx.fillStyle = '#bab09e'
        ctx.fillRect(px - 1, py - 1, 2, 1)
      } else {
        // 鉱脈クラスター（2〜3 粒が固まって輝く）
        const kind = i % 3
        const dark = kind === 0 ? '#2b88a8' : kind === 1 ? '#b87c1e' : '#7648b8'
        const bright = kind === 0 ? '#9ef8ff' : kind === 1 ? '#ffe878' : '#e0b0ff'
        for (const [ox, oy] of [
          [0, 0],
          [3, 1],
          [-2, 2],
        ]) {
          ctx.fillStyle = '#16121c'
          ctx.fillRect(px + ox - 1, py + oy - 1, 4, 4)
          ctx.fillStyle = dark
          ctx.fillRect(px + ox, py + oy, 2, 2)
          ctx.fillStyle = bright
          ctx.fillRect(px + ox, py + oy, 1, 1)
        }
      }
    }
  }

  private drawChamberStatic(ctx: CanvasRenderingContext2D, ch: Chamber) {
    const cx = Math.round(this.wxToPx(ch.x))
    const fy = Math.round(this.wyToPy(ch.floorY))
    const rxPx = Math.round(ch.rx * PPU)
    const ryPx = Math.round(ch.ry * PPU)
    const decor = getDecorSprites()

    // 1. 背景の装飾柱・石積みアーチ（建築部屋に奥行きを与える）
    if (ch.kind === 'inn' || ch.kind === 'shop' || ch.kind === 'treasury' || ch.kind === 'trap' || ch.kind === 'boss' || ch.kind === 'core') {
      const col = ch.kind === 'boss' || ch.kind === 'core' ? '#2c223e' : '#3a2d28'
      const hi = ch.kind === 'boss' || ch.kind === 'core' ? '#463860' : '#54433a'
      const span = Math.round(rxPx * 0.62)
      const h = Math.round(ryPx * 0.72)
      for (const sx of [-span, span]) {
        ctx.fillStyle = col
        ctx.fillRect(cx + sx - 2, fy - h, 4, h - 1)
        ctx.fillStyle = hi
        ctx.fillRect(cx + sx - 2, fy - h, 1, h - 1)
      }
    }

    // 2. 床の石畳（ハイライト＋目地＋下影の 3 階調）
    if (ch.kind !== 'lava' && ch.kind !== 'slime' && ch.kind !== 'onsen' && ch.kind !== 'mushroom') {
      const w = Math.round(rxPx * 1.34)
      ctx.fillStyle = '#1a1418'
      ctx.fillRect(cx - (w >> 1), fy - 3, w, 4)
      ctx.fillStyle = ch.kind === 'boss' ? '#362a48' : '#686058'
      ctx.fillRect(cx - (w >> 1) + 1, fy - 2, w - 2, 2)
      ctx.fillStyle = ch.kind === 'boss' ? '#584874' : '#9c9286'
      for (let tx = cx - (w >> 1) + 2; tx < cx + (w >> 1) - 4; tx += 6) {
        ctx.fillRect(tx, fy - 2, 4, 1)
      }
    }

    // 3. 天井の鍾乳石・つらら（2 階調シェーディング）
    const stalCount = ch.kind === 'core' || ch.kind === 'boss' ? 5 : 3
    for (let i = 0; i < stalCount; i++) {
      const u = (i + 0.5) / stalCount - 0.5
      const sx = Math.round(cx + u * rxPx * 1.2)
      const ceilOffset = Math.round(ryPx * Math.sqrt(Math.max(0.25, 1 - (u * 1.2) ** 2)) * 0.9)
      const sy = fy - ceilOffset
      const h = 4 + ((ch.seed + i * 29) % 6)
      const baseCol =
        ch.kind === 'crystal' || ch.kind === 'core'
          ? '#4ab8d8'
          : ch.kind === 'lava'
            ? '#382c32'
            : ch.kind === 'boss'
              ? '#2e223d'
              : '#5e524c'
      const hiCol =
        ch.kind === 'crystal' || ch.kind === 'core'
          ? '#a8f8ff'
          : ch.kind === 'boss'
            ? '#4d3c66'
            : '#8a7c72'
      for (let k = 0; k < h; k++) {
        const w = Math.max(1, Math.round(((h - k) / h) * 3))
        ctx.fillStyle = baseCol
        ctx.fillRect(sx - (w >> 1), sy + k, w, 1)
        if (w >= 2) {
          ctx.fillStyle = hiCol
          ctx.fillRect(sx - (w >> 1), sy + k, 1, 1)
        }
      }
    }

    // 4. 吊り鎖（罠・宝物庫・守護者の間）または 垂れツタ（温泉・キノコ・スライム）
    if (ch.kind === 'trap' || ch.kind === 'treasury' || ch.kind === 'boss') {
      const chainX = cx + Math.round(rxPx * 0.44)
      const topY = fy - Math.round(ryPx * 0.85)
      for (let y = 0; y < 10; y += 2) {
        ctx.fillStyle = y % 4 === 0 ? '#7c8696' : '#4a505e'
        ctx.fillRect(chainX, topY + y, 1, 2)
      }
    } else if (ch.kind === 'onsen' || ch.kind === 'mushroom' || ch.kind === 'slime') {
      for (const vx of [cx - Math.round(rxPx * 0.52), cx + Math.round(rxPx * 0.48)]) {
        const topY = fy - Math.round(ryPx * 0.82)
        const vLen = 7 + (ch.seed % 5)
        for (let y = 0; y < vLen; y++) {
          ctx.fillStyle = y % 2 === 0 ? '#4e9642' : '#326630'
          ctx.fillRect(vx + (y % 3 === 0 ? 1 : 0), topY + y, 1, 1)
        }
      }
    }

    // 5. 部屋の隅の小さな蜘蛛の巣（古い迷宮感！）
    if (ch.kind === 'trap' || ch.kind === 'treasury' || ch.kind === 'entrance' || ch.kind === 'altar') {
      const webX = cx - Math.round(rxPx * 0.66)
      const webY = fy - Math.round(ryPx * 0.72)
      ctx.save()
      ctx.globalAlpha = 0.42
      ctx.drawImage(decor.cobweb, webX, webY)
      ctx.restore()
    }

    // 6. 湿った部屋の苔
    if (ch.kind === 'onsen' || ch.kind === 'mushroom' || ch.kind === 'slime' || ch.floorY > -5) {
      ctx.fillStyle = '#366834'
      ctx.fillRect(cx - Math.round(rxPx * 0.66), fy - 2, 8, 2)
      ctx.fillRect(cx + Math.round(rxPx * 0.46), fy - 2, 7, 2)
      ctx.fillStyle = '#6eb452'
      ctx.fillRect(cx - Math.round(rxPx * 0.63), fy - 3, 5, 1)
    }
  }

  /** 3 段階クオンタイズ（段付き）ピクセルライティング：ぼやけない本格ドット絵の光輪！ */
  private drawQuantizedLights(
    ctx: CanvasRenderingContext2D,
    lights: { x: number; y: number; r: number; col: string; alpha: number }[],
  ) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (const ls of lights) {
      const lx = Math.round(ls.x)
      const ly = Math.round(ls.y)
      const r1 = Math.round(ls.r)
      const r2 = Math.round(ls.r * 0.62)
      const r3 = Math.round(ls.r * 0.3)
      ctx.fillStyle = ls.col

      ctx.globalAlpha = ls.alpha * 0.28
      ctx.beginPath()
      ctx.arc(lx, ly, r1, 0, Math.PI * 2)
      ctx.fill()

      ctx.globalAlpha = ls.alpha * 0.42
      ctx.beginPath()
      ctx.arc(lx, ly, r2, 0, Math.PI * 2)
      ctx.fill()

      ctx.globalAlpha = ls.alpha * 0.55
      ctx.beginPath()
      ctx.arc(lx, ly, r3, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  /** 昼→夕焼け→星空の 2D ピクセル昼夜サイクル（約 90 秒周期）＋ゆっくり流れるドット絵の雲 */
  private drawDynamicSky(ctx: CanvasRenderingContext2D, t: number): number {
    // 0 = 昼, 0.5 = 夕焼け, 1 = 星空（なめらかに行き来）
    const cycle = (Math.sin(t * 0.07 - 0.8) + 1) * 0.5
    const dayBands: RGB[] = [
      [56, 86, 134],
      [74, 112, 158],
      [104, 146, 184],
      [148, 184, 206],
    ]
    const duskBands: RGB[] = [
      [62, 46, 94],
      [118, 66, 102],
      [194, 104, 88],
      [238, 168, 104],
    ]
    const nightBands: RGB[] = [
      [18, 20, 44],
      [26, 30, 62],
      [38, 42, 82],
      [54, 58, 98],
    ]

    const mix = (a: RGB, b: RGB, u: number) =>
      `rgb(${Math.round(a[0] + (b[0] - a[0]) * u)},${Math.round(a[1] + (b[1] - a[1]) * u)},${Math.round(a[2] + (b[2] - a[2]) * u)})`

    const bandH = Math.ceil(SURFACE_PX / 4)
    for (let i = 0; i < 4; i++) {
      let col: string
      if (cycle < 0.5) {
        col = mix(dayBands[i], duskBands[i], cycle * 2)
      } else {
        col = mix(duskBands[i], nightBands[i], (cycle - 0.5) * 2)
      }
      ctx.fillStyle = col
      ctx.fillRect(0, i * bandH, WORLD_PX_W, bandH + 1)
    }

    // 星空＆三日月（夜に近づくほどくっきり瞬く）
    if (cycle > 0.55) {
      const starAlpha = Math.min(1, (cycle - 0.55) / 0.35)
      for (let i = 0; i < 24; i++) {
        const sx = Math.floor(hash2(i * 3.7, 1.1) * (WORLD_PX_W - 6)) + 3
        const sy = Math.floor(hash2(i * 2.3, 4.9) * (SURFACE_PX - 18)) + 2
        const tw = Math.sin(t * 3.2 + i * 2.1) > 0.2 ? 1 : 0.45
        ctx.fillStyle = i % 3 === 0 ? `rgba(255,244,196,${(starAlpha * tw).toFixed(2)})` : `rgba(220,236,255,${(starAlpha * tw).toFixed(2)})`
        ctx.fillRect(sx, sy, 1, 1)
      }
      // 三日月
      const mx = 224
      const my = 10
      ctx.save()
      ctx.globalAlpha = starAlpha
      ctx.fillStyle = '#fff2b0'
      ctx.fillRect(mx, my, 5, 5)
      ctx.fillStyle = '#181a38'
      ctx.fillRect(mx + 2, my, 3, 4)
      ctx.restore()
    }

    // ゆっくり流れるドット絵の雲
    const cloudTop = cycle > 0.65 ? '#58628c' : cycle > 0.35 ? '#f6cca8' : '#eaf4ff'
    const cloudBot = cycle > 0.65 ? '#3c4268' : cycle > 0.35 ? '#c47c78' : '#b2cee6'
    const clouds = [
      { x0: 18, y: 10, w: 26, spd: 1.8 },
      { x0: 112, y: 7, w: 20, spd: 1.3 },
      { x0: 196, y: 12, w: 30, spd: 2.1 },
    ]
    for (const cl of clouds) {
      const cx = Math.floor(((cl.x0 + t * cl.spd) % (WORLD_PX_W + 40)) - 20)
      ctx.fillStyle = cloudTop
      ctx.fillRect(cx, cl.y, cl.w, 3)
      ctx.fillRect(cx + 4, cl.y - 2, cl.w - 8, 2)
      ctx.fillStyle = cloudBot
      ctx.fillRect(cx + 1, cl.y + 3, cl.w - 2, 1)
    }

    return cycle
  }

  /** 毎フレーム描画 */
  render(
    canvas: HTMLCanvasElement,
    nest: AntNest,
    raiders: RaiderSystem,
    t: number,
    dt: number,
    camX: number,
    camY: number,
    camZoom: number,
    highQuality: boolean,
  ) {
    this.sync(nest)
    if (this.corePulse > 0) this.corePulse = Math.max(0, this.corePulse - dt * 2.3)

    const ctx = this.fctx

    // 1. 動的昼夜スカイ＋流れる雲を描き、その上にプリベイク地形を重ねる
    ctx.clearRect(0, 0, WORLD_PX_W, WORLD_PX_H)
    const skyCycle = this.drawDynamicSky(ctx, t)
    ctx.drawImage(this.terrainCache, 0, 0)

    // 1.5 地上の丘に「稼ぎ＆撃退数で勝手に育つ 2D ドット絵の城」を描画（夜は窓が暖かく灯る！）
    const decor = getDecorSprites()
    const score = raiders.totalGold + raiders.totalDefeated * 35
    const castleKey = score >= 1200 ? 'castle3' : score >= 350 ? 'castle2' : 'castle1'
    const castleImg = decor[castleKey]
    const castleX = 186
    const castleY = SURFACE_PX - 7
    ctx.drawImage(castleImg, castleX - (castleImg.width >> 1), castleY - castleImg.height)

    // 2. 部屋ごとのアニメーション仕掛け・松明・水滴・極小番人・ランク星
    const lightSpots: { x: number; y: number; r: number; col: string; alpha: number }[] = []
    if (skyCycle > 0.45) {
      lightSpots.push({ x: castleX, y: castleY - 5, r: 16, col: '#ffd268', alpha: (skyCycle - 0.45) * 0.65 })
    }
    // 未解放階層の南京錠がほのかに脈打つ
    if (nest.unlockedFloors < MAX_FLOORS) {
      const sealY = Math.round(this.wyToPy(nest.unlockedDepthY()))
      const pulse = 0.22 + 0.12 * Math.sin(t * 2.8)
      lightSpots.push({ x: WORLD_PX_W >> 1, y: sealY, r: 16, col: '#ffcf54', alpha: pulse })
    }
    const resSprites = getResidentSprites()
    for (const ch of nest.chambers) {
      this.drawChamberAnimated(ctx, ch, t, lightSpots)
      // 湿った部屋の天井から落ちる 1px 水滴アニメ
      if (ch.kind === 'onsen' || ch.kind === 'mushroom' || ch.kind === 'crystal') {
        const dropT = (t * 0.65 + ch.seed * 0.013) % 1
        if (dropT < 0.72) {
          const p = dropT / 0.72
          const dx = Math.round(this.wxToPx(ch.x - ch.rx * 0.28))
          const topY = Math.round(this.wyToPy(ch.floorY + ch.ry * 0.75))
          const fy = Math.round(this.wyToPy(ch.floorY))
          const dy = Math.round(topY + p * p * (fy - topY - 2))
          ctx.fillStyle = '#9cf6ff'
          ctx.fillRect(dx, dy, 1, 2)
        }
      }
      // 配置した番人（guardLevel 1 = 通常番人, 2 = 熟練番人・金の王冠＋オーラ）
      if (ch.guardLevel > 0) {
        const gx = Math.round(this.wxToPx(ch.x - ch.rx * 0.44))
        const gy = Math.round(this.wyToPy(ch.floorY)) - 1
        const gSpr =
          ch.kind === 'inn' || ch.kind === 'shop' || ch.kind === 'onsen' || ch.kind === 'treasury'
            ? resSprites.keeper
            : ch.kind === 'slime' || ch.kind === 'mushroom'
              ? resSprites.slime
              : ch.kind === 'crystal' || ch.kind === 'altar'
                ? resSprites.wisp
                : resSprites.sentry
        const gFrame = Math.floor(t * 3.2 + ch.id) & 1
        drawPixelSprite(ctx, gSpr, gFrame, gx, gy, false, false)
        if (ch.guardLevel >= 2) {
          const cy = gy - gSpr.h - 2 - (gFrame ? 1 : 0)
          ctx.fillStyle = '#181216'
          ctx.fillRect(gx - 3, cy - 1, 6, 4)
          ctx.fillStyle = '#ffe058'
          ctx.fillRect(gx - 2, cy, 1, 2)
          ctx.fillRect(gx, cy, 1, 2)
          ctx.fillRect(gx + 2, cy, 1, 2)
          ctx.fillRect(gx - 2, cy + 1, 5, 1)
          lightSpots.push({ x: gx, y: gy - 5, r: 12, col: '#ffe270', alpha: 0.28 })
        }
      }
      // 部屋ランク星（Lv.2〜5 → 最大 4 星）
      if (ch.level > 1) {
        const cx = Math.round(this.wxToPx(ch.x))
        const topY = Math.round(this.wyToPy(ch.floorY + ch.ry * 0.82))
        const stars = ch.level - 1
        for (let i = 0; i < stars; i++) {
          const sx = cx + Math.round((i - (stars - 1) * 0.5) * 5)
          const bob = Math.round(Math.sin(t * 4 + i + ch.id) * 1)
          ctx.fillStyle = '#181216'
          ctx.fillRect(sx - 2, topY + bob - 1, 5, 5)
          ctx.fillStyle = ch.level >= 4 ? '#7effe8' : '#ffd858'
          ctx.fillRect(sx - 1, topY + bob, 3, 3)
          ctx.fillStyle = '#fff9d6'
          ctx.fillRect(sx, topY + bob, 1, 1)
        }
      }
      // タップ選択中の部屋ハイライト（脈打つ黄金の四隅ブラケット）
      if (ch.id === this.selectedChamberId) {
        const cx = Math.round(this.wxToPx(ch.x))
        const fy = Math.round(this.wyToPy(ch.floorY))
        const pad = Math.round(Math.sin(t * 6) * 1)
        const w = Math.round(ch.rx * PPU * 0.88) + pad
        const h = Math.round(ch.ry * PPU * 0.86) + pad
        const x0 = cx - w
        const x1 = cx + w
        const y0 = fy - h
        const y1 = fy + 2
        const arm = 5
        ctx.fillStyle = '#161018'
        // 外影
        ctx.fillRect(x0 - 1, y0 - 1, arm + 2, 3)
        ctx.fillRect(x0 - 1, y0 - 1, 3, arm + 2)
        ctx.fillRect(x1 - arm - 1, y0 - 1, arm + 2, 3)
        ctx.fillRect(x1 - 2, y0 - 1, 3, arm + 2)
        ctx.fillRect(x0 - 1, y1 - 2, arm + 2, 3)
        ctx.fillRect(x0 - 1, y1 - arm - 1, 3, arm + 2)
        ctx.fillRect(x1 - arm - 1, y1 - 2, arm + 2, 3)
        ctx.fillRect(x1 - 2, y1 - arm - 1, 3, arm + 2)
        // 黄金ブラケット
        ctx.fillStyle = '#ffe670'
        ctx.fillRect(x0, y0, arm, 1)
        ctx.fillRect(x0, y0, 1, arm)
        ctx.fillRect(x1 - arm, y0, arm, 1)
        ctx.fillRect(x1 - 1, y0, 1, arm)
        ctx.fillRect(x0, y1 - 1, arm, 1)
        ctx.fillRect(x0, y1 - arm, 1, arm)
        ctx.fillRect(x1 - arm, y1 - 1, arm, 1)
        ctx.fillRect(x1 - 1, y1 - arm, 1, arm)
        lightSpots.push({ x: cx, y: fy - (h >> 1), r: 22, col: '#ffe278', alpha: 0.24 })
      }
    }

    // 3. ドット絵侵入者（歩容・向き・被弾白フラッシュ・倒れアニメ・極小 HP バー・黄金勇者オーラ）
    const rSprites = getRaiderSprites()
    for (const r of raiders.raiders) {
      const px = this.wxToPx(r.x)
      const py = this.wyToPy(r.y)
      const spr = rSprites[r.role]

      if (r.dyingTimer > 0) {
        const p = 1 - Math.max(0, r.dyingTimer / 0.52)
        const rot = -r.facing * Math.min(1.5, p * 2.3)
        const hop = Math.sin(p * Math.PI) * 3
        drawPixelSprite(ctx, spr, 0, px, py - hop, r.facing < 0, p < 0.35, rot, Math.max(0.15, 1 - p * 0.85))
        continue
      }

      const moving = r.waypoints.length > 0
      const frame = moving ? Math.floor(t * 7 + r.phase) & 1 : 0
      const hop = r.hitFlash > 0 ? Math.round(Math.sin(r.hitFlash * Math.PI) * 3) : 0
      drawPixelSprite(ctx, spr, frame, px, py - hop, r.facing < 0, r.hitFlash > 0.35)

      const bw = r.role === 'goldHero' ? 12 : 10
      const bx = Math.round(px - bw / 2)
      const by = Math.round(py - spr.h - 4 - hop)
      ctx.fillStyle = '#171117'
      ctx.fillRect(bx - 1, by - 1, bw + 2, 4)
      ctx.fillStyle = '#3d1c20'
      ctx.fillRect(bx, by, bw, 2)
      const fillW = Math.max(1, Math.round((r.hp / r.maxHp) * bw))
      ctx.fillStyle = r.role === 'goldHero' ? '#ffe058' : r.hp / r.maxHp > 0.4 ? '#ff5e58' : '#ffb84c'
      ctx.fillRect(bx, by, fillW, 2)

      if (r.role === 'goldHero') {
        const spx = Math.round(px + Math.sin(t * 9 + r.id) * 6)
        const spy = Math.round(py - 7 + Math.cos(t * 7 + r.id) * 4)
        ctx.fillStyle = '#fff6b8'
        ctx.fillRect(spx, spy, 1, 1)
        lightSpots.push({ x: px, y: py - 6, r: 18, col: '#ffe064', alpha: 0.36 })
      } else {
        lightSpots.push({ x: px + r.facing * 3, y: py - 5, r: 13, col: '#ffd27a', alpha: 0.24 })
      }
    }

    // 4. 衝撃リング
    for (const b of raiders.bursts) {
      const p = b.age / b.maxAge
      const bx = Math.round(this.wxToPx(b.x))
      const by = Math.round(this.wyToPy(b.y))
      const rad = 3 + p * 12
      ctx.save()
      ctx.globalAlpha = Math.max(0, (1 - p) * 0.9)
      ctx.strokeStyle = b.color
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(bx, by, rad, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    // 5. 火花・飛沫ピクセル
    for (const s of raiders.sparks) {
      const sx = Math.round(this.wxToPx(s.x))
      const sy = Math.round(this.wyToPy(s.y))
      ctx.fillStyle = s.color
      ctx.fillRect(sx, sy, 2, 2)
    }

    // 6. コアへ飛ぶエネルギー玉
    for (const o of raiders.orbs) {
      const ox = Math.round(this.wxToPx(o.x))
      const oy = Math.round(this.wyToPy(o.y))
      const tx = Math.round(this.wxToPx(o.px))
      const ty = Math.round(this.wyToPy(o.py))
      ctx.strokeStyle = o.color
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(tx, ty)
      ctx.lineTo(ox, oy)
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(ox - 1, oy - 1, 2, 2)
      ctx.fillStyle = o.color
      ctx.fillRect(ox - 2, oy, 1, 1)
      ctx.fillRect(ox + 1, oy, 1, 1)
      ctx.fillRect(ox, oy - 2, 1, 1)
      ctx.fillRect(ox, oy + 1, 1, 1)
      lightSpots.push({ x: ox, y: oy, r: 9, col: o.color, alpha: 0.34 })
    }

    // 7. ぼやけない 3 段階クオンタイズ・ピクセルライティング
    if (highQuality) {
      this.drawQuantizedLights(ctx, lightSpots)
    }

    // 8. 画面キャンバスへニアレストネイバー拡大転写
    const viewW = canvas.width
    const viewH = canvas.height
    const vctx = canvas.getContext('2d')!
    vctx.imageSmoothingEnabled = false

    vctx.fillStyle = '#1b1822'
    vctx.fillRect(0, 0, viewW, viewH)

    const fitScale = Math.min(viewW / WORLD_PX_W, (viewH - 126) / WORLD_PX_H)
    const scale = Math.max(1, fitScale / Math.max(0.38, camZoom))
    const focusPx = this.wxToPx(camX)
    const focusPy = this.wyToPy(camY)
    const offX = Math.round(viewW * 0.5 - focusPx * scale)
    const offY = Math.round(viewH * 0.45 - focusPy * scale)

    this.lastScale = scale
    this.lastOffX = offX
    this.lastOffY = offY

    vctx.drawImage(
      this.frameCanvas,
      0,
      0,
      WORLD_PX_W,
      WORLD_PX_H,
      offX,
      offY,
      Math.round(WORLD_PX_W * scale),
      Math.round(WORLD_PX_H * scale),
    )
  }

  private drawChamberAnimated(
    ctx: CanvasRenderingContext2D,
    ch: Chamber,
    t: number,
    lights: { x: number; y: number; r: number; col: string; alpha: number }[],
  ) {
    const cx = Math.round(this.wxToPx(ch.x))
    const fy = Math.round(this.wyToPy(ch.floorY))
    const rxPx = Math.round(ch.rx * PPU)
    const ryPx = Math.round(ch.ry * PPU)
    const resSprites = getResidentSprites()

    // 壁松明
    if (ch.torch && ch.kind !== 'core' && ch.kind !== 'crystal' && ch.kind !== 'altar' && ch.kind !== 'lava' && ch.kind !== 'slime') {
      const tx = cx - Math.round(rxPx * 0.48)
      const ty = fy - Math.min(16, Math.round(ryPx * 0.52))
      ctx.fillStyle = '#4e311c'
      ctx.fillRect(tx, ty, 2, 5)
      const flick = Math.floor(t * 9 + ch.seed) % 3
      ctx.fillStyle = '#ff882c'
      ctx.fillRect(tx - 1, ty - 3 - (flick === 0 ? 1 : 0), 4, 3 + (flick === 0 ? 1 : 0))
      ctx.fillStyle = '#fff296'
      ctx.fillRect(tx, ty - 2, 2, 2)
      lights.push({ x: tx + 1, y: ty - 2, r: 22 + flick * 2, col: '#ffaa44', alpha: 0.24 })
    }

    switch (ch.kind) {
      case 'entrance': {
        ctx.fillStyle = '#5a3a22'
        ctx.fillRect(cx - 13, fy - 16, 2, 15)
        ctx.fillRect(cx + 11, fy - 16, 2, 15)
        ctx.fillRect(cx - 14, fy - 17, 28, 2)
        const sway = Math.round(Math.sin(t * 2.5) * 1)
        ctx.fillStyle = '#ffe078'
        ctx.fillRect(cx - 1 + sway, fy - 14, 3, 4)
        lights.push({ x: cx + sway, y: fy - 12, r: 21, col: '#ffd268', alpha: 0.28 })
        ctx.fillStyle = '#c84840'
        ctx.fillRect(cx - 12, fy - 3, 24, 2)
        ctx.fillStyle = '#f4c858'
        ctx.fillRect(cx - 11, fy - 3, 22, 1)
        ctx.fillStyle = '#8c5c34'
        ctx.fillRect(cx - 18, fy - 7, 5, 6)
        ctx.fillStyle = '#4e311c'
        ctx.fillRect(cx - 18, fy - 5, 5, 1)
        break
      }

      case 'inn': {
        // 石造り暖炉（左奥）＋揺らめく炎＋小さな煙
        ctx.fillStyle = '#5e5652'
        ctx.fillRect(cx - 21, fy - 11, 7, 10)
        ctx.fillStyle = '#241a1c'
        ctx.fillRect(cx - 19, fy - 6, 4, 5)
        const fH = 2 + (Math.floor(t * 8 + ch.seed) % 2)
        ctx.fillStyle = '#ff7e2c'
        ctx.fillRect(cx - 19, fy - 2 - fH, 4, fH)
        ctx.fillStyle = '#ffe878'
        ctx.fillRect(cx - 18, fy - 3, 2, 2)
        lights.push({ x: cx - 17, y: fy - 5, r: 16, col: '#ff9c38', alpha: 0.22 })

        ctx.fillStyle = '#5a3a22'
        ctx.fillRect(cx - 12, fy - 5, 18, 4)
        ctx.fillStyle = '#d44c44'
        ctx.fillRect(cx - 8, fy - 7, 13, 3)
        ctx.fillStyle = '#f6ecd4'
        ctx.fillRect(cx - 12, fy - 7, 4, 2)
        ctx.fillStyle = '#8c5c34'
        ctx.fillRect(cx + 8, fy - 5, 5, 4)
        ctx.fillStyle = '#ffd864'
        ctx.fillRect(cx + 9, fy - 8, 3, 3)
        drawPixelSprite(ctx, resSprites.keeper, Math.floor(t * 3 + ch.id) & 1, cx + 14, fy - 1, true, false)
        break
      }

      case 'shop': {
        ctx.fillStyle = '#8c5c34'
        ctx.fillRect(cx - 12, fy - 8, 22, 7)
        ctx.fillStyle = '#5a3a22'
        ctx.fillRect(cx - 12, fy - 8, 22, 1)
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = i % 2 === 0 ? '#d44c44' : '#f4e8d0'
          ctx.fillRect(cx - 13 + i * 4, fy - 19, 4, 3)
        }
        // 揺れる吊り下げ看板（ポーションマーク）
        const sw = Math.round(Math.sin(t * 2.2 + ch.seed) * 1)
        ctx.fillStyle = '#4e311c'
        ctx.fillRect(cx - 17, fy - 16, 1, 2)
        ctx.fillStyle = '#c88e48'
        ctx.fillRect(cx - 20 + sw, fy - 14, 7, 5)
        ctx.fillStyle = '#54c8ff'
        ctx.fillRect(cx - 18 + sw, fy - 13, 3, 3)
        const cols = ['#ff5e6c', '#54c8ff', '#7ce86a', '#ffd24c']
        cols.forEach((c, i) => {
          ctx.fillStyle = c
          ctx.fillRect(cx - 10 + i * 5, fy - 11, 2, 3)
        })
        drawPixelSprite(ctx, resSprites.keeper, Math.floor(t * 3 + ch.id) & 1, cx + 10, fy - 1, true, false)
        break
      }

      case 'onsen': {
        const w = Math.min(34, Math.round(rxPx * 1.25))
        ctx.fillStyle = '#7e766c'
        ctx.fillRect(cx - (w >> 1), fy - 5, w, 5)
        ctx.fillStyle = '#4ad8d0'
        ctx.fillRect(cx - (w >> 1) + 2, fy - 4, w - 4, 3)
        // 竹筒の湯口＋注ぎ落ちるお湯アニメ
        const bx = cx - (w >> 1) - 2
        ctx.fillStyle = '#5e9644'
        ctx.fillRect(bx, fy - 11, 2, 6)
        ctx.fillRect(bx + 1, fy - 10, 5, 2)
        const pour = Math.floor(t * 10) % 2
        ctx.fillStyle = pour === 0 ? '#aef8f4' : '#58e4dc'
        ctx.fillRect(bx + 5, fy - 9, 1, 5)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(bx + 4 + pour, fy - 4, 2, 1)

        const shim = Math.floor(t * 5) % 4
        ctx.fillStyle = '#aef8f4'
        ctx.fillRect(cx - 8 + shim * 3, fy - 4, 5, 1)
        for (let i = 0; i < 4; i++) {
          const ph = (t * 0.45 + i * 0.25 + ch.seed * 0.001) % 1
          const sy = Math.round(fy - 7 - ph * 12)
          const sx = cx - 9 + i * 6 + Math.round(Math.sin(t * 2 + i) * 1.5)
          ctx.fillStyle = ph < 0.7 ? 'rgba(235, 250, 255, 0.72)' : 'rgba(235, 250, 255, 0.3)'
          ctx.fillRect(sx, sy, 2, 2)
        }
        lights.push({ x: cx, y: fy - 5, r: 22, col: '#5cf0e8', alpha: 0.24 })
        break
      }

      case 'mushroom': {
        const specs: [number, number, string, string][] = [
          [-12, 7, '#58e8d0', '#b8fff0'],
          [-5, 11, '#c87cf8', '#f0d0ff'],
          [2, 9, '#58e8d0', '#b8fff0'],
          [9, 10, '#c87cf8', '#f0d0ff'],
          [14, 6, '#58e8d0', '#b8fff0'],
        ]
        for (const [ox, h, cap, dot] of specs) {
          ctx.fillStyle = '#ece2cc'
          ctx.fillRect(cx + ox - 1, fy - h + 3, 2, h - 3)
          ctx.fillStyle = cap
          ctx.fillRect(cx + ox - 4, fy - h + 1, 8, 3)
          ctx.fillRect(cx + ox - 2, fy - h, 4, 1)
          ctx.fillStyle = dot
          ctx.fillRect(cx + ox - 2, fy - h + 1, 1, 1)
          ctx.fillRect(cx + ox + 1, fy - h + 2, 1, 1)
        }
        for (let i = 0; i < 5; i++) {
          const ph = (t * 0.5 + i * 0.2 + ch.seed * 0.01) % 1
          const sx = cx - 12 + i * 6 + Math.round(Math.sin(t * 2.4 + i) * 2)
          const sy = Math.round(fy - 8 - ph * 11)
          ctx.fillStyle = '#96ffb8'
          ctx.fillRect(sx, sy, 1, 1)
        }
        lights.push({ x: cx, y: fy - 8, r: 22, col: '#70f8b8', alpha: 0.22 })
        break
      }

      case 'slime': {
        const w = Math.min(34, Math.round(rxPx * 1.25))
        ctx.fillStyle = '#68625c'
        ctx.fillRect(cx - (w >> 1), fy - 4, w, 4)
        ctx.fillStyle = '#4ad858'
        ctx.fillRect(cx - (w >> 1) + 2, fy - 4, w - 4, 3)
        for (let i = 0; i < 4; i++) {
          const b = Math.sin(t * 3.4 + i * 1.7 + ch.seed)
          if (b > 0) {
            ctx.fillStyle = '#b4ff98'
            ctx.fillRect(cx - 10 + i * 7, fy - 5 - Math.round(b * 2), 2, 2)
          }
        }
        drawPixelSprite(ctx, resSprites.slime, Math.floor(t * 4 + ch.id) & 1, cx + 8, fy - 3, false, false)
        lights.push({ x: cx, y: fy - 5, r: 22, col: '#62f26e', alpha: 0.26 })
        break
      }

      case 'treasury': {
        ctx.fillStyle = '#ffd24c'
        ctx.fillRect(cx - 14, fy - 4, 7, 3)
        ctx.fillRect(cx - 12, fy - 6, 3, 2)
        ctx.fillRect(cx + 6, fy - 4, 8, 3)
        ctx.fillRect(cx + 8, fy - 6, 4, 2)
        const open = Math.sin(t * 2.1 + ch.seed * 0.01) > 0.55
        ctx.fillStyle = '#181116'
        ctx.fillRect(cx - 6, fy - 9, 12, 8)
        ctx.fillStyle = '#6e4222'
        ctx.fillRect(cx - 5, fy - 6, 10, 4)
        ctx.fillStyle = '#ffd24c'
        ctx.fillRect(cx - 5, open ? fy - 11 : fy - 8, 10, 2)
        if (open) {
          ctx.fillStyle = '#fff6e4'
          ctx.fillRect(cx - 4, fy - 8, 1, 2)
          ctx.fillRect(cx - 1, fy - 8, 1, 2)
          ctx.fillRect(cx + 2, fy - 8, 1, 2)
        }
        break
      }

      case 'trap': {
        const w = Math.min(28, Math.round(rxPx * 1.1))
        ctx.fillStyle = '#5c6676'
        ctx.fillRect(cx - (w >> 1), fy - 2, w, 2)
        ctx.fillStyle = '#cfd8e4'
        for (let sx = cx - (w >> 1) + 2; sx < cx + (w >> 1) - 2; sx += 5) {
          ctx.fillRect(sx, fy - 5, 1, 3)
          ctx.fillRect(sx - 1, fy - 3, 3, 1)
        }
        // 床レールを左右に走る回転ノコギリ！
        const sawX = cx + Math.round(Math.sin(t * 2.1 + ch.seed) * (w * 0.34))
        const spin = Math.floor(t * 14) & 1
        ctx.fillStyle = '#e6eef8'
        ctx.fillRect(sawX - 2, fy - 6, 5, 4)
        ctx.fillStyle = '#ff5e58'
        ctx.fillRect(sawX - (spin ? 3 : 1), fy - 5, spin ? 7 : 3, 1)

        const pivotY = fy - Math.round(ryPx * 0.88)
        const ang = Math.sin(t * 2.9 + ch.seed * 0.01) * 0.62
        const bx = cx + Math.round(Math.sin(ang) * 14)
        const by = pivotY + Math.round(Math.cos(ang) * 14)
        ctx.strokeStyle = '#7e8898'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(cx, pivotY)
        ctx.lineTo(bx, by)
        ctx.stroke()
        ctx.fillStyle = '#dce4f0'
        ctx.fillRect(bx - 4, by - 2, 8, 4)
        ctx.fillStyle = '#ff685c'
        ctx.fillRect(bx - 4, by + 1, 8, 1)
        break
      }

      case 'lava': {
        const w = Math.min(34, Math.round(rxPx * 1.25))
        ctx.fillStyle = '#362d34'
        ctx.fillRect(cx - (w >> 1), fy - 4, w, 4)
        ctx.fillStyle = '#ff5422'
        ctx.fillRect(cx - (w >> 1) + 2, fy - 4, w - 4, 3)
        ctx.fillStyle = '#ffd24c'
        const wave = Math.floor(t * 6) % 5
        ctx.fillRect(cx - 9 + wave * 3, fy - 4, 6, 1)
        for (let i = 0; i < 4; i++) {
          const ph = (t * 0.7 + i * 0.25 + ch.seed * 0.01) % 1
          const ex = cx - 10 + i * 7 + Math.round(Math.sin(t * 3 + i) * 1.5)
          const ey = Math.round(fy - 5 - ph * 12)
          ctx.fillStyle = ph < 0.5 ? '#ffe268' : '#ff6428'
          ctx.fillRect(ex, ey, 2, 2)
        }
        lights.push({ x: cx, y: fy - 6, r: 26, col: '#ff6428', alpha: 0.32 })
        break
      }

      case 'crystal': {
        const shards: [number, number, string][] = [
          [-9, 10, '#6ce8ff'],
          [-2, 15, '#c898ff'],
          [5, 11, '#6ce8ff'],
          [10, 7, '#c898ff'],
        ]
        for (const [ox, h, col] of shards) {
          ctx.fillStyle = col
          ctx.fillRect(cx + ox - 1, fy - h, 3, h - 1)
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(cx + ox - 1, fy - h, 1, Math.max(2, h >> 1))
        }
        for (let i = 0; i < 3; i++) {
          const ph = (t * 0.6 + i * 0.33 + ch.seed * 0.01) % 1
          ctx.fillStyle = '#a8f8ff'
          ctx.fillRect(cx - 7 + i * 7, Math.round(fy - 7 - ph * 12), 1, 1)
        }
        lights.push({ x: cx, y: fy - 9, r: 24, col: '#78eeff', alpha: 0.28 })
        break
      }

      case 'altar': {
        ctx.fillStyle = '#b478ff'
        ctx.fillRect(cx - 10, fy - 2, 20, 1)
        ctx.fillStyle = '#7cf0ff'
        ctx.fillRect(cx - 5, fy - 2, 10, 1)
        const bob = Math.round(Math.sin(t * 2.8 + ch.seed) * 2)
        ctx.fillStyle = '#d49eff'
        ctx.fillRect(cx - 2, fy - 14 + bob, 4, 6)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(cx - 1, fy - 13 + bob, 2, 3)
        drawPixelSprite(ctx, resSprites.wisp, Math.floor(t * 3 + ch.id) & 1, cx + 11, fy - 3 + bob, true, false)
        lights.push({ x: cx, y: fy - 11, r: 24, col: '#c484ff', alpha: 0.3 })
        break
      }

      case 'boss': {
        ctx.fillStyle = '#2a2038'
        ctx.fillRect(cx - 13, fy - 17, 3, 16)
        ctx.fillRect(cx + 10, fy - 17, 3, 16)
        ctx.fillStyle = '#ff486a'
        ctx.fillRect(cx - 12, fy - 15, 1, 2)
        ctx.fillRect(cx + 11, fy - 15, 1, 2)
        const bob = Math.round(Math.sin(t * 2.5 + ch.seed) * 2)
        ctx.fillStyle = '#dce4f0'
        ctx.fillRect(cx - 1, fy - 20 + bob, 3, 12)
        ctx.fillStyle = '#483a5c'
        ctx.fillRect(cx - 4, fy - 9 + bob, 9, 2)
        ctx.fillStyle = '#ff486a'
        ctx.fillRect(cx, fy - 9 + bob, 1, 2)
        drawPixelSprite(ctx, resSprites.sentry, Math.floor(t * 3 + ch.id) & 1, cx - 8, fy - 1, false, false)
        lights.push({ x: cx, y: fy - 12, r: 28, col: '#ff486a', alpha: 0.32 })
        break
      }

      case 'core': {
        const pulse = this.corePulse
        const bob = Math.round(Math.sin(t * 2.2) * 2)
        ctx.fillStyle = '#706878'
        ctx.fillRect(cx - 14, fy - 6, 28, 5)
        ctx.fillStyle = '#b478ff'
        ctx.fillRect(cx - 16, fy - 2, 32, 1)
        const cw = Math.round(10 + pulse * 4)
        const chH = Math.round(16 + pulse * 5)
        const cy = fy - 17 + bob
        ctx.fillStyle = '#181020'
        ctx.fillRect(cx - (cw >> 1) - 1, cy - (chH >> 1) - 1, cw + 2, chH + 2)
        ctx.fillStyle = pulse > 0.25 ? '#f2ccff' : '#d29aff'
        ctx.fillRect(cx - (cw >> 1), cy - (chH >> 1), cw, chH)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(cx - (cw >> 2), cy - (chH >> 2), Math.max(2, cw >> 1), Math.max(3, chH >> 1))
        for (let i = 0; i < 4; i++) {
          const a = t * (1.4 + pulse) + (i / 4) * Math.PI * 2
          const sx = Math.round(cx + Math.cos(a) * 16)
          const sy = Math.round(cy + Math.sin(a) * 6)
          ctx.fillStyle = '#84f4ff'
          ctx.fillRect(sx - 1, sy - 2, 3, 4)
        }
        lights.push({
          x: cx,
          y: cy,
          r: 40 + pulse * 16,
          col: '#d294ff',
          alpha: 0.36 + pulse * 0.22,
        })
        break
      }
    }
  }
}
