import * as THREE from 'three'
import { psx } from './psx'
import { cellToWorld, type DungeonCell } from './dungeonGrid'

/**
 * オリジナルの 3D ドット絵キャラ（PULSAR の 05_キャラ.md の「やわらかい 3D キャラ」準拠）。
 * - 頂点スナップと光の段を外した `soft: true` のやわらかい材質
 * - まるい体・大きな頭・短い手足・黒目＋白いハイライト・ほおの赤み
 * - 付け根のピボットを回して歩く・ツルハシを振る・ぷるぷる跳ねる
 */

export type ActorKind = 'goblin' | 'slime' | 'adventurer'

export interface ActorRig {
  root: THREE.Group
  body: THREE.Group
  leftLeg?: THREE.Object3D
  rightLeg?: THREE.Object3D
  rightArm?: THREE.Object3D
  carryMesh: THREE.Object3D
  kind: ActorKind
}

export interface Actor {
  id: number
  name: string
  kind: ActorKind
  rig: ActorRig
  /** 現在のセル座標（地下にいるとき）または 'surface' */
  loc: 'underground' | 'surface'
  gx: number
  gy: number
  gz: number
  x: number
  y: number
  z: number
  /** 移動経路（ワールド座標の列） */
  waypoints: { x: number; y: number; z: number; gx?: number; gy?: number; gz?: number; loc?: 'underground' | 'surface' }[]
  state: 'idle' | 'walk' | 'dig' | 'carry' | 'visit'
  timer: number
  carrying: 'none' | 'stone' | 'gold'
  digTarget: { gx: number; gy: number; gz: number; nextKind: string } | null
  speed: number
  phase: number
  facingY: number
}

function softMat(color: string, emissive = 0) {
  return psx(
    new THREE.MeshLambertMaterial({
      color,
      emissive: emissive ? color : '#000000',
      emissiveIntensity: emissive,
    }),
    { soft: true },
  )
}

function addEyes(parent: THREE.Group, y: number, z: number, spacing: number, r = 0.055) {
  const dark = softMat('#1c1628')
  const white = softMat('#ffffff', 0.2)
  const cheek = softMat('#f08a8a')
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), dark)
    eye.position.set(s * spacing, y, z)
    eye.scale.set(0.85, 1.15, 0.6)
    parent.add(eye)

    const hi = new THREE.Mesh(new THREE.SphereGeometry(r * 0.36, 8, 8), white)
    hi.position.set(s * spacing - r * 0.25, y + r * 0.35, z + r * 0.42)
    parent.add(hi)

    const ch = new THREE.Mesh(new THREE.SphereGeometry(r * 0.65, 8, 8), cheek)
    ch.position.set(s * (spacing + r * 1.1), y - r * 0.85, z - r * 0.1)
    ch.scale.set(1.2, 0.7, 0.4)
    parent.add(ch)
  }
}

/** ほりゴブリン（若草色の丸っこい頭と体＋大きなとんがり耳＋エプロン＋ツルハシ） */
export function buildGoblinRig(): ActorRig {
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)

  const skin = softMat('#78b458')
  const skinDark = softMat('#5b9442')
  const apron = softMat('#8a5a36')
  const wood = softMat('#6a452a')
  const iron = softMat('#9aa6b4')

  // 胴体（丸っこい）
  const torso = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 3), skin)
  torso.position.set(0, 0.32, 0)
  torso.scale.set(1, 0.95, 0.9)
  body.add(torso)

  // 作業エプロン
  const cloth = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.25, 0.24, 10), apron)
  cloth.position.set(0, 0.27, 0.02)
  body.add(cloth)

  // 大きな頭
  const head = new THREE.Group()
  head.position.set(0, 0.66, 0.02)
  const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.25, 3), skin)
  skull.scale.set(1.08, 0.94, 0.98)
  head.add(skull)
  // とんがり耳
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.26, 8), skinDark)
    ear.position.set(s * 0.26, 0.04, -0.02)
    ear.rotation.z = -s * 1.15
    head.add(ear)
  }
  addEyes(head, 0.02, 0.21, 0.1, 0.05)
  body.add(head)

  // 短い足
  const makeLeg = (sx: number) => {
    const piv = new THREE.Group()
    piv.position.set(sx * 0.11, 0.17, 0)
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.095, 2), skinDark)
    m.position.set(0, -0.08, 0)
    m.scale.set(0.85, 1.1, 1.05)
    piv.add(m)
    body.add(piv)
    return piv
  }
  const leftLeg = makeLeg(-1)
  const rightLeg = makeLeg(1)

  // 右腕＋小さなツルハシ
  const rightArm = new THREE.Group()
  rightArm.position.set(0.22, 0.4, 0.02)
  const armMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.08, 2), skin)
  armMesh.position.set(0.04, -0.06, 0.06)
  rightArm.add(armMesh)
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.44, 6), wood)
  handle.position.set(0.06, 0.04, 0.2)
  handle.rotation.x = Math.PI / 2 - 0.35
  rightArm.add(handle)
  const pick = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 0.06), iron)
  pick.position.set(0.06, 0.14, 0.36)
  rightArm.add(pick)
  body.add(rightArm)

  // 運び中の荷物（頭の上の石／金貨）
  const carryMesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), softMat('#c9a66b'))
  carryMesh.position.set(0, 1.02, 0)
  carryMesh.visible = false
  body.add(carryMesh)

  root.scale.setScalar(0.86)
  return { root, body, leftLeg, rightLeg, rightArm, carryMesh, kind: 'goblin' }
}

