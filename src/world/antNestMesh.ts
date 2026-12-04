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
import { buildTinyResident } from './characters'

/**
 * 地下ダンジョン品質強化版の 2 層アリの巣メッシュ（縦割り廃止・手前層 / 奥の層のシンプル切替）。
 *
 * - 天井の鍾乳石・つらら・浅層の木の支え梁・苔・吊りランタン・燃えるかがり火で洞窟密度を大幅アップ
 * - 部屋ごとの固有ギミック（揺れる振り子刃・溶岩だまり・スライム沼・毒胞子・光る魔方陣・ミミック宝箱・守護者の間・巨大コア）
 * - 極小の番人キャラ＆熟練ランク星（Lv.2 / Lv.3）表示
 */

export type LayerView = 'front' | 'back'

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
  private readonly frontGroup = new THREE.Group()
  private readonly backGroup = new THREE.Group()
  private readonly shellGroup = new THREE.Group()
  private readonly rankFrontGroup = new THREE.Group()
  private readonly rankBackGroup = new THREE.Group()

  private lastVersion = -1
  private lastRankSig = ''
  layerView: LayerView = 'front'

  torchSpots: TorchSpot[] = []
  private flames: THREE.Object3D[] = []
  private crystals: THREE.Object3D[] = []
  private coreMesh: THREE.Object3D | null = null
  private coreRing: THREE.Object3D | null = null
  private steams: THREE.Object3D[] = []
  private pendulums: THREE.Object3D[] = []
  private spores: THREE.Object3D[] = []
  private runes: THREE.Object3D[] = []
  private chestLids: THREE.Object3D[] = []
  private lavaBubbles: THREE.Object3D[] = []
  private slimeBubbles: THREE.Object3D[] = []
  private bossBlades: THREE.Object3D[] = []
  private residents: THREE.Object3D[] = []
  corePulse = 0

  private readonly soilMat = psx(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
  private readonly wallMat = psx(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
  private readonly backMat = psx(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))

  private readonly grassTopMat = psx(new THREE.MeshLambertMaterial({ color: '#5c913a', flatShading: true }))
  private readonly grassEdgeMat = psx(new THREE.MeshLambertMaterial({ color: '#47762e', flatShading: true }))
  private readonly moundMat = psx(new THREE.MeshLambertMaterial({ color: '#9f7048', flatShading: true }))
  private readonly rootMat = psx(new THREE.MeshLambertMaterial({ color: '#5c3c24', flatShading: true }))
  private readonly mossMat = psx(new THREE.MeshLambertMaterial({ color: '#4d8242', flatShading: true }))
  private readonly stalactiteMat = psx(new THREE.MeshLambertMaterial({ color: '#6b5e58', flatShading: true }))
  private readonly pebbleMat = psx(new THREE.MeshLambertMaterial({ color: '#8d867a', flatShading: true }))
  private readonly oreCyanMat = psx(new THREE.MeshBasicMaterial({ color: '#7cecff' }))
  private readonly oreGoldMat = psx(new THREE.MeshBasicMaterial({ color: '#ffd864' }))
  private readonly stoneMat = psx(new THREE.MeshLambertMaterial({ color: '#928a7f', flatShading: true }))
  private readonly basaltMat = psx(new THREE.MeshLambertMaterial({ color: '#3b3338', flatShading: true }))
  private readonly obsidianMat = psx(new THREE.MeshLambertMaterial({ color: '#2a2236', flatShading: true }))
  private readonly tileMat = psx(new THREE.MeshLambertMaterial({ color: '#7c756c', flatShading: true }))
  private readonly woodMat = psx(new THREE.MeshLambertMaterial({ color: '#9c6c42', flatShading: true }))
  private readonly darkWoodMat = psx(new THREE.MeshLambertMaterial({ color: '#593a24', flatShading: true }))
  private readonly goldMat = psx(new THREE.MeshLambertMaterial({ color: '#ffd24c', flatShading: true }))
  private readonly redClothMat = psx(new THREE.MeshLambertMaterial({ color: '#d05448', flatShading: true }))
  private readonly creamMat = psx(new THREE.MeshLambertMaterial({ color: '#f4ead2', flatShading: true }))
  private readonly waterMat = psx(new THREE.MeshBasicMaterial({ color: '#5ce6de' }))
  private readonly steamMat = psx(new THREE.MeshBasicMaterial({ color: '#f4fcff' }))
  private readonly flameMat = psx(new THREE.MeshBasicMaterial({ color: '#ffc458' }))
  private readonly lavaMat = psx(new THREE.MeshBasicMaterial({ color: '#ff6428' }))
  private readonly emberMat = psx(new THREE.MeshBasicMaterial({ color: '#ffd25a' }))
  private readonly slimeMat = psx(new THREE.MeshBasicMaterial({ color: '#5ee86a' }))
  private readonly slimeGlowMat = psx(new THREE.MeshBasicMaterial({ color: '#a8ff8c' }))
  private readonly crimsonGlowMat = psx(new THREE.MeshBasicMaterial({ color: '#ff486a' }))
  private readonly crystalMat = psx(new THREE.MeshBasicMaterial({ color: '#86f0ff' }))
  private readonly crystalCoreMat = psx(new THREE.MeshBasicMaterial({ color: '#d8a6ff' }))
  private readonly runeGlowMat = psx(new THREE.MeshBasicMaterial({ color: '#c486ff' }))
  private readonly sporeMat = psx(new THREE.MeshBasicMaterial({ color: '#92f8b8' }))
  private readonly ironMat = psx(new THREE.MeshLambertMaterial({ color: '#7c8796', flatShading: true }))
  private readonly bladeMat = psx(new THREE.MeshLambertMaterial({ color: '#b4c0d0', flatShading: true }))
  private readonly mushCapA = psx(new THREE.MeshLambertMaterial({ color: '#68f0dc', flatShading: true }))
  private readonly mushCapB = psx(new THREE.MeshLambertMaterial({ color: '#d892ff', flatShading: true }))
  private readonly mushStem = psx(new THREE.MeshLambertMaterial({ color: '#eee5d0', flatShading: true }))
  private readonly portalVoidMat = psx(new THREE.MeshBasicMaterial({ color: '#141018' }))
  private readonly portalGlowMat = psx(new THREE.MeshBasicMaterial({ color: '#a87dff' }))
  private readonly rankStarGeo = new THREE.OctahedronGeometry(0.08, 0)

  constructor() {
    this.group.add(this.shellGroup)
    this.group.add(this.backGroup)
    this.group.add(this.rankBackGroup)
    this.group.add(this.frontGroup)
    this.group.add(this.rankFrontGroup)
  }

  pulseCore(amount = 1.0) {
    this.corePulse = Math.min(1.5, this.corePulse + amount)
  }

  setLayerView(view: LayerView) {
    this.layerView = view
    this.frontGroup.visible = view === 'front'
    this.rankFrontGroup.visible = view === 'front'
    this.backGroup.visible = true
    this.rankBackGroup.visible = true
  }

  sync(nest: AntNest) {
    if (nest.version !== this.lastVersion) {
      this.rebuild(nest)
      this.lastVersion = nest.version
      this.lastRankSig = ''
      this.setLayerView(this.layerView)
    }
    this.syncRanks(nest)
  }

  /** ランクアップした部屋の上に小さな金色ダイヤ星だけ軽量更新（SDF再構築なし） */
  private syncRanks(nest: AntNest) {
    let sig = ''
    for (const layer of nest.layers) {
      for (const ch of layer.chambers) {
        if (ch.level > 1) sig += `${layer.layerIndex}:${ch.id}:${ch.level};`
      }
    }
    if (sig === this.lastRankSig) return
    this.lastRankSig = sig
    this.rankFrontGroup.clear()
    this.rankBackGroup.clear()
    for (const layer of nest.layers) {
      const target = layer.layerIndex === 0 ? this.rankFrontGroup : this.rankBackGroup
      const z = layer.layerIndex === 0 ? NEST_D * 0.72 : -NEST_D * 0.28
      for (const ch of layer.chambers) {
        if (ch.level <= 1) continue
        const stars = ch.level - 1
        for (let i = 0; i < stars; i++) {
          const st = new THREE.Mesh(this.rankStarGeo, this.oreGoldMat)
          const ox = (i - (stars - 1) * 0.5) * 0.22
          st.position.set(ch.x + ox, ch.floorY + ch.ry * 0.86, z)
          st.userData.noShadow = true
          target.add(st)
        }
      }
    }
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
    this.clearGroup(this.frontGroup)
    this.clearGroup(this.backGroup)
    this.clearGroup(this.shellGroup)
    this.torchSpots = []
    this.flames = []
    this.crystals = []
    this.coreMesh = null
    this.coreRing = null
    this.steams = []
    this.pendulums = []
    this.spores = []
    this.runes = []
    this.chestLids = []
    this.lavaBubbles = []
    this.slimeBubbles = []
    this.bossBlades = []
    this.residents = []

    this.buildLayer(nest.front, 0, NEST_D, 1.0, this.frontGroup)
    this.buildLayer(nest.back, -NEST_D, 0, 0.9, this.backGroup)
    this.buildShellAndTop(nest)
  }

  private buildLayer(layer: AntLayer, zBack: number, zFront: number, tintMul: number, target: THREE.Group) {
    const x0 = -NEST_W / 2
    const y0 = -NEST_H
    const dx = NEST_W / NX
    const dy = NEST_H / NY
    const zMid = (zFront + zBack) * 0.5

    const stride = NX + 1
    const field = new Float32Array((NX + 1) * (NY + 1))
    for (let iy = 0; iy <= NY; iy++) {
      const y = y0 + iy * dy
      for (let ix = 0; ix <= NX; ix++) {
        const x = x0 + ix * dx
        field[iy * stride + ix] = layer.sampleField(x, y)
      }
    }

    const frontP: number[] = []
    const frontC: number[] = []
    const wallP: number[] = []
    const wallC: number[] = []
    const backP: number[] = []
    const backC: number[] = []

    const tmpC = new THREE.Color()
    const frontColorAt = (x: number, y: number, sdfVal: number): [number, number, number] => {
      const si = strataIndex(x, y)
      samplePalette(STRATA_FRONT, si, tmpC)
      const grain = (noise2(x * 3.4 + layer.layerIndex * 7, y * 3.4) - 0.5) * 0.14 + (noise2(x * 8.2, y * 8.2) - 0.5) * 0.08
      const rim = sdfVal < 0.28 ? 0.7 + (sdfVal / 0.28) * 0.3 : 1.0
      const k = (1.0 + grain) * rim * tintMul
      return [
        Math.min(1, Math.max(0, tmpC.r * k)),
        Math.min(1, Math.max(0, tmpC.g * k)),
        Math.min(1, Math.max(0, tmpC.b * k)),
      ]
    }

    const pushFrontTri = (ax: number, ay: number, ad: number, bx: number, by: number, bd: number, cx: number, cy: number, cd: number) => {
      frontP.push(ax, ay, zFront, bx, by, zFront, cx, cy, zFront)
      frontC.push(...frontColorAt(ax, ay, ad), ...frontColorAt(bx, by, bd), ...frontColorAt(cx, cy, cd))
    }

    const pushWallQuad = (ax: number, ay: number, bx: number, by: number) => {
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
      const r2 = r1 * 0.7
      const g2 = g1 * 0.7
      const b2 = b1 * 0.7

      wallP.push(x1, y1, zFront, x2, y2, zFront, x2, y2, zBack, x1, y1, zFront, x2, y2, zBack, x1, y1, zBack)
      wallC.push(r1, g1, b1, r1, g1, b1, r2, g2, b2, r1, g1, b1, r2, g2, b2, r2, g2, b2)
    }

    for (let iy = 0; iy < NY; iy++) {
      const yB = y0 + iy * dy
      const yT = yB + dy
      for (let ix = 0; ix < NX; ix++) {
        const xL = x0 + ix * dx
        const xR = xL + dx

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
          backP.push(xL, yB, zBack, xR, yB, zBack, xR, yT, zBack, xL, yB, zBack, xR, yT, zBack, xL, yT, zBack)
          for (let k = 0; k < 6; k++) backC.push(br, bg, bb)
        }

        if (!s0 && !s1 && !s2 && !s3) continue
        if (s0 && s1 && s2 && s3) {
          pushFrontTri(xL, yB, d0, xR, yB, d1, xR, yT, d2)
          pushFrontTri(xL, yB, d0, xR, yT, d2, xL, yT, d3)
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
          pushFrontTri(poly[0][0], poly[0][1], poly[0][2], poly[i][0], poly[i][1], poly[i][2], poly[i + 1][0], poly[i + 1][1], poly[i + 1][2])
        }
        if (crossPts.length === 2) {
          pushWallQuad(crossPts[0][0], crossPts[0][1], crossPts[1][0], crossPts[1][1])
        } else if (crossPts.length === 4) {
          pushWallQuad(crossPts[0][0], crossPts[0][1], crossPts[1][0], crossPts[1][1])
          pushWallQuad(crossPts[2][0], crossPts[2][1], crossPts[3][0], crossPts[3][1])
        }
      }
    }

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
    add(frontP, frontC, this.soilMat)
    add(wallP, wallC, this.wallMat)
    add(backP, backC, this.backMat)

    // 土に埋まった小石・深層鉱石
    const zDet = zFront + 0.04
    for (let i = 0; i < 38; i++) {
      const h1 = noise2(i * 3.17 + layer.layerIndex * 19, 1.9)
      const h2 = noise2(2.3, i * 4.71 + layer.layerIndex * 23)
      const x = (h1 - 0.5) * (NEST_W - 1.2)
      const y = -0.9 - h2 * (NEST_H - 1.6)
      if (layer.sampleField(x, y) < 0.36) continue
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

    for (const ch of layer.chambers) {
      this.populateChamber(ch, zMid, zBack, target)
    }
  }

  private buildShellAndTop(nest: AntNest) {
    const sideMat = psx(new THREE.MeshLambertMaterial({ color: '#4d3b32', flatShading: true }))
    const bedMat = psx(new THREE.MeshLambertMaterial({ color: '#282636', flatShading: true }))
    const totalD = NEST_D * 2

    for (const sx of [-1, 1]) {
      const sideB = new THREE.Mesh(new THREE.BoxGeometry(0.18, NEST_H + 0.3, NEST_D + 0.04), sideMat)
      sideB.position.set(sx * (NEST_W / 2 + 0.08), -NEST_H / 2 - 0.05, -NEST_D / 2)
      sideB.userData.noShadow = true
      this.backGroup.add(sideB)

      const sideF = new THREE.Mesh(new THREE.BoxGeometry(0.18, NEST_H + 0.3, NEST_D + 0.04), sideMat)
      sideF.position.set(sx * (NEST_W / 2 + 0.08), -NEST_H / 2 - 0.05, NEST_D / 2)
      sideF.userData.noShadow = true
      this.frontGroup.add(sideF)
    }

    const bottom = new THREE.Mesh(new THREE.BoxGeometry(NEST_W + 0.34, 0.55, totalD + 0.16), bedMat)
    bottom.position.set(0, -NEST_H - 0.25, 0)
    bottom.userData.noShadow = true
    this.shellGroup.add(bottom)

    const backSeal = new THREE.Mesh(new THREE.BoxGeometry(NEST_W + 0.2, NEST_H + 0.2, 0.16), bedMat)
    backSeal.position.set(0, -NEST_H / 2, -NEST_D - 0.09)
    backSeal.userData.noShadow = true
    this.shellGroup.add(backSeal)

    // 表土
    const topBack = new THREE.Mesh(new THREE.BoxGeometry(NEST_W + 0.32, 0.28, NEST_D + 0.08), this.grassTopMat)
    topBack.position.set(0, 0.14, -NEST_D / 2)
    topBack.userData.noShadow = true
    this.backGroup.add(topBack)

    const topFront = new THREE.Mesh(new THREE.BoxGeometry(NEST_W + 0.32, 0.28, NEST_D + 0.08), this.grassTopMat)
    topFront.position.set(0, 0.14, NEST_D / 2)
    topFront.userData.noShadow = true
    this.frontGroup.add(topFront)

    for (let i = 0; i < 18; i++) {
      const gx = -NEST_W / 2 + 0.4 + (i / 17) * (NEST_W - 0.8)
      const gh = 0.14 + noise2(gx * 2.1, 1.3) * 0.22
      const tuftF = new THREE.Mesh(new THREE.BoxGeometry(0.46, gh, 0.12), this.grassEdgeMat)
      tuftF.position.set(gx, -gh * 0.35, NEST_D + 0.04)
      tuftF.userData.noShadow = true
      this.frontGroup.add(tuftF)

      const tuftB = new THREE.Mesh(new THREE.BoxGeometry(0.46, gh, 0.12), this.grassEdgeMat)
      tuftB.position.set(gx, -gh * 0.35, 0.04)
      tuftB.userData.noShadow = true
      this.backGroup.add(tuftB)
    }

    // アリ塚入口
    const ent = nest.front.chambers[0]
    if (ent) {
      const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 1.05, 0.42, 8), this.moundMat)
      mound.position.set(ent.x, 0.38, NEST_D / 2)
      mound.scale.set(1.15, 1, 0.72)
      this.frontGroup.add(mound)
      const hole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.22, 0.14, 8),
        psx(new THREE.MeshBasicMaterial({ color: '#1b1310' })),
      )
      hole.position.set(ent.x, 0.54, NEST_D / 2 + 0.04)
      hole.userData.noShadow = true
      this.frontGroup.add(hole)
    }

    // 枝分かれして垂れ下がる木の根っこ
    const rootXs = [-5.2, -3.1, -1.6, 1.9, 3.8, 5.4]
    rootXs.forEach((rx, idx) => {
      const mainLen = 1.5 + noise2(rx * 1.3, idx * 3.7) * 2.0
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
      addRootAt(NEST_D + 0.03, this.frontGroup)
      addRootAt(0.03, this.backGroup)
    })
  }

  private populateChamber(ch: Chamber, zMid: number, zBack: number, target: THREE.Group) {
    const g = new THREE.Group()
    g.position.set(ch.x, ch.floorY, zMid)
    const backLocalZ = zBack - zMid + 0.12

    // 1. 洞窟の質感：天井から垂れ下がる小さな鍾乳石・つらら（2〜4 本）
    const stalCount = ch.kind === 'core' || ch.kind === 'boss' ? 4 : 2 + (ch.seed % 2)
    for (let i = 0; i < stalCount; i++) {
      const sx = ((i + 0.5) / stalCount - 0.5) * ch.rx * 1.15
      const h = 0.2 + ((ch.seed + i * 37) % 10) * 0.025
      const ceilY = ch.ry * Math.sqrt(Math.max(0.2, 1 - (sx / ch.rx) ** 2)) * 0.88
      const stMat =
        ch.kind === 'crystal' || ch.kind === 'core'
          ? this.crystalMat
          : ch.kind === 'lava'
            ? this.basaltMat
            : ch.kind === 'boss'
              ? this.obsidianMat
              : this.stalactiteMat
      const st = new THREE.Mesh(new THREE.ConeGeometry(0.07 + (i % 2) * 0.03, h, 5), stMat)
      st.position.set(sx, ceilY - h * 0.35, -0.25 + (i % 2) * 0.22)
      st.rotation.x = Math.PI
      st.userData.noShadow = true
      g.add(st)
    }

    // 2. 床の石畳ワンポイント（ダンジョンらしさアップ！）
    if (ch.kind !== 'mushroom' && ch.kind !== 'onsen' && ch.kind !== 'lava' && ch.kind !== 'slime') {
      const tiles = new THREE.Mesh(
        new THREE.BoxGeometry(ch.rx * 1.18, 0.04, 0.92),
        ch.kind === 'boss' ? this.obsidianMat : this.tileMat,
      )
      tiles.position.set(0, 0.02, -0.04)
      tiles.userData.noShadow = true
      g.add(tiles)
    }

    // 3. 湿った部屋（温泉・キノコ・スライム・浅層）の壁際に小さな苔（こけ）
    if (ch.kind === 'mushroom' || ch.kind === 'onsen' || ch.kind === 'slime' || ch.floorY > -5) {
      for (const sx of [-ch.rx * 0.58, ch.rx * 0.54]) {
        const moss = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13, 0), this.mossMat)
        moss.position.set(sx, 0.06, -0.18)
        moss.scale.set(1.4, 0.55, 0.8)
        moss.userData.noShadow = true
        g.add(moss)
      }
    }

    // 4. 奥の層との連絡アーチ口
    if (ch.hasPortal) {
      const archFrame = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.18, 7), this.stoneMat)
      archFrame.rotation.x = Math.PI / 2
      archFrame.position.set(0.36, 0.42, backLocalZ)
      g.add(archFrame)
      const archHole = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.22, 7), this.portalVoidMat)
      archHole.rotation.x = Math.PI / 2
      archHole.position.set(0.36, 0.38, backLocalZ + 0.02)
      archHole.userData.noShadow = true
      g.add(archHole)
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), this.portalGlowMat)
      glow.position.set(0.36, 0.46, backLocalZ + 0.06)
      glow.userData.noShadow = true
      g.add(glow)
    }

    // 5. 部屋ごとの豪華な 3D 仕掛け＆ミニチュア家具
    this.addChamberProps(g, ch.kind, ch, -0.22)

    // 6. 奥壁の松明（かがり火風）
    if (ch.torch) {
      const tx = ch.kind === 'core' ? 0 : -ch.rx * 0.48
      const ty = Math.min(ch.ry * 0.56, 0.88)
      const tz = backLocalZ + 0.14
      if (ch.kind !== 'core' && ch.kind !== 'crystal' && ch.kind !== 'altar' && ch.kind !== 'lava' && ch.kind !== 'slime') {
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 0.32, 5), this.darkWoodMat)
        stick.position.set(tx, ty - 0.14, tz)
        stick.rotation.x = 0.24
        g.add(stick)
        const fl = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.24, 5), this.flameMat)
        fl.position.set(tx, ty + 0.08, tz + 0.04)
        fl.userData.noShadow = true
        g.add(fl)
        this.flames.push(fl)
      }
      this.torchSpots.push({
        x: ch.x + tx,
        y: ch.floorY + ty + 0.1,
        z: zMid + 0.42,
        color:
          ch.kind === 'core' || ch.kind === 'altar'
            ? 0xc48cff
            : ch.kind === 'lava'
              ? 0xff6228
              : ch.kind === 'boss'
                ? 0xff486a
                : ch.kind === 'slime'
                  ? 0x66f06e
                  : ch.kind === 'onsen' || ch.kind === 'crystal'
                    ? 0x62f0e8
                    : ch.kind === 'mushroom'
                      ? 0x72f0b8
                      : 0xffb24c,
        intensity: ch.kind === 'core' ? 3.4 : ch.kind === 'lava' || ch.kind === 'boss' ? 2.6 : 2.1,
        layer: ch.layer,
      })
    }

    target.add(g)
  }

  private addChamberProps(g: THREE.Group, kind: ChamberKind, ch: Chamber, backZ: number) {
    switch (kind) {
      case 'entrance': {
        // 木の支え梁＋赤い敷物＋タル＋吊りランタン
        for (const sx of [-0.62, 0.62]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.82, 0.1), this.darkWoodMat)
          post.position.set(sx, 0.41, backZ - 0.1)
          g.add(post)
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.1, 0.12), this.darkWoodMat)
        beam.position.set(0, 0.82, backZ - 0.1)
        g.add(beam)
        const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.14), this.flameMat)
        lantern.position.set(0, 0.68, backZ - 0.04)
        lantern.userData.noShadow = true
        g.add(lantern)
        const rug = new THREE.Mesh(new THREE.BoxGeometry(ch.rx * 0.95, 0.05, 0.62), this.redClothMat)
        rug.position.set(0, 0.05, 0.06)
        g.add(rug)
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.3, 7), this.woodMat)
        barrel.position.set(-ch.rx * 0.42, 0.16, backZ + 0.08)
        g.add(barrel)
        break
      }
      case 'inn': {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.22, 0.58), this.darkWoodMat)
        frame.position.set(-0.12, 0.12, backZ)
        g.add(frame)
        const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.14, 0.52), this.redClothMat)
        blanket.position.set(0.0, 0.27, backZ)
        g.add(blanket)
        const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.42), this.creamMat)
        pillow.position.set(-0.42, 0.27, backZ)
        g.add(pillow)
        const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.26, 6), this.woodMat)
        tbl.position.set(0.56, 0.14, backZ + 0.12)
        g.add(tbl)
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.12), this.flameMat)
        lamp.position.set(0.56, 0.34, backZ + 0.12)
        lamp.userData.noShadow = true
        g.add(lamp)
        break
      }
      case 'shop': {
        const counter = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.38, 0.4), this.woodMat)
        counter.position.set(-0.1, 0.2, backZ)
        g.add(counter)
        const awning = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.12, 0.52), this.redClothMat)
        awning.position.set(-0.1, 0.92, backZ + 0.04)
        g.add(awning)
        const cols = ['#ff5e6c', '#54c8ff', '#7ce86a', '#ffd24c']
        cols.forEach((col, i) => {
          const b = new THREE.Mesh(
            new THREE.CylinderGeometry(0.055, 0.075, 0.2, 6),
            psx(new THREE.MeshBasicMaterial({ color: col })),
          )
          b.position.set(-0.46 + i * 0.24, 0.48, backZ)
          b.userData.noShadow = true
          g.add(b)
        })
        break
      }
      case 'onsen': {
        const w = Math.min(1.75, ch.rx * 1.18)
        const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.28, 0.92), this.stoneMat)
        rim.position.set(-0.08, 0.14, -0.05)
        g.add(rim)
        const water = new THREE.Mesh(new THREE.BoxGeometry(w - 0.22, 0.1, 0.72), this.waterMat)
        water.position.set(-0.08, 0.25, -0.05)
        water.userData.noShadow = true
        g.add(water)
        // 岩灯籠
        const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.34, 6), this.stoneMat)
        lanternBase.position.set(-w * 0.54, 0.17, backZ)
        g.add(lanternBase)
        const lanternTop = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), this.flameMat)
        lanternTop.position.set(-w * 0.54, 0.38, backZ)
        lanternTop.userData.noShadow = true
        g.add(lanternTop)
        for (let i = 0; i < 4; i++) {
          const st = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1 + (i % 2) * 0.025, 0), this.steamMat)
          st.position.set(-0.45 + i * 0.28, 0.46 + (i % 3) * 0.14, -0.04)
          st.userData.phase = i * 1.7 + ch.seed * 0.001
          st.userData.baseY = 0.4
          st.userData.noShadow = true
          g.add(st)
          this.steams.push(st)
        }
        break
      }
      case 'mushroom': {
        // 大小 5 本の発光キノコ＋ふわふわ舞い上がる毒胞子
        const spots: [number, number, number, boolean][] = [
          [-ch.rx * 0.45, -0.1, 0.34, true],
          [-ch.rx * 0.18, -0.32, 0.52, false],
          [0.1, -0.14, 0.42, true],
          [ch.rx * 0.36, -0.26, 0.46, false],
          [ch.rx * 0.5, 0.06, 0.26, true],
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
        for (let i = 0; i < 4; i++) {
          const sp = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), this.sporeMat)
          sp.position.set(-0.45 + i * 0.3, 0.55 + (i % 2) * 0.2, 0.05)
          sp.userData.phase = i * 1.9 + ch.seed * 0.01
          sp.userData.baseY = 0.42
          sp.userData.noShadow = true
          g.add(sp)
          this.spores.push(sp)
        }
        break
      }
      case 'treasury': {
        // ミミック風トラップ宝箱（パカッと開閉アニメ）＋山盛りの金貨
        const chest = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.36, 0.44), this.darkWoodMat)
        chest.position.set(-0.12, 0.2, backZ)
        g.add(chest)
        const lidPivot = new THREE.Group()
        lidPivot.position.set(-0.12, 0.38, backZ - 0.22)
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.13, 0.48), this.goldMat)
        lid.position.set(0, 0.06, 0.22)
        lidPivot.add(lid)
        lidPivot.userData.phase = ch.seed * 0.01
        g.add(lidPivot)
        this.chestLids.push(lidPivot)
        for (const [gx, gz, s] of [
          [-0.6, 0.08, 0.26],
          [0.36, 0.06, 0.28],
          [-0.2, 0.18, 0.18],
        ]) {
          const pile = new THREE.Mesh(new THREE.ConeGeometry(s, s * 0.85, 6), this.goldMat)
          pile.position.set(gx, s * 0.42, gz)
          g.add(pile)
        }
        break
      }
      case 'trap': {
        // 床のトゲプレート＋天井から左右に揺れる巨大振り子ブレード！
        const plate = new THREE.Mesh(new THREE.BoxGeometry(Math.min(1.4, ch.rx * 1.08), 0.07, 0.82), this.ironMat)
        plate.position.set(-0.06, 0.05, -0.05)
        g.add(plate)
        for (const sx of [-0.42, -0.14, 0.14, 0.42]) {
          for (const sz of [-0.22, 0.14]) {
            const sp = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.36, 4), this.bladeMat)
            sp.position.set(sx, 0.23, sz)
            g.add(sp)
          }
        }
        const pend = new THREE.Group()
        pend.position.set(-0.06, ch.ry * 0.88, -0.04)
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.62, 5), this.ironMat)
        rod.position.set(0, -0.31, 0)
        pend.add(rod)
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.06), this.bladeMat)
        blade.position.set(0, -0.64, 0)
        pend.add(blade)
        pend.userData.phase = ch.seed * 0.01
        g.add(pend)
        this.pendulums.push(pend)
        break
      }
      case 'lava': {
        // 灼熱の溶岩だまり：玄武岩の縁＋赤熱マグマ池＋ぽこぽこ弾ける泡＆上昇火の粉
        const w = Math.min(1.8, ch.rx * 1.2)
        const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, 0.94), this.basaltMat)
        rim.position.set(-0.04, 0.12, -0.04)
        g.add(rim)
        const pool = new THREE.Mesh(new THREE.BoxGeometry(w - 0.22, 0.1, 0.74), this.lavaMat)
        pool.position.set(-0.04, 0.22, -0.04)
        pool.userData.noShadow = true
        g.add(pool)
        for (let i = 0; i < 4; i++) {
          const bub = new THREE.Mesh(
            new THREE.IcosahedronGeometry(0.085 + (i % 2) * 0.03, 0),
            i % 2 === 0 ? this.emberMat : this.lavaMat,
          )
          bub.position.set(-0.46 + i * 0.3, 0.3, -0.06 + (i % 2) * 0.14)
          bub.userData.phase = i * 1.6 + ch.seed * 0.01
          bub.userData.baseY = 0.26
          bub.userData.noShadow = true
          g.add(bub)
          this.lavaBubbles.push(bub)
        }
        break
      }
      case 'slime': {
        // スライム沼：石縁の粘液だまり＋ぷるぷる脈打つ黄緑スライム泡
        const w = Math.min(1.75, ch.rx * 1.18)
        const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, 0.9), this.stoneMat)
        rim.position.set(-0.06, 0.11, -0.04)
        g.add(rim)
        const pool = new THREE.Mesh(new THREE.BoxGeometry(w - 0.2, 0.1, 0.72), this.slimeMat)
        pool.position.set(-0.06, 0.2, -0.04)
        pool.userData.noShadow = true
        g.add(pool)
        for (let i = 0; i < 5; i++) {
          const b = new THREE.Mesh(
            new THREE.IcosahedronGeometry(0.095 + (i % 2) * 0.035, 0),
            i % 2 === 0 ? this.slimeGlowMat : this.slimeMat,
          )
          b.position.set(-0.5 + i * 0.24, 0.28, -0.08 + (i % 3) * 0.1)
          b.userData.phase = i * 1.3 + ch.seed * 0.01
          b.userData.baseY = 0.25
          b.userData.noShadow = true
          g.add(b)
          this.slimeBubbles.push(b)
        }
        break
      }
      case 'crystal': {
        // 床＋天井から伸びる共鳴クリスタル群＋浮遊する水色魔力粒子
        for (const [cx, h, tilt, mat] of [
          [-0.48, 0.65, 0.24, this.crystalMat],
          [-0.08, 0.88, -0.06, this.crystalCoreMat],
          [0.34, 0.56, -0.26, this.crystalMat],
          [0.58, 0.38, -0.35, this.crystalCoreMat],
        ] as [number, number, number, THREE.Material][]) {
          const cr = new THREE.Mesh(new THREE.ConeGeometry(0.14, h, 5), mat)
          cr.position.set(cx, h * 0.46, backZ + 0.06)
          cr.rotation.z = tilt
          cr.userData.noShadow = true
          g.add(cr)
        }
        for (let i = 0; i < 3; i++) {
          const mote = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), this.crystalMat)
          mote.position.set(-0.35 + i * 0.35, 0.55, 0.06)
          mote.userData.phase = i * 2.1 + ch.seed * 0.01
          mote.userData.baseY = 0.48
          mote.userData.noShadow = true
          g.add(mote)
          this.spores.push(mote)
        }
        break
      }
      case 'altar': {
        // 召喚の魔方陣：床の光るリング＋浮かんで回転する紫ルーン石
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.56, 8), this.runeGlowMat)
        ring.rotation.x = -Math.PI / 2
        ring.position.set(-0.06, 0.07, -0.04)
        ring.userData.noShadow = true
        g.add(ring)
        const inner = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.24, 6), this.crystalMat)
        inner.rotation.x = -Math.PI / 2
        inner.position.set(-0.06, 0.08, -0.04)
        inner.userData.noShadow = true
        g.add(inner)
        const rune = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), this.runeGlowMat)
        rune.position.set(-0.06, 0.62, -0.04)
        rune.scale.set(0.85, 1.3, 0.85)
        rune.userData.phase = ch.seed * 0.01
        rune.userData.noShadow = true
        g.add(rune)
        this.runes.push(rune)
        break
      }
      case 'boss': {
        // 守護者の間：黒曜石の台座＋対の石柱＋深紅に光る浮遊守護大剣（ゆっくり威圧振動）
        const dais = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.18, 0.72), this.obsidianMat)
        dais.position.set(-0.04, 0.09, -0.06)
        g.add(dais)
        for (const px of [-0.56, 0.48]) {
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.92, 0.18), this.obsidianMat)
          pillar.position.set(px, 0.46, backZ)
          g.add(pillar)
          const eye = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), this.crimsonGlowMat)
          eye.position.set(px, 0.86, backZ + 0.08)
          eye.userData.noShadow = true
          g.add(eye)
        }
        const sword = new THREE.Group()
        sword.position.set(-0.04, 0.76, -0.04)
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.06), this.bladeMat)
        blade.position.set(0, 0.08, 0)
        sword.add(blade)
        const guard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.1), this.obsidianMat)
        guard.position.set(0, -0.24, 0)
        sword.add(guard)
        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), this.crimsonGlowMat)
        gem.position.set(0, -0.24, 0.06)
        gem.userData.noShadow = true
        sword.add(gem)
        sword.userData.phase = ch.seed * 0.01
        g.add(sword)
        this.bossBlades.push(sword)
        break
      }
      case 'core': {
        // 最深部の巨大なダンジョンコア広間＋魔法陣リング＋衛星結晶
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.96, 12), this.runeGlowMat)
        ring.rotation.x = -Math.PI / 2
        ring.position.set(0, 0.06, -0.08)
        ring.userData.noShadow = true
        g.add(ring)
        this.coreRing = ring
        const altar = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.84, 0.34, 8), this.stoneMat)
        altar.position.set(0, 0.17, -0.08)
        g.add(altar)
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.54, 0), this.crystalCoreMat)
        core.position.set(0, 1.08, -0.08)
        core.scale.set(0.84, 1.38, 0.84)
        core.userData.noShadow = true
        g.add(core)
        this.coreMesh = core
        this.crystals.push(core)
        for (let i = 0; i < 4; i++) {
          const sat = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), this.crystalMat)
          const a = (i / 4) * Math.PI * 2
          sat.position.set(Math.cos(a) * 0.78, 1.08, -0.08 + Math.sin(a) * 0.32)
          sat.userData.orbit = a
          sat.userData.noShadow = true
          g.add(sat)
          this.crystals.push(sat)
        }
        break
      }
    }

    // 部屋に棲む極小の番人キャラ（主役のジオラマを邪魔しない小さめシルエット）
    if (kind === 'slime' || kind === 'altar' || kind === 'boss' || kind === 'shop' || kind === 'inn') {
      const rKind =
        kind === 'slime'
          ? 'slime'
          : kind === 'altar'
            ? 'wisp'
            : kind === 'boss'
              ? 'sentry'
              : 'keeper'
      const res = buildTinyResident(rKind)
      const rx = kind === 'boss' ? -0.44 : kind === 'shop' ? 0.42 : kind === 'slime' ? 0.34 : 0.46
      const ry = kind === 'slime' ? 0.22 : 0.04
      res.position.set(rx, ry, backZ + 0.22)
      res.userData.baseY = ry
      res.userData.phase = ch.seed * 0.017
      res.userData.rKind = rKind
      g.add(res)
      this.residents.push(res)
    }
  }

  update(t: number, dt = 0.016) {
    if (this.corePulse > 0) {
      this.corePulse = Math.max(0, this.corePulse - dt * 2.4)
    }
    const pulse = this.corePulse
    if (this.coreMesh) {
      const s = 1 + pulse * 0.24
      this.coreMesh.scale.set(0.84 * s, 1.38 * s, 0.84 * s)
    }
    if (this.coreRing) {
      const rs = 1 + pulse * 0.2
      this.coreRing.scale.set(rs, rs, 1)
      this.coreRing.rotation.z = t * 0.65
    }

    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i]
      f.scale.set(1, 0.85 + 0.24 * Math.sin(t * 11 + i * 2.3), 1)
    }
    for (let i = 0; i < this.crystals.length; i++) {
      const c = this.crystals[i]
      if (c.userData.orbit !== undefined) {
        const a = c.userData.orbit + t * (1.4 + pulse * 1.2)
        c.position.set(Math.cos(a) * 0.78, 1.08 + Math.sin(t * 2.5 + i) * 0.08, -0.08 + Math.sin(a) * 0.32)
        c.rotation.y = -a
      } else {
        c.rotation.y = t * (1.1 + pulse * 1.4)
        c.position.y = 1.08 + Math.sin(t * 2.2) * 0.08
      }
    }
    for (const s of this.steams) {
      const ph = (t * 0.45 + s.userData.phase) % 1
      s.position.y = s.userData.baseY + ph * 0.65
      s.scale.setScalar(Math.max(0.01, Math.sin(ph * Math.PI) * 1.05))
    }
    for (const p of this.pendulums) {
      p.rotation.z = Math.sin(t * 2.8 + p.userData.phase) * 0.58
    }
    for (const sp of this.spores) {
      const ph = (t * 0.5 + sp.userData.phase) % 1
      sp.position.y = sp.userData.baseY + ph * 0.52
      sp.rotation.y = t * 2.4
      sp.scale.setScalar(Math.max(0.01, Math.sin(ph * Math.PI)))
    }
    for (const r of this.runes) {
      r.rotation.y = t * 1.8 + r.userData.phase
      r.position.y = 0.62 + Math.sin(t * 2.6 + r.userData.phase) * 0.08
    }
    for (const lid of this.chestLids) {
      const w = Math.sin(t * 1.9 + lid.userData.phase)
      lid.rotation.x = w > 0.65 ? -(w - 0.65) * 1.6 : 0
    }
    for (const lb of this.lavaBubbles) {
      const ph = (t * 0.75 + lb.userData.phase) % 1
      lb.position.y = lb.userData.baseY + ph * 0.58
      lb.scale.setScalar(Math.max(0.01, Math.sin(ph * Math.PI) * 1.15))
    }
    for (const sb of this.slimeBubbles) {
      const w = Math.sin(t * 3.1 + sb.userData.phase)
      sb.position.y = sb.userData.baseY + Math.max(0, w) * 0.18
      sb.scale.set(1 + w * 0.22, 1 - w * 0.16, 1 + w * 0.22)
    }
    for (const bw of this.bossBlades) {
      bw.position.y = 0.76 + Math.sin(t * 2.4 + bw.userData.phase) * 0.09
      bw.rotation.z = Math.sin(t * 1.6 + bw.userData.phase) * 0.18
    }
    for (const res of this.residents) {
      const ph = res.userData.phase as number
      const by = res.userData.baseY as number
      if (res.userData.rKind === 'slime') {
        const w = Math.abs(Math.sin(t * 3.8 + ph))
        res.position.y = by + w * 0.12
        res.scale.set(1 + (1 - w) * 0.16, 0.85 + w * 0.24, 1)
      } else if (res.userData.rKind === 'wisp') {
        res.position.y = by + 0.12 + Math.sin(t * 2.8 + ph) * 0.09
        res.rotation.y = Math.sin(t * 1.5 + ph) * 0.4
      } else {
        res.position.y = by + Math.abs(Math.sin(t * 2.4 + ph)) * 0.04
      }
    }
    for (const grp of [this.rankFrontGroup, this.rankBackGroup]) {
      for (let i = 0; i < grp.children.length; i++) {
        grp.children[i].rotation.y = t * 2.2 + i
      }
    }
  }

  dispose() {
    this.clearGroup(this.frontGroup)
    this.clearGroup(this.backGroup)
    this.clearGroup(this.shellGroup)
    this.rankFrontGroup.clear()
    this.rankBackGroup.clear()
    this.rankStarGeo.dispose()
  }
}
