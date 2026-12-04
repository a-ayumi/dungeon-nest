import {
  AntLayer,
  AntNest,
  NEST_H,
  NEST_W,
  noise2,
  type Chamber,
} from './antNest'
import type { RaiderSystem } from './raiders'
import {
  drawPixelSprite,
  getRaiderSprites,
  getResidentSprites,
} from './sprites2d'

/**
 * 2D ピクセルアート・アリの巣ダンジョンレンダラー（完全 2D・Three.js 不使用）。
 *
 * - 1 ワールド単位 = 20px（260×356 px の高密度ドット絵バッファ）に描画し、整数・ニアレストネイバーで鮮明表示
 * - 地層（6 層＋4×4 ベイヤーディザ＋小石・鉱脈・穴ふち AO リム・木の根・鍾乳石・石畳・苔・石門）をバージョンごとにプリベイク
 * - 毎フレーム：部屋ごとのドット絵ギミック・極小番人・4 種のドット絵侵入者・火花・エネルギー玉・加算ピクセルライティングを重ね描き
 */

export type LayerView = 'front' | 'back'

export const PPU = 20
export const SURFACE_PX = 38
export const WORLD_PX_W = Math.round(NEST_W * PPU) // 260
export const WORLD_PX_H = SURFACE_PX + Math.round(NEST_H * PPU) // 358

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
]

const STRATA_EARTH: [number, number, number][] = [
  [156, 108, 70], // 浅層赤土
  [136, 89, 58],  // 粘土層
  [115, 76, 56],  // 濃茶土
  [92, 72, 66],   // 砂岩層
  [72, 77, 98],   // 蒼岩層
  [52, 50, 74],   // 深層玄武岩
]

const STRATA_BACK: [number, number, number][] = [
  [64, 42, 28],
  [54, 35, 25],
  [46, 31, 26],
  [39, 32, 34],
  [31, 35, 48],
  [24, 23, 38],
]

function hash2(x: number, y: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return v - Math.floor(v)
}

function strataAt(wx: number, wy: number): number {
  const wave =
    Math.sin(wx * 0.42 + 0.7) * 0.42 +
    Math.sin(wx * 0.95 - 1.2) * 0.16 +
    (noise2(wx * 0.5, wy * 0.5) - 0.5) * 0.55
  const depth = Math.max(0, -(wy + wave))
  return Math.min(5.99, (depth / NEST_H) * 6.0)
}

export class Renderer2D {
  private readonly frameCanvas: HTMLCanvasElement
  private readonly fctx: CanvasRenderingContext2D
  private readonly layerCache: [HTMLCanvasElement, HTMLCanvasElement]
  private lastVersion = -1

  layerView: LayerView = 'front'
  corePulse = 0

  /** 最新の描画変換パラメータ（3D ではなく 2D ワールド→画面座標投影に使用） */
  private lastScale = 1
  private lastOffX = 0
  private lastOffY = 0

