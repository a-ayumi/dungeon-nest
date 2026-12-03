import * as THREE from 'three'
import { psx } from './psx'
import { Tex, rng } from './textures'
import { FLORA, tree } from './flora'
import { grass } from './fxprops'
import { BUILD_SCALE, eraHouse, eraKeep, eraTower, mergeStatic, type Era, type EraCtx } from './eras'
import { BLOCK_D, BLOCK_W, FRONT_Z } from './dungeonGrid'

/**
 * 地上部分：PULSAR そのままの「あたたかい森・草地・ふさふさの木」＋「勝手に育つ城（eras.ts）」。
 *
 * 地下アリの巣の前面断面（z = +FRONT_Z）と前端をぴったり揃え、奥側（-z 方向）へ箱庭が広がる。
 * これにより、正面〜少し斜めから見ると：
 *   - 上部：森・草地・勝手に育つ城・ダンジョン入口アーチ
 *   - 下部：そのまま真下に続く 5 階層のアリの巣断面
 * が 1 枚の立体ジオラマとして美しく繋がる！
 */

export interface SurfaceState {
  group: THREE.Group
  keepWrap: THREE.Group | null
  era: Era
  castleRooms: number
  /** 地上入口アーチのワールド位置 */
  entrancePos: { x: number; z: number }
  /** 城前の納品位置 */
  castleDropPos: { x: number; z: number }
  heightAt: (x: number, z: number) => number
  rebuildCastle: (era: Era, rooms: number) => void
  update: (t: number) => void
  dispose: () => void
}

function makeEraCtx(): EraCtx {
  const lamCache = new Map<string, THREE.Material>()
  const basicCache = new Map<string, THREE.Material>()
  return {
    lam: (color: string) => {
      let m = lamCache.get(color)
      if (!m) {
        m = psx(new THREE.MeshLambertMaterial({ color, flatShading: true }), { snow: true, build: true })
        lamCache.set(color, m)
      }
      return m
    },
    basic: (color: string) => {
      let m = basicCache.get(color)
      if (!m) {
        m = psx(new THREE.MeshBasicMaterial({ color }))
        basicCache.set(color, m)
      }
      return m
    },
  }
}

