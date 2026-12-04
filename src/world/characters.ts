import * as THREE from 'three'
import { psx } from './psx'

/**
 * 小さめ＆シャープなピクセル 3D キャラクター設計モジュール。
 *
 * - ジオラマ（320px 短辺ピクセル描画）で潰れず一目で職種がわかる極小シルエット（身長約 0.52）
 * - 共通ジオメトリ・マテリアルを使い回すことでスポーン／撃退を繰り返してもメモリリークしない
 * - 侵入者 4 種（騎士・盗賊・魔導士・探検家）＋ 部屋に棲む極小番人（スライム・影ウィスプ・骸骨衛兵・店主）
 */

export type RaiderRole = 'knight' | 'rogue' | 'mage' | 'explorer'

export interface RaiderRoleSpec {
  label: string
  hp: number
  speed: number
  reward: number
  goldDrop: number
}

export const RAIDER_ROLE_SPEC: Record<RaiderRole, RaiderRoleSpec> = {
  knight: { label: '騎士', hp: 96, speed: 1.48, reward: 36, goldDrop: 14 },
  rogue: { label: '盗賊', hp: 64, speed: 1.98, reward: 28, goldDrop: 18 },
  mage: { label: '魔導士', hp: 70, speed: 1.62, reward: 40, goldDrop: 12 },
  explorer: { label: '探検家', hp: 78, speed: 1.72, reward: 32, goldDrop: 22 },
}

export interface RaiderVisual {
  root: THREE.Group
  bodyGroup: THREE.Group
  hpBar: THREE.Mesh
  flashMaterials: THREE.MeshLambertMaterial[]
  baseColors: number[]
}

const matSteel = psx(new THREE.MeshLambertMaterial({ color: '#aeb8c6', flatShading: true }))
const matDarkSteel = psx(new THREE.MeshLambertMaterial({ color: '#505866', flatShading: true }))
const matGold = psx(new THREE.MeshLambertMaterial({ color: '#ffd24c', flatShading: true }))
const matWood = psx(new THREE.MeshLambertMaterial({ color: '#8f5f36', flatShading: true }))
const matLeather = psx(new THREE.MeshLambertMaterial({ color: '#6b472b', flatShading: true }))
const matSkin = psx(new THREE.MeshLambertMaterial({ color: '#f0cfa8', flatShading: true }))
const matShadow = psx(new THREE.MeshLambertMaterial({ color: '#26202b', flatShading: true }))
const matLantern = psx(new THREE.MeshBasicMaterial({ color: '#ffe07a' }))
const matArcane = psx(new THREE.MeshBasicMaterial({ color: '#78f0ff' }))
const matCrimson = psx(new THREE.MeshBasicMaterial({ color: '#ff5268' }))
const matSlimeBody = psx(new THREE.MeshLambertMaterial({ color: '#64ef6e', flatShading: true }))
const matSlimeCore = psx(new THREE.MeshBasicMaterial({ color: '#d0ffa8' }))
const matBone = psx(new THREE.MeshLambertMaterial({ color: '#e6dec8', flatShading: true }))
const matGoblin = psx(new THREE.MeshLambertMaterial({ color: '#5d8f4a', flatShading: true }))
const matHpBg = psx(new THREE.MeshBasicMaterial({ color: '#181216' }))
const matHpFg = psx(new THREE.MeshBasicMaterial({ color: '#ff5e58' }))

// 共有ジオメトリ（リーク防止＆描画負荷軽減）
const gTorsoCone = new THREE.ConeGeometry(0.145, 0.34, 6)
const gTorsoBox = new THREE.BoxGeometry(0.2, 0.24, 0.16)
const gHead = new THREE.IcosahedronGeometry(0.095, 1)
const gHelm = new THREE.CylinderGeometry(0.09, 0.105, 0.15, 6)
const gPlume = new THREE.BoxGeometry(0.04, 0.1, 0.14)
const gShield = new THREE.CylinderGeometry(0.12, 0.12, 0.04, 6)
const gSword = new THREE.BoxGeometry(0.04, 0.28, 0.03)
const gDagger = new THREE.BoxGeometry(0.03, 0.18, 0.025)
const gHood = new THREE.ConeGeometry(0.125, 0.17, 6)
const gWizBrim = new THREE.CylinderGeometry(0.15, 0.16, 0.03, 7)
const gWizCone = new THREE.ConeGeometry(0.1, 0.24, 6)
const gStaff = new THREE.CylinderGeometry(0.02, 0.022, 0.44, 5)
const gStaffOrb = new THREE.OctahedronGeometry(0.055, 0)
const gPack = new THREE.BoxGeometry(0.14, 0.16, 0.09)
const gLantern = new THREE.BoxGeometry(0.065, 0.08, 0.065)
const gHpBg = new THREE.PlaneGeometry(0.42, 0.065)
const gHpFg = new THREE.PlaneGeometry(0.38, 0.042)

