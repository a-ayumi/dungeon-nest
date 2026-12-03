import * as THREE from 'three'
import './style.css'
import { World } from './world/World'
import { NEST_H } from './world/antNest'

const canvas = document.getElementById('canvas') as HTMLCanvasElement
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
renderer.shadowMap.enabled = false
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

type ViewMode = 'all' | 'zoom'
const PRESETS: Record<ViewMode, { azDeg: number; elDeg: number; y: number; zoom: number }> = {
  all: { azDeg: 8, elDeg: 6, y: -NEST_H * 0.49, zoom: 1.0 },
  zoom: { azDeg: 10, elDeg: 5, y: -5.4, zoom: 0.54 },
}

let targetAz = THREE.MathUtils.degToRad(PRESETS.all.azDeg)
let targetEl = THREE.MathUtils.degToRad(PRESETS.all.elDeg)
let targetY = PRESETS.all.y
let targetZoom = PRESETS.all.zoom

world.diorama.setAngles(targetAz, targetEl)
world.camTarget.set(0, targetY, 0)
world.camZoom = targetZoom

const btnAll = document.getElementById('btn-all')!
const btnZoom = document.getElementById('btn-zoom')!
const btnDig = document.getElementById('btn-dig')!
const btnRegen = document.getElementById('btn-regen')!
const btnQual = document.getElementById('btn-qual')!
const elChambers = document.getElementById('v-chambers')!
const elTunnels = document.getElementById('v-tunnels')!
const elSeed = document.getElementById('v-seed')!
const elLog = document.getElementById('log-line')!

function applyView(mode: ViewMode, instant = false) {
  const p = PRESETS[mode]
  targetAz = THREE.MathUtils.degToRad(p.azDeg)
  targetEl = THREE.MathUtils.degToRad(p.elDeg)
  targetY = p.y
  targetZoom = p.zoom
  btnAll.classList.toggle('active', mode === 'all')
  btnZoom.classList.toggle('active', mode === 'zoom')
  if (instant) {
    world.diorama.setAngles(targetAz, targetEl)
    world.camTarget.set(0, targetY, 0)
    world.camZoom = targetZoom
  }
}

btnAll.addEventListener('click', () => applyView('all'))
btnZoom.addEventListener('click', () => applyView('zoom'))
btnDig.addEventListener('click', () => {
  world.digOnce()
  syncHud()
})
btnRegen.addEventListener('click', () => {
  world.regenerate()
  syncHud()
})
btnQual.addEventListener('click', () => {
  world.setQuality(!world.highQuality)
  btnQual.textContent = world.highQuality ? '画質:高' : '画質:低'
})

// スマホ親指操作：上下スワイプで深さスクロール、左右スワイプで ±34° の 3D 立体首振り、2 本指ピンチでズーム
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
      targetZoom = THREE.MathUtils.clamp(targetZoom * (lastPinchDist / dist), 0.4, 1.35)
    }
    lastPinchDist = dist
    return
  }

  targetAz = THREE.MathUtils.clamp(targetAz - dx * 0.006, THREE.MathUtils.degToRad(-34), THREE.MathUtils.degToRad(34))
  targetY = THREE.MathUtils.clamp(targetY + dy * 0.028 * targetZoom, -NEST_H + 1.5, -1.2)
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
    targetZoom = THREE.MathUtils.clamp(targetZoom * (1 + Math.sign(e.deltaY) * 0.08), 0.4, 1.35)
  },
  { passive: false },
)

function syncHud() {
  const s = world.snapshot()
  elChambers.textContent = String(s.chambers)
  elTunnels.textContent = String(s.tunnels)
  elSeed.textContent = String(s.seed)
  elLog.textContent = s.lastLog
}

// デバッグ入口
const api = {
  world,
  state: () => world.snapshot(),
  setView: (mode: ViewMode) => {
    applyView(mode, true)
    world.render(renderer, 0.016)
  },
  setCamera: (azDeg: number, elDeg: number, zoom = 1.0, y = -NEST_H * 0.49) => {
    targetAz = THREE.MathUtils.degToRad(azDeg)
    targetEl = THREE.MathUtils.degToRad(elDeg)
    targetZoom = zoom
    targetY = y
    world.diorama.setAngles(targetAz, targetEl)
    world.camTarget.set(0, y, 0)
    world.camZoom = zoom
    world.render(renderer, 0.016)
  },
  regenerate: (seed?: number) => {
    world.regenerate(seed)
    syncHud()
    world.render(renderer, 0.016)
    return world.snapshot()
  },
  dig: (n = 1) => {
    for (let i = 0; i < n; i++) world.digOnce()
    syncHud()
    world.render(renderer, 0.016)
    return world.snapshot()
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
  world.camZoom = THREE.MathUtils.lerp(world.camZoom, targetZoom, k)

  world.update(rawDt)
  world.render(renderer, rawDt)

  hudT += rawDt
  if (hudT >= 0.25) {
    hudT = 0
    syncHud()
  }
}
syncHud()
requestAnimationFrame(loop)