export function createSurface(initialEra: Era = 2, initialRooms = 1): SurfaceState {
  const group = new THREE.Group()
  const halfW = BLOCK_W / 2
  const centerZ = FRONT_Z - BLOCK_D / 2 // 地上ブロックの中心 Z（奥側へ広がる）
  const backZ = FRONT_Z - BLOCK_D
  const r = rng(2026)

  const entrancePos = { x: 0, z: 0.0 }
  const castlePos = { x: 0, z: -4.2 }
  const castleDropPos = { x: 0, z: -2.0 }

  // 前面の断面エッジ（z = FRONT_Z 付近）と中央（城＆入口）は平ら、奥の左右にゆるやかな丘
  const heightAt = (x: number, z: number) => {
    const nearFront = THREE.MathUtils.smoothstep(FRONT_Z - 0.8, FRONT_Z - 3.2, z)
    const distCastle = Math.hypot(x - castlePos.x, z - castlePos.z)
    const flatCastle = THREE.MathUtils.smoothstep(distCastle, 2.8, 5.2)
    const edgeFade =
      THREE.MathUtils.smoothstep(halfW, halfW - 1.1, Math.abs(x)) *
      THREE.MathUtils.smoothstep(backZ, backZ + 1.1, z)
    const hill =
      Math.exp(-((x + 5.2) ** 2 + (z + 7.6) ** 2) / 11) * 1.45 +
      Math.exp(-((x - 5.2) ** 2 + (z + 7.4) ** 2) / 10) * 1.3 +
      Math.exp(-((x + 5.6) ** 2 + (z + 2.8) ** 2) / 8) * 0.65 +
      Math.exp(-((x - 5.6) ** 2 + (z + 2.6) ** 2) / 8) * 0.6
    return 0.22 + hill * nearFront * flatCastle * edgeFade
  }

  // 1. PULSAR そのままの草地メッシュ
  const segX = 32
  const segZ = 26
  const geo = new THREE.PlaneGeometry(BLOCK_W, BLOCK_D, segX, segZ).rotateX(-Math.PI / 2)
  geo.translate(0, 0, centerZ)
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)))
  }
  geo.computeVertexNormals()
  const nonIdx = geo.toNonIndexed()
  geo.dispose()
  const fp = nonIdx.attributes.position
  const fn = nonIdx.attributes.normal
  const cols: number[] = []
  const ca = new THREE.Color('#d2e4b0')
  const cb = new THREE.Color('#eef4c8')
  const dirt = new THREE.Color('#c89a6c')
  const pathC = new THREE.Color('#e2cea2')
  for (let f = 0; f < fp.count; f += 3) {
    const cx = (fp.getX(f) + fp.getX(f + 1) + fp.getX(f + 2)) / 3
    const cz = (fp.getZ(f) + fp.getZ(f + 1) + fp.getZ(f + 2)) / 3
    const ny = (fn.getY(f) + fn.getY(f + 1) + fn.getY(f + 2)) / 3
    // 城〜ダンジョン入口〜右の森からの来訪道
    const onMainPath = Math.abs(cx) < 0.95 && cz < 0.4 && cz > -3.6
    const onSidePath = Math.abs(cz - 0.15) < 0.72 && cx > 0 && cx < halfW - 0.4
    const m = 0.5 + 0.1 * (Math.sin(cx * 0.25 + cz * 0.15) + Math.sin(cz * 0.28 - cx * 0.12 + 1.3))
    const c = onMainPath || onSidePath ? pathC : ny < 0.8 ? dirt : ca.clone().lerp(cb, m)
    for (let k = 0; k < 3; k++) cols.push(c.r, c.g, c.b)
  }
  nonIdx.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
  const grassTex = Tex.grass()
  grassTex.repeat.set(3.5, 3)
  const groundMat = psx(new THREE.MeshLambertMaterial({ map: grassTex, vertexColors: true }), {
    ground: true,
    snow: true,
  })
  const groundMesh = new THREE.Mesh(nonIdx, groundMat)
  groundMesh.userData.noShadow = true
  group.add(groundMesh)

  // 地上の芝のふち（表土のグリーン帯）
  const rimMat = psx(new THREE.MeshLambertMaterial({ color: '#5b8a36', flatShading: true }))
  const rimTop = new THREE.Mesh(new THREE.BoxGeometry(BLOCK_W + 0.06, 0.2, BLOCK_D + 0.06), rimMat)
  rimTop.position.set(0, 0.12, centerZ)
  rimTop.userData.noShadow = true
  group.add(rimTop)

  // 地上ボックスの奥側下土台（地下アリの巣スライスの背後を自然に支える土台）
  const backSoilMat = psx(new THREE.MeshLambertMaterial({ color: '#6b4932', flatShading: true }), { build: true })
  const backDepth = BLOCK_D - 2.1
  const backBlock = new THREE.Mesh(new THREE.BoxGeometry(BLOCK_W, 0.9, backDepth), backSoilMat)
  backBlock.position.set(0, -0.45, FRONT_Z - 2.1 - backDepth / 2)
  backBlock.userData.noShadow = true
  group.add(backBlock)

  // 2. ダンジョン入口アーチ（地下 B1F の入口ホールの真上 z = 0 に配置！）
  const gateGroup = buildDungeonEntrance()
  gateGroup.position.set(entrancePos.x, heightAt(entrancePos.x, entrancePos.z), entrancePos.z)
  group.add(gateGroup)

  // 3. PULSAR のふさふさの木（flora.ts）を城の左右と奥に配置
  const obstacles: { x: number; z: number; r: number }[] = [
    { x: castlePos.x, z: castlePos.z, r: 3.1 },
    { x: entrancePos.x, z: entrancePos.z, r: 1.6 },
  ]
  const treeSpots: [number, number, 'round' | 'bloom' | 'conifer' | 'bush', keyof typeof FLORA, number][] = [
    [-5.8, -0.6, 'round', 'round', 0.95],
    [-4.3, -1.8, 'bush', 'bush', 0.92],
    [-6.0, -4.2, 'conifer', 'conifer', 0.95],
    [-5.5, -7.8, 'round', 'roundB', 1.0],
    [-3.4, -9.2, 'bloom', 'bloomPink', 0.92],
    [0.2, -9.6, 'conifer', 'conifer', 0.92],
    [3.6, -9.1, 'round', 'round', 0.96],
    [5.8, -7.6, 'conifer', 'conifer', 0.98],
    [6.0, -4.0, 'bloom', 'bloom', 0.9],
    [5.6, -1.2, 'round', 'roundB', 0.92],
    [3.8, -1.7, 'bush', 'bush', 0.9],
    [-2.5, -0.4, 'bush', 'bush', 0.82],
  ]
  treeSpots.forEach(([tx, tz, kind, palKey, sc], idx) => {
    const t = tree(kind, idx + 19, FLORA[palKey])
    t.position.set(tx, heightAt(tx, tz) - 0.04, tz)
    t.scale.setScalar(sc)
    group.add(t)
    obstacles.push({ x: tx, z: tz, r: kind === 'bush' ? 0.55 : 0.95 })
  })

  // 4. PULSAR の揺れる草むら＆花
  const grassField = grass(
    (x, z) => heightAt(x, z + centerZ),
    obstacles.map((o) => ({ x: o.x, z: o.z - centerZ, r: o.r })),
    Math.min(BLOCK_W, BLOCK_D) - 1.0,
    {
      count: 110,
      colors: ['#3f782b', '#7fc452'],
      flowers: ['#fff0c2', '#ff9fb8', '#ffd23f'],
      flowerRate: 0.22,
      height: 0.24,
      seed: 88,
      snow: true,
    },
  )
  grassField.position.z = centerZ
  group.add(grassField)

  // 5. 勝手に育つ城（PULSAR の eras.ts そのまま！塔が高すぎてスマホ上 HUD に被らないようバランス調整）
  const ectx = makeEraCtx()
  let keepWrap: THREE.Group | null = null
  let curEra: Era = initialEra
  let curRooms = initialRooms

  const rebuildCastle = (era: Era, rooms: number) => {
    curEra = era
    curRooms = rooms
    if (keepWrap) {
      group.remove(keepWrap)
      keepWrap.traverse((o) => {
        ;(o as THREE.Mesh).geometry?.dispose()
      })
      keepWrap = null
    }
    const raw = new THREE.Group()
    const keep = eraKeep(era, ectx, 0)
    keep.scale.setScalar(1 + Math.min(rooms, 10) * 0.01)
    raw.add(keep)

    const baseR = era >= 5 ? 2.2 : era >= 3 ? 1.75 : 1.35
    const wings = Math.min(4, Math.floor(rooms / 2))
    const slots = [Math.PI, Math.PI * 0.72, Math.PI * 1.28, Math.PI * 0.48]
    for (let i = 0; i < wings; i++) {
      const a = slots[i]
      const w = eraHouse(era, ectx, 0, 31 + i * 7)
      w.scale.setScalar(0.78)
      w.position.set(Math.sin(a) * (baseR + 0.48), 0, Math.cos(a) * (baseR + 0.48))
      w.rotation.y = a + Math.PI
      raw.add(w)
    }
    const towers = Math.min(2, Math.floor(rooms / 4))
    for (let i = 0; i < towers; i++) {
      const sx = i === 0 ? -1 : 1
      const tw = eraTower(era, ectx, 0, 53 + i)
      tw.scale.setScalar(0.7)
      tw.position.set(sx * (baseR + 0.95), 0, -0.65)
      raw.add(tw)
    }

    // 城が大きい時代（Era 5〜6）でも画面上端にキレイに収まるサイズ比
    const eraFit = era >= 5 ? 0.56 : 0.66
    raw.scale.setScalar(BUILD_SCALE * eraFit)
    const merged = mergeStatic(raw)
    const wrap = new THREE.Group()
    wrap.add(merged)
    wrap.position.set(castlePos.x, heightAt(castlePos.x, castlePos.z) - 0.04, castlePos.z)
    group.add(wrap)
    keepWrap = wrap
  }

  rebuildCastle(initialEra, initialRooms)

  // 地上の小石
  const rockMat = psx(new THREE.MeshLambertMaterial({ color: '#8f8b82', flatShading: true }))
  for (let i = 0; i < 10; i++) {
    const rx = (r() - 0.5) * (BLOCK_W - 2.2)
    const rz = centerZ + (r() - 0.5) * (BLOCK_D - 2.4)
    if (Math.hypot(rx - castlePos.x, rz - castlePos.z) < 3.0) continue
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14 + r() * 0.12, 0), rockMat)
    rock.position.set(rx, heightAt(rx, rz) + 0.05, rz)
    rock.rotation.set(r() * 3, r() * 3, r() * 3)
    rock.scale.y = 0.62
    group.add(rock)
  }

  const update = (t: number) => {
    if (keepWrap) {
      keepWrap.traverse((o) => {
        if (o.name === 'flag') o.rotation.y = Math.sin(t * 3.2) * 0.25
      })
    }
    gateGroup.traverse((o) => {
      if (o.name === 'flame') {
        const s = 0.9 + 0.22 * Math.sin(t * 9.5 + o.position.x * 5)
        o.scale.set(1, s, 1)
      }
    })
  }

  const dispose = () => {
    group.traverse((o) => {
      ;(o as THREE.Mesh).geometry?.dispose()
    })
    grassTex.dispose()
  }

  return {
    group,
    get keepWrap() {
      return keepWrap
    },
    get era() {
      return curEra
    },
    get castleRooms() {
      return curRooms
    },
    entrancePos,
    castleDropPos,
    heightAt,
    rebuildCastle,
    update,
    dispose,
  }
}