  constructor() {
    this.frameCanvas = document.createElement('canvas')
    this.frameCanvas.width = WORLD_PX_W
    this.frameCanvas.height = WORLD_PX_H
    this.fctx = this.frameCanvas.getContext('2d')!
    this.fctx.imageSmoothingEnabled = false

    const c0 = document.createElement('canvas')
    c0.width = WORLD_PX_W
    c0.height = WORLD_PX_H
    const c1 = document.createElement('canvas')
    c1.width = WORLD_PX_W
    c1.height = WORLD_PX_H
    this.layerCache = [c0, c1]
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

  pulseCore(amount = 0.8) {
    this.corePulse = Math.min(1.6, this.corePulse + amount)
  }

  sync(nest: AntNest) {
    if (nest.version === this.lastVersion) return
    this.bakeLayer(nest, nest.front, this.layerCache[0], false)
    this.bakeLayer(nest, nest.back, this.layerCache[1], true)
    this.lastVersion = nest.version
  }

  /** SDF から緻密な 2D ピクセル断面図（地層ディザ・洞窟陰影・木の根・鍾乳石・石畳・石門）をプリベイク */
  private bakeLayer(nest: AntNest, layer: AntLayer, canvas: HTMLCanvasElement, isBack: boolean) {
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    const img = ctx.createImageData(WORLD_PX_W, WORLD_PX_H)
    const data = img.data

    // 1. 空＋地表＋6 地層ディザ＋洞窟内部（SDF 評価）
    for (let py = 0; py < WORLD_PX_H; py++) {
      const wy = (SURFACE_PX - py) / PPU
      for (let px = 0; px < WORLD_PX_W; px++) {
        const wx = px / PPU - NEST_W / 2
        const idx = (py * WORLD_PX_W + px) * 4

        // 地表より上（空グラデーション）
        const grassTopY = SURFACE_PX - 2 + Math.round(Math.sin(wx * 0.7) * 1.4)
        if (py < grassTopY) {
          const skyT = py / SURFACE_PX
          const r = Math.round(78 + skyT * 58)
          const g = Math.round(118 + skyT * 62)
          const b = Math.round(162 + skyT * 36)
          data[idx] = r
          data[idx + 1] = g
          data[idx + 2] = b
          data[idx + 3] = 255
          continue
        }

        // 表面の草皮（4px 厚）
        if (py < grassTopY + 4) {
          const edge = py === grassTopY
          const h = hash2(px, py)
          data[idx] = edge ? 116 : h > 0.5 ? 82 : 68
          data[idx + 1] = edge ? 174 : h > 0.5 ? 136 : 114
          data[idx + 2] = edge ? 74 : h > 0.5 ? 56 : 46
          data[idx + 3] = 255
          continue
        }

        const d = layer.sampleField(wx, wy)
        const sIdx = strataAt(wx, wy)
        const s0 = Math.min(5, Math.floor(sIdx))
        const s1 = Math.min(5, s0 + 1)
        const frac = sIdx - s0
        const bayer = BAYER4[py & 3][px & 3] / 16
        const si = frac > bayer ? s1 : s0
        const gNoise = hash2(px * 0.9 + (isBack ? 77 : 0), py * 0.9)

        if (d >= 0) {
          // 固体土壌
          const base = STRATA_EARTH[si]
          let mul = isBack ? 0.84 : 1.0
          // 土粒・石粒テクスチャ
          if (gNoise > 0.84) mul *= 1.1
          else if (gNoise < 0.16) mul *= 0.86

          // 穴のふちに沿った濃い土リム＋くっきり 1px 輪郭
          if (d < 0.055) {
            data[idx] = 24
            data[idx + 1] = 17
            data[idx + 2] = 21
            data[idx + 3] = 255
            continue
          } else if (d < 0.18) {
            mul *= 0.62 + (d / 0.18) * 0.32
          }

          // 外枠シャドウ
          if (px < 3 || px >= WORLD_PX_W - 3 || py >= WORLD_PX_H - 3) {
            mul *= 0.62
          }

          data[idx] = Math.min(255, Math.round(base[0] * mul))
          data[idx + 1] = Math.min(255, Math.round(base[1] * mul))
          data[idx + 2] = Math.min(255, Math.round(base[2] * mul))
          data[idx + 3] = 255
        } else {
          // くり抜かれた洞窟・通路内部（奥壁）
          const base = STRATA_BACK[si]
          let mul = isBack ? 0.9 : 1.0
          // 壁際 AO（縁ほど暗い）
          const ao = Math.min(1, -d / 0.34)
          mul *= 0.56 + ao * 0.44
          // 岩肌の微細な凹凸
          if (gNoise > 0.82) mul *= 1.12
          else if (gNoise < 0.18) mul *= 0.88
          // ブロック石積みっぽい微かな横目地（深層＆部屋の中央）
          if (py % 6 === 0 && (px + ((py / 6) | 0) * 5) % 10 < 8 && ao > 0.6) {
            mul *= 0.88
          }

          data[idx] = Math.min(255, Math.round(base[0] * mul))
          data[idx + 1] = Math.min(255, Math.round(base[1] * mul))
          data[idx + 2] = Math.min(255, Math.round(base[2] * mul))
          data[idx + 3] = 255
        }
      }
    }
    ctx.putImageData(img, 0, 0)

    // 2. 地表の装飾（小さな木・茂み・草むら・花・アリ塚入口）
    this.drawSurfaceDecor(ctx, nest, isBack)

    // 3. 垂れ下がる木の根っこ（浅層）
    const rootXs = [-5.3, -3.4, -1.7, 1.8, 3.6, 5.2]
    for (let i = 0; i < rootXs.length; i++) {
      let rx = Math.round(this.wxToPx(rootXs[i]))
      let ry = SURFACE_PX + 1
      const len = 24 + Math.round(hash2(i, 9.1) * 30)
      for (let s = 0; s < len; s++) {
        if (s % 4 === 0) rx += hash2(i, s) > 0.5 ? 1 : -1
        ctx.fillStyle = s < len * 0.45 ? '#5c3b22' : '#422816'
        ctx.fillRect(rx, ry + s, s < len * 0.5 ? 2 : 1, 1)
        if (s === 12 || s === 22) {
          const dir = s === 12 ? 1 : -1
          for (let b = 0; b < 7; b++) {
            ctx.fillRect(rx + dir * b, ry + s + Math.floor(b * 0.6), 1, 1)
          }
        }
      }
    }

    // 4. 土中の小石・深層の輝く鉱石クラスター
    for (let i = 0; i < 42; i++) {
      const h1 = hash2(i * 3.1 + (isBack ? 20 : 0), 4.7)
      const h2 = hash2(i * 5.7, 8.3 + (isBack ? 11 : 0))
      const wx = (h1 - 0.5) * (NEST_W - 1.1)
      const wy = -1.2 - h2 * (NEST_H - 2.0)
      if (layer.sampleField(wx, wy) < 0.34) continue
      const px = Math.round(this.wxToPx(wx))
      const py = Math.round(this.wyToPy(wy))
      if (wy > -9.2) {
        // 小石
        ctx.fillStyle = '#3a2e2a'
        ctx.fillRect(px - 2, py - 1, 5, 3)
        ctx.fillStyle = '#8b8276'
        ctx.fillRect(px - 1, py - 1, 3, 2)
        ctx.fillStyle = '#b4aa9a'
        ctx.fillRect(px - 1, py - 1, 1, 1)
      } else {
        // 鉱石（シアン／ゴールド）
        const cyan = i % 2 === 0
        ctx.fillStyle = '#181420'
        ctx.fillRect(px - 2, py - 2, 5, 5)
        ctx.fillStyle = cyan ? '#48b8d4' : '#c89228'
        ctx.fillRect(px - 1, py - 1, 3, 3)
        ctx.fillStyle = cyan ? '#a4f8ff' : '#ffe878'
        ctx.fillRect(px - 1, py - 1, 1, 2)
      }
    }

    // 5. 各部屋の静的ディテール（石畳・天井鍾乳石・壁苔・石門ポータル）
    for (const ch of layer.chambers) {
      this.drawChamberStatic(ctx, ch)
    }
  }

  private drawSurfaceDecor(ctx: CanvasRenderingContext2D, nest: AntNest, isBack: boolean) {
    // 雲
    ctx.fillStyle = 'rgba(232, 244, 255, 0.55)'
    ctx.fillRect(24, 7, 26, 4)
    ctx.fillRect(30, 5, 14, 2)
    ctx.fillRect(194, 10, 32, 4)
    ctx.fillRect(202, 8, 16, 2)

    // 背景の小さなドット絵の木（左右に 3 本）
    const trees = [22, 66, 224]
    for (let i = 0; i < trees.length; i++) {
      const tx = trees[i]
      const ty = SURFACE_PX - 2
      ctx.fillStyle = '#4e311c'
      ctx.fillRect(tx - 1, ty - 10, 3, 10)
      ctx.fillStyle = '#2d5c2a'
      ctx.fillRect(tx - 7, ty - 18, 15, 9)
      ctx.fillStyle = '#48883a'
      ctx.fillRect(tx - 6, ty - 22, 13, 8)
      ctx.fillStyle = '#6cb448'
      ctx.fillRect(tx - 4, ty - 24, 9, 5)
    }

    // 草の房＋小さな花
    for (let x = 4; x < WORLD_PX_W - 4; x += 7) {
      const h = hash2(x, 2.1)
      const gy = SURFACE_PX - 2 + Math.round(Math.sin((x / PPU - NEST_W / 2) * 0.7) * 1.4)
      ctx.fillStyle = '#3f6e2c'
      ctx.fillRect(x, gy - 2, 2, 2)
      if (h > 0.72) {
        ctx.fillStyle = h > 0.86 ? '#ffd858' : '#ff7878'
        ctx.fillRect(x + 1, gy - 3, 1, 1)
      }
    }

    // アリ塚入口（手前層のみ）
    const ent = nest.front.chambers[0]
    if (ent && !isBack) {
      const ex = Math.round(this.wxToPx(ent.x))
      const ey = SURFACE_PX - 1
      ctx.fillStyle = '#5c3c24'
      ctx.fillRect(ex - 14, ey - 3, 28, 4)
      ctx.fillStyle = '#8f603c'
      ctx.fillRect(ex - 11, ey - 6, 22, 4)
      ctx.fillStyle = '#ad7b50'
      ctx.fillRect(ex - 8, ey - 8, 16, 3)
      // 暗い入口穴
      ctx.fillStyle = '#181014'
      ctx.fillRect(ex - 5, ey - 7, 10, 5)
    }
  }

  private drawChamberStatic(ctx: CanvasRenderingContext2D, ch: Chamber) {
    const cx = Math.round(this.wxToPx(ch.x))
    const fy = Math.round(this.wyToPy(ch.floorY))
    const rxPx = Math.round(ch.rx * PPU)
    const ryPx = Math.round(ch.ry * PPU)

    // 1. 床の石畳（溶岩・スライム・温泉・キノコ以外）
    if (ch.kind !== 'lava' && ch.kind !== 'slime' && ch.kind !== 'onsen' && ch.kind !== 'mushroom') {
      const w = Math.round(rxPx * 1.3)
      ctx.fillStyle = ch.kind === 'boss' ? '#2c243a' : '#58524c'
      ctx.fillRect(cx - (w >> 1), fy - 2, w, 3)
      ctx.fillStyle = ch.kind === 'boss' ? '#46385c' : '#857d74'
      for (let tx = cx - (w >> 1) + 1; tx < cx + (w >> 1) - 3; tx += 6) {
        ctx.fillRect(tx, fy - 2, 4, 1)
      }
    }

    // 2. 天井の鍾乳石・つらら
    const stalCount = ch.kind === 'core' || ch.kind === 'boss' ? 5 : 3
    for (let i = 0; i < stalCount; i++) {
      const t = (i + 0.5) / stalCount - 0.5
      const sx = Math.round(cx + t * rxPx * 1.18)
      const ceilOffset = Math.round(ryPx * Math.sqrt(Math.max(0.25, 1 - (t * 1.2) ** 2)) * 0.9)
      const sy = fy - ceilOffset
      const h = 4 + ((ch.seed + i * 29) % 5)
      ctx.fillStyle =
        ch.kind === 'crystal' || ch.kind === 'core'
          ? '#6ee8ff'
          : ch.kind === 'lava'
            ? '#382c32'
            : ch.kind === 'boss'
              ? '#2e223d'
              : '#6a5d56'
      for (let k = 0; k < h; k++) {
        const w = Math.max(1, Math.round(((h - k) / h) * 3))
        ctx.fillRect(sx - (w >> 1), sy + k, w, 1)
      }
    }

    // 3. 湿った部屋の苔＆垂れツタ
    if (ch.kind === 'onsen' || ch.kind === 'mushroom' || ch.kind === 'slime' || ch.floorY > -5) {
      ctx.fillStyle = '#3b7038'
      ctx.fillRect(cx - Math.round(rxPx * 0.65), fy - 2, 7, 2)
      ctx.fillRect(cx + Math.round(rxPx * 0.45), fy - 2, 6, 2)
      ctx.fillStyle = '#62a44c'
      ctx.fillRect(cx - Math.round(rxPx * 0.62), fy - 3, 4, 1)
    }

    // 4. 奥の層との石門ポータルアーチ
    if (ch.hasPortal) {
      const px = cx + 8
      const py = fy
      ctx.fillStyle = '#181218'
      ctx.fillRect(px - 6, py - 13, 12, 13)
      ctx.fillStyle = '#7e766c'
      ctx.fillRect(px - 7, py - 12, 2, 12)
      ctx.fillRect(px + 5, py - 12, 2, 12)
      ctx.fillRect(px - 6, py - 14, 12, 2)
      ctx.fillStyle = '#a89f92'
      ctx.fillRect(px - 5, py - 14, 10, 1)
      // 内部の紫ルーン輝き
      ctx.fillStyle = '#a478ff'
      ctx.fillRect(px - 1, py - 11, 2, 2)
    }
  }

  /** 毎フレーム描画：プリベイク断面＋動的部屋ギミック＋番人＋侵入者＋火花＆エネルギー玉＋2D ライティング */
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

    const wantLayer: 0 | 1 = this.layerView === 'front' ? 0 : 1
    const layer = nest.layers[wantLayer]
    const ctx = this.fctx

    // 1. プリベイク背景をコピー
    ctx.clearRect(0, 0, WORLD_PX_W, WORLD_PX_H)
    ctx.drawImage(this.layerCache[wantLayer], 0, 0)

    // 2. 部屋ごとのアニメーション仕掛け・松明・極小番人・ランク星
    const lightSpots: { x: number; y: number; r: number; col: string; alpha: number }[] = []
    for (const ch of layer.chambers) {
      this.drawChamberAnimated(ctx, ch, t, lightSpots)
      if (ch.level > 1) {
        const cx = Math.round(this.wxToPx(ch.x))
        const topY = Math.round(this.wyToPy(ch.floorY + ch.ry * 0.82))
        const stars = ch.level - 1
        for (let i = 0; i < stars; i++) {
          const sx = cx + Math.round((i - (stars - 1) * 0.5) * 6)
          const bob = Math.round(Math.sin(t * 4 + i + ch.id) * 1)
          ctx.fillStyle = '#181216'
          ctx.fillRect(sx - 2, topY + bob - 1, 5, 5)
          ctx.fillStyle = '#ffd858'
          ctx.fillRect(sx - 1, topY + bob, 3, 3)
          ctx.fillStyle = '#fff9d6'
          ctx.fillRect(sx, topY + bob, 1, 1)
        }
      }
    }

    // 3. ドット絵侵入者（歩容・向き・被弾白フラッシュ・倒れアニメ・極小 HP バー）
    const rSprites = getRaiderSprites()
    for (const r of raiders.raiders) {
      if (r.layer !== wantLayer) continue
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

      // 頭上のくっきり極小 HP バー（1px 枠）
      const bw = 10
      const bx = Math.round(px - bw / 2)
      const by = Math.round(py - spr.h - 4 - hop)
      ctx.fillStyle = '#171117'
      ctx.fillRect(bx - 1, by - 1, bw + 2, 4)
      ctx.fillStyle = '#3d1c20'
      ctx.fillRect(bx, by, bw, 2)
      const fillW = Math.max(1, Math.round((r.hp / r.maxHp) * bw))
      ctx.fillStyle = r.hp / r.maxHp > 0.4 ? '#ff5e58' : '#ffb84c'
      ctx.fillRect(bx, by, fillW, 2)

      // ランタンの小さなあたたかい光輪
      lightSpots.push({ x: px + r.facing * 3, y: py - 5, r: 14, col: '#ffd27a', alpha: 0.22 })
    }

    // 4. 衝撃リング（ドット絵円）
    for (const b of raiders.bursts) {
      if (b.layer !== wantLayer) continue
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
      if (s.layer !== wantLayer) continue
      const sx = Math.round(this.wxToPx(s.x))
      const sy = Math.round(this.wyToPy(s.y))
      ctx.fillStyle = s.color
      ctx.fillRect(sx, sy, 2, 2)
    }

    // 6. コアへ飛ぶエネルギー玉（尾引き＋輝き）
    for (const o of raiders.orbs) {
      if (o.layer !== wantLayer) continue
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
      lightSpots.push({ x: ox, y: oy, r: 10, col: o.color, alpha: 0.3 })
    }

    // 7. 2D 加算ピクセルライティング（画質:高で華やかに、低で省電力）
    if (highQuality) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      for (const ls of lightSpots) {
        const grad = ctx.createRadialGradient(ls.x, ls.y, 1, ls.x, ls.y, ls.r)
        grad.addColorStop(0, ls.col)
        grad.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.globalAlpha = ls.alpha
        ctx.fillStyle = grad
        ctx.fillRect(ls.x - ls.r, ls.y - ls.r, ls.r * 2, ls.r * 2)
      }
      ctx.restore()
    }

