import './style.css'
import { World } from './world/World'
import {
  CHAMBER_LEVEL_MUL,
  CHAMBER_SPEC,
  CHAMBER_UPGRADE_COST,
  FLOOR_H,
  GUARD_MUL,
  GUARD_UPGRADE_COST,
  MAX_CHAMBER_LEVEL,
  NEST_H,
  NEST_W,
  REMODEL_OPTIONS,
  type ChamberKind,
  type DungeonPolicy,
} from './world/antNest'

const canvas = document.getElementById('canvas') as HTMLCanvasElement
const world = new World()

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v))
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

function onResize() {
  canvas.width = window.innerWidth
  canvas.height = window.innerHeight
}
window.addEventListener('resize', onResize)
onResize()

let zoomed = false
let remodelOpen = false
let targetX = 0
let targetY = -9.2
let targetZoom = 1.0

world.camX = targetX
world.camY = targetY
world.camZoom = targetZoom

const policyBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('#policy-bar button[data-policy]'))
const btnUnlock = document.getElementById('btn-unlock')!
const btnUpgrade = document.getElementById('btn-upgrade')!
const btnZoom = document.getElementById('btn-zoom')!
const btnDig = document.getElementById('btn-dig')!
const btnRegen = document.getElementById('btn-regen')!
const btnQual = document.getElementById('btn-qual')!
const elEnergy = document.getElementById('v-energy')!
const elDefeated = document.getElementById('v-defeated')!
const elGold = document.getElementById('v-gold')!
const elChambers = document.getElementById('v-chambers')!
const elLog = document.getElementById('log-line')!
const elPopups = document.getElementById('fx-popups')!

// 部屋タップ管理パネル
const elRoomPanel = document.getElementById('room-panel')!
const elRpTitle = document.getElementById('rp-title')!
const elRpStats = document.getElementById('rp-stats')!
const btnRpClose = document.getElementById('rp-close')!
const btnRpLvUp = document.getElementById('rp-lvup') as HTMLButtonElement
const btnRpGuard = document.getElementById('rp-guard') as HTMLButtonElement
const btnRpRemodelToggle = document.getElementById('rp-remodel-toggle') as HTMLButtonElement
const elRpRemodelGrid = document.getElementById('rp-remodel-grid')!

// 改装オプションボタンを 1 回だけ安全に DOM 生成（innerHTML 不使用）
const remodelBtns = REMODEL_OPTIONS.map((opt) => {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.dataset.kind = opt.kind
  btn.textContent = `${opt.label} ${opt.cost}G`
  btn.title = `${opt.label}（${opt.tag}）`
  btn.addEventListener('click', () => {
    const ch = world.selectedChamber()
    if (!ch) return
    if (world.remodelChamber(ch.id, opt.kind)) {
      remodelOpen = false
    }
    syncHud()
  })
  elRpRemodelGrid.appendChild(btn)
  return { btn, opt }
})

function applyPolicy(policy: DungeonPolicy) {
  world.setPolicy(policy)
  policyBtns.forEach((b) => b.classList.toggle('active', b.dataset.policy === policy))
  syncHud()
}

policyBtns.forEach((btn) => {
  btn.addEventListener('click', () => applyPolicy(btn.dataset.policy as DungeonPolicy))
})

btnRpClose.addEventListener('click', () => {
  world.selectChamber(null)
  remodelOpen = false
  syncHud()
})

btnRpLvUp.addEventListener('click', () => {
  const ch = world.selectedChamber()
  if (!ch) return
  world.upgradeChamber(ch.id)
  syncHud()
})

btnRpGuard.addEventListener('click', () => {
  const ch = world.selectedChamber()
  if (!ch) return
  world.assignGuard(ch.id)
  syncHud()
})

btnRpRemodelToggle.addEventListener('click', () => {
  remodelOpen = !remodelOpen
  syncRoomPanel()
})

btnUnlock.addEventListener('click', () => {
  const ok = world.unlockNextFloor()
  if (ok && zoomed) {
    targetY = clamp(-(world.nest.unlockedFloors - 0.5) * FLOOR_H, -NEST_H + 2.0, -2.2)
  }
  syncHud()
})

btnZoom.addEventListener('click', () => {
  zoomed = !zoomed
  btnZoom.classList.toggle('active', zoomed)
  btnZoom.textContent = zoomed ? '全体へ' : 'アップ'
  if (zoomed) {
    targetZoom = 0.56
    targetX = 0
    targetY = clamp(-(world.nest.unlockedFloors - 0.5) * FLOOR_H, -NEST_H + 2.0, -2.2)
  } else {
    targetZoom = 1.0
    targetX = 0
    targetY = -9.2
  }
})

btnUpgrade.addEventListener('click', () => {
  world.upgradeDungeon()
  syncHud()
})
btnDig.addEventListener('click', () => {
  world.digOnce()
  syncHud()
})
btnRegen.addEventListener('click', () => {
  world.regenerate()
  elPopups.replaceChildren()
  zoomed = false
  remodelOpen = false
  btnZoom.classList.remove('active')
  btnZoom.textContent = 'アップ'
  targetX = 0
  targetY = -9.2
  targetZoom = 1.0
  syncHud()
})
btnQual.addEventListener('click', () => {
  world.setQuality(!world.highQuality)
  btnQual.textContent = world.highQuality ? '画質:高' : '画質:低'
})

