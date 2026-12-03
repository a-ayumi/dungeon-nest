import * as THREE from 'three'
import { psx } from './psx'
import {
  AntLayer,
  AntNest,
  NEST_D,
  NEST_H,
  NEST_W,
  noise2,
  type Chamber,
  type ChamberKind,
} from './antNest'

/**
 * 2 層スライス（「縦に割る」断面）対応の有機 3D アリの巣メッシュ。
 *
 * - 手前層（layer 0）：z ∈ [0, +NEST_D]（左半分 / 右半分に分けて保持し、縦割りモードで左半分をパカッと開ける！）
 * - 奥の層（layer 1）：z ∈ [-NEST_D, 0]（手前層より少し深みのある土色で、奥の世界らしさを演出）
 * - 連絡口（Portal）：手前層と奥の層を繋ぐ暗いアーチ口＋奥から漏れるほのかな灯り
 * - SliceMode：
 *   - `'front'`（手前層）：手前層＋奥の層を両方表示（正面からは手前層、斜めに振ると 2 層の厚みが見える）
 *   - `'split'`（縦割り）：手前層の左半分をスパッと割り、**左＝奥の層 / 右＝手前層** を同時に鑑賞！
 *   - `'back'`（奥の層）：手前層を外し、奥の層の断面を全面表示！
 */

export type SliceMode = 'front' | 'split' | 'back'