    // 8. 画面キャンバスへくっきりニアレストネイバー転写
    const viewW = canvas.width
    const viewH = canvas.height
    const vctx = canvas.getContext('2d')!
    vctx.imageSmoothingEnabled = false

    // 背景色（画面余白を地下の深いトーンで馴染ませる）
    vctx.fillStyle = '#1d1b24'
    vctx.fillRect(0, 0, viewW, viewH)

    // 縦長スマホでも横幅がピッタリ収まり、ズームで拡大・スクロールできるスケール計算
    const fitScale = Math.min(viewW / WORLD_PX_W, (viewH - 130) / WORLD_PX_H)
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

    // 壁松明（炎揺らぎ＋ライト）
    if (ch.torch && ch.kind !== 'core' && ch.kind !== 'crystal' && ch.kind !== 'altar' && ch.kind !== 'lava' && ch.kind !== 'slime') {
      const tx = cx - Math.round(rxPx * 0.48)
      const ty = fy - Math.min(16, Math.round(ryPx * 0.52))
      ctx.fillStyle = '#5c3b22'
      ctx.fillRect(tx, ty, 2, 5)
      const flick = Math.floor(t * 9 + ch.seed) % 3
      ctx.fillStyle = '#ff9234'
      ctx.fillRect(tx - 1, ty - 3 - (flick === 0 ? 1 : 0), 4, 3 + (flick === 0 ? 1 : 0))
      ctx.fillStyle = '#fff08a'
      ctx.fillRect(tx, ty - 2, 2, 2)
      lights.push({ x: tx + 1, y: ty - 2, r: 24 + flick * 2, col: '#ffaa44', alpha: 0.2 })
    }