window.addEventListener('beforeunload', () => world.saveNow())
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') world.saveNow()
})

// スマホ親指操作：タップで部屋選択、ドラッグでパン、2 本指ピンチ／ホイールでズーム
const pointers = new Map<number, { x: number; y: number; startX: number; startY: number; moved: boolean }>()
let lastPinchDist = 0

canvas.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false })
  canvas.setPointerCapture(e.pointerId)
  if (pointers.size === 2) {
    const pts = Array.from(pointers.values())
    lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
    pts.forEach((pt) => {
      pt.moved = true
    })
  }
})

canvas.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId)
  if (!prev) return
  const dx = e.clientX - prev.x
  const dy = e.clientY - prev.y
  prev.x = e.clientX
  prev.y = e.clientY
  if (Math.hypot(e.clientX - prev.startX, e.clientY - prev.startY) > 8) {
    prev.moved = true
  }

  if (pointers.size === 2) {
    const pts = Array.from(pointers.values())
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
    if (lastPinchDist > 0 && dist > 0) {
      targetZoom = clamp(targetZoom * (lastPinchDist / dist), 0.38, 1.25)
    }
    lastPinchDist = dist
    return
  }

  if (prev.moved) {
    targetX = clamp(targetX - dx * 0.022 * targetZoom, -NEST_W * 0.42, NEST_W * 0.42)
    targetY = clamp(targetY + dy * 0.028 * targetZoom, -NEST_H + 1.2, -0.8)
  }
})

function endPointer(e: PointerEvent) {
  const info = pointers.get(e.pointerId)
  pointers.delete(e.pointerId)
  if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
  if (pointers.size < 2) lastPinchDist = 0

  if (e.type === 'pointerup' && info && !info.moved && pointers.size === 0) {
    const hit = world.hitTestChamber(e.clientX, e.clientY)
    if (hit) {
      if (world.selectedChamberId === hit.id) {
        world.selectChamber(null)
        remodelOpen = false
      } else {
        world.selectChamber(hit.id)
        remodelOpen = false
      }
    } else {
      world.selectChamber(null)
      remodelOpen = false
    }
    syncHud()
  }
}
canvas.addEventListener('pointerup', endPointer)
canvas.addEventListener('pointercancel', endPointer)

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault()
    targetZoom = clamp(targetZoom * (1 + Math.sign(e.deltaY) * 0.08), 0.38, 1.25)
  },
  { passive: false },
)

