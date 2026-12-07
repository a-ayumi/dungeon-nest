import {
  CHAMBER_SPEC,
  MAX_CHAMBER_LEVEL,
  MAX_FLOORS,
  type ChamberKind,
  type DungeonPolicy,
} from './antNest'

/**
 * 自動セーブ＆オフライン進行モジュール（localStorage・部屋育成・改装対応 v3）。
 * 読み込んだデータは一切信用せず、すべての項目を型・範囲検査して安全に復元する。
 */

const SAVE_KEY = 'dungeon_nest_save_v3'
const VALID_POLICIES: DungeonPolicy[] = ['balanced', 'traps', 'arcane', 'hosp']

export interface ChamberModSave {
  id: number
  kind: ChamberKind
  level: 1 | 2 | 3 | 4 | 5
  guardLevel: 0 | 1 | 2
}

export interface SavePayload {
  v: 3
  seed: number
  policy: DungeonPolicy
  unlockedFloors: number
  gold: number
  totalEnergy: number
  spentEnergy: number
  totalDefeated: number
  dungeonTier: number
  extraChambers: number
  chamberMods: ChamberModSave[]
  savedAt: number
}

function clampInt(v: unknown, lo: number, hi: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback
  return Math.max(lo, Math.min(hi, Math.floor(v)))
}

export function saveGameState(data: SavePayload): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}

export function loadGameState(): SavePayload | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    const raw = window.localStorage.getItem(SAVE_KEY)
    if (!raw || raw.length > 16384) return null
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 3) return null

    const policy = VALID_POLICIES.includes(parsed.policy as DungeonPolicy)
      ? (parsed.policy as DungeonPolicy)
      : 'balanced'

    const totalEnergy = clampInt(parsed.totalEnergy, 0, 10_000_000, 0)
    const spentEnergy = clampInt(parsed.spentEnergy, 0, totalEnergy, 0)

    const chamberMods: ChamberModSave[] = []
    if (Array.isArray(parsed.chamberMods)) {
      for (const item of parsed.chamberMods.slice(0, 48)) {
        if (!item || typeof item !== 'object') continue
        const rec = item as Record<string, unknown>
        const kind = rec.kind as ChamberKind
        if (typeof kind !== 'string' || !(kind in CHAMBER_SPEC)) continue
        chamberMods.push({
          id: clampInt(rec.id, 1, 999, 0),
          kind,
          level: clampInt(rec.level, 1, MAX_CHAMBER_LEVEL, 1) as 1 | 2 | 3 | 4 | 5,
          guardLevel: clampInt(rec.guardLevel, 0, 2, 0) as 0 | 1 | 2,
        })
      }
    }

    return {
      v: 3,
      seed: clampInt(parsed.seed, 1, 999999, 2026),
      policy,
      unlockedFloors: clampInt(parsed.unlockedFloors, 1, MAX_FLOORS, 1),
      gold: clampInt(parsed.gold, 0, 10_000_000, 0),
      totalEnergy,
      spentEnergy,
      totalDefeated: clampInt(parsed.totalDefeated, 0, 1_000_000, 0),
      dungeonTier: clampInt(parsed.dungeonTier, 1, 50, 1),
      extraChambers: clampInt(parsed.extraChambers, 0, 38, 0),
      chamberMods,
      savedAt: clampInt(parsed.savedAt, 0, Date.now() + 60_000, Date.now()),
    }
  } catch {
    return null
  }
}

export function clearGameState() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(SAVE_KEY)
    }
  } catch {
    // ignore storage errors
  }
}

export interface OfflineGain {
  elapsedSec: number
  defeated: number
  energy: number
  gold: number
}

/** 留守の間のオフライン進行を計算（30 秒以上〜最大 8 時間分） */
export function computeOfflineGain(savedAt: number, dungeonTier: number, totalChambers: number): OfflineGain | null {
  const now = Date.now()
  const elapsedSec = Math.floor((now - savedAt) / 1000)
  if (elapsedSec < 30) return null
  const capped = Math.min(elapsedSec, 8 * 3600)
  const rate = (0.08 + totalChambers * 0.008) * (1 + (dungeonTier - 1) * 0.25)
  const defeated = Math.max(1, Math.floor(capped * rate * 0.22))
  const energy = Math.round(defeated * 20)
  const gold = Math.round(defeated * 30)
  return { elapsedSec: capped, defeated, energy, gold }
}