/** 地下アリの巣へ直結する石造りの入口アーチ＋松明 */
function buildDungeonEntrance(): THREE.Group {
  const g = new THREE.Group()
  const stone = psx(new THREE.MeshLambertMaterial({ color: '#8f8a82', flatShading: true }), { build: true })
  const darkStone = psx(new THREE.MeshLambertMaterial({ color: '#554f4b', flatShading: true }), { build: true })
  const voidMat = psx(new THREE.MeshBasicMaterial({ color: '#181316' }))
  const wood = psx(new THREE.MeshLambertMaterial({ color: '#6b482e', flatShading: true }))
  const flameMat = psx(new THREE.MeshBasicMaterial({ color: '#ffbd4a' }))

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 1.3), stone)
  base.position.set(0, 0.08, 0)
  g.add(base)

  for (const sx of [-0.66, 0.66]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.18, 0.78), stone)
    pillar.position.set(sx, 0.68, -0.08)
    g.add(pillar)
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.36, 5), wood)
    stick.position.set(sx * 1.12, 0.92, 0.34)
    stick.rotation.x = 0.28
    g.add(stick)
    const fl = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 5), flameMat)
    fl.position.set(sx * 1.12, 1.16, 0.4)
    fl.name = 'flame'
    fl.userData.noShadow = true
    g.add(fl)
  }

  const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.32, 0.86), darkStone)
  lintel.position.set(0, 1.36, -0.08)
  g.add(lintel)
  const cap = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.22, 0.68), stone)
  cap.position.set(0, 1.62, -0.08)
  g.add(cap)

  const hole = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.08, 0.5), voidMat)
  hole.position.set(0, 0.66, -0.1)
  hole.userData.noShadow = true
  g.add(hole)

  return g
}
