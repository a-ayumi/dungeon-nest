import * as THREE from 'three'
import { psx } from './psx'
import { Tex, rng } from './textures'
import { FLORA, tree } from './flora'
import { grass } from './fxprops'
import { BUILD_SCALE, eraHouse, eraKeep, eraTower, mergeStatic, type Era, type EraCtx } from './eras'
import { BLOCK_SIZE } from './dungeonGrid'

/**
 * 地上部分：PULSAR そのままの「あたたかい森・草地・ふさふさの木」と、
 * `eras.ts` の「勝手に育っていく城（のじゅく → まるたの村 → 木ぐみの町 → 石の城下町 → 城 → 白い城）」。
 * 中央の城の手前に、地下アリの巣ダンジョンへ降りる石造りの入口アーチを置く。
 */

export interface SurfaceState {
  group: THREE.Group
  keepWrap: THREE.Group | null
  era: Era
  castleRooms: number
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

export function createSurface(initialEra: Era = 2, initialRooms = 2): SurfaceState {
  const group = new THREE.Group()
  const half = BLOCK_SIZE / 2
  const r = rng(2026)

  // 地上の中央（城とダンジョン入口）は平ら、外周の奥と角にゆるやかな丘
  const heightAt = (x: number, z: number) => {
    const dist = Math.hypot(x, z)
    const flatCenter = THREE.MathUtils.smoothstep(dist, 4.2, 7.6)
    const edgeFade =
      THREE.MathUtils.smoothstep(half, half - 1.2, Math.abs(x)) *
      THREE.MathUtils.smoothstep(half, half - 1.2, Math.abs(z))
    const hill =
      Math.exp(-((x + 5.8) ** 2 + (z + 5.6) ** 2) / 14) * 1.45 +
      Math.exp(-((x - 6.0) ** 2 + (z + 5.2) ** 2) / 12) * 1.2 +
      Math.exp(-((x + 6.2) ** 2 + (z - 5.8) ** 2) / 11) * 0.75
    return 0.28 + hill * flatCenter * edgeFade
  }

  // 1. PULSAR そのままの草地メッシュ（Tex.grass + 場所で決まるやわらかいむら + 草の穂シェーダー）
  const segs = 36
  const geo = new THREE.PlaneGeometry(BLOCK_SIZE, BLOCK_SIZE, segs, segs).rotateX(-Math.PI / 2)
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
  const pathC = new THREE.Color('#e0cca0')
  for (let f = 0; f < fp.count; f += 3) {
    const cx = (fp.getX(f) + fp.getX(f + 1) + fp.getX(f + 2)) / 3
    const cz = (fp.getZ(f) + fp.getZ(f + 1) + fp.getZ(f + 2)) / 3
    const ny = (fn.getY(f) + fn.getY(f + 1) + fn.getY(f + 2)) / 3
    // 正面の道（城 → 入口 → 手前の縁）を少し土色に
    const onPath = Math.abs(cx) < 1.15 && cz > -0.5 && cz < half - 0.5
    const m = 0.5 + 0.1 * (Math.sin(cx * 0.25 + cz * 0.15) + Math.sin(cz * 0.28 - cx * 0.12 + 1.3))
    const c = onPath ? pathC : ny < 0.8 ? dirt : ca.clone().lerp(cb, m)
    for (let k = 0; k < 3; k++) cols.push(c.r, c.g, c.b)
  }
  nonIdx.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
  const grassTex = Tex.grass()
  grassTex.repeat.set(4, 4)
  const groundMat = psx(new THREE.MeshLambertMaterial({ map: grassTex, vertexColors: true }), {
    ground: true,
    snow: true,
  })
  const groundMesh = new THREE.Mesh(nonIdx, groundMat)
  groundMesh.userData.noShadow = true
  group.add(groundMesh)

  // 地上の表土のふち（地面の下 0.32 マス分を覆う芝＋表土の帯）
  const rimMat = psx(new THREE.MeshLambertMaterial({ color: '#5f8b38', flatShading: true }))
  const rimTop = new THREE.Mesh(new THREE.BoxGeometry(BLOCK_SIZE + 0.04, 0.22, BLOCK_SIZE + 0.04), rimMat)
  rimTop.position.set(0, 0.16, 0)
  rimTop.userData.noShadow = true
  group.add(rimTop)
  const soilRimMat = psx(new THREE.MeshLambertMaterial({ color: '#785236', flatShading: true }))
  const rimBot = new THREE.Mesh(new THREE.BoxGeometry(BLOCK_SIZE + 0.02, 0.28, BLOCK_SIZE + 0.02), soilRimMat)
  rimBot.position.set(0, -0.06, 0)
  rimBot.userData.noShadow = true
  group.add(rimBot)

  // 2. ダンジョン入口アーチ（中央手前：ここから地下の縦穴＆エントランスへ繋がる）
  const gateGroup = buildDungeonEntrance()
  gateGroup.position.set(0, heightAt(0, 2.3), 2.3)
  group.add(gateGroup)

  // 3. PULSAR のふさふさの木（flora.ts）を外周に配置
  const obstacles: { x: number; z: number; r: number }[] = [
    { x: 0, z: -1.1, r: 3.6 }, // 城の敷地
    { x: 0, z: 2.3, r: 1.8 }, // ダンジョン入口
    { x: 0, z: 5.5, r: 1.5 }, // 参道
  ]
  const treeSpots: [number, number, 'round' | 'bloom' | 'conifer' | 'bush', keyof typeof FLORA, number][] = [
    [-6.8, -6.2, 'round', 'round', 1.05],
    [-4.8, -6.8, 'conifer', 'conifer', 0.95],
    [-7.1, -3.5, 'bloom', 'bloomPink', 0.92],
    [-6.6, 0.4, 'round', 'roundB', 1.0],
    [-6.8, 4.4, 'conifer', 'conifer', 0.88],
    [-4.6, 6.4, 'round', 'round', 0.92],
    [6.6, -6.4, 'conifer', 'conifer', 1.02],
    [4.6, -6.7, 'round', 'roundB', 0.96],
    [7.0, -3.0, 'round', 'round', 0.95],
    [6.5, 1.2, 'bloom', 'bloom', 0.92],
    [6.8, 4.8, 'round', 'roundB', 0.9],
    [4.4, 6.4, 'conifer', 'conifer', 0.86],
    [-3.6, 3.6, 'bush', 'bush', 0.95],
    [3.5, 3.4, 'bush', 'bush', 0.92],
    [-5.2, -1.6, 'bush', 'bush', 0.9],
    [5.1, -1.8, 'bush', 'bush', 0.9],
  ]
  treeSpots.forEach(([tx, tz, kind, palKey, sc], idx) => {
    const t = tree(kind, idx + 11, FLORA[palKey])
    t.position.set(tx, heightAt(tx, tz) - 0.04, tz)
    t.scale.setScalar(sc)
    group.add(t)
    obstacles.push({ x: tx, z: tz, r: kind === 'bush' ? 0.6 : 1.0 })
  })

  // 4. PULSAR の揺れる草むら＆小さな花（fxprops.ts）
  const grassField = grass(heightAt, obstacles, BLOCK_SIZE - 0.8, {
    count: 140,
    colors: ['#3f782b', '#7fc452'],
    flowers: ['#fff0c2', '#ff9fb8', '#ffd23f'],
    flowerRate: 0.22,
    height: 0.25,
    seed: 77,
    snow: true,
  })
  group.add(grassField)

  // 5. 勝手に育っていく城（PULSAR の eras.ts をそのまま使用！）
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
    keep.scale.setScalar(1 + Math.min(rooms, 12) * 0.012)
    raw.add(keep)

    // 部屋が増えると城の脇に離れの棟や角塔が増えて立派になる（PULSAR の village.ts と同じ仕組み！）
    const baseR = era >= 5 ? 2.35 : era >= 3 ? 1.85 : 1.45
    const wings = Math.min(4, Math.floor(rooms / 2))
    const slots = [Math.PI, Math.PI * 0.72, Math.PI * 1.28, Math.PI * 0.48]
    for (let i = 0; i < wings; i++) {
      const a = slots[i]
      const w = eraHouse(era, ectx, 0, 31 + i * 7)
      w.scale.setScalar(0.82)
      w.position.set(Math.sin(a) * (baseR + 0.55), 0, Math.cos(a) * (baseR + 0.55))
      w.rotation.y = a + Math.PI
      raw.add(w)
    }
    const towers = Math.min(2, Math.floor(rooms / 4))
    for (let i = 0; i < towers; i++) {
      const sx = i === 0 ? -1 : 1
      const tw = eraTower(era, ectx, 0, 53 + i)
      tw.scale.setScalar(0.75)
      tw.position.set(sx * (baseR + 1.05), 0, -0.75)
      raw.add(tw)
    }

    // 箱庭ブロックに対してちょうど良い存在感（PULSAR の BUILD_SCALE * 0.78）
    raw.scale.setScalar(BUILD_SCALE * 0.72)
    const merged = mergeStatic(raw)
    const wrap = new THREE.Group()
    wrap.add(merged)
    const cx = 0
    const cz = -1.6
    wrap.position.set(cx, heightAt(cx, cz) - 0.04, cz)
    group.add(wrap)
    keepWrap = wrap
  }

