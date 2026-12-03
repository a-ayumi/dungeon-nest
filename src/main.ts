import * as THREE from 'three'
import './style.css'
import { World } from './world/World'
import type { Policy } from './world/dungeonGrid'
import type { CutMode } from './world/dungeonMesh'
import type { Era } from './world/eras'

const canvas = document.getElementById('canvas') as HTMLCanvasElement
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.BasicShadowMap
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.setPixelRatio(1)

const world = new World()

// 画面リサイズ対応（キャンバスを低解像度ドットの整数倍感でくっきり表示）
function onResize() {
  const w = window.innerWidth
  const h = window.innerHeight
  world.diorama.resize(w, h)
  // 内部バッファは低解像度 RT の 2 倍（Nearest で拡大されるため軽く、スマホでも発熱しにくい）
  renderer.setSize(world.diorama.resW * 2, world.diorama.resH * 2, false)
}
window.addEventListener('resize', onResize)
onResize()

// カメラの目標角度（スムーズに補間して色んな角度から気持ちよく眺められる）
let targetAz = Math.PI / 4
let targetEl = THREE.MathUtils.degToRad(24)
let viewPreset = 0
const VIEW_PRESETS: { label: string; elDeg: number; targetY: number; zoom: number }[] = [
  { label: 'ななめ', elDeg: 24, targetY: -1.6, zoom: 1.08 },
  { label: '横断面', elDeg: 9, targetY: -2.6, zoom: 0.96 },
  { label: '見下ろし', elDeg: 44, targetY: -0.6, zoom: 1.15 },
]

// ドラッグ回転（水平 360°・垂直仰角）＋ホイールズーム
let dragging = false
let lastX = 0
let lastY = 0
canvas.addEventListener('pointerdown', (e) => {
  dragging = true
  lastX = e.clientX
  lastY = e.clientY
  canvas.setPointerCapture(e.pointerId)
})
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return
  const dx = e.clientX - lastX
  const dy = e.clientY - lastY
  lastX = e.clientX
  lastY = e.clientY
  targetAz -= dx * 0.009
  targetEl = THREE.MathUtils.clamp(targetEl + dy * 0.006, THREE.MathUtils.degToRad(6), THREE.MathUtils.degToRad(56))
})
canvas.addEventListener('pointerup', (e) => {
  dragging = false
  if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
})
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault()
    world.camZoom = THREE.MathUtils.clamp(world.camZoom * (1 + Math.sign(e.deltaY) * 0.08), 0.55, 1.75)
  },
  { passive: false },
)

// HUD ボタン接続
const elGold = document.getElementById('v-gold')!
const elDp = document.getElementById('v-dp')!
const elEra = document.getElementById('v-era')!
const elRooms = document.getElementById('v-rooms')!
const elWorkers = document.getElementById('v-workers')!
const elLog = document.getElementById('log-line')!
const btnView = document.getElementById('btn-view')!
const btnCut = document.getElementById('btn-cut')!
const btnQual = document.getElementById('btn-qual')!

document.getElementById('btn-rot-l')!.addEventListener('click', () => {
  targetAz -= Math.PI / 4
})
document.getElementById('btn-rot-r')!.addEventListener('click', () => {
  targetAz += Math.PI / 4
})
btnView.addEventListener('click', () => {
  viewPreset = (viewPreset + 1) % VIEW_PRESETS.length
  const p = VIEW_PRESETS[viewPreset]
  targetEl = THREE.MathUtils.degToRad(p.elDeg)
  world.camTarget.y = p.targetY
  world.camZoom = p.zoom
  btnView.textContent = p.label
})

const CUT_MODES: { id: CutMode; label: string }[] = [
  { id: 'auto', label: '断面:自動' },
  { id: 'open', label: '断面:全開' },
  { id: 'box', label: '断面:箱' },
]
let cutIdx = 0
btnCut.addEventListener('click', () => {
  cutIdx = (cutIdx + 1) % CUT_MODES.length
  world.setCutMode(CUT_MODES[cutIdx].id)
  btnCut.textContent = CUT_MODES[cutIdx].label
})

btnQual.addEventListener('click', () => {
  world.setQuality(!world.highQuality)
  btnQual.textContent = world.highQuality ? '画質:高' : '画質:低'
})

const policyBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('#policy-bar button'))
policyBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const p = btn.dataset.policy as Policy
    world.setPolicy(p)
    policyBtns.forEach((b) => b.classList.toggle('active', b === btn))
  })
})

function syncHud() {
  const s = world.snapshot()
  elGold.textContent = String(s.gold)
  elDp.textContent = String(s.dp)
  elEra.textContent = s.eraName
  elRooms.textContent = String(s.rooms)
  elWorkers.textContent = String(s.workers)
  elLog.textContent = s.lastLog
}

// デバッグ・確認スクリプト用の入口（window.__dungeon）
const api = {
  world,
  state: () => world.snapshot(),
  setPolicy: (p: Policy) => {
    world.setPolicy(p)
    policyBtns.forEach((b) => b.classList.toggle('active', b.dataset.policy === p))
    syncHud()
  },
  setCamera: (azDeg: number, elDeg: number, zoom = 1.05, targetY = -1.6) => {
    targetAz = THREE.MathUtils.degToRad(azDeg)
    targetEl = THREE.MathUtils.degToRad(elDeg)
    world.diorama.setAngles(targetAz, targetEl)
    world.camZoom = zoom
    world.camTarget.y = targetY
    world.render(renderer, 0.016)
  },
  setCutMode: (m: CutMode) => {
    world.setCutMode(m)
    const found = CUT_MODES.findIndex((x) => x.id === m)
    if (found >= 0) {
      cutIdx = found
      btnCut.textContent = CUT_MODES[cutIdx].label
    }
    world.render(renderer, 0.016)
  },
  setQuality: (high: boolean) => {
    world.setQuality(high)
    btnQual.textContent = high ? '画質:高' : '画質:低'
  },
  setCastle: (era: Era, rooms: number) => {
    world.setCastleForPreview(era, rooms)
    syncHud()
    world.render(renderer, 0.016)
  },
  /** 描画なしで早送りする（例：step(0.1, 600) = 60 秒早送り） */
  step: (dt: number, n = 1) => {
    for (let i = 0; i < n; i++) world.update(dt)
    syncHud()
    world.render(renderer, 0.016)
    return world.snapshot()
  },
}
;(window as unknown as { __dungeon: typeof api }).__dungeon = api

// メインループ（フレーム制限：高画質 60fps / 低画質 30fps）
let lastTs = performance.now()
let hudT = 0
function loop(now: number) {
  requestAnimationFrame(loop)
  const rawDt = Math.min(0.1, (now - lastTs) / 1000)
  const minInterval = world.highQuality ? 0.015 : 0.032
  if (rawDt < minInterval) return
  lastTs = now

  // カメラの滑らかな補間
  const az = THREE.MathUtils.lerp(world.diorama.azimuth, targetAz, Math.min(1, rawDt * 9))
  const el = THREE.MathUtils.lerp(world.diorama.elevation, targetEl, Math.min(1, rawDt * 9))
  world.diorama.setAngles(az, el)

  world.update(rawDt)
  world.render(renderer, rawDt)

  hudT += rawDt
  if (hudT >= 0.2) {
    hudT = 0
    syncHud()
  }
}
syncHud()
requestAnimationFrame(loop)