    switch (ch.kind) {
      case 'entrance': {
        // 木の支え梁＋揺れる吊りランタン＋赤い敷物＋タル
        ctx.fillStyle = '#5a3a22'
        ctx.fillRect(cx - 13, fy - 16, 2, 15)
        ctx.fillRect(cx + 11, fy - 16, 2, 15)
        ctx.fillRect(cx - 14, fy - 17, 28, 2)
        const sway = Math.round(Math.sin(t * 2.5) * 1)
        ctx.fillStyle = '#ffe078'
        ctx.fillRect(cx - 1 + sway, fy - 14, 3, 4)
        lights.push({ x: cx + sway, y: fy - 12, r: 22, col: '#ffd268', alpha: 0.24 })
        ctx.fillStyle = '#c84840'
        ctx.fillRect(cx - 12, fy - 2, 24, 2)
        ctx.fillStyle = '#8c5c34'
        ctx.fillRect(cx - 18, fy - 7, 5, 6)
        ctx.fillStyle = '#4e311c'
        ctx.fillRect(cx - 18, fy - 5, 5, 1)
        break
      }

      case 'inn': {
        // ベッド＋掛け布団＋枕＋ランプ台＋極小店主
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
        // 売店カウンター＋赤白しましま屋根＋カラフルポーション瓶＋極小店主
        ctx.fillStyle = '#8c5c34'
        ctx.fillRect(cx - 12, fy - 8, 22, 7)
        ctx.fillStyle = '#5a3a22'
        ctx.fillRect(cx - 12, fy - 8, 22, 1)
        // 屋根
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = i % 2 === 0 ? '#d44c44' : '#f4e8d0'
          ctx.fillRect(cx - 13 + i * 4, fy - 19, 4, 3)
        }
        const cols = ['#ff5e6c', '#54c8ff', '#7ce86a', '#ffd24c']
        cols.forEach((c, i) => {
          ctx.fillStyle = c
          ctx.fillRect(cx - 10 + i * 5, fy - 11, 2, 3)
        })
        drawPixelSprite(ctx, resSprites.keeper, Math.floor(t * 3 + ch.id) & 1, cx + 10, fy - 1, true, false)
        break
      }

