import * as THREE from 'three'
import { psx } from './psx'
import {
  BLOCK_W,
  CELL_W,
  FLOOR_H,
  GRID_FLOORS,
  NEST_DEPTH,
  cellToWorld,
  type CellKind,
  type DungeonCell,
  type DungeonGrid,
} from './dungeonGrid'

/**
 * 本物の「アリの巣観察ケース」風の 3D ドット絵地下断面メッシュ。
 *
 * - ビルの柱は置かず、ぎっしり詰まった 5 層の土壁に
 *   「細い横穴トンネル」「狭い縦トンネル」「丸いアーチ天井の小部屋（チェンバー）」
 *   が有機的にくり抜かれた見た目を作る。
 * - くり抜かれた穴の奥（z = -NEST_DEPTH/2）に一段濃い奥壁を張ることで、
 *   手前の土断面と穴の奥行きが一目でクッキリ分かる。
 * - 表層の土には木の根っこ、中層には小石、深層には光る鉱石を埋め込む。
 */

export interface TorchSpot {
  x: number
  y: number
  z: number
  color: number
  intensity: number
}

/** 5 地層の土・岩の色（表土 → 赤土 → 粘土岩 → 青灰岩盤 → 深層玄武岩） */
const LAYER_SOIL = ['#9e6f49', '#875b3e', '#6f5242', '#525a6e', '#3d3a50']
/** くり抜いた巣穴の奥壁（周囲の土より一段暗い土・岩の色） */
const LAYER_BACK = ['#563b28', '#483022', '#3a2b24', '#2c313f', '#221f2e']
/** 巣穴の床の色（土・踏み固め石） */
const LAYER_FLOOR = ['#b58f67', '#9c7c5c', '#857468', '#6d7588', '#56526a']

export class DungeonMesh {
  readonly group = new THREE.Group()
  private readonly soilGroup = new THREE.Group()
  private readonly roomGroup = new THREE.Group()
  private readonly frameGroup = new THREE.Group()

  private lastVersion = -1

  torchSpots: TorchSpot[] = []
  private flames: THREE.Object3D[] = []
  private crystals: THREE.Object3D[] = []
  private steams: THREE.Object3D[] = []

  // 地層マテリアル
  private readonly soilMats = LAYER_SOIL.map((c) =>
    psx(new THREE.MeshLambertMaterial({ color: c, flatShading: true }), { build: true }),
  )
  private readonly backMats = LAYER_BACK.map((c) =>
    psx(new THREE.MeshLambertMaterial({ color: c, flatShading: true }), { build: true }),
  )
  private readonly floorMats = LAYER_FLOOR.map((c) =>
    psx(new THREE.MeshLambertMaterial({ color: c, flatShading: true })),
  )
  private readonly rootMat = psx(new THREE.MeshLambertMaterial({ color: '#5c3c24', flatShading: true }))
  private readonly pebbleMat = psx(new THREE.MeshLambertMaterial({ color: '#8f887d', flatShading: true }))
  private readonly oreCyanMat = psx(new THREE.MeshBasicMaterial({ color: '#78e8ff' }))
  private readonly oreGoldMat = psx(new THREE.MeshBasicMaterial({ color: '#ffd562' }))

