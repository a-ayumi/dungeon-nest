import * as THREE from 'three'
import { psx } from './psx'
import {
  BLOCK_SIZE,
  CELL,
  FLOOR_H,
  GRID_D,
  GRID_FLOORS,
  GRID_W,
  cellToWorld,
  type CellKind,
  type DungeonCell,
  type DungeonGrid,
} from './dungeonGrid'

/**
 * 地下アリの巣ダンジョンの 3D メッシュと「360° 回転連動・自動断面カット（Auto-Cutaway）」。
 *
 * - 未掘削の土・岩ブロックをセルごとに管理し、カメラの方位角に応じて
 *   「掘られた部屋・通路を手前から隠してしまう土ブロック」を自動で非表示にする。
 * - どの角度にグルグル回しても、ガラスケースの断面のようにアリの巣とちび魔物たちがクッキリ見える！
 */

export type CutMode = 'auto' | 'open' | 'box'

export interface TorchSpot {
  x: number
  y: number
  z: number
  color: number
  intensity: number
}

interface SoilBlock {
  gx: number
  gy: number
  gz: number
  mesh: THREE.Mesh
}

/** 地層ごとの土・岩の色（浅い赤土 → 粘土岩 → 青灰の深層岩盤） */
const LAYER_SOIL_COLOR = ['#9c6e4b', '#765846', '#565d70']
const LAYER_FLOOR_COLOR = ['#c4b69e', '#a59f96', '#7e869c']

export class DungeonMesh {
  readonly group = new THREE.Group()
  private readonly soilGroup = new THREE.Group()
  private readonly roomGroup = new THREE.Group()
  private readonly baseGroup = new THREE.Group()

  private soilBlocks: SoilBlock[] = []
  private lastVersion = -1
  private lastCutKey = ''
  cutMode: CutMode = 'auto'

  /** 動的ライトを置く候補（松明・コア・温泉） */
  torchSpots: TorchSpot[] = []
  /** アニメーションさせる小物（炎・クリスタル・温泉の湯気） */
  private flames: THREE.Object3D[] = []
  private crystals: THREE.Object3D[] = []
  private steams: THREE.Object3D[] = []

  // 共有マテリアル
  private readonly soilMats = LAYER_SOIL_COLOR.map((c) =>
    psx(new THREE.MeshLambertMaterial({ color: c, flatShading: true }), { build: true }),
  )
  private readonly floorMats = LAYER_FLOOR_COLOR.map((c) =>
    psx(new THREE.MeshLambertMaterial({ color: c, flatShading: true }), { build: true }),
  )
  private readonly stonePillarMat = psx(new THREE.MeshLambertMaterial({ color: '#948b80', flatShading: true }), {
    build: true,
  })
  private readonly woodMat = psx(new THREE.MeshLambertMaterial({ color: '#9c6c42', flatShading: true }))
  private readonly darkWoodMat = psx(new THREE.MeshLambertMaterial({ color: '#5d3e28', flatShading: true }))
  private readonly goldMat = psx(new THREE.MeshLambertMaterial({ color: '#ffd052', flatShading: true }))
  private readonly redClothMat = psx(new THREE.MeshLambertMaterial({ color: '#cc5046', flatShading: true }))
  private readonly creamMat = psx(new THREE.MeshLambertMaterial({ color: '#f4ead2', flatShading: true }))
  private readonly waterMat = psx(new THREE.MeshBasicMaterial({ color: '#58dcd4' }))
  private readonly steamMat = psx(new THREE.MeshBasicMaterial({ color: '#f4fcff' }))
  private readonly flameMat = psx(new THREE.MeshBasicMaterial({ color: '#ffc458' }))
  private readonly crystalMat = psx(new THREE.MeshBasicMaterial({ color: '#86f0ff' }))
  private readonly crystalCoreMat = psx(new THREE.MeshBasicMaterial({ color: '#d09eff' }))
  private readonly ironMat = psx(new THREE.MeshLambertMaterial({ color: '#707a88', flatShading: true }))
  private readonly mushCapA = psx(new THREE.MeshLambertMaterial({ color: '#68e8d6', flatShading: true }))
  private readonly mushCapB = psx(new THREE.MeshLambertMaterial({ color: '#d48cff', flatShading: true }))
  private readonly mushStem = psx(new THREE.MeshLambertMaterial({ color: '#ebe2ce', flatShading: true }))