      case 'onsen': {
        // 石風呂＋ゆらめく温泉水面＋岩灯籠＋立ち上る湯気ピクセル
        const w = Math.min(34, Math.round(rxPx * 1.25))
        ctx.fillStyle = '#7e766c'
        ctx.fillRect(cx - (w >> 1), fy - 5, w, 5)
        ctx.fillStyle = '#4ad8d0'
        ctx.fillRect(cx - (w >> 1) + 2, fy - 4, w - 4, 3)
        const shim = Math.floor(t * 5) % 4
        ctx.fillStyle = '#aef8f4'
        ctx.fillRect(cx - 8 + shim * 3, fy - 4, 5, 1)
        // 湯気
        for (let i = 0; i < 4; i++) {
          const ph = (t * 0.45 + i * 0.25 + ch.seed * 0.001) % 1
          const sy = Math.round(fy - 7 - ph * 12)
          const sx = cx - 9 + i * 6 + Math.round(Math.sin(t * 2 + i) * 1.5)
          ctx.fillStyle = ph < 0.7 ? 'rgba(235, 250, 255, 0.72)' : 'rgba(235, 250, 255, 0.3)'
          ctx.fillRect(sx, sy, 2, 2)
        }
        lights.push({ x: cx, y: fy - 5, r: 24, col: '#5cf0e8', alpha: 0.2 })
        break
      }