export interface TorchSpot {
  x: number
  y: number
  z: number
  color: number
  intensity: number
  layer: 0 | 1
}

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
  private readonly frontLeftGroup = new THREE.Group()
  private readonly frontRightGroup = new THREE.Group()
  private readonly backGroup = new THREE.Group()
  private readonly shellGroup = new THREE.Group()
  private cutEdgeMesh: THREE.Mesh | null = null

  private lastVersion = -1
  sliceMode: SliceMode = 'front'

  torchSpots: TorchSpot[] = []
  private flames: THREE.Object3D[] = []
  private crystals: THREE.Object3D[] = []
  private steams: THREE.Object3D[] = []

  private readonly soilMat = psx(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
  private readonly wallMat = psx(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
  private readonly backMat = psx(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))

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
  private readonly portalVoidMat = psx(new THREE.MeshBasicMaterial({ color: '#141018' }))
  private readonly portalGlowMat = psx(new THREE.MeshBasicMaterial({ color: '#a87dff' }))

  constructor() {
    this.group.add(this.shellGroup)
    this.group.add(this.backGroup)
    this.group.add(this.frontLeftGroup)
    this.group.add(this.frontRightGroup)
  }

  setSliceMode(mode: SliceMode) {
    this.sliceMode = mode
    this.applySliceVisibility()
  }

  private applySliceVisibility() {
    if (this.sliceMode === 'front') {
      this.frontLeftGroup.visible = true
      this.frontRightGroup.visible = true
      this.backGroup.visible = true
    } else if (this.sliceMode === 'split') {
      // 縦割り：左半分をパカッと割って奥の層を露出、右半分は手前層！
      this.frontLeftGroup.visible = false
      this.frontRightGroup.visible = true
      this.backGroup.visible = true
    } else {
      // 奥の層を全面表示！
      this.frontLeftGroup.visible = false
      this.frontRightGroup.visible = false
      this.backGroup.visible = true
    }
    if (this.cutEdgeMesh) this.cutEdgeMesh.visible = this.sliceMode === 'split'
  }

  sync(nest: AntNest) {
    if (nest.version === this.lastVersion) return
    this.rebuild(nest)
    this.lastVersion = nest.version
    this.applySliceVisibility()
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
    this.clearGroup(this.frontLeftGroup)
    this.clearGroup(this.frontRightGroup)
    this.clearGroup(this.backGroup)
    this.clearGroup(this.shellGroup)
    this.cutEdgeMesh = null
    this.torchSpots = []
    this.flames = []
    this.crystals = []
    this.steams = []

    // 1. 手前層（layer 0：z ∈ [0, +NEST_D]）を左半分・右半分に分けてビルド（縦割り対応！）
    this.buildLayer(nest.front, 0, NEST_D, 1.0, this.frontLeftGroup, this.frontRightGroup)

    // 2. 奥の層（layer 1：z ∈ [-NEST_D, 0]）をビルド（少し深みのある土色）
    this.buildLayer(nest.back, -NEST_D, 0, 0.88, this.backGroup, this.backGroup)

    // 3. 縦割り（split）の境目 x = 0 に見える手前層の切断面（split 時のみ表示して front 時の継ぎ目をゼロに）
    const cutMat = psx(new THREE.MeshLambertMaterial({ color: '#5c4132', flatShading: true }))
    const cutEdge = new THREE.Mesh(new THREE.BoxGeometry(0.08, NEST_H + 0.1, NEST_D), cutMat)
    cutEdge.position.set(0.04, -NEST_H / 2, NEST_D / 2)
    cutEdge.userData.noShadow = true
    cutEdge.visible = this.sliceMode === 'split'
    this.frontRightGroup.add(cutEdge)
    this.cutEdgeMesh = cutEdge

    // 4. 外殻（左右側面・底盤・背面フタ・表土・アリ塚）
    this.buildShellAndTop(nest)
  }

  private buildLayer(
    layer: AntLayer,
    zBack: number,
    zFront: number,
    tintMul: number,
    leftTarget: THREE.Group,
    rightTarget: THREE.Group,
  ) {
    const x0 = -NEST_W / 2
    const y0 = -NEST_H
    const dx = NEST_W / NX
    const dy = NEST_H / NY
    const zMid = (zFront + zBack) * 0.5
    const splitLR = leftTarget !== rightTarget

    const stride = NX + 1
    const field = new Float32Array((NX + 1) * (NY + 1))
    for (let iy = 0; iy <= NY; iy++) {
      const y = y0 + iy * dy
      for (let ix = 0; ix <= NX; ix++) {
        const x = x0 + ix * dx
        field[iy * stride + ix] = layer.sampleField(x, y)
      }
    }

    type Bucket = { frontP: number[]; frontC: number[]; wallP: number[]; wallC: number[]; backP: number[]; backC: number[] }
    const makeBucket = (): Bucket => ({ frontP: [], frontC: [], wallP: [], wallC: [], backP: [], backC: [] })
    const bL = makeBucket()
    const bR = splitLR ? makeBucket() : bL

    const tmpC = new THREE.Color()
    const frontColorAt = (x: number, y: number, sdfVal: number): [number, number, number] => {
      const si = strataIndex(x, y)
      samplePalette(STRATA_FRONT, si, tmpC)
      const grain = (noise2(x * 3.4 + layer.layerIndex * 7, y * 3.4) - 0.5) * 0.14 + (noise2(x * 8.2, y * 8.2) - 0.5) * 0.08
      const rim = sdfVal < 0.28 ? 0.72 + (sdfVal / 0.28) * 0.28 : 1.0
      const k = (1.0 + grain) * rim * tintMul
      return [
        Math.min(1, Math.max(0, tmpC.r * k)),
        Math.min(1, Math.max(0, tmpC.g * k)),
        Math.min(1, Math.max(0, tmpC.b * k)),
      ]
    }

    const pushFrontTri = (B: Bucket, ax: number, ay: number, ad: number, bx: number, by: number, bd: number, cx: number, cy: number, cd: number) => {
      B.frontP.push(ax, ay, zFront, bx, by, zFront, cx, cy, zFront)
      B.frontC.push(...frontColorAt(ax, ay, ad), ...frontColorAt(bx, by, bd), ...frontColorAt(cx, cy, cd))
    }

    const pushWallQuad = (B: Bucket, ax: number, ay: number, bx: number, by: number) => {
      const ex = bx - ax
      const ey = by - ay
      const elen = Math.hypot(ex, ey) || 1
      const nx = -ey / elen
      const ny = ex / elen
      const mx = (ax + bx) * 0.5
      const my = (ay + by) * 0.5
      const probe = layer.sampleField(mx + nx * 0.06, my + ny * 0.06)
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
        samplePalette(STRATA_FLOOR, si, tmpC)
      } else if (inNy < -0.45) {
        samplePalette(STRATA_BACK, si, tmpC)
        tmpC.multiplyScalar(0.9)
      } else {
        samplePalette(STRATA_FRONT, si, tmpC)
        tmpC.multiplyScalar(0.76)
      }
      tmpC.multiplyScalar(tintMul)
      const r1 = tmpC.r
      const g1 = tmpC.g
      const b1 = tmpC.b
      const r2 = r1 * 0.72
      const g2 = g1 * 0.72
      const b2 = b1 * 0.72

      B.wallP.push(x1, y1, zFront, x2, y2, zFront, x2, y2, zBack, x1, y1, zFront, x2, y2, zBack, x1, y1, zBack)
      B.wallC.push(r1, g1, b1, r1, g1, b1, r2, g2, b2, r1, g1, b1, r2, g2, b2, r2, g2, b2)
    }

    for (let iy = 0; iy < NY; iy++) {
      const yB = y0 + iy * dy
      const yT = yB + dy
      for (let ix = 0; ix < NX; ix++) {
        const xL = x0 + ix * dx
        const xR = xL + dx
        const B = splitLR && (xL + xR) * 0.5 >= 0 ? bR : bL

        const d0 = field[iy * stride + ix]
        const d1 = field[iy * stride + ix + 1]
        const d2 = field[(iy + 1) * stride + ix + 1]
        const d3 = field[(iy + 1) * stride + ix]

        const s0 = d0 >= 0
        const s1 = d1 >= 0
        const s2 = d2 >= 0
        const s3 = d3 >= 0

        if (!s0 || !s1 || !s2 || !s3) {
          const si = strataIndex((xL + xR) * 0.5, (yB + yT) * 0.5)
          samplePalette(STRATA_BACK, si, tmpC)
          const gr = (0.94 + noise2(xL * 2.7, yB * 2.7) * 0.14) * tintMul
          const br = tmpC.r * gr
          const bg = tmpC.g * gr
          const bb = tmpC.b * gr
          B.backP.push(xL, yB, zBack, xR, yB, zBack, xR, yT, zBack, xL, yB, zBack, xR, yT, zBack, xL, yT, zBack)
          for (let k = 0; k < 6; k++) B.backC.push(br, bg, bb)
        }

        if (!s0 && !s1 && !s2 && !s3) continue

        if (s0 && s1 && s2 && s3) {
          pushFrontTri(B, xL, yB, d0, xR, yB, d1, xR, yT, d2)
          pushFrontTri(B, xL, yB, d0, xR, yT, d2, xL, yT, d3)
          continue
        }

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
          const Bpt = corners[(i + 1) % 4]
          const inA = A[2] >= 0
          const inB = Bpt[2] >= 0
          if (inA) poly.push(A)
          if (inA !== inB) {
            const t = A[2] / (A[2] - Bpt[2])
            const px = A[0] + (Bpt[0] - A[0]) * t
            const py = A[1] + (Bpt[1] - A[1]) * t
            poly.push([px, py, 0])
            crossPts.push([px, py])
          }
        }

        for (let i = 1; i < poly.length - 1; i++) {
          pushFrontTri(B, poly[0][0], poly[0][1], poly[0][2], poly[i][0], poly[i][1], poly[i][2], poly[i + 1][0], poly[i + 1][1], poly[i + 1][2])
        }
        if (crossPts.length === 2) {
          pushWallQuad(B, crossPts[0][0], crossPts[0][1], crossPts[1][0], crossPts[1][1])
        } else if (crossPts.length === 4) {
          pushWallQuad(B, crossPts[0][0], crossPts[0][1], crossPts[1][0], crossPts[1][1])
          pushWallQuad(B, crossPts[2][0], crossPts[2][1], crossPts[3][0], crossPts[3][1])
        }
      }
    }

    const flush = (B: Bucket, target: THREE.Group) => {
      const add = (pos: number[], col: number[], mat: THREE.Material) => {
        if (!pos.length) return
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
        g.computeVertexNormals()
        const m = new THREE.Mesh(g, mat)
        m.userData.noShadow = true
        target.add(m)
      }
      add(B.frontP, B.frontC, this.soilMat)
      add(B.wallP, B.wallC, this.wallMat)
      add(B.backP, B.backC, this.backMat)
    }

    flush(bL, leftTarget)
    if (splitLR) flush(bR, rightTarget)

    // 小石・鉱石ディテール
    const zDet = zFront + 0.04
    for (let i = 0; i < 36; i++) {
      const h1 = noise2(i * 3.17 + layer.layerIndex * 19, 1.9)
      const h2 = noise2(2.3, i * 4.71 + layer.layerIndex * 23)
      const x = (h1 - 0.5) * (NEST_W - 1.2)
      const y = -0.9 - h2 * (NEST_H - 1.6)
      if (layer.sampleField(x, y) < 0.36) continue
      const target = splitLR && x >= 0 ? rightTarget : leftTarget
      if (y > -9.2) {
        const r = 0.12 + (i % 4) * 0.032
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), this.pebbleMat)
        rock.position.set(x, y, zDet)
        rock.scale.set(1.25, 0.78, 0.45)
        rock.rotation.set(h1 * 3, h2 * 3, h1 * 2)
        rock.userData.noShadow = true
        target.add(rock)
      } else {
        const ore = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.12 + (i % 3) * 0.028, 0),
          i % 2 === 0 ? this.oreCyanMat : this.oreGoldMat,
        )
        ore.position.set(x, y, zDet)
        ore.rotation.set(0.4, h1 * 3, h2 * 2)
        ore.userData.noShadow = true
        target.add(ore)
      }
    }

    // 小部屋ミニチュア＆連絡口＆松明
    for (const ch of layer.chambers) {
      const target = splitLR && ch.x >= 0 ? rightTarget : leftTarget
      this.populateChamber(ch, zMid, zBack, target)
    }
  }

  private buildShellAndTop(nest: AntNest) {
    const sideMat = psx(new THREE.MeshLambertMaterial({ color: '#4d3b32', flatShading: true }))
    const bedMat = psx(new THREE.MeshLambertMaterial({ color: '#282636', flatShading: true }))
    const totalD = NEST_D * 2

    // 左右の外側面（奥の層まで 2 層分の厚み！）
    const leftSide = new THREE.Mesh(new THREE.BoxGeometry(0.18, NEST_H + 0.3, NEST_D + 0.04), sideMat)
    leftSide.position.set(-NEST_W / 2 - 0.08, -NEST_H / 2 - 0.05, -NEST_D / 2)
    leftSide.userData.noShadow = true
    this.backGroup.add(leftSide)

    const leftSideFront = new THREE.Mesh(new THREE.BoxGeometry(0.18, NEST_H + 0.3, NEST_D + 0.04), sideMat)
    leftSideFront.position.set(-NEST_W / 2 - 0.08, -NEST_H / 2 - 0.05, NEST_D / 2)
    leftSideFront.userData.noShadow = true
    this.frontLeftGroup.add(leftSideFront)

    const rightSideBack = new THREE.Mesh(new THREE.BoxGeometry(0.18, NEST_H + 0.3, NEST_D + 0.04), sideMat)
    rightSideBack.position.set(NEST_W / 2 + 0.08, -NEST_H / 2 - 0.05, -NEST_D / 2)
    rightSideBack.userData.noShadow = true
    this.backGroup.add(rightSideBack)

    const rightSideFront = new THREE.Mesh(new THREE.BoxGeometry(0.18, NEST_H + 0.3, NEST_D + 0.04), sideMat)
    rightSideFront.position.set(NEST_W / 2 + 0.08, -NEST_H / 2 - 0.05, NEST_D / 2)
    rightSideFront.userData.noShadow = true
    this.frontRightGroup.add(rightSideFront)

    // 底盤＆背面フタ
    const bottom = new THREE.Mesh(new THREE.BoxGeometry(NEST_W + 0.34, 0.55, totalD + 0.16), bedMat)
    bottom.position.set(0, -NEST_H - 0.25, 0)
    bottom.userData.noShadow = true
    this.shellGroup.add(bottom)

    const backSeal = new THREE.Mesh(new THREE.BoxGeometry(NEST_W + 0.2, NEST_H + 0.2, 0.16), bedMat)
    backSeal.position.set(0, -NEST_H / 2, -NEST_D - 0.09)
    backSeal.userData.noShadow = true
    this.shellGroup.add(backSeal)

    // 表土（奥の層分は常に表示、手前層分は左右に分割して縦割り時に綺麗に割れる！）
    const topBack = new THREE.Mesh(new THREE.BoxGeometry(NEST_W + 0.32, 0.28, NEST_D + 0.08), this.grassTopMat)
    topBack.position.set(0, 0.14, -NEST_D / 2)
    topBack.userData.noShadow = true
    this.backGroup.add(topBack)

    const topFL = new THREE.Mesh(new THREE.BoxGeometry(NEST_W / 2 + 0.16, 0.28, NEST_D + 0.08), this.grassTopMat)
    topFL.position.set(-NEST_W / 4 - 0.08, 0.14, NEST_D / 2)
    topFL.userData.noShadow = true
    this.frontLeftGroup.add(topFL)

    const topFR = new THREE.Mesh(new THREE.BoxGeometry(NEST_W / 2 + 0.16, 0.28, NEST_D + 0.08), this.grassTopMat)
    topFR.position.set(NEST_W / 4 + 0.08, 0.14, NEST_D / 2)
    topFR.userData.noShadow = true
    this.frontRightGroup.add(topFR)

    // 表土ギザギザ＆木の根っこ（手前層＋奥の層）
    for (let i = 0; i < 18; i++) {
      const gx = -NEST_W / 2 + 0.4 + (i / 17) * (NEST_W - 0.8)
      const gh = 0.14 + noise2(gx * 2.1, 1.3) * 0.22
      const tuftF = new THREE.Mesh(new THREE.BoxGeometry(0.46, gh, 0.12), this.grassEdgeMat)
      tuftF.position.set(gx, -gh * 0.35, NEST_D + 0.04)
      tuftF.userData.noShadow = true
      ;(gx < 0 ? this.frontLeftGroup : this.frontRightGroup).add(tuftF)

      const tuftB = new THREE.Mesh(new THREE.BoxGeometry(0.46, gh, 0.12), this.grassEdgeMat)
      tuftB.position.set(gx, -gh * 0.35, 0.04)
      tuftB.userData.noShadow = true
      this.backGroup.add(tuftB)
    }

    // アリ塚入口（手前層の入口の真上）
    const ent = nest.front.chambers[0]
    if (ent) {
      const target = ent.x < 0 ? this.frontLeftGroup : this.frontRightGroup
      const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 1.05, 0.42, 8), this.moundMat)
      mound.position.set(ent.x, 0.38, NEST_D / 2)
      mound.scale.set(1.15, 1, 0.72)
      target.add(mound)
      const hole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.22, 0.14, 8),
        psx(new THREE.MeshBasicMaterial({ color: '#1b1310' })),
      )
      hole.position.set(ent.x, 0.54, NEST_D / 2 + 0.04)
      hole.userData.noShadow = true
      target.add(hole)
    }

    // 木の根っこ（手前層の前面と奥の層の前面の両方に垂らす）
    const rootXs = [-5.2, -3.1, -1.6, 1.9, 3.8, 5.4]
    rootXs.forEach((rx, idx) => {
      const mainLen = 1.4 + noise2(rx * 1.3, idx * 3.7) * 2.0
      const addRootAt = (zPos: number, target: THREE.Group) => {
        let cx = rx
        let cy = 0.0
        for (let s = 0; s < 4; s++) {
          const sl = mainLen / 4
          const tilt = (noise2(rx + s * 2.1, idx) - 0.5) * 0.65
          const thick = 0.11 * (1 - s * 0.2)
          const seg = new THREE.Mesh(new THREE.BoxGeometry(thick, sl * 1.1, 0.08), this.rootMat)
          seg.position.set(cx + Math.sin(tilt) * sl * 0.5, cy - Math.cos(tilt) * sl * 0.5, zPos)
          seg.rotation.z = tilt
          seg.userData.noShadow = true
          target.add(seg)
          if (s === 1 || s === 2) {
            const bTilt = tilt + (s % 2 === 0 ? 0.65 : -0.65)
            const br = new THREE.Mesh(new THREE.BoxGeometry(thick * 0.65, sl * 0.75, 0.07), this.rootMat)
            br.position.set(cx + Math.sin(bTilt) * sl * 0.35, cy - Math.cos(bTilt) * sl * 0.35, zPos)
            br.rotation.z = bTilt
            br.userData.noShadow = true
            target.add(br)
          }
          cx += Math.sin(tilt) * sl
          cy -= Math.cos(tilt) * sl
        }
      }
      addRootAt(NEST_D + 0.03, rx < 0 ? this.frontLeftGroup : this.frontRightGroup)
      addRootAt(0.03, this.backGroup)
    })
  }

  private populateChamber(ch: Chamber, zMid: number, zBack: number, target: THREE.Group) {
    const g = new THREE.Group()
    g.position.set(ch.x, ch.floorY, zMid)
    const backLocalZ = zBack - zMid + 0.12

    // 奥の層（または手前層）へ抜ける「奥行き連絡アーチ口」
    if (ch.hasPortal) {
      const archFrame = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.18, 7), this.stoneMat)
      archFrame.rotation.x = Math.PI / 2
      archFrame.position.set(0.32, 0.42, backLocalZ)
      g.add(archFrame)
      const archHole = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.22, 7), this.portalVoidMat)
      archHole.rotation.x = Math.PI / 2
      archHole.position.set(0.32, 0.38, backLocalZ + 0.02)
      archHole.userData.noShadow = true
      g.add(archHole)
      // 奥からほのかに漏れる紫〜暖色の灯りサイン（奥の層があることが視覚的に伝わる！）
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), this.portalGlowMat)
      glow.position.set(0.32, 0.46, backLocalZ + 0.06)
      glow.userData.noShadow = true
      g.add(glow)
    }

    this.addChamberProps(g, ch.kind, ch, -0.22)

    if (ch.torch) {
      const tx = ch.kind === 'core' ? 0 : -ch.rx * 0.46
      const ty = Math.min(ch.ry * 0.56, 0.88)
      const tz = backLocalZ + 0.14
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
        z: zMid + 0.4,
        color:
          ch.kind === 'core'
            ? 0xc48cff
            : ch.kind === 'onsen' || ch.kind === 'crystal'
              ? 0x62f0e8
              : ch.kind === 'mushroom'
                ? 0x72f0b8
                : 0xffb24c,
        intensity: ch.kind === 'core' ? 3.2 : 2.1,
        layer: ch.layer,
      })
    }

    target.add(g)
  }

  private addChamberProps(g: THREE.Group, kind: ChamberKind, ch: Chamber, backZ: number) {
    switch (kind) {
      case 'entrance': {
        const rug = new THREE.Mesh(new THREE.BoxGeometry(ch.rx * 1.0, 0.05, 0.65), this.redClothMat)
        rug.position.set(0, 0.03, 0.05)
        g.add(rug)
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 0.34), this.woodMat)
        crate.position.set(-ch.rx * 0.34, 0.16, backZ)
        g.add(crate)
        break
      }
      case 'inn': {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.22, 0.58), this.darkWoodMat)
        frame.position.set(-0.1, 0.11, backZ)
        g.add(frame)
        const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.14, 0.52), this.redClothMat)
        blanket.position.set(0.02, 0.26, backZ)
        g.add(blanket)
        const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.42), this.creamMat)
        pillow.position.set(-0.4, 0.26, backZ)
        g.add(pillow)
        break
      }
      case 'shop': {
        const counter = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.38, 0.4), this.woodMat)
        counter.position.set(-0.1, 0.19, backZ)
        g.add(counter)
        const cols = ['#ff5e6c', '#54c8ff', '#7ce86a']
        cols.forEach((col, i) => {
          const b = new THREE.Mesh(
            new THREE.CylinderGeometry(0.06, 0.08, 0.2, 6),
            psx(new THREE.MeshBasicMaterial({ color: col })),
          )
          b.position.set(-0.36 + i * 0.26, 0.47, backZ)
          b.userData.noShadow = true
          g.add(b)
        })
        break
      }
      case 'onsen': {
        const w = Math.min(1.65, ch.rx * 1.15)
        const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.28, 0.88), this.stoneMat)
        rim.position.set(-0.1, 0.14, -0.05)
        g.add(rim)
        const water = new THREE.Mesh(new THREE.BoxGeometry(w - 0.22, 0.1, 0.68), this.waterMat)
        water.position.set(-0.1, 0.25, -0.05)
        water.userData.noShadow = true
        g.add(water)
        for (let i = 0; i < 3; i++) {
          const st = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11 + i * 0.015, 0), this.steamMat)
          st.position.set(-0.36 + i * 0.26, 0.48 + i * 0.16, -0.04)
          st.userData.phase = i * 2.1 + ch.seed * 0.001
          st.userData.baseY = 0.4
          st.userData.noShadow = true
          g.add(st)
          this.steams.push(st)
        }
        break
      }
      case 'mushroom': {
        const spots: [number, number, number, boolean][] = [
          [-ch.rx * 0.34, -0.14, 0.4, true],
          [-0.02, -0.32, 0.52, false],
          [ch.rx * 0.3, -0.1, 0.34, true],
        ]
        for (const [mx, mz, h, cyan] of spots) {
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.095, h, 6), this.mushStem)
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
        const chest = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.38, 0.42), this.darkWoodMat)
        chest.position.set(-0.12, 0.19, backZ)
        g.add(chest)
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.13, 0.46), this.goldMat)
        lid.position.set(-0.12, 0.42, backZ)
        g.add(lid)
        for (const [gx, gz, s] of [
          [-0.56, 0.08, 0.24],
          [0.34, 0.06, 0.25],
        ]) {
          const pile = new THREE.Mesh(new THREE.ConeGeometry(s, s * 0.85, 6), this.goldMat)
          pile.position.set(gx, s * 0.42, gz)
          g.add(pile)
        }
        break
      }
      case 'trap': {
        const plate = new THREE.Mesh(new THREE.BoxGeometry(Math.min(1.3, ch.rx * 1.05), 0.07, 0.78), this.ironMat)
        plate.position.set(-0.08, 0.04, -0.05)
        g.add(plate)
        for (const sx of [-0.36, -0.06, 0.24]) {
          for (const sz of [-0.22, 0.14]) {
            const sp = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.36, 4), this.ironMat)
            sp.position.set(sx, 0.21, sz)
            g.add(sp)
          }
        }
        break
      }
      case 'crystal': {
        for (const [cx, h, tilt, mat] of [
          [-0.42, 0.62, 0.24, this.crystalMat],
          [-0.04, 0.82, -0.08, this.crystalCoreMat],
          [0.34, 0.54, -0.26, this.crystalMat],
        ] as [number, number, number, THREE.Material][]) {
          const cr = new THREE.Mesh(new THREE.ConeGeometry(0.14, h, 5), mat)
          cr.position.set(cx, h * 0.46, backZ + 0.05)
          cr.rotation.z = tilt
          cr.userData.noShadow = true
          g.add(cr)
        }
        break
      }
      case 'core': {
        const altar = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.84, 0.34, 8), this.stoneMat)
        altar.position.set(0, 0.17, -0.08)
        g.add(altar)
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.52, 0), this.crystalCoreMat)
        core.position.set(0, 1.06, -0.08)
        core.scale.set(0.84, 1.38, 0.84)
        core.userData.noShadow = true
        g.add(core)
        this.crystals.push(core)
        for (let i = 0; i < 4; i++) {
          const sat = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), this.crystalMat)
          const a = (i / 4) * Math.PI * 2
          sat.position.set(Math.cos(a) * 0.76, 1.06, -0.08 + Math.sin(a) * 0.32)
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
        c.position.set(Math.cos(a) * 0.76, 1.06 + Math.sin(t * 2.5 + i) * 0.08, -0.08 + Math.sin(a) * 0.32)
        c.rotation.y = -a
      } else {
        c.rotation.y = t * 1.1
        c.position.y = 1.06 + Math.sin(t * 2.2) * 0.08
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
    this.clearGroup(this.frontLeftGroup)
    this.clearGroup(this.frontRightGroup)
    this.clearGroup(this.backGroup)
    this.clearGroup(this.shellGroup)
  }
}