/** はこびスライム（水色〜ミントのぷるぷる半円ドーム＋黒目＋運搬物） */
export function buildSlimeRig(): ActorRig {
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)

  const gel = softMat('#5bc9d8', 0.08)
  const belly = softMat('#9ae6ec')

  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), gel)
  dome.position.set(0, 0.05, 0)
  dome.scale.set(1.06, 1.02, 1.02)
  body.add(dome)

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.1, 14), belly)
  base.position.set(0, 0.05, 0)
  body.add(base)

  addEyes(body, 0.2, 0.27, 0.1, 0.052)

  const carryMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), softMat('#ffd24a', 0.25))
  carryMesh.position.set(0, 0.5, 0)
  carryMesh.visible = false
  body.add(carryMesh)

  root.scale.setScalar(0.84)
  return { root, body, carryMesh, kind: 'slime' }
}

/** ミニ冒険者（赤い旅マント・丸っこい帽子・小さな剣と盾） */
export function buildAdventurerRig(): ActorRig {
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)

  const skin = softMat('#f3cfb0')
  const cloak = softMat('#c44d44')
  const tunic = softMat('#486896')
  const hat = softMat('#5a4030')
  const gold = softMat('#e8c152')

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.34, 10), tunic)
  torso.position.set(0, 0.3, 0)
  body.add(torso)

  const cape = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.12), cloak)
  cape.position.set(0, 0.3, -0.16)
  body.add(cape)

  const head = new THREE.Group()
  head.position.set(0, 0.64, 0)
  head.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.21, 3), skin))
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.05, 10), hat)
  brim.position.set(0, 0.14, 0)
  head.add(brim)
  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.24, 8), hat)
  crown.position.set(0, 0.28, 0)
  head.add(crown)
  addEyes(head, 0.01, 0.18, 0.085, 0.044)
  body.add(head)

  const makeLeg = (sx: number) => {
    const piv = new THREE.Group()
    piv.position.set(sx * 0.09, 0.15, 0)
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.14), hat)
    m.position.set(0, -0.07, 0)
    piv.add(m)
    body.add(piv)
    return piv
  }
  const leftLeg = makeLeg(-1)
  const rightLeg = makeLeg(1)

  const rightArm = new THREE.Group()
  rightArm.position.set(0.22, 0.38, 0.04)
  const sword = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.36, 0.08), softMat('#dce4ee'))
  sword.position.set(0.03, 0.12, 0.12)
  sword.rotation.x = 0.45
  rightArm.add(sword)
  body.add(rightArm)

  // 左手の小さな盾
  const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.06, 6), gold)
  shield.position.set(-0.23, 0.34, 0.12)
  shield.rotation.x = Math.PI / 2
  body.add(shield)

  const carryMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.14), gold)
  carryMesh.position.set(0, 1.05, 0)
  carryMesh.visible = false
  body.add(carryMesh)

  root.scale.setScalar(0.92)
  return { root, body, leftLeg, rightLeg, rightArm, carryMesh, kind: 'adventurer' }
}

/** セル列をワールド座標の waypoint 列へ変換 */
export function pathToWaypoints(cells: DungeonCell[]) {
  return cells.map((c) => {
    const p = cellToWorld(c.gx, c.gy, c.gz)
    return { x: p.x, y: p.y, z: p.z, gx: c.gx, gy: c.gy, gz: c.gz, loc: 'underground' as const }
  })
}

/** キャラの手続きアニメーション（歩き・掘り・ぷるぷる跳ね） */
export function animateActor(a: Actor, t: number) {
  const r = a.rig
  const moving = a.waypoints.length > 0
  r.carryMesh.visible = a.carrying !== 'none'

  if (a.kind === 'slime') {
    const spd = moving ? 8.5 : 3.2
    const b = Math.abs(Math.sin(t * spd + a.phase))
    r.body.position.y = moving ? b * 0.24 : b * 0.05
    r.body.scale.set(1 + (1 - b) * 0.14, 0.86 + b * 0.24, 1 + (1 - b) * 0.14)
  } else {
    if (moving) {
      const s = Math.sin(t * 11 + a.phase)
      if (r.leftLeg) r.leftLeg.rotation.x = s * 0.7
      if (r.rightLeg) r.rightLeg.rotation.x = -s * 0.7
      r.body.position.y = Math.abs(s) * 0.09
    } else {
      if (r.leftLeg) r.leftLeg.rotation.x = 0
      if (r.rightLeg) r.rightLeg.rotation.x = 0
      r.body.position.y = Math.sin(t * 2.8 + a.phase) * 0.025
    }
    if (r.rightArm) {
      if (a.state === 'dig') {
        r.rightArm.rotation.x = -0.7 + Math.sin(t * 16 + a.phase) * 0.95
      } else {
        r.rightArm.rotation.x = moving ? -Math.sin(t * 11 + a.phase) * 0.35 : 0
      }
    }
  }

  r.root.position.set(a.x, a.y, a.z)
  r.root.rotation.y = a.facingY
}