      case 'mushroom': {
        // 大小 5 本の発光キノコ＋舞い上がる毒胞子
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
        lights.push({ x: cx, y: fy - 8, r: 24, col: '#70f8b8', alpha: 0.18 })
        break
      }

      case 'slime': {
        // スライム沼＋ぷるぷる泡＋極小スライム番人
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
        lights.push({ x: cx, y: fy - 5, r: 24, col: '#62f26e', alpha: 0.22 })
        break
      }

      case 'treasury': {
        // 山盛り金貨＋パカッと口を開けるミミック風宝箱
        ctx.fillStyle = '#ffd24c'
        ctx.fillRect(cx - 14, fy - 4, 7, 3)
        ctx.fillRect(cx - 12, fy - 6, 3, 2)
        ctx.fillRect(cx + 6, fy - 4, 8, 3)
        ctx.fillRect(cx + 8, fy - 6, 4, 2)
        // 宝箱
        const open = Math.sin(t * 2.1 + ch.seed * 0.01) > 0.55
        ctx.fillStyle = '#181116'
        ctx.fillRect(cx - 6, fy - 9, 12, 8)
        ctx.fillStyle = '#6e4222'
        ctx.fillRect(cx - 5, fy - 6, 10, 4)
        ctx.fillStyle = '#ffd24c'
        ctx.fillRect(cx - 5, open ? fy - 11 : fy - 8, 10, 2)
        if (open) {
          // 牙チラッ！
          ctx.fillStyle = '#fff6e4'
          ctx.fillRect(cx - 4, fy - 8, 1, 2)
          ctx.fillRect(cx - 1, fy - 8, 1, 2)
          ctx.fillRect(cx + 2, fy - 8, 1, 2)
        }
        break
      }