function noShadow<T extends THREE.Object3D>(m: T): T {
  m.userData.noShadow = true
  return m
}

/** 侵入者（小さめ・くっきりシルエット＋被弾フラッシュ対応）を構築 */
export function buildRaiderVisual(role: RaiderRole): RaiderVisual {
  const root = new THREE.Group()
  const bodyGroup = new THREE.Group()
  root.add(bodyGroup)

  // 個別フラッシュ用に主衣マテリアルだけインスタンス化（破棄時に dispose する）
  const primaryHex =
    role === 'knight'
      ? 0xc8453e
      : role === 'rogue'
        ? 0x3b8658
        : role === 'mage'
          ? 0x4362b8
          : 0xc98a3c
  const mainMat = psx(new THREE.MeshLambertMaterial({ color: primaryHex, flatShading: true }))
  const flashMaterials: THREE.MeshLambertMaterial[] = [mainMat]
  const baseColors: number[] = [primaryHex]

  switch (role) {
    case 'knight': {
      // 鉄の鎧＋赤いマント＋兜＋丸盾＋短剣
      const armor = new THREE.Mesh(gTorsoBox, matSteel)
      armor.position.set(0, 0.19, 0)
      bodyGroup.add(armor)

      const cape = new THREE.Mesh(gTorsoCone, mainMat)
      cape.position.set(-0.04, 0.17, -0.06)
      cape.scale.set(0.85, 0.9, 0.55)
      bodyGroup.add(cape)

      const helm = new THREE.Mesh(gHelm, matSteel)
      helm.position.set(0, 0.39, 0)
      bodyGroup.add(helm)

      const plume = new THREE.Mesh(gPlume, mainMat)
      plume.position.set(0, 0.49, -0.02)
      bodyGroup.add(plume)

      const shield = new THREE.Mesh(gShield, matWood)
      shield.rotation.z = Math.PI / 2
      shield.position.set(-0.15, 0.21, 0.06)
      bodyGroup.add(shield)

      const sword = new THREE.Mesh(gSword, matSteel)
      sword.position.set(0.15, 0.28, 0.06)
      sword.rotation.z = -0.35
      bodyGroup.add(sword)

      const lamp = noShadow(new THREE.Mesh(gLantern, matLantern))
      lamp.position.set(0.08, 0.14, 0.11)
      bodyGroup.add(lamp)
      break
    }

    case 'rogue': {
      // 深緑のフードマント＋二刀ダガー＋背負い袋
      const cloak = new THREE.Mesh(gTorsoCone, mainMat)
      cloak.position.set(0, 0.18, 0)
      bodyGroup.add(cloak)

      const head = new THREE.Mesh(gHead, matShadow)
      head.position.set(0, 0.38, 0)
      bodyGroup.add(head)

      const hood = new THREE.Mesh(gHood, mainMat)
      hood.position.set(-0.02, 0.45, -0.02)
      hood.rotation.z = 0.18
      bodyGroup.add(hood)

      const dagR = new THREE.Mesh(gDagger, matSteel)
      dagR.position.set(0.14, 0.2, 0.08)
      dagR.rotation.z = -0.65
      bodyGroup.add(dagR)

      const dagL = new THREE.Mesh(gDagger, matSteel)
      dagL.position.set(-0.14, 0.18, 0.06)
      dagL.rotation.z = 0.65
      bodyGroup.add(dagL)

      const lamp = noShadow(new THREE.Mesh(gLantern, matLantern))
      lamp.position.set(0.06, 0.16, 0.11)
      bodyGroup.add(lamp)
      break
    }

    case 'mage': {
      // 紺のローブ＋とんがり魔法帽＋光るクリスタル杖
      const robe = new THREE.Mesh(gTorsoCone, mainMat)
      robe.position.set(0, 0.19, 0)
      bodyGroup.add(robe)

      const head = new THREE.Mesh(gHead, matSkin)
      head.position.set(0, 0.37, 0)
      bodyGroup.add(head)

      const brim = new THREE.Mesh(gWizBrim, mainMat)
      brim.position.set(0, 0.44, 0)
      bodyGroup.add(brim)

      const hat = new THREE.Mesh(gWizCone, mainMat)
      hat.position.set(-0.02, 0.56, 0)
      hat.rotation.z = 0.15
      bodyGroup.add(hat)

      const staff = new THREE.Mesh(gStaff, matWood)
      staff.position.set(0.16, 0.26, 0.06)
      staff.rotation.z = -0.14
      bodyGroup.add(staff)

      const orb = noShadow(new THREE.Mesh(gStaffOrb, matArcane))
      orb.position.set(0.19, 0.49, 0.06)
      bodyGroup.add(orb)
      break
    }

    case 'explorer': {
      // 広つば探検帽＋琥珀チュニック＋バックパック＋前に掲げた明るいランタン
      const tunic = new THREE.Mesh(gTorsoBox, mainMat)
      tunic.position.set(0, 0.18, 0)
      bodyGroup.add(tunic)

      const pack = new THREE.Mesh(gPack, matLeather)
      pack.position.set(-0.11, 0.21, -0.05)
      bodyGroup.add(pack)

      const head = new THREE.Mesh(gHead, matSkin)
      head.position.set(0, 0.36, 0)
      bodyGroup.add(head)

      const brim = new THREE.Mesh(gWizBrim, matLeather)
      brim.position.set(0, 0.43, 0)
      bodyGroup.add(brim)

      const crown = new THREE.Mesh(gHelm, matLeather)
      crown.position.set(0, 0.48, 0)
      crown.scale.set(0.85, 0.65, 0.85)
      bodyGroup.add(crown)

      const lamp = noShadow(new THREE.Mesh(gLantern, matLantern))
      lamp.position.set(0.17, 0.27, 0.09)
      lamp.scale.setScalar(1.22)
      bodyGroup.add(lamp)
      break
    }
  }

  // 頭上の極小 HP バー
  const hpBg = noShadow(new THREE.Mesh(gHpBg, matHpBg))
  hpBg.position.set(0, 0.72, 0.08)
  root.add(hpBg)
  const hpBar = noShadow(new THREE.Mesh(gHpFg, matHpFg))
  hpBar.position.set(0, 0.72, 0.09)
  root.add(hpBar)

  return { root, bodyGroup, hpBar, flashMaterials, baseColors }
}