  // 家具マテリアル
  private readonly stoneMat = psx(new THREE.MeshLambertMaterial({ color: '#948b80', flatShading: true }), {
    build: true,
  })
  private readonly woodMat = psx(new THREE.MeshLambertMaterial({ color: '#9c6c42', flatShading: true }))
  private readonly darkWoodMat = psx(new THREE.MeshLambertMaterial({ color: '#5c3d26', flatShading: true }))
  private readonly goldMat = psx(new THREE.MeshLambertMaterial({ color: '#ffd24c', flatShading: true }))
  private readonly redClothMat = psx(new THREE.MeshLambertMaterial({ color: '#d05448', flatShading: true }))
  private readonly creamMat = psx(new THREE.MeshLambertMaterial({ color: '#f4ead2', flatShading: true }))
  private readonly waterMat = psx(new THREE.MeshBasicMaterial({ color: '#5be4dc' }))
  private readonly steamMat = psx(new THREE.MeshBasicMaterial({ color: '#f4fcff' }))
  private readonly flameMat = psx(new THREE.MeshBasicMaterial({ color: '#ffc458' }))
  private readonly crystalMat = psx(new THREE.MeshBasicMaterial({ color: '#86f0ff' }))
  private readonly crystalCoreMat = psx(new THREE.MeshBasicMaterial({ color: '#d6a4ff' }))
  private readonly ironMat = psx(new THREE.MeshLambertMaterial({ color: '#758090', flatShading: true }))
  private readonly mushCapA = psx(new THREE.MeshLambertMaterial({ color: '#68f0dc', flatShading: true }))
  private readonly mushCapB = psx(new THREE.MeshLambertMaterial({ color: '#d892ff', flatShading: true }))
  private readonly mushStem = psx(new THREE.MeshLambertMaterial({ color: '#eee5d0', flatShading: true }))

  private readonly solidGeo = new THREE.BoxGeometry(CELL_W + 0.02, FLOOR_H + 0.02, NEST_DEPTH)

  constructor() {
    this.group.add(this.frameGroup)
    this.group.add(this.soilGroup)
    this.group.add(this.roomGroup)
    this.buildFrame()
  }

