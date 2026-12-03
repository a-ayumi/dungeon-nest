import * as THREE from 'three'
import { psx } from './psx'
import {
  AntNest,
  NEST_D,
  NEST_H,
  NEST_W,
  noise2,
  type Chamber,
  type ChamberKind,
} from './antNest'

/**
 * 連続 SDF から Marching Squares で生成する「有機 3D アリの巣断面メッシュ」。
 *
 * - 前面の土断面（z = +NEST_D/2）：うねる 6 地層の色＋土粒＋穴のふちの濃い土リム（レンガ模様なし！）
 * - くり抜かれた穴の 3D 内壁（z = +NEST_D/2 → -NEST_D/2 へ輪郭押し出し）：丸い天井・細い坂トンネル・平らな床が 3D で立体化
 * - 穴の奥壁（z = -NEST_D/2）：周囲の地層より一段深く落ち着いた色（松明やクリスタルの光が映える）
 * - 自然ディテール：地表の薄い草地＋小さなアリ塚入口＋枝分かれして垂れる木の根っこ＋小石＋深層の光る鉱脈
 * - 小部屋の中身：温泉（湯気）・光るキノコ・宝箱と金貨・宿・売店・罠・結晶・回転ダンジョンコア
 */

export interface TorchSpot {
  x: number
  y: number
  z: number
  color: number
  intensity: number
}

/** 6 地層の土・岩パレット（表土 → 赤土 → 乾いた粘土 → 茶岩 → 青灰岩盤 → 深層玄武岩） */
const STRATA_FRONT = [
  new THREE.Color('#9c6e46'),
  new THREE.Color('#8a5b3b'),
  new THREE.Color('#774f3b'),
  new THREE.Color('#5f4b44'),
  new THREE.Color('#4a5063'),
  new THREE.Color('#37374b'),
]
const STRATA_BACK = [
  new THREE.Color('#4d3422'),
  new THREE.Color('#422b1e'),
  new THREE.Color('#38261e'),
  new THREE.Color('#2e2524'),
  new THREE.Color('#252936'),
  new THREE.Color('#1d1c2b'),
]
const STRATA_FLOOR = [
  new THREE.Color('#b68c61'),
  new THREE.Color('#a07852'),
  new THREE.Color('#8c6b52'),
  new THREE.Color('#77685e'),
  new THREE.Color('#666d80'),
  new THREE.Color('#524f68'),
]

/** うねる地層のインデックス（連続値 0..5） */
function strataIndex(x: number, y: number): number {
  const wave = Math.sin(x * 0.38 + 0.7) * 0.45 + Math.sin(x * 0.9 - 1.2) * 0.18 + (noise2(x * 0.5, y * 0.5) - 0.5) * 0.6
  const depth = Math.max(0, -(y + wave))
  return Math.min(5.99, (depth / NEST_H) * 6.0)
}

function samplePalette(pal: THREE.Color[], idx: number, out: THREE.Color) {
  const i0 = Math.min(pal.length - 1, Math.max(0, Math.floor(idx)))
  const i1 = Math.min(pal.length - 1, i0 + 1)
  const t = THREE.MathUtils.smoothstep(idx - i0, 0.35, 0.85)
  out.copy(pal[i0]).lerp(pal[i1], t)
  return out
}

const NX = 120
const NY = 148

export class AntNestMesh {
  readonly group = new THREE.Group()
  private readonly meshGroup = new THREE.Group()
  private readonly propsGroup = new THREE.Group()
  private readonly topGroup = new THREE.Group()

  private lastVersion = -1
  torchSpots: TorchSpot[] = []
  private flames: THREE.Object3D[] = []
  private crystals: THREE.Object3D[] = []
  private steams: THREE.Object3D[] = []