      case 'trap': {
        // 床トゲプレート＋天井から左右に揺れる巨大振り子斧！
        const w = Math.min(28, Math.round(rxPx * 1.1))
        ctx.fillStyle = '#5c6676'
        ctx.fillRect(cx - (w >> 1), fy - 2, w, 2)
        ctx.fillStyle = '#cfd8e4'
        for (let sx = cx - (w >> 1) + 2; sx < cx + (w >> 1) - 2; sx += 5) {
          ctx.fillRect(sx, fy - 5, 1, 3)
          ctx.fillRect(sx - 1, fy - 3, 3, 1)
        }
        // 振り子斧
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
        // 灼熱の溶岩だまり＋赤熱マグマ＋弾ける火の粉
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
        lights.push({ x: cx, y: fy - 6, r: 28, col: '#ff6428', alpha: 0.28 })
        break
      }

      case 'crystal': {
        // 輝く結晶クラスター＋上昇する水色粒子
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
        lights.push({ x: cx, y: fy - 9, r: 26, col: '#78eeff', alpha: 0.24 })
        break
      }

      case 'altar': {
        // 召喚の魔方陣＋浮遊回転ルーン石＋極小影ウィスプ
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
        lights.push({ x: cx, y: fy - 11, r: 26, col: '#c484ff', alpha: 0.26 })
        break
      }