function flushPopups() {
  const list = world.drainPopups()
  if (!list.length) return
  const w = window.innerWidth
  const h = window.innerHeight
  for (const p of list) {
    const { sx, sy } = world.renderer2d.worldToScreen(p.x, p.y)
    if (sx < 16 || sx > w - 16 || sy < 44 || sy > h - 120) continue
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

function syncRoomPanel() {
  const ch = world.selectedChamber()
  if (!ch) {
    elRoomPanel.classList.add('hidden')
    return
  }
  elRoomPanel.classList.remove('hidden')
  const spec = CHAMBER_SPEC[ch.kind]
  const gold = world.raiders.totalGold
  const pct = Math.round(CHAMBER_LEVEL_MUL[ch.level] * GUARD_MUL[ch.guardLevel] * 100)
  const guardLabel = ch.guardLevel === 2 ? '♛熟練番人' : ch.guardLevel === 1 ? '番人あり' : '番人なし'
  elRpTitle.textContent = `B${ch.floor}F ${spec.name} Lv.${ch.level}`
  elRpStats.textContent = `倍率${pct}%・撃退${ch.kills}・${guardLabel}`

  // 直接 LvUP ボタン
  if (ch.kind === 'entrance') {
    btnRpLvUp.textContent = '入口は固定'
    btnRpLvUp.disabled = true
    btnRpLvUp.classList.remove('ready')
  } else if (ch.level >= MAX_CHAMBER_LEVEL) {
    btnRpLvUp.textContent = `Lv.${MAX_CHAMBER_LEVEL} MAX`
    btnRpLvUp.disabled = true
    btnRpLvUp.classList.remove('ready')
  } else {
    const cost = CHAMBER_UPGRADE_COST[ch.level]
    btnRpLvUp.textContent = `LvUP ${cost}G`
    btnRpLvUp.disabled = false
    btnRpLvUp.classList.toggle('ready', gold >= cost)
  }

  // 番人配置 / 熟練化ボタン
  const canManage = ch.kind !== 'entrance' && ch.kind !== 'core'
  if (!canManage) {
    btnRpGuard.textContent = '番人不可'
    btnRpGuard.disabled = true
    btnRpGuard.classList.remove('ready')
  } else if (ch.guardLevel >= 2) {
    btnRpGuard.textContent = '♛番人MAX'
    btnRpGuard.disabled = true
    btnRpGuard.classList.remove('ready')
  } else {
    const gCost = GUARD_UPGRADE_COST[ch.guardLevel]
    btnRpGuard.textContent = ch.guardLevel === 0 ? `番人配置 ${gCost}G` : `番人熟練 ${gCost}G`
    btnRpGuard.disabled = false
    btnRpGuard.classList.toggle('ready', gold >= gCost)
  }

  // 改装トグル＆一覧
  btnRpRemodelToggle.disabled = !canManage
  btnRpRemodelToggle.classList.toggle('active', canManage && remodelOpen)
  btnRpRemodelToggle.textContent = canManage && remodelOpen ? '改装 ▴' : '改装 ▾'
  elRpRemodelGrid.classList.toggle('hidden', !canManage || !remodelOpen)

  if (canManage && remodelOpen) {
    for (const { btn, opt } of remodelBtns) {
      const isCur = ch.kind === opt.kind
      btn.classList.toggle('current', isCur)
      btn.classList.toggle('ready', !isCur && gold >= opt.cost)
      btn.disabled = isCur
    }
  }
}

function syncHud() {
  const s = world.snapshot()
  elEnergy.textContent = String(s.energy)
  elDefeated.textContent = String(s.defeated)
  elGold.textContent = String(s.gold)
  elChambers.textContent = `${s.floorLabel}・${s.chambers}室`
  elLog.textContent = s.lastLog
  if (s.nextFloorLabel && s.nextFloorCost !== null) {
    btnUnlock.textContent = `${s.nextFloorLabel}解放 ${s.nextFloorCost}G`
    btnUnlock.classList.toggle('ready', s.gold >= s.nextFloorCost)
    btnUnlock.classList.remove('maxed')
  } else {
    btnUnlock.textContent = '全層解放済'
    btnUnlock.classList.remove('ready')
    btnUnlock.classList.add('maxed')
  }
  btnUpgrade.textContent = `強化T${s.dungeonTier} ${s.upgradeCost}G`
  btnUpgrade.classList.toggle('ready', s.gold >= s.upgradeCost)
  policyBtns.forEach((b) => b.classList.toggle('active', b.dataset.policy === s.policy))
  syncRoomPanel()
}

const api = {
  world,
  state: () => world.snapshot(),
  setPolicy: (policy: DungeonPolicy) => {
    applyPolicy(policy)
    world.render(canvas, 0.016)
  },
  selectRoom: (id: number | null, openRemodel = false) => {
    world.selectChamber(id)
    remodelOpen = openRemodel
    syncHud()
    world.render(canvas, 0.016)
    return world.selectedChamber()
  },
  upgradeRoom: (id: number) => {
    const ok = world.upgradeChamber(id)
    syncHud()
    world.render(canvas, 0.016)
    return { ok, chamber: world.nest.chamberById(id), state: world.snapshot() }
  },
  assignGuard: (id: number) => {
    const ok = world.assignGuard(id)
    syncHud()
    world.render(canvas, 0.016)
    return { ok, chamber: world.nest.chamberById(id), state: world.snapshot() }
  },
  remodelRoom: (id: number, kind: ChamberKind) => {
    const ok = world.remodelChamber(id, kind)
    remodelOpen = false
    syncHud()
    world.render(canvas, 0.016)
    return { ok, chamber: world.nest.chamberById(id), state: world.snapshot() }
  },
  unlockFloor: () => {
    const ok = world.unlockNextFloor()
    if (ok && zoomed) {
      targetY = clamp(-(world.nest.unlockedFloors - 0.5) * FLOOR_H, -NEST_H + 2.0, -2.2)
      world.camY = targetY
    }
    syncHud()
    world.render(canvas, 0.016)
    return { ok, state: world.snapshot() }
  },
  upgrade: () => {
    const ok = world.upgradeDungeon()
    syncHud()
    world.render(canvas, 0.016)
    return { ok, state: world.snapshot() }
  },
  clearSave: () => world.clearSave(),
  setCamera: (_azDeg: number, _elDeg: number, zoom = 1.0, y = -9.2) => {
    targetZoom = zoom
    targetX = 0
    targetY = y
    world.camX = 0
    world.camY = y
    world.camZoom = zoom
    world.render(canvas, 0.016)
  },
  regenerate: (seed?: number) => {
    world.regenerate(seed)
    elPopups.replaceChildren()
    remodelOpen = false
    syncHud()
    world.render(canvas, 0.016)
    return world.snapshot()
  },
  dig: (n = 1) => {
    for (let i = 0; i < n; i++) world.digOnce()
    syncHud()
    world.render(canvas, 0.016)
    return world.snapshot()
  },
  step: (dt: number, n = 1) => {
    for (let i = 0; i < n; i++) world.update(dt)
    syncHud()
    world.render(canvas, 0.016)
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

  const k = Math.min(1, rawDt * 12)
  world.camX = lerp(world.camX, targetX, k)
  world.camY = lerp(world.camY, targetY, k)
  world.camZoom = lerp(world.camZoom, targetZoom, k)

  world.update(rawDt)
  world.render(canvas, rawDt)
  flushPopups()

  hudT += rawDt
  if (hudT >= 0.2) {
    hudT = 0
    syncHud()
  }
}
syncHud()
requestAnimationFrame(loop)