  // 土・岩はレンガ模様（build: true）を使わず、滑らかな地層と頂点カラーで描く！
  private readonly soilMat = psx(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
  private readonly wallMat = psx(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
  private readonly backMat = psx(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))

  // 環境・家具マテリアル
  private readonly grassTopMat = psx(new THREE.MeshLambertMaterial({ color: '#5c913a', flatShading: true }))
  private readonly grassEdgeMat = psx(new THREE.MeshLambertMaterial({ color: '#47762e', flatShading: true }))
  private readonly moundMat = psx(new THREE.MeshLambertMaterial({ color: '#9f7048', flatShading: true }))
  private readonly rootMat = psx(new THREE.MeshLambertMaterial({ color: '#5c3c24', flatShading: true }))
  private readonly pebbleMat = psx(new THREE.MeshLambertMaterial({ color: '#8d867a', flatShading: true }))
  private readonly oreCyanMat = psx(new THREE.MeshBasicMaterial({ color: '#7cecff' }))
  private readonly oreGoldMat = psx(new THREE.MeshBasicMaterial({ color: '#ffd864' }))
  private readonly stoneMat = psx(new THREE.MeshLambertMaterial({ color: '#928a7f', flatShading: true }))
  private readonly woodMat = psx(new THREE.MeshLambertMaterial({ color: '#9c6c42', flatShading: true }))
  private readonly darkWoodMat = psx(new THREE.MeshLambertMaterial({ color: '#593a24', flatShading: true }))
  private readonly goldMat = psx(new THREE.MeshLambertMaterial({ color: '#ffd24c', flatShading: true }))
  private readonly redClothMat = psx(new THREE.MeshLambertMaterial({ color: '#d05448', flatShading: true }))
  private readonly creamMat = psx(new THREE.MeshLambertMaterial({ color: '#f4ead2', flatShading: true }))
  private readonly waterMat = psx(new THREE.MeshBasicMaterial({ color: '#5ce6de' }))
  private readonly steamMat = psx(new THREE.MeshBasicMaterial({ color: '#f4fcff' }))
  private readonly flameMat = psx(new THREE.MeshBasicMaterial({ color: '#ffc458' }))
  private readonly crystalMat = psx(new THREE.MeshBasicMaterial({ color: '#86f0ff' }))
  private readonly crystalCoreMat = psx(new THREE.MeshBasicMaterial({ color: '#d8a6ff' }))
  private readonly ironMat = psx(new THREE.MeshLambertMaterial({ color: '#758090', flatShading: true }))
  private readonly mushCapA = psx(new THREE.MeshLambertMaterial({ color: '#68f0dc', flatShading: true }))
  private readonly mushCapB = psx(new THREE.MeshLambertMaterial({ color: '#d892ff', flatShading: true }))
  private readonly mushStem = psx(new THREE.MeshLambertMaterial({ color: '#eee5d0', flatShading: true }))

  constructor() {
    this.group.add(this.meshGroup)
    this.group.add(this.topGroup)
    this.group.add(this.propsGroup)
  }

  sync(nest: AntNest) {
    if (nest.version === this.lastVersion) return
    this.rebuild(nest)
    this.lastVersion = nest.version
  }

  private clearGroup(g: THREE.Group) {
    while (g.children.length) {
      const ch = g.children[0]
      g.remove(ch)
      ch.traverse((o) => {
        ;(o as THREE.Mesh).geometry?.dispose()
      })
    }
  }

  private rebuild(nest: AntNest) {
    this.clearGroup(this.meshGroup)
    this.clearGroup(this.topGroup)
    this.clearGroup(this.propsGroup)
    this.torchSpots = []
    this.flames = []
    this.crystals = []
    this.steams = []

    const x0 = -NEST_W / 2
    const y0 = -NEST_H
    const dx = NEST_W / NX
    const dy = NEST_H / NY
    const zFront = NEST_D / 2
    const zBack = -NEST_D / 2

    // 1. SDF フィールドをグリッド頂点 (NX+1) × (NY+1) で一括評価
    const stride = NX + 1
    const field = new Float32Array((NX + 1) * (NY + 1))
    for (let iy = 0; iy <= NY; iy++) {
      const y = y0 + iy * dy
      for (let ix = 0; ix <= NX; ix++) {
        const x = x0 + ix * dx
        field[iy * stride + ix] = nest.sampleField(x, y)
      }
    }

    // 2. 前面の土断面 + 3D 押し出し内壁 + 穴の奥壁を Marching Squares で構築
    const frontPos: number[] = []
    const frontCol: number[] = []
    const wallPos: number[] = []
    const wallCol: number[] = []
    const backPos: number[] = []
    const backCol: number[] = []

    const tmpC = new THREE.Color()
    const frontColorAt = (x: number, y: number, sdfVal: number): [number, number, number] => {
      const si = strataIndex(x, y)
      samplePalette(STRATA_FRONT, si, tmpC)
      // 土のつぶ感（ドット絵らしい柔らかいむら）
      const grain = (noise2(x * 3.4, y * 3.4) - 0.5) * 0.14 + (noise2(x * 8.2, y * 8.2) - 0.5) * 0.08
      // 穴のふち（sdf が 0〜0.28）を一段濃くして、くり抜かれたエッジをクッキリさせる！
      const rim = sdfVal < 0.28 ? 0.72 + (sdfVal / 0.28) * 0.28 : 1.0
      const k = (1.0 + grain) * rim
      return [
        Math.min(1, Math.max(0, tmpC.r * k)),
        Math.min(1, Math.max(0, tmpC.g * k)),
        Math.min(1, Math.max(0, tmpC.b * k)),
      ]
    }

    const pushFrontTri = (ax: number, ay: number, ad: number, bx: number, by: number, bd: number, cx: number, cy: number, cd: number) => {
      frontPos.push(ax, ay, zFront, bx, by, zFront, cx, cy, zFront)
      const ca = frontColorAt(ax, ay, ad)
      const cb = frontColorAt(bx, by, bd)
      const cc = frontColorAt(cx, cy, cd)
      frontCol.push(...ca, ...cb, ...cc)
    }

    const pushWallQuad = (ax: number, ay: number, bx: number, by: number) => {
      // 辺 (ax,ay)->(bx,by) の内側向き法線を求め、床（上向き）・天井（下向き）・側壁で色を変える
      const ex = bx - ax
      const ey = by - ay
      const elen = Math.hypot(ex, ey) || 1
      // 法線は (-ey, ex) / elen（時計回り・反時計回りの両方を見やすくするため両面描画にせず正しい向きへ）
      const nx = -ey / elen
      const ny = ex / elen
      const mx = (ax + bx) * 0.5
      const my = (ay + by) * 0.5
      // 中心から少し法線方向へ進んで穴側（sdf < 0）なら向き OK、土側なら反転
      const probe = nest.sampleField(mx + nx * 0.06, my + ny * 0.06)
      let x1 = ax
      let y1 = ay
      let x2 = bx
      let y2 = by
      let inNy = ny
      if (probe > 0) {
        x1 = bx
        y1 = by
        x2 = ax
        y2 = ay
        inNy = -ny
      }
      const si = strataIndex(mx, my)
      if (inNy > 0.45) {
        // 床面（踏み固めた明るい土）
        samplePalette(STRATA_FLOOR, si, tmpC)
      } else if (inNy < -0.45) {
        // 天井面（濃い影の土）
        samplePalette(STRATA_BACK, si, tmpC)
        tmpC.multiplyScalar(0.9)
      } else {
        // 側壁（中間の土色）
        samplePalette(STRATA_FRONT, si, tmpC)
        tmpC.multiplyScalar(0.76)
      }
      const r1 = tmpC.r
      const g1 = tmpC.g
      const b1 = tmpC.b
      // 奥側ほど少し暗く（AO グラデーション）
      const r2 = r1 * 0.72
      const g2 = g1 * 0.72
      const b2 = b1 * 0.72

      // 2 三角形（手前 zFront → 奥 zBack）
      wallPos.push(
        x1, y1, zFront,
        x2, y2, zFront,
        x2, y2, zBack,
        x1, y1, zFront,
        x2, y2, zBack,
        x1, y1, zBack,
      )
      wallCol.push(r1, g1, b1, r1, g1, b1, r2, g2, b2, r1, g1, b1, r2, g2, b2, r2, g2, b2)
    }

    // Marching Squares ループ
    for (let iy = 0; iy < NY; iy++) {
      const yB = y0 + iy * dy
      const yT = yB + dy
      for (let ix = 0; ix < NX; ix++) {
        const xL = x0 + ix * dx
        const xR = xL + dx

        // 4 隅（左下 0, 右下 1, 右上 2, 左上 3）
        const d0 = field[iy * stride + ix]
        const d1 = field[iy * stride + ix + 1]
        const d2 = field[(iy + 1) * stride + ix + 1]
        const d3 = field[(iy + 1) * stride + ix]

        const s0 = d0 >= 0
        const s1 = d1 >= 0
        const s2 = d2 >= 0
        const s3 = d3 >= 0

        // 奥壁は穴の周辺だけに張る（全面でも良いが穴の後ろだけで軽い）
        if (!s0 || !s1 || !s2 || !s3) {
          const si = strataIndex((xL + xR) * 0.5, (yB + yT) * 0.5)
          samplePalette(STRATA_BACK, si, tmpC)
          const gr = 0.94 + noise2(xL * 2.7, yB * 2.7) * 0.14
          const br = tmpC.r * gr
          const bg = tmpC.g * gr
          const bb = tmpC.b * gr
          backPos.push(
            xL, yB, zBack, xR, yB, zBack, xR, yT, zBack,
            xL, yB, zBack, xR, yT, zBack, xL, yT, zBack,
          )
          for (let k = 0; k < 6; k++) backCol.push(br, bg, bb)
        }

        // 4 隅すべて穴 → 前面の土なし
        if (!s0 && !s1 && !s2 && !s3) continue

        // 4 隅すべて土 → そのまま 2 三角形
        if (s0 && s1 && s2 && s3) {
          pushFrontTri(xL, yB, d0, xR, yB, d1, xR, yT, d2)
          pushFrontTri(xL, yB, d0, xR, yT, d2, xL, yT, d3)
          continue
        }

        // 境界セル：4 隅を順にたどって「土側（d >= 0）」のクリップ多角形と輪郭線分を抽出
        const corners: [number, number, number][] = [
          [xL, yB, d0],
          [xR, yB, d1],
          [xR, yT, d2],
          [xL, yT, d3],
        ]
        const poly: [number, number, number][] = []
        const crossPts: [number, number][] = []

        for (let i = 0; i < 4; i++) {
          const A = corners[i]
          const B = corners[(i + 1) % 4]
          const inA = A[2] >= 0
          const inB = B[2] >= 0
          if (inA) poly.push(A)
          if (inA !== inB) {
            const t = A[2] / (A[2] - B[2])
            const px = A[0] + (B[0] - A[0]) * t
            const py = A[1] + (B[1] - A[1]) * t
            poly.push([px, py, 0])
            crossPts.push([px, py])
          }
        }

        // 土側の多角形をファン分割
        for (let i = 1; i < poly.length - 1; i++) {
          pushFrontTri(
            poly[0][0], poly[0][1], poly[0][2],
            poly[i][0], poly[i][1], poly[i][2],
            poly[i + 1][0], poly[i + 1][1], poly[i + 1][2],
          )
        }

        // 輪郭線分を 3D 内壁として奥へ押し出す
        if (crossPts.length === 2) {
          pushWallQuad(crossPts[0][0], crossPts[0][1], crossPts[1][0], crossPts[1][1])
        } else if (crossPts.length === 4) {
          pushWallQuad(crossPts[0][0], crossPts[0][1], crossPts[1][0], crossPts[1][1])
          pushWallQuad(crossPts[2][0], crossPts[2][1], crossPts[3][0], crossPts[3][1])
        }
      }
    }

    const addBuiltMesh = (pos: number[], col: number[], mat: THREE.Material) => {
      if (!pos.length) return
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
      g.computeVertexNormals()
      const m = new THREE.Mesh(g, mat)
      m.userData.noShadow = true
      this.meshGroup.add(m)
    }

    addBuiltMesh(frontPos, frontCol, this.soilMat)
    addBuiltMesh(wallPos, wallCol, this.wallMat)
    addBuiltMesh(backPos, backCol, this.backMat)

    // 3. テラリウムの外側面・底面・背面のフタ（斜めから見てもブロックの厚みが綺麗に見える）
    this.buildBlockShell()

    // 4. 地表の薄い草の層＋小さなアリ塚入口＋枝分かれした木の根っこ
    this.buildTopSoilAndRoots(nest)

    // 5. 未掘削の土の中に埋まった小石・深層鉱石
    this.buildSoilDetails(nest)

    // 6. 各小部屋の 3D ミニチュア小物と松明・クリスタル光源
    for (const ch of nest.chambers) {
      this.populateChamber(ch)
    }
  }

  /** ブロック左右側面・底面・背面の土殻 */
  private buildBlockShell() {
    const sideMat = psx(new THREE.MeshLambertMaterial({ color: '#4d3b32', flatShading: true }))
    const bedMat = psx(new THREE.MeshLambertMaterial({ color: '#282636', flatShading: true }))
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.18, NEST_H + 0.3, NEST_D + 0.04), sideMat)
      side.position.set(sx * (NEST_W / 2 + 0.08), -NEST_H / 2 - 0.05, 0)
      side.userData.noShadow = true
      this.meshGroup.add(side)
    }
    const bottom = new THREE.Mesh(new THREE.BoxGeometry(NEST_W + 0.34, 0.55, NEST_D + 0.16), bedMat)
    bottom.position.set(0, -NEST_H - 0.25, 0)
    bottom.userData.noShadow = true
    this.meshGroup.add(bottom)

    const backSeal = new THREE.Mesh(new THREE.BoxGeometry(NEST_W + 0.2, NEST_H + 0.2, 0.16), bedMat)
    backSeal.position.set(0, -NEST_H / 2, -NEST_D / 2 - 0.09)
    backSeal.userData.noShadow = true
    this.meshGroup.add(backSeal)
  }

  /** 地表の薄い草の表土・アリ塚の入口・枝分かれして地下へ垂れる木の根っこ */
  private buildTopSoilAndRoots(nest: AntNest) {
    // 薄い草の表土（地上は後で PULSAR と合体するので今はすっきり薄い芝とアリ塚だけ）
    const topGrass = new THREE.Mesh(new THREE.BoxGeometry(NEST_W + 0.32, 0.28, NEST_D + 0.12), this.grassTopMat)
    topGrass.position.set(0, 0.14, 0)
    topGrass.userData.noShadow = true
    this.topGroup.add(topGrass)

    // 草のたれ下がりギザギザ（アリの巣イラスト風の表土の縁）
    for (let i = 0; i < 18; i++) {
      const gx = -NEST_W / 2 + 0.4 + (i / 17) * (NEST_W - 0.8)
      const gh = 0.14 + (noise2(gx * 2.1, 1.3) * 0.22)
      const tuft = new THREE.Mesh(new THREE.BoxGeometry(0.46, gh, 0.12), this.grassEdgeMat)
      tuft.position.set(gx, -gh * 0.35, NEST_D / 2 + 0.04)
      tuft.userData.noShadow = true
      this.topGroup.add(tuft)
    }

    // 入口の小さなアリ塚（土のもりあがり＋くぼんだ入口穴）
    const ent = nest.chambers[0]
    if (ent) {
      const mx = ent.x
      const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 1.05, 0.42, 8), this.moundMat)
      mound.position.set(mx, 0.38, 0)
      mound.scale.set(1.15, 1, 0.72)
      this.topGroup.add(mound)
      const hole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.22, 0.14, 8),
        psx(new THREE.MeshBasicMaterial({ color: '#1b1310' })),
      )
      hole.position.set(mx, 0.54, 0.04)
      hole.userData.noShadow = true
      this.topGroup.add(hole)
    }

    // 枝分かれして地下へ垂れ下がる木の根っこ（表層〜浅層に 6 本）
    const rootXs = [-5.2, -3.1, -1.6, 1.9, 3.8, 5.4]
    rootXs.forEach((rx, idx) => {
      const mainLen = 1.4 + noise2(rx * 1.3, idx * 3.7) * 2.1
      const z = NEST_D / 2 + 0.03
      let cx = rx
      let cy = 0.0
      const segs = 4
      for (let s = 0; s < segs; s++) {
        const sl = mainLen / segs
        const tilt = (noise2(rx + s * 2.1, idx) - 0.5) * 0.65
        const thick = 0.11 * (1 - s * 0.2)
        const seg = new THREE.Mesh(new THREE.BoxGeometry(thick, sl * 1.1, 0.08), this.rootMat)
        seg.position.set(cx + Math.sin(tilt) * sl * 0.5, cy - Math.cos(tilt) * sl * 0.5, z)
        seg.rotation.z = tilt
        seg.userData.noShadow = true
        this.topGroup.add(seg)
        // 小枝の分岐
        if (s === 1 || s === 2) {
          const bTilt = tilt + (s % 2 === 0 ? 0.65 : -0.65)
          const br = new THREE.Mesh(new THREE.BoxGeometry(thick * 0.65, sl * 0.75, 0.07), this.rootMat)
          br.position.set(cx + Math.sin(bTilt) * sl * 0.35, cy - Math.cos(bTilt) * sl * 0.35, z)
          br.rotation.z = bTilt
          br.userData.noShadow = true
          this.topGroup.add(br)
        }
        cx += Math.sin(tilt) * sl
        cy -= Math.cos(tilt) * sl
      }
    })
  }

  /** 土の断面に埋まった丸い小石・深層の光る結晶脈（掘られていない土の上だけに出す） */
  private buildSoilDetails(nest: AntNest) {
    const z = NEST_D / 2 + 0.04
    for (let i = 0; i < 42; i++) {
      const h1 = noise2(i * 3.17 + nest.seed * 0.01, 1.9)
      const h2 = noise2(2.3, i * 4.71 + nest.seed * 0.01)
      const x = (h1 - 0.5) * (NEST_W - 1.2)
      const y = -0.9 - h2 * (NEST_H - 1.6)
      // 穴のすぐそば・穴の中には出さない
      if (nest.sampleField(x, y) < 0.38) continue

      if (y > -9.2) {
        // 浅層〜中層：丸い小石
        const r = 0.12 + (i % 4) * 0.035
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), this.pebbleMat)
        rock.position.set(x, y, z)
        rock.scale.set(1.25, 0.78, 0.45)
        rock.rotation.set(h1 * 3, h2 * 3, h1 * 2)
        rock.userData.noShadow = true
        this.propsGroup.add(rock)
      } else {
        // 深層：きらめく鉱石・魔石
        const ore = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.12 + (i % 3) * 0.03, 0),
          i % 2 === 0 ? this.oreCyanMat : this.oreGoldMat,
        )
        ore.position.set(x, y, z)
        ore.rotation.set(0.4, h1 * 3, h2 * 2)
        ore.userData.noShadow = true
        this.propsGroup.add(ore)
      }
    }
  }

  /** 各小部屋の 3D ミニチュア小物と松明・クリスタル光源 */
  private populateChamber(ch: Chamber) {
    const g = new THREE.Group()
    g.position.set(ch.x, ch.floorY, 0)
    const backZ = -0.26

    this.addChamberProps(g, ch.kind, ch, backZ)

    // 奥壁の松明
    if (ch.torch) {
      const tx = ch.kind === 'core' ? 0 : -ch.rx * 0.48
      const ty = Math.min(ch.ry * 0.58, 0.85)
      const tz = -NEST_D / 2 + 0.28
      if (ch.kind !== 'core' && ch.kind !== 'crystal') {
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.3, 5), this.darkWoodMat)
        stick.position.set(tx, ty - 0.14, tz)
        stick.rotation.x = 0.24
        g.add(stick)
        const fl = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.22, 5), this.flameMat)
        fl.position.set(tx, ty + 0.08, tz + 0.04)
        fl.userData.noShadow = true
        g.add(fl)
        this.flames.push(fl)
      }
      this.torchSpots.push({
        x: ch.x + tx,
        y: ch.floorY + ty + 0.1,
        z: 0.38,
        color:
          ch.kind === 'core'
            ? 0xc48cff
            : ch.kind === 'onsen' || ch.kind === 'crystal'
              ? 0x62f0e8
              : ch.kind === 'mushroom'
                ? 0x72f0b8
                : 0xffb24c,
        intensity: ch.kind === 'core' ? 3.2 : 2.1,
      })
    }

    this.propsGroup.add(g)
  }

  private addChamberProps(g: THREE.Group, kind: ChamberKind, ch: Chamber, backZ: number) {
    switch (kind) {
      case 'entrance': {
        // 小さな木の道標・ランタン・敷物
        const rug = new THREE.Mesh(new THREE.BoxGeometry(ch.rx * 1.1, 0.05, 0.65), this.redClothMat)
        rug.position.set(0, 0.03, 0.05)
        g.add(rug)
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.32), this.woodMat)
        crate.position.set(ch.rx * 0.36, 0.15, backZ)
        g.add(crate)
        break
      }
      case 'inn': {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.2, 0.56), this.darkWoodMat)
        frame.position.set(0.05, 0.1, backZ)
        g.add(frame)
        const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.13, 0.5), this.redClothMat)
        blanket.position.set(0.16, 0.24, backZ)
        g.add(blanket)
        const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.11, 0.4), this.creamMat)
        pillow.position.set(-0.24, 0.24, backZ)
        g.add(pillow)
        break
      }
      case 'shop': {
        const counter = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.36, 0.38), this.woodMat)
        counter.position.set(0, 0.18, backZ)
        g.add(counter)
        const cols = ['#ff5e6c', '#54c8ff', '#7ce86a']
        cols.forEach((col, i) => {
          const b = new THREE.Mesh(
            new THREE.CylinderGeometry(0.055, 0.075, 0.18, 6),
            psx(new THREE.MeshBasicMaterial({ color: col })),
          )
          b.position.set(-0.24 + i * 0.24, 0.45, backZ)
          b.userData.noShadow = true
          g.add(b)
        })
        break
      }
      case 'onsen': {
        const w = Math.min(1.45, ch.rx * 1.25)
        const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.26, 0.88), this.stoneMat)
        rim.position.set(0, 0.13, -0.05)
        g.add(rim)
        const water = new THREE.Mesh(new THREE.BoxGeometry(w - 0.22, 0.1, 0.68), this.waterMat)
        water.position.set(0, 0.24, -0.05)
        water.userData.noShadow = true
        g.add(water)
        for (let i = 0; i < 3; i++) {
          const st = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1 + i * 0.015, 0), this.steamMat)
          st.position.set(-0.24 + i * 0.24, 0.46 + i * 0.16, -0.04)
          st.userData.phase = i * 2.1 + ch.seed * 0.001
          st.userData.baseY = 0.38
          st.userData.noShadow = true
          g.add(st)
          this.steams.push(st)
        }
        break
      }
      case 'mushroom': {
        const spots: [number, number, number, boolean][] = [
          [-ch.rx * 0.35, -0.18, 0.36, true],
          [0.05, -0.34, 0.46, false],
          [ch.rx * 0.36, -0.12, 0.3, true],
        ]
        for (const [mx, mz, h, cyan] of spots) {
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, h, 6), this.mushStem)
          stem.position.set(mx, h / 2, mz)
          g.add(stem)
          const cap = new THREE.Mesh(
            new THREE.ConeGeometry(h * 0.72, h * 0.5, 7),
            cyan ? this.mushCapA : this.mushCapB,
          )
          cap.position.set(mx, h + h * 0.16, mz)
          g.add(cap)
        }
        break
      }
      case 'treasury': {
        const chest = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.36, 0.4), this.darkWoodMat)
        chest.position.set(0, 0.18, backZ)
        g.add(chest)
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.44), this.goldMat)
        lid.position.set(0, 0.4, backZ)
        g.add(lid)
        for (const [gx, gz, s] of [
          [-0.42, 0.08, 0.22],
          [0.42, 0.06, 0.24],
        ]) {
          const pile = new THREE.Mesh(new THREE.ConeGeometry(s, s * 0.85, 6), this.goldMat)
          pile.position.set(gx, s * 0.42, gz)
          g.add(pile)
        }
        break
      }
      case 'trap': {
        const plate = new THREE.Mesh(new THREE.BoxGeometry(Math.min(1.2, ch.rx * 1.1), 0.07, 0.78), this.ironMat)
        plate.position.set(0, 0.04, -0.05)
        g.add(plate)
        for (const sx of [-0.3, 0, 0.3]) {
          for (const sz of [-0.22, 0.14]) {
            const sp = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.34, 4), this.ironMat)
            sp.position.set(sx, 0.2, sz)
            g.add(sp)
          }
        }
        break
      }
      case 'crystal': {
        for (const [cx, h, tilt, mat] of [
          [-0.36, 0.55, 0.25, this.crystalMat],
          [0.04, 0.72, -0.08, this.crystalCoreMat],
          [0.38, 0.48, -0.28, this.crystalMat],
        ] as [number, number, number, THREE.Material][]) {
          const cr = new THREE.Mesh(new THREE.ConeGeometry(0.13, h, 5), mat)
          cr.position.set(cx, h * 0.46, backZ + 0.05)
          cr.rotation.z = tilt
          cr.userData.noShadow = true
          g.add(cr)
        }
        break
      }
      case 'core': {
        // 最深部の巨大なダンジョンコア広間！
        const altar = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.76, 0.3, 8), this.stoneMat)
        altar.position.set(0, 0.15, -0.1)
        g.add(altar)
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), this.crystalCoreMat)
        core.position.set(0, 0.96, -0.1)
        core.scale.set(0.84, 1.38, 0.84)
        core.userData.noShadow = true
        g.add(core)
        this.crystals.push(core)
        for (let i = 0; i < 4; i++) {
          const sat = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), this.crystalMat)
          const a = (i / 4) * Math.PI * 2
          sat.position.set(Math.cos(a) * 0.68, 0.96, -0.1 + Math.sin(a) * 0.3)
          sat.userData.orbit = a
          sat.userData.noShadow = true
          g.add(sat)
          this.crystals.push(sat)
        }
        break
      }
    }
  }

  update(t: number) {
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i]
      f.scale.set(1, 0.85 + 0.24 * Math.sin(t * 11 + i * 2.3), 1)
    }
    for (let i = 0; i < this.crystals.length; i++) {
      const c = this.crystals[i]
      if (c.userData.orbit !== undefined) {
        const a = c.userData.orbit + t * 1.4
        c.position.set(Math.cos(a) * 0.68, 0.96 + Math.sin(t * 2.5 + i) * 0.08, -0.1 + Math.sin(a) * 0.3)
        c.rotation.y = -a
      } else {
        c.rotation.y = t * 1.1
        c.position.y = 0.96 + Math.sin(t * 2.2) * 0.08
      }
    }
    for (const s of this.steams) {
      const ph = (t * 0.45 + s.userData.phase) % 1
      s.position.y = s.userData.baseY + ph * 0.65
      const sc = Math.sin(ph * Math.PI) * 1.05
      s.scale.setScalar(Math.max(0.01, sc))
    }
  }

  dispose() {
    this.clearGroup(this.meshGroup)
    this.clearGroup(this.topGroup)
    this.clearGroup(this.propsGroup)
  }
}