      case 'boss': {
        // 黒曜石の台座＋深紅の目の石柱＋浮遊大剣＋極小骸骨衛兵
        ctx.fillStyle = '#2a2038'
        ctx.fillRect(cx - 13, fy - 17, 3, 16)
        ctx.fillRect(cx + 10, fy - 17, 3, 16)
        ctx.fillStyle = '#ff486a'
        ctx.fillRect(cx - 12, fy - 15, 1, 2)
        ctx.fillRect(cx + 11, fy - 15, 1, 2)
        // 浮遊大剣
        const bob = Math.round(Math.sin(t * 2.5 + ch.seed) * 2)
        ctx.fillStyle = '#dce4f0'
        ctx.fillRect(cx - 1, fy - 20 + bob, 3, 12)
        ctx.fillStyle = '#483a5c'
        ctx.fillRect(cx - 4, fy - 9 + bob, 9, 2)
        ctx.fillStyle = '#ff486a'
        ctx.fillRect(cx, fy - 9 + bob, 1, 2)
        drawPixelSprite(ctx, resSprites.sentry, Math.floor(t * 3 + ch.id) & 1, cx - 8, fy - 1, false, false)
        lights.push({ x: cx, y: fy - 12, r: 30, col: '#ff486a', alpha: 0.28 })
        break
      }

      case 'core': {
        // 最深部の巨大ダンジョンコア＋衛星結晶＋吸収鼓動！
        const pulse = this.corePulse
        const bob = Math.round(Math.sin(t * 2.2) * 2)
        // 台座
        ctx.fillStyle = '#706878'
        ctx.fillRect(cx - 14, fy - 6, 28, 5)
        ctx.fillStyle = '#b478ff'
        ctx.fillRect(cx - 16, fy - 2, 32, 1)
        // コア本体（鼓動で大きく輝く）
        const cw = Math.round(10 + pulse * 4)
        const chH = Math.round(16 + pulse * 5)
        const cy = fy - 17 + bob
        ctx.fillStyle = '#181020'
        ctx.fillRect(cx - (cw >> 1) - 1, cy - (chH >> 1) - 1, cw + 2, chH + 2)
        ctx.fillStyle = pulse > 0.25 ? '#f2ccff' : '#d29aff'
        ctx.fillRect(cx - (cw >> 1), cy - (chH >> 1), cw, chH)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(cx - (cw >> 2), cy - (chH >> 2), Math.max(2, cw >> 1), Math.max(3, chH >> 1))
        // 衛星クリスタル 4 基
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
          r: 44 + pulse * 18,
          col: '#d294ff',
          alpha: 0.34 + pulse * 0.2,
        })
        break
      }
    }
  }
}