  private readonly soilGeo = new THREE.BoxGeometry(CELL + 0.02, FLOOR_H + 0.02, CELL + 0.02)

  constructor() {
    this.group.add(this.baseGroup)
    this.group.add(this.soilGroup)
    this.group.add(this.roomGroup)
    this.buildBedrockBase()
  }

  /** 地下ブロックの一番下に敷く濃い岩盤の台座（浮遊テラリウムの底） */
  private buildBedrockBase() {
    const totalDepth = GRID_FLOORS * FLOOR_H
    const mat = psx(new THREE.MeshLambertMaterial({ color: '#393746', flatShading: true }), { build: true })
    const slab = new THREE.Mesh(new THREE.BoxGeometry(BLOCK_SIZE + 0.25, 0.75, BLOCK_SIZE + 0.25), mat)
    slab.position.set(0, -totalDepth - 0.35, 0)
    slab.userData.noShadow = true
    this.baseGroup.add(slab)

    // 底の岩の飾り（少しゴツゴツさせて浮島テラリウム感を出す）
    const rockMat = psx(new THREE.MeshLambertMaterial({ color: '#2b2936', flatShading: true }))
    const lower = new THREE.Mesh(new THREE.BoxGeometry(BLOCK_SIZE * 0.86, 0.45, BLOCK_SIZE * 0.86), rockMat)
    lower.position.set(0, -totalDepth - 0.9, 0)
    lower.userData.noShadow = true
    this.baseGroup.add(lower)
  }

  /** グリッドに変化があれば地下メッシュを再構築 */
  sync(grid: DungeonGrid, camDir: THREE.Vector3) {
    if (grid.version !== this.lastVersion) {
      this.rebuild(grid)
      this.lastVersion = grid.version
      this.lastCutKey = ''
    }
    this.updateCutaway(grid, camDir)
  }