export function disposeRaiderVisual(v: RaiderVisual) {
  v.root.removeFromParent()
  for (const m of v.flashMaterials) m.dispose()
}

export type ResidentKind = 'slime' | 'wisp' | 'sentry' | 'keeper'

/**
 * 部屋に棲む極小モンスター／仕掛け番（主役のジオラマを邪魔しない ~0.35 身長のシャープな造形）
 */
export function buildTinyResident(kind: ResidentKind): THREE.Group {
  const g = new THREE.Group()
  switch (kind) {
    case 'slime': {
      const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), matSlimeBody)
      body.scale.set(1.18, 0.82, 0.95)
      body.position.set(0, 0.11, 0)
      g.add(body)
      const core = noShadow(new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), matSlimeCore))
      core.position.set(0, 0.12, 0.05)
      g.add(core)
      break
    }
    case 'wisp': {
      const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 5), matShadow)
      cloak.position.set(0, 0.24, 0)
      g.add(cloak)
      const eye = noShadow(new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), matArcane))
      eye.position.set(0, 0.32, 0.07)
      g.add(eye)
      break
    }
    case 'sentry': {
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.12), matDarkSteel)
      torso.position.set(0, 0.16, 0)
      g.add(torso)
      const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.085, 0), matBone)
      skull.position.set(0, 0.33, 0)
      g.add(skull)
      const eye = noShadow(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.04), matCrimson))
      eye.position.set(0, 0.34, 0.07)
      g.add(eye)
      const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.48, 5), matSteel)
      spear.position.set(0.13, 0.26, 0.04)
      g.add(spear)
      break
    }
    case 'keeper': {
      const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 5), matLeather)
      cloak.position.set(0, 0.13, 0)
      g.add(cloak)
      const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 0), matGoblin)
      head.position.set(0, 0.29, 0)
      g.add(head)
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.12, 5), matGold)
      hat.position.set(0, 0.38, 0)
      g.add(hat)
      break
    }
  }
  return g
}
