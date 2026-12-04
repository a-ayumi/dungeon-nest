import * as THREE from 'three'
import './style.css'
import { World } from './world/World'
import { NEST_H, type DungeonPolicy } from './world/antNest'
import type { LayerView } from './world/antNestMesh'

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

let zoomed = false
let targetAz = THREE.MathUtils.degToRad(10)
let targetEl = THREE.MathUtils.degToRad(6)
let targetY = -NEST_H * 0.49
let targetZoom = 1.0

world.diorama.setAngles(targetAz, targetEl)
world.camTarget.set(0, targetY, 0)
world.camZoom = targetZoom

const policyBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('#policy-bar button[data-policy]'))
const layerBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('#layer-bar button[data-layer]'))
const btnZoom = document.getElementById('btn-zoom')!
const btnDig = document.getElementById('btn-dig')!
const btnRegen = document.getElementById('btn-regen')!
const btnQual = document.getElementById('btn-qual')!
const elEnergy = document.getElementById('v-energy')!
const elDefeated = document.getElementById('v-defeated')!
const elGold = document.getElementById('v-gold')!
const elChambers = document.getElementById('v-chambers')!
const elLog = document.getElementById('log-line')!

function applyPolicy(policy: DungeonPolicy) {
  world.setPolicy(policy)
  policyBtns.forEach((b) => b.classList.toggle('active', b.dataset.policy === policy))
  syncHud()
}

policyBtns.forEach((btn) => {
  btn.addEventListener('click', () => applyPolicy(btn.dataset.policy as DungeonPolicy))
})

function applyLayer(view: LayerView) {
  world.setLayerView(view)
  layerBtns.forEach((b) => b.classList.toggle('active', b.dataset.layer === view))
  syncHud()
}

layerBtns.forEach((btn) => {
  btn.addEventListener('click', () => applyLayer(btn.dataset.layer as LayerView))
})

btnZoom.addEventListener('click', () => {
  zoomed = !zoomed
  btnZoom.classList.toggle('active', zoomed)
  btnZoom.textContent = zoomed ? '全体へ' : 'アップ'
  if (zoomed) {
    targetZoom = 0.56
    targetY = -6.0
  } else {
    targetZoom = 1.0
    targetY = -NEST_H * 0.49
  }
})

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

// スマホ親指操作：上下スワイプで深さスクロール、左右スワイプで ±36° 立体首振り、2 本指ピンチでズーム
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

  targetAz = THREE.MathUtils.clamp(targetAz - dx * 0.006, THREE.MathUtils.degToRad(-36), THREE.MathUtils.degToRad(36))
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

const elPopups = document.getElementById('fx-popups')!
const projVec = new THREE.Vector3()

function flushPopups() {
  const list = world.drainPopups()
  if (!list.length) return
  const wantLayer: 0 | 1 = world.nestMesh.layerView === 'front' ? 0 : 1
  const w = window.innerWidth
  const h = window.innerHeight
  world.diorama.cam.updateMatrixWorld()
  for (const p of list) {
    if (p.layer !== wantLayer) continue
    projVec.set(p.x, p.y, p.z).project(world.diorama.cam)
    const sx = (projVec.x * 0.5 + 0.5) * w
    const sy = (-projVec.y * 0.5 + 0.5) * h
    if (sx < 16 || sx > w - 16 || sy < 48 || sy > h - 120) continue
    const el = document.createElement('div')
    el.className = p.big ? 'fx-pop big' : 'fx-pop'
    el.textContent = p.text
    el.style.left = `${Math.round(sx)}px`
    el.style.top = `${Math.round(sy)}px`
    el.style.color = p.color
    el.addEventListener('animationend', () => el.remove(), { once: true })
    elPopups.appendChild(el)
    while (elPopups.childElementCount > 10) {
      elPopups.firstElementChild?.remove()
    }
  }
}

function syncHud() {
  const s = world.snapshot()
  elEnergy.textContent = String(s.energy)
  elDefeated.textContent = String(s.defeated)
  elGold.textContent = String(s.gold)
  elChambers.textContent = `${s.frontChambers}+${s.backChambers}`
  elLog.textContent = s.lastLog
}

const api = {
  world,
  state: () => world.snapshot(),
  setPolicy: (policy: DungeonPolicy) => {
    applyPolicy(policy)
    world.render(renderer, 0.016)
  },
  setLayer: (view: LayerView) => {
    applyLayer(view)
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
    elPopups.replaceChildren()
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
    flushPopups()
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
  flushPopups()

  hudT += rawDt
  if (hudT >= 0.2) {
    hudT = 0
    syncHud()
  }
}
syncHud()
requestAnimationFrame(loop)