  private clearGroup(g: THREE.Group, keepSoilGeo = false) {
    while (g.children.length) {
      const ch = g.children[0]
      g.remove(ch)
      ch.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.geometry && !(keepSoilGeo && m.geometry === this.soilGeo)) m.geometry.dispose()
      })
    }
  }

  private rebuild(grid: DungeonGrid) {
    this.clearGroup(this.soilGroup, true)
    this.clearGroup(this.roomGroup, false)
    this.soilBlocks = []
    this.torchSpots = []
    this.flames = []
    this.crystals = []
    this.steams = []

    for (const c of grid.cells) {
      const p = cellToWorld(c.gx, c.gy, c.gz)
      if (c.kind === 'solid') {
        const m = new THREE.Mesh(this.soilGeo, this.soilMats[c.gy] ?? this.soilMats[2])
        m.position.set(p.x, p.y + FLOOR_H / 2 - 0.12, p.z)
        m.userData.noShadow = true
        this.soilGroup.add(m)
        this.soilBlocks.push({ gx: c.gx, gy: c.gy, gz: c.gz, mesh: m })
      } else {
        const room = this.buildRoom(c, grid)
        room.position.set(p.x, p.y, p.z)
        this.roomGroup.add(room)
      }
    }
  }

  /** 掘られた 1 セルの床・柱・部屋ごとの家具・松明を作る */
  private buildRoom(c: DungeonCell, grid: DungeonGrid): THREE.Group {
    const g = new THREE.Group()
    const floorY = 0
    const roomH = FLOOR_H - 0.42

    // 床スラブ
    const floorMat = this.floorMatFor(c)
    const floor = new THREE.Mesh(new THREE.BoxGeometry(CELL + 0.02, 0.24, CELL + 0.02), floorMat)
    floor.position.set(0, floorY - 0.12, 0)
    floor.userData.noShadow = true
    g.add(floor)

    // 天井の薄いはり（上が縦穴でないとき）
    const above = grid.at(c.gx, c.gy - 1, c.gz)
    if (!(c.kind === 'shaft' && above && above.kind === 'shaft')) {
      const ceil = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.18, CELL), this.soilMats[c.gy] ?? this.soilMats[2])
      ceil.position.set(0, roomH + 0.2, 0)
      ceil.userData.noShadow = true
      g.add(ceil)
    }

    // 4 隅の石柱（部屋の立体感と地下の支え）
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(0.16, roomH + 0.12, 0.16), this.stonePillarMat)
        pil.position.set(sx * (CELL / 2 - 0.1), roomH / 2, sz * (CELL / 2 - 0.1))
        g.add(pil)
      }
    }

    // 部屋タイプごとの 3D ドット絵家具
    this.populateFurniture(g, c.kind, c, roomH)

    // 松明
    if (c.torch) {
      const w = cellToWorld(c.gx, c.gy, c.gz)
      const tx = -CELL * 0.34
      const tz = -CELL * 0.34
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.42, 5), this.darkWoodMat)
      stick.position.set(tx, 0.92, tz)
      g.add(stick)
      const fl = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 5), this.flameMat)
      fl.position.set(tx, 1.2, tz)
      fl.userData.noShadow = true
      g.add(fl)
      this.flames.push(fl)
      this.torchSpots.push({
        x: w.x + tx,
        y: w.y + 1.25,
        z: w.z + tz,
        color: c.kind === 'core' ? 0xb47cff : c.kind === 'onsen' ? 0x62e8dc : 0xffaa44,
        intensity: c.kind === 'core' ? 2.6 : 1.9,
      })
    }

    return g
  }

  private floorMatFor(c: DungeonCell): THREE.Material {
    if (c.kind === 'inn' || c.kind === 'shop') return this.woodMat
    if (c.kind === 'treasury') return this.redClothMat
    return this.floorMats[c.gy] ?? this.floorMats[2]
  }

  private populateFurniture(g: THREE.Group, kind: CellKind, c: DungeonCell, roomH: number) {
    switch (kind) {
      case 'entrance': {
        // 地上からの降り口はしご + 受付カウンター
        this.addLadder(g, 0, -0.45, roomH + 0.35)
        const desk = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.46, 0.36), this.woodMat)
        desk.position.set(0.15, 0.23, 0.35)
        g.add(desk)
        const rug = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.04, 0.8), this.redClothMat)
        rug.position.set(0, 0.02, 0)
        g.add(rug)
        break
      }
      case 'shaft': {
        // 縦穴のはしごと横木
        this.addLadder(g, 0, -0.48, FLOOR_H)
        break
      }
      case 'inn': {
        // 地下宿：木のベッド2つと丸テーブル
        for (const sx of [-0.42, 0.42]) {
          const frame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.72), this.darkWoodMat)
          frame.position.set(sx, 0.1, -0.18)
          g.add(frame)
          const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.5), this.redClothMat)
          blanket.position.set(sx, 0.24, -0.08)
          g.add(blanket)
          const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.16), this.creamMat)
          pillow.position.set(sx, 0.24, -0.4)
          g.add(pillow)
        }
        const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.28, 6), this.woodMat)
        tbl.position.set(0, 0.14, 0.42)
        g.add(tbl)
        break
      }
      case 'shop': {
        // 売店：カウンター + カラフルなポーション瓶 + 木箱
        const counter = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.44, 0.38), this.woodMat)
        counter.position.set(0, 0.22, -0.15)
        g.add(counter)
        const awning = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.14, 0.56), this.redClothMat)
        awning.position.set(0, 1.15, -0.1)
        g.add(awning)
        const bottleCols = ['#ff5e6c', '#54c8ff', '#7ce86a']
        bottleCols.forEach((col, i) => {
          const b = new THREE.Mesh(
            new THREE.CylinderGeometry(0.06, 0.08, 0.18, 6),
            psx(new THREE.MeshBasicMaterial({ color: col })),
          )
          b.position.set(-0.28 + i * 0.28, 0.53, -0.15)
          g.add(b)
        })
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.32, 0.34), this.darkWoodMat)
        crate.position.set(-0.48, 0.16, 0.42)
        g.add(crate)
        break
      }
      case 'onsen': {
        // 地下温泉：石組みの湯船 + 光る青緑のお湯 + ゆらゆら湯気 + 木の桶
        const rimW = 1.24
        for (const [x, z, w, d] of [
          [0, -rimW / 2, rimW + 0.2, 0.18],
          [0, rimW / 2, rimW + 0.2, 0.18],
          [-rimW / 2, 0, 0.18, rimW],
          [rimW / 2, 0, 0.18, rimW],
        ]) {
          const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.34, d), this.stonePillarMat)
          wall.position.set(x, 0.17, z)
          g.add(wall)
        }
        const water = new THREE.Mesh(new THREE.BoxGeometry(rimW - 0.14, 0.08, rimW - 0.14), this.waterMat)
        water.position.set(0, 0.24, 0)
        water.userData.noShadow = true
        g.add(water)
        // 湯気の丸つぶ（ゆらゆら浮かぶ）
        for (let i = 0; i < 3; i++) {
          const st = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11 + i * 0.02, 0), this.steamMat)
          st.position.set(-0.26 + i * 0.26, 0.55 + i * 0.22, (i - 1) * 0.16)
          st.userData.phase = i * 2.1 + c.seed * 0.01
          st.userData.baseY = 0.45
          st.userData.noShadow = true
          g.add(st)
          this.steams.push(st)
        }
        // 木の桶
        const tub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.14, 6), this.woodMat)
        tub.position.set(0.48, 0.41, 0.48)
        g.add(tub)
        break
      }
      case 'mushroom': {
        // 光るキノコ畑（生態系）
        const spots: [number, number, number, boolean][] = [
          [-0.36, -0.22, 0.36, true],
          [0.28, -0.3, 0.28, false],
          [0.34, 0.28, 0.32, true],
          [-0.25, 0.35, 0.24, false],
        ]
        for (const [mx, mz, h, cyan] of spots) {
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, h, 6), this.mushStem)
          stem.position.set(mx, h / 2, mz)
          g.add(stem)
          const cap = new THREE.Mesh(
            new THREE.ConeGeometry(h * 0.72, h * 0.56, 7),
            cyan ? this.mushCapA : this.mushCapB,
          )
          cap.position.set(mx, h + h * 0.2, mz)
          g.add(cap)
        }
        break
      }
      case 'treasury': {
        // 宝物庫：宝箱 + 金貨の山
        const chest = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.4, 0.42), this.darkWoodMat)
        chest.position.set(0, 0.2, -0.12)
        g.add(chest)
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 0.46), this.goldMat)
        lid.position.set(0, 0.44, -0.12)
        g.add(lid)
        for (const [gx, gz, s] of [
          [-0.42, 0.32, 0.22],
          [0.4, 0.28, 0.26],
          [0.05, 0.42, 0.18],
        ]) {
          const pile = new THREE.Mesh(new THREE.ConeGeometry(s, s * 0.85, 6), this.goldMat)
          pile.position.set(gx, s * 0.42, gz)
          g.add(pile)
        }
        break
      }
      case 'trap': {
        // 罠部屋：金属プレートとトゲ
        const plate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 1.1), this.ironMat)
        plate.position.set(0, 0.03, 0)
        g.add(plate)
        for (const sx of [-0.32, 0, 0.32]) {
          for (const sz of [-0.32, 0.32]) {
            const sp = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.34, 4), this.ironMat)
            sp.position.set(sx, 0.2, sz)
            g.add(sp)
          }
        }
        break
      }
      case 'core': {
        // ダンジョンコア：石の祭壇＋浮かんで回転する巨大魔力クリスタル！
        const altar = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.62, 0.34, 8), this.stonePillarMat)
        altar.position.set(0, 0.17, 0)
        g.add(altar)
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), this.crystalCoreMat)
        core.position.set(0, 0.96, 0)
        core.scale.set(0.85, 1.35, 0.85)
        core.userData.noShadow = true
        g.add(core)
        this.crystals.push(core)
        for (let i = 0; i < 3; i++) {
          const sat = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), this.crystalMat)
          const a = (i / 3) * Math.PI * 2
          sat.position.set(Math.cos(a) * 0.56, 0.96, Math.sin(a) * 0.56)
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
    for (const sx of [-0.22, 0.22]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, height, 0.07), this.darkWoodMat)
      rail.position.set(x + sx, height / 2, z)
      g.add(rail)
    }
    const rungs = Math.max(4, Math.floor(height / 0.36))
    for (let i = 0; i < rungs; i++) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.06), this.woodMat)
      rung.position.set(x, 0.24 + i * 0.36, z)
      g.add(rung)
    }
  }

  /**
   * カメラの角度に応じて手前側の土ブロックを自動で切り欠き（Auto-Cutaway）、
   * 360° どの方向から見ても地下のアリの巣とちび魔物がクッキリ見えるようにする。
   */
  private updateCutaway(grid: DungeonGrid, camDir: THREE.Vector3) {
    // カメラ方向の水平単位ベクトル（ブロック中心 → カメラ）
    const hx = camDir.x
    const hz = camDir.z
    const len = Math.hypot(hx, hz) || 1
    const dx = hx / len
    const dz = hz / len
    // 15° 単位で量子化して毎フレーム再計算を避ける
    const qAng = Math.round(Math.atan2(dx, dz) * 12)
    const key = `${this.cutMode}:${qAng}:${grid.version}`
    if (key === this.lastCutKey) return
    this.lastCutKey = key

    if (this.cutMode === 'box') {
      for (const b of this.soilBlocks) b.mesh.visible = true
      return
    }
    if (this.cutMode === 'open') {
      // 最奥の背面板だけ少し残し、ほぼ全開で巣の全体構造を鑑賞
      for (const b of this.soilBlocks) {
        const rx = b.gx - (GRID_W - 1) / 2
        const rz = b.gz - (GRID_D - 1) / 2
        const proj = rx * dx + rz * dz
        b.mesh.visible = proj < -2.2
      }
      return
    }

    // 'auto' モード：
    // カメラの視線方向に沿って「掘られた部屋の前面を塞ぐ土ブロック」と「カメラ手前側の断面壁」を切り欠く。
    // これにより、奥側には厚い土・岩の地層が残り、手前側はアリの巣観察ケースのようにスッキリ開く！
    const open = grid.openCells()
    const sx = dx >= 0 ? 1 : -1
    const sz = dz >= 0 ? 1 : -1

    for (const b of this.soilBlocks) {
      const rx = b.gx - (GRID_W - 1) / 2
      const rz = b.gz - (GRID_D - 1) / 2
      const proj = rx * dx + rz * dz

      // 1. カメラから見て手前側（proj > 0.4）のブロックは切り開く（きれいなガラス断面）
      let hide = proj > 0.35

      // 2. さらに、同じ階層（または 1 つ下）の掘られた部屋の手前（カメラ側）にあるブロックも隠して視界を確保
      if (!hide) {
        for (const o of open) {
          if (o.gy !== b.gy) continue
          const sameOrFrontX = sx > 0 ? b.gx >= o.gx : b.gx <= o.gx
          const sameOrFrontZ = sz > 0 ? b.gz >= o.gz : b.gz <= o.gz
          const dist = Math.abs(b.gx - o.gx) + Math.abs(b.gz - o.gz)
          if (sameOrFrontX && sameOrFrontZ && dist <= 4) {
            hide = true
            break
          }
        }
      }
      b.mesh.visible = !hide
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
        c.position.set(Math.cos(a) * 0.56, 0.96 + Math.sin(t * 2.5 + i) * 0.08, Math.sin(a) * 0.56)
        c.rotation.y = -a
      } else {
        c.rotation.y = t * 1.1
        c.position.y = 0.96 + Math.sin(t * 2.2) * 0.08
      }
    }
    for (const s of this.steams) {
      const ph = (t * 0.45 + s.userData.phase) % 1
      s.position.y = s.userData.baseY + ph * 0.75
      const sc = Math.sin(ph * Math.PI) * 1.05
      s.scale.setScalar(Math.max(0.01, sc))
    }
  }

  dispose() {
    this.clearGroup(this.soilGroup, true)
    this.clearGroup(this.roomGroup, false)
    this.clearGroup(this.baseGroup, false)
    this.soilGeo.dispose()
  }
}