  /** アリの巣テラリウムの外枠（左右の濃い土ふち・底の岩盤・背面の遮蔽板） */
  private buildFrame() {
    const totalH = GRID_FLOORS * FLOOR_H
    const wallMat = psx(new THREE.MeshLambertMaterial({ color: '#3b3338', flatShading: true }), { build: true })
    const bedMat = psx(new THREE.MeshLambertMaterial({ color: '#2b2836', flatShading: true }), { build: true })

    // 底の岩盤台座
    const bottom = new THREE.Mesh(new THREE.BoxGeometry(BLOCK_W + 0.56, 0.65, NEST_DEPTH + 0.25), bedMat)
    bottom.position.set(0, -totalH - 0.3, 0)
    bottom.userData.noShadow = true
    this.frameGroup.add(bottom)

    // 左右の外枠の土壁
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.28, totalH + 0.2, NEST_DEPTH + 0.08), wallMat)
      side.position.set(sx * (BLOCK_W / 2 + 0.14), -totalH / 2, 0)
      side.userData.noShadow = true
      this.frameGroup.add(side)
    }

    // 背面全体をしっかり塞ぐ土ブロック（裏から見ても穴が透けない）
    const backSeal = new THREE.Mesh(new THREE.BoxGeometry(BLOCK_W + 0.1, totalH + 0.1, 0.25), bedMat)
    backSeal.position.set(0, -totalH / 2, -NEST_DEPTH / 2 - 0.12)
    backSeal.userData.noShadow = true
    this.frameGroup.add(backSeal)
  }

  sync(grid: DungeonGrid) {
    if (grid.version === this.lastVersion) return
    this.rebuild(grid)
    this.lastVersion = grid.version
  }

  private clearGroup(g: THREE.Group, keepSolidGeo = false) {
    while (g.children.length) {
      const ch = g.children[0]
      g.remove(ch)
      ch.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.geometry && !(keepSolidGeo && m.geometry === this.solidGeo)) m.geometry.dispose()
      })
    }
  }

  private rebuild(grid: DungeonGrid) {
    this.clearGroup(this.soilGroup, true)
    this.clearGroup(this.roomGroup, false)
    this.torchSpots = []
    this.flames = []
    this.crystals = []
    this.steams = []

    for (const c of grid.cells) {
      const p = cellToWorld(c.gx, c.gy)
      if (c.kind === 'solid') {
        const soil = this.buildSoilBlock(c)
        soil.position.set(p.x, p.y - 0.24 + FLOOR_H / 2, 0)
        this.soilGroup.add(soil)
      } else {
        const chamber = this.buildChamber(c, grid)
        chamber.position.set(p.x, p.y, 0)
        this.roomGroup.add(chamber)
      }
    }
  }

  /** 未掘削の土ブロック＋前面の小さな自然飾り（根っこ・小石・鉱石） */
  private buildSoilBlock(c: DungeonCell): THREE.Group {
    const g = new THREE.Group()
    const mat = this.soilMats[c.gy] ?? this.soilMats[4]
    const box = new THREE.Mesh(this.solidGeo, mat)
    box.userData.noShadow = true
    g.add(box)

    const h = (c.seed % 100) / 100
    const fz = NEST_DEPTH / 2 + 0.03

    // B1F：表層に木の根っこ
    if (c.gy === 0 && h < 0.7) {
      const root = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.08), this.rootMat)
      root.position.set((h - 0.35) * 0.9, 0.56, fz)
      root.rotation.z = (h - 0.35) * 0.65
      root.userData.noShadow = true
      g.add(root)
    }
    // B2F〜B3F：土に埋まった小石
    if ((c.gy === 1 || c.gy === 2) && h < 0.55) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16 + (h % 0.1), 0), this.pebbleMat)
      rock.position.set((h - 0.28) * 1.1, ((c.seed % 17) / 17 - 0.5) * 0.9, fz)
      rock.scale.set(1.2, 0.75, 0.5)
      rock.userData.noShadow = true
      g.add(rock)
    }
    // B4F〜B5F：深層にきらめく鉱石・魔石
    if (c.gy >= 3 && h < 0.6) {
      const ore = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.13, 0),
        c.seed % 2 === 0 ? this.oreCyanMat : this.oreGoldMat,
      )
      ore.position.set((h - 0.3) * 1.0, ((c.seed % 19) / 19 - 0.5) * 0.8, fz)
      ore.rotation.set(0.4, 0.6, 0.3)
      ore.userData.noShadow = true
      g.add(ore)
    }
    return g
  }

  /**
   * 掘られた 1 マス（丸いアーチ天井の巣穴・細い横穴・狭い縦穴）を作る。
   * ビルの柱は一切置かず、土の塊でアーチとトンネルの丸みを作る！
   */
  private buildChamber(c: DungeonCell, grid: DungeonGrid): THREE.Group {
    const g = new THREE.Group()
    const soilMat = this.soilMats[c.gy] ?? this.soilMats[4]
    const backMat = this.backMats[c.gy] ?? this.backMats[4]
    const floorMat = this.floorMatFor(c)

    const isTunnel = c.kind === 'corridor'
    const isShaft = c.kind === 'shaft'
    const leftOpen = grid.isOpen(c.gx - 1, c.gy)
    const rightOpen = grid.isOpen(c.gx + 1, c.gy)
    const upOpen =
      (c.kind === 'entrance' && c.gy === 0) ||
      (c.gy > 0 && (isShaft || grid.at(c.gx, c.gy - 1)?.kind === 'shaft') && grid.isOpen(c.gx, c.gy - 1))
    const downOpen =
      c.gy < GRID_FLOORS - 1 && (isShaft || grid.at(c.gx, c.gy + 1)?.kind === 'shaft') && grid.isOpen(c.gx, c.gy + 1)

    const cellBottom = -0.24
    const cellTop = FLOOR_H - 0.24

    // 1. 濃い奥壁（穴の立体感とコントラストの要！）
    const back = new THREE.Mesh(new THREE.BoxGeometry(CELL_W + 0.04, FLOOR_H + 0.04, 0.2), backMat)
    back.position.set(0, cellBottom + FLOOR_H / 2, -NEST_DEPTH / 2 + 0.1)
    back.userData.noShadow = true
    g.add(back)

    // 2. 床の土（下が縦穴のときは中央を開けて両端だけ土を残す）
    if (downOpen) {
      for (const sx of [-1, 1]) {
        const ledge = new THREE.Mesh(new THREE.BoxGeometry(CELL_W * 0.28, 0.26, NEST_DEPTH), soilMat)
        ledge.position.set(sx * (CELL_W * 0.36), -0.11, 0)
        ledge.userData.noShadow = true
        g.add(ledge)
      }
    } else {
      const floor = new THREE.Mesh(new THREE.BoxGeometry(CELL_W + 0.02, 0.26, NEST_DEPTH), floorMat)
      floor.position.set(0, -0.11, 0)
      floor.userData.noShadow = true
      g.add(floor)
    }

    // 3. 天井の土（細い横穴は天井を厚く下げて「細いトンネル感」を出す！）
    if (!upOpen) {
      const ceilH = isTunnel ? 0.62 : 0.28
      const ceil = new THREE.Mesh(new THREE.BoxGeometry(CELL_W + 0.02, ceilH, NEST_DEPTH), soilMat)
      ceil.position.set(0, cellTop - ceilH / 2, 0)
      ceil.userData.noShadow = true
      g.add(ceil)
    } else {
      // 縦穴が上に抜けるときは左右の天井に土の縁を残す
      for (const sx of [-1, 1]) {
        const lip = new THREE.Mesh(new THREE.BoxGeometry(CELL_W * 0.28, 0.32, NEST_DEPTH), soilMat)
        lip.position.set(sx * (CELL_W * 0.36), cellTop - 0.16, 0)
        lip.userData.noShadow = true
        g.add(lip)
      }
    }

    // 4. アリの巣の丸み（アーチ角の土の塊）
    //    横穴や部屋の天井角・未掘削側に接する角に土の丸みを置いて、四角いビル感を完全に消す！
    const archY = isTunnel ? cellTop - 0.68 : cellTop - 0.36
    const archW = isTunnel ? 0.32 : 0.36
    const archH = isTunnel ? 0.32 : 0.36
    if (!upOpen) {
      for (const sx of [-1, 1]) {
        const openSide = sx < 0 ? leftOpen : rightOpen
        const w = openSide ? archW * 0.72 : archW * 1.15
        const corner = new THREE.Mesh(new THREE.BoxGeometry(w, archH, NEST_DEPTH), soilMat)
        corner.position.set(sx * (CELL_W / 2 - w / 2 + 0.02), archY, 0)
        corner.rotation.z = sx * 0.38
        corner.userData.noShadow = true
        g.add(corner)
      }
    }

    // 縦穴（左右が開いていない側）は土壁を厚めに寄せて「狭い縦トンネル」に見せる
    if (isShaft) {
      if (!leftOpen) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.36, FLOOR_H, NEST_DEPTH), soilMat)
        w.position.set(-CELL_W / 2 + 0.18, cellBottom + FLOOR_H / 2, 0)
        w.userData.noShadow = true
        g.add(w)
      }
      if (!rightOpen) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.36, FLOOR_H, NEST_DEPTH), soilMat)
        w.position.set(CELL_W / 2 - 0.18, cellBottom + FLOOR_H / 2, 0)
        w.userData.noShadow = true
        g.add(w)
      }
    } else {
      // 行き止まりの部屋：奥まった丸い壁を左右端に少し厚く張る
      if (!leftOpen) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.18, FLOOR_H * 0.75, NEST_DEPTH), soilMat)
        w.position.set(-CELL_W / 2 + 0.09, cellBottom + FLOOR_H * 0.5, 0)
        w.userData.noShadow = true
        g.add(w)
      }
      if (!rightOpen) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.18, FLOOR_H * 0.75, NEST_DEPTH), soilMat)
        w.position.set(CELL_W / 2 - 0.09, cellBottom + FLOOR_H * 0.5, 0)
        w.userData.noShadow = true
        g.add(w)
      }
    }

    // 5. 部屋の中身（スマホでも一目で分かる可愛い 3D ドット絵家具）
    this.populateFurniture(g, c.kind, c)

    // 6. 奥壁に掛けた松明（揺らめく炎＋動的ライト候補）
    if (c.torch) {
      const w = cellToWorld(c.gx, c.gy)
      const tx = c.kind === 'core' ? 0 : -0.46
      const tz = -NEST_DEPTH / 2 + 0.34
      if (c.kind !== 'core') {
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.36, 5), this.darkWoodMat)
        stick.position.set(tx, 0.88, tz)
        stick.rotation.x = 0.25
        g.add(stick)
        const fl = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.25, 5), this.flameMat)
        fl.position.set(tx, 1.14, tz + 0.04)
        fl.userData.noShadow = true
        g.add(fl)
        this.flames.push(fl)
      }
      this.torchSpots.push({
        x: w.x + tx,
        y: w.y + 1.1,
        z: 0.35,
        color: c.kind === 'core' ? 0xc088ff : c.kind === 'onsen' ? 0x66f0e4 : 0xffb452,
        intensity: c.kind === 'core' ? 2.8 : 2.0,
      })
    }

    return g
  }

  private floorMatFor(c: DungeonCell): THREE.Material {
    if (c.kind === 'inn' || c.kind === 'shop') return this.woodMat
    if (c.kind === 'treasury') return this.redClothMat
    return this.floorMats[c.gy] ?? this.floorMats[4]
  }

  private populateFurniture(g: THREE.Group, kind: CellKind, c: DungeonCell) {
    const backZ = -0.32
    switch (kind) {
      case 'entrance': {
        this.addLadder(g, 0, -0.58, FLOOR_H + 0.25)
        const rug = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.05, 0.8), this.redClothMat)
        rug.position.set(0, 0.03, 0.1)
        g.add(rug)
        const desk = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.42, 0.34), this.woodMat)
        desk.position.set(0.32, 0.21, -0.25)
        g.add(desk)
        break
      }
      case 'shaft': {
        this.addLadder(g, 0, -0.54, FLOOR_H + 0.05)
        break
      }
      case 'inn': {
        // 地下宿：赤い布団の可愛いベッド＋サイドテーブル
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.22, 0.62), this.darkWoodMat)
        frame.position.set(0.08, 0.11, backZ)
        g.add(frame)
        const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.14, 0.56), this.redClothMat)
        blanket.position.set(0.2, 0.26, backZ)
        g.add(blanket)
        const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.44), this.creamMat)
        pillow.position.set(-0.24, 0.26, backZ)
        g.add(pillow)
        const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.18), this.flameMat)
        lantern.position.set(-0.48, 0.45, backZ)
        lantern.userData.noShadow = true
        g.add(lantern)
        break
      }
      case 'shop': {
        // 売店：カウンター + しましまひさし + ポーション瓶
        const counter = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.42, 0.42), this.woodMat)
        counter.position.set(0, 0.21, backZ)
        g.add(counter)
        const awning = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.16, 0.58), this.redClothMat)
        awning.position.set(0, 1.18, backZ + 0.05)
        g.add(awning)
        const bottleCols = ['#ff5e6c', '#54c8ff', '#7ce86a']
        bottleCols.forEach((col, i) => {
          const b = new THREE.Mesh(
            new THREE.CylinderGeometry(0.065, 0.085, 0.2, 6),
            psx(new THREE.MeshBasicMaterial({ color: col })),
          )
          b.position.set(-0.28 + i * 0.28, 0.52, backZ)
          b.userData.noShadow = true
          g.add(b)
        })
        break
      }
      case 'onsen': {
        // 地下温泉：石組みの湯船 + 青緑に光るお湯 + ふわふわ湯気
        const rim = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.34, 1.05), this.stoneMat)
        rim.position.set(0, 0.17, -0.06)
        g.add(rim)
        const water = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.12, 0.82), this.waterMat)
        water.position.set(0, 0.31, -0.06)
        water.userData.noShadow = true
        g.add(water)
        for (let i = 0; i < 3; i++) {
          const st = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12 + i * 0.02, 0), this.steamMat)
          st.position.set(-0.28 + i * 0.28, 0.56 + i * 0.2, -0.05)
          st.userData.phase = i * 2.1 + c.seed * 0.01
          st.userData.baseY = 0.48
          st.userData.noShadow = true
          g.add(st)
          this.steams.push(st)
        }
        break
      }
      case 'mushroom': {
        // 光るキノコ畑
        const spots: [number, number, number, boolean][] = [
          [-0.36, -0.24, 0.42, true],
          [0.08, -0.4, 0.5, false],
          [0.38, -0.18, 0.34, true],
        ]
        for (const [mx, mz, h, cyan] of spots) {
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, h, 6), this.mushStem)
          stem.position.set(mx, h / 2, mz)
          g.add(stem)
          const cap = new THREE.Mesh(
            new THREE.ConeGeometry(h * 0.72, h * 0.52, 7),
            cyan ? this.mushCapA : this.mushCapB,
          )
          cap.position.set(mx, h + h * 0.18, mz)
          g.add(cap)
        }
        break
      }
      case 'treasury': {
        // 宝物庫：宝箱 + 山盛りの金貨
        const chest = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.4, 0.44), this.darkWoodMat)
        chest.position.set(0, 0.2, backZ)
        g.add(chest)
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 0.48), this.goldMat)
        lid.position.set(0, 0.44, backZ)
        g.add(lid)
        for (const [gx, gz, s] of [
          [-0.44, 0.12, 0.24],
          [0.44, 0.1, 0.26],
        ]) {
          const pile = new THREE.Mesh(new THREE.ConeGeometry(s, s * 0.9, 6), this.goldMat)
          pile.position.set(gx, s * 0.44, gz)
          g.add(pile)
        }
        break
      }
      case 'trap': {
        // 罠の巣穴：床のトゲ
        const plate = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.08, 0.92), this.ironMat)
        plate.position.set(0, 0.04, -0.06)
        g.add(plate)
        for (const sx of [-0.34, 0, 0.34]) {
          for (const sz of [-0.26, 0.16]) {
            const sp = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.38, 4), this.ironMat)
            sp.position.set(sx, 0.22, sz)
            g.add(sp)
          }
        }
        break
      }
      case 'core': {
        // ダンジョンコア：祭壇 + 巨大回転クリスタル + 衛星結晶
        const altar = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.6, 0.3, 8), this.stoneMat)
        altar.position.set(0, 0.15, -0.15)
        g.add(altar)
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), this.crystalCoreMat)
        core.position.set(0, 0.92, -0.15)
        core.scale.set(0.86, 1.35, 0.86)
        core.userData.noShadow = true
        g.add(core)
        this.crystals.push(core)
        for (let i = 0; i < 3; i++) {
          const sat = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), this.crystalMat)
          const a = (i / 3) * Math.PI * 2
          sat.position.set(Math.cos(a) * 0.54, 0.92, -0.15 + Math.sin(a) * 0.28)
          sat.userData.orbit = a
          sat.userData.noShadow = true
          g.add(sat)
          this.crystals.push(sat)
        }
        break
      }
      default:
        break
    }
  }

  private addLadder(g: THREE.Group, x: number, z: number, height: number) {
    for (const sx of [-0.24, 0.24]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, height, 0.07), this.darkWoodMat)
      rail.position.set(x + sx, height / 2 - 0.1, z)
      g.add(rail)
    }
    const rungs = Math.max(4, Math.floor(height / 0.34))
    for (let i = 0; i < rungs; i++) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.06), this.woodMat)
      rung.position.set(x, 0.14 + i * 0.34, z)
      g.add(rung)
    }
  }

  update(t: number) {
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i]
      f.scale.set(1, 0.85 + 0.25 * Math.sin(t * 11 + i * 2.3), 1)
    }
    for (let i = 0; i < this.crystals.length; i++) {
      const c = this.crystals[i]
      if (c.userData.orbit !== undefined) {
        const a = c.userData.orbit + t * 1.4
        c.position.set(Math.cos(a) * 0.54, 0.92 + Math.sin(t * 2.5 + i) * 0.08, -0.15 + Math.sin(a) * 0.28)
        c.rotation.y = -a
      } else {
        c.rotation.y = t * 1.1
        c.position.y = 0.92 + Math.sin(t * 2.2) * 0.08
      }
    }
    for (const s of this.steams) {
      const ph = (t * 0.45 + s.userData.phase) % 1
      s.position.y = s.userData.baseY + ph * 0.72
      const sc = Math.sin(ph * Math.PI) * 1.05
      s.scale.setScalar(Math.max(0.01, sc))
    }
  }

  dispose() {
    this.clearGroup(this.soilGroup, true)
    this.clearGroup(this.roomGroup, false)
    this.clearGroup(this.frameGroup, false)
    this.solidGeo.dispose()
  }
}
