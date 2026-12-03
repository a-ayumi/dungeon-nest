import * as THREE from 'three'
import './style.css'
import { World } from './world/World'
import type { Policy } from './world/dungeonGrid'
import type { Era } from './world/eras'

const canvas = document.getElementById('canvas') as HTMLCanvasElement
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.BasicShadowMap
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.setPixelRatio(1)

const world = new World()

function onResize() {
  const w = window.innerWidth
  const h = window.innerHeight
  world.diorama.resize(w, h)
  renderer.setSize(world.diorama.resW * 2, world.diorama.resH * 2, false)
}
window.addEventListener('resize', onResize)
onResize()

type ViewMode = 'all' | 'nest' | 'surface'
let viewMode: ViewMode = 'all'

const PRESETS: Record<ViewMode, { azDeg: number; elDeg: number; y: number; z: number; zoom: number }> = {
  // 全体：スマホ縦画面で上 1/3 に PULSAR の森＆城、下 2/3 に 5 階層アリの巣全体がクッキリ収まる
  all: { azDeg: 10, elDeg: 10, y: -3.2, z: -0.6, zoom: 1.0 },
  // 地下アップ：ほぼ正面からアリの巣の穴とちび魔物たちを大きく眺める（上下スワイプで B1F〜B5F を移動）
  nest: { azDeg: 6, elDeg: 6, y: -4.4, z: 0.0, zoom: 0.64 },
  // 地上：PULSAR そのままの斜め見下ろしで森と城を 360° 回転鑑賞
  surface: { azDeg: 32, elDeg: 32, y: 1.3, z: -3.4, zoom: 0.72 },
}

let targetAz = THREE.MathUtils.degToRad(PRESETS.all.azDeg)
let targetEl = THREE.MathUtils.degToRad(PRESETS.all.elDeg)
let targetY = PRESETS.all.y
let targetZ = PRESETS.all.z
let targetZoom = PRESETS.all.zoom

world.diorama.setAngles(targetAz, targetEl)
world.camTarget.set(0, targetY, targetZ)
world.camZoom = targetZoom

function applyView(mode: ViewMode, instant = false) {
  viewMode = mode
  const p = PRESETS[mode]
  targetAz = THREE.MathUtils.degToRad(p.azDeg)
  targetEl = THREE.MathUtils.degToRad(p.elDeg)
  targetY = p.y
  targetZ = p.z
  targetZoom = p.zoom
  viewBtns.forEach((b) => b.classList.toggle('active', b.dataset.view === mode))
  if (instant) {
    world.diorama.setAngles(targetAz, targetEl)
    world.camTarget.set(0, targetY, targetZ)
    world.camZoom = targetZoom
  }
}

// スマホ親指操作：
// - 全体 / 地下アップ：上下スワイプで地上⇄地下深層をスクロール、左右スワイプで ±36° 立体首振り
// - 地上ビュー：左右スワイプで 360° 自由回転、上下スワイプで仰角変更
// - 2 本指ピンチ（PC はホイール）：ズーム
const pointers = new Map<number, { x: number; y: number }>()
let lastPinchDist = 0

canvas.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  canvas.setPointerCapture(e.pointerId)
  if (pointers.size === 2) {
    const pts = Array.from(pointers.values())
    lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
  }
})

canvas.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId)
  if (!prev) return
  const dx = e.clientX - prev.x
  const dy = e.clientY - prev.y
  prev.x = e.clientX
  prev.y = e.clientY

  if (pointers.size === 2) {
    const pts = Array.from(pointers.values())
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
    if (lastPinchDist > 0 && dist > 0) {
      targetZoom = THREE.MathUtils.clamp(targetZoom * (lastPinchDist / dist), 0.45, 1.45)
    }
    lastPinchDist = dist
    return
  }

  if (viewMode === 'surface') {
    targetAz -= dx * 0.009
    targetEl = THREE.MathUtils.clamp(targetEl + dy * 0.006, THREE.MathUtils.degToRad(14), THREE.MathUtils.degToRad(52))
  } else {
    // アリの巣が見やすい範囲（±38°）で立体的に首振り + 上下スクロールで地層を移動
    targetAz = THREE.MathUtils.clamp(targetAz - dx * 0.006, THREE.MathUtils.degToRad(-38), THREE.MathUtils.degToRad(38))
    targetY = THREE.MathUtils.clamp(targetY + dy * 0.025 * targetZoom, -9.2, 2.2)
  }
})

function endPointer(e: PointerEvent) {
  pointers.delete(e.pointerId)
  if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
  if (pointers.size < 2) lastPinchDist = 0
}
canvas.addEventListener('pointerup', endPointer)
canvas.addEventListener('pointercancel', endPointer)

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault()
    targetZoom = THREE.MathUtils.clamp(targetZoom * (1 + Math.sign(e.deltaY) * 0.08), 0.45, 1.45)
  },
  { passive: false },
)

// HUD 要素
const elGold = document.getElementById('v-gold')!
const elDp = document.getElementById('v-dp')!
const elEra = document.getElementById('v-era')!
const elRooms = document.getElementById('v-rooms')!
const elWorkers = document.getElementById('v-workers')!
const elLog = document.getElementById('log-line')!
const btnQual = document.getElementById('btn-qual')!

const viewBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('#view-bar button[data-view]'))
viewBtns.forEach((btn) => {
  btn.addEventListener('click', () => applyView(btn.dataset.view as ViewMode))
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

// デバッグ入口
const api = {
  world,
  state: () => world.snapshot(),
  setPolicy: (p: Policy) => {
    world.setPolicy(p)
    policyBtns.forEach((b) => b.classList.toggle('active', b.dataset.policy === p))
    syncHud()
  },
  setView: (mode: ViewMode) => {
    applyView(mode, true)
    world.render(renderer, 0.016)
  },
  setCamera: (azDeg: number, elDeg: number, zoom = 1.0, y = -3.2, z = -0.6) => {
    targetAz = THREE.MathUtils.degToRad(azDeg)
    targetEl = THREE.MathUtils.degToRad(elDeg)
    targetZoom = zoom
    targetY = y
    targetZ = z
    world.diorama.setAngles(targetAz, targetEl)
    world.camTarget.set(0, y, z)
    world.camZoom = zoom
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
  step: (dt: number, n = 1) => {
    for (let i = 0; i < n; i++) world.update(dt)
    syncHud()
    world.render(renderer, 0.016)
    return world.snapshot()
  },
}
;(window as unknown as { __dungeon: typeof api }).__dungeon = api

let lastTs = performance.now()
let hudT = 0
function loop(now: number) {
  requestAnimationFrame(loop)
  const rawDt = Math.min(0.1, (now - lastTs) / 1000)
  const minInterval = world.highQuality ? 0.015 : 0.032
  if (rawDt < minInterval) return
  lastTs = now

  const k = Math.min(1, rawDt * 10)
  const az = THREE.MathUtils.lerp(world.diorama.azimuth, targetAz, k)
  const el = THREE.MathUtils.lerp(world.diorama.elevation, targetEl, k)
  world.diorama.setAngles(az, el)
  world.camTarget.y = THREE.MathUtils.lerp(world.camTarget.y, targetY, k)
  world.camTarget.z = THREE.MathUtils.lerp(world.camTarget.z, targetZ, k)
  world.camZoom = THREE.MathUtils.lerp(world.camZoom, targetZoom, k)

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