  rebuildCastle(initialEra, initialRooms)

  // 地上の小さな石ころと道標
  const rockMat = psx(new THREE.MeshLambertMaterial({ color: '#8f8b82', flatShading: true }))
  for (let i = 0; i < 12; i++) {
    const a = r() * Math.PI * 2
    const rad = 4.2 + r() * 3.8
    const rx = Math.cos(a) * rad
    const rz = Math.sin(a) * rad
    if (Math.abs(rx) > half - 1 || Math.abs(rz) > half - 1) continue
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16 + r() * 0.14, 0), rockMat)
    rock.position.set(rx, heightAt(rx, rz) + 0.06, rz)
    rock.rotation.set(r() * 3, r() * 3, r() * 3)
    rock.scale.y = 0.65
    group.add(rock)
  }

  const update = (t: number) => {
    if (!keepWrap) return
    keepWrap.traverse((o) => {
      if (o.name === 'flag') o.rotation.y = Math.sin(t * 3.2) * 0.25
    })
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
    heightAt,
    rebuildCastle,
    update,
    dispose,
  }
}

/** 地下ダンジョンへ降りる石造りの入口アーチ＋左右の松明＋看板 */
function buildDungeonEntrance(): THREE.Group {
  const g = new THREE.Group()
  const stone = psx(new THREE.MeshLambertMaterial({ color: '#8a8680', flatShading: true }), { build: true })
  const darkStone = psx(new THREE.MeshLambertMaterial({ color: '#4d4845', flatShading: true }), { build: true })
  const voidMat = psx(new THREE.MeshBasicMaterial({ color: '#141012' }))
  const wood = psx(new THREE.MeshLambertMaterial({ color: '#6b482e', flatShading: true }))
  const flameMat = psx(new THREE.MeshBasicMaterial({ color: '#ffae42' }))

  // 石の土台とアーチ柱
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 1.4), stone)
  base.position.set(0, 0.09, 0)
  g.add(base)

  for (const sx of [-0.72, 0.72]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.35, 0.88), stone)
    pillar.position.set(sx, 0.78, -0.1)
    g.add(pillar)
    // 松明
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.42, 5), wood)
    stick.position.set(sx * 1.15, 1.05, 0.38)
    stick.rotation.x = 0.28
    g.add(stick)
    const fl = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.26, 5), flameMat)
    fl.position.set(sx * 1.15, 1.32, 0.45)
    fl.name = 'flame'
    g.add(fl)
  }

  // 上のかまちと屋根
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.36, 0.96), darkStone)
  lintel.position.set(0, 1.56, -0.1)
  g.add(lintel)
  const cap = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.24, 0.78), stone)
  cap.position.set(0, 1.84, -0.1)
  g.add(cap)

  // 地下へ降りる暗い口＋石段
  const hole = new THREE.Mesh(new THREE.BoxGeometry(1.06, 1.24, 0.55), voidMat)
  hole.position.set(0, 0.76, -0.15)
  g.add(hole)
  for (let i = 0; i < 3; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.12, 0.26), darkStone)
    step.position.set(0, 0.12 - i * 0.06, 0.35 - i * 0.22)
    g.add(step)
  }

  // 右脇の木の看板（ダンジョン案内板）
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.75, 5), wood)
  post.position.set(1.25, 0.38, 0.35)
  g.add(post)
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.36, 0.06), wood)
  board.position.set(1.25, 0.68, 0.36)
  board.rotation.y = -0.25
  g.add(board)

  return g
}
