/**
 * 2D ピクセルアート・スプライト集（手打ちドット絵パターン＋キャッシュ）。
 *
 * - 侵入者 4 種（騎士・盗賊・魔導士・探検家）：10×13〜11×13 px・2 フレーム歩行＋被弾白フラッシュ版
 * - 部屋の極小番人 4 種（スライム・影ウィスプ・骸骨衛兵・店主）：8×9 px・2 フレーム待機
 * - すべて 1px 暗色アウトライン付きで、暗い洞窟内でも一目でキャラが識別できる！
 */

export type RaiderRole = 'knight' | 'rogue' | 'mage' | 'explorer' | 'goldHero'
export type ResidentKind = 'slime' | 'wisp' | 'sentry' | 'keeper'

export interface RaiderRoleSpec {
  label: string
  hp: number
  speed: number
  reward: number
  goldDrop: number
  isRare?: boolean
}

export const RAIDER_ROLE_SPEC: Record<RaiderRole, RaiderRoleSpec> = {
  knight: { label: '騎士', hp: 96, speed: 1.48, reward: 36, goldDrop: 14 },
  rogue: { label: '盗賊', hp: 64, speed: 1.98, reward: 28, goldDrop: 18 },
  mage: { label: '魔導士', hp: 70, speed: 1.62, reward: 40, goldDrop: 12 },
  explorer: { label: '探検家', hp: 78, speed: 1.72, reward: 32, goldDrop: 22 },
  goldHero: { label: '黄金勇者', hp: 135, speed: 1.56, reward: 72, goldDrop: 85, isRare: true },
}

export interface SpritePair {
  frames: HTMLCanvasElement[]
  flashFrames: HTMLCanvasElement[]
  w: number
  h: number
}

const PAL: Record<string, string> = {
  '.': '',
  k: '#171117', // 黒アウトライン
  w: '#fff6e4', // ハイライト白
  s: '#c8d4e0', // 銀・鉄明
  S: '#7b8798', // 鉄暗
  d: '#464d5e', // 濃鉄
  r: '#e04842', // 赤マント・羽根
  R: '#992828', // 暗赤
  g: '#4da866', // 深緑フード
  G: '#2c6842', // 暗緑
  b: '#5278e0', // 魔法帽青
  B: '#2d3f88', // 紺ローブ
  c: '#7cf4ff', // 魔法シアン
  y: '#ffd858', // 金・ランタン明
  Y: '#c8882c', // 琥珀・革明
  o: '#8c542c', // 茶革・木
  O: '#543018', // 暗木
  p: '#f4cea8', // 肌色
  e: '#ff5268', // 深紅の目
  m: '#66f26e', // スライム明
  M: '#34a848', // スライム暗
  l: '#caff98', // スライム光沢
  v: '#a878ff', // 紫マント・魔力
  V: '#482d6b', // 暗紫
  h: '#e8dec8', // 骨・白髪
  q: '#5f9a46', // ゴブリン肌
}

function bakePattern(rows: string[], flash = false): HTMLCanvasElement {
  const h = rows.length
  const w = rows[0].length
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  for (let y = 0; y < h; y++) {
    const row = rows[y]
    for (let x = 0; x < w; x++) {
      const ch = row[x]
      const col = PAL[ch]
      if (!col) continue
      ctx.fillStyle = flash ? (ch === 'k' ? '#ffd6a8' : '#ffffff') : col
      ctx.fillRect(x, y, 1, 1)
    }
  }
  return c
}

function makeSprite(f0: string[], f1: string[]): SpritePair {
  return {
    frames: [bakePattern(f0, false), bakePattern(f1, false)],
    flashFrames: [bakePattern(f0, true), bakePattern(f1, true)],
    w: f0[0].length,
    h: f0.length,
  }
}

// ─── 侵入者 4 種（右向き基準・11×13 px） ───

const KNIGHT_0 = [
  '....krrk...',
  '...krssrk..',
  '...kswwsk..',
  '...kskksk.k',
  '..kRssssksk',
  '.kRkoYYoksk',
  '.kRkoYookk.',
  '.kRksSSsk..',
  '..kkSddSk..',
  '...kSkkSk..',
  '...kd..dk..',
  '...kk..kk..',
]

const KNIGHT_1 = [
  '....krrk...',
  '...krssrk..',
  '...kswwsk..',
  '...kskksk..',
  '..kRsssskk.',
  '.kRkoYYoksk',
  '.kRkoYooksk',
  '.kRksSSskk.',
  '..kkSddSk..',
  '..kSk..kSk.',
  '..kd....dk.',
  '..kk....kk.',
]

const ROGUE_0 = [
  '....kkkk...',
  '...kggggk..',
  '..kggGGggk.',
  '..kgkppkpk.',
  '...kGggGk.k',
  '..kOGggGksk',
  '.kOkGggGkk.',
  '..kkGddGk..',
  '...kdkkdk..',
  '...kO..Ok..',
  '...kk..kk..',
  '...........',
]

const ROGUE_1 = [
  '....kkkk...',
  '...kggggk..',
  '..kggGGggk.',
  '..kgkppkpk.',
  '...kGggGk..',
  '..kOGggGkk.',
  '.kOkGggGksk',
  '..kkGddGkk.',
  '..kdk..kdk.',
  '..kO....Ok.',
  '..kk....kk.',
  '...........',
]

const MAGE_0 = [
  '....kbbk...',
  '...kbbbbk..',
  '..kbyyyybk.',
  '.kbbbbbbbbk',
  '...kpkpk.kc',
  '...kBbbBkck',
  '..kBbbbbkok',
  '..kBbbbbkok',
  '..kBBbbBkok',
  '..kBBkkBBk.',
  '...ko..ok..',
  '...kk..kk..',
]

const MAGE_1 = [
  '....kbbk...',
  '...kbbbbk..',
  '..kbyyyybk.',
  '.kbbbbbbbbk',
  '...kpkpk.kw',
  '...kBbbBkck',
  '..kBbbbbkok',
  '..kBbbbbkok',
  '..kBBbbBkok',
  '..kBkkBBBk.',
  '..ko....ok.',
  '..kk....kk.',
]

const EXPLORER_0 = [
  '...koook...',
  '..kooooook.',
  '.kOooooooOk',
  '...kpkpk...',
  '..koYYYYk..',
  '.kOoYYYYkyk',
  '.kOoYooYkyk',
  '..kkOkkOkk.',
  '...ko..ok..',
  '...kO..Ok..',
  '...kk..kk..',
  '...........',
]

const EXPLORER_1 = [
  '...koook...',
  '..kooooook.',
  '.kOooooooOk',
  '...kpkpk...',
  '..koYYYYk..',
  '.kOoYYYYkwk',
  '.kOoYooYkyk',
  '..kkOkkOkk.',
  '..ko....ok.',
  '..kO....Ok.',
  '..kk....kk.',
  '...........',
]

const GOLD_HERO_0 = [
  '..kyk.kyk..',
  '..kyywyyk..',
  '...kpypk..k',
  '..kRyyyykwk',
  '.kRkywwykwk',
  '.kRkyYYykk.',
  '.kRkyyyyk..',
  '..kkYooYk..',
  '...kYkkYk..',
  '...kY..Yk..',
  '...kk..kk..',
  '...........',
]

const GOLD_HERO_1 = [
  '..kyk.kyk..',
  '..kyywyyk..',
  '...kpypk...',
  '..kRyyyykk.',
  '.kRkywwykwk',
  '.kRkyYYykwk',
  '.kRkyyyykk.',
  '..kkYooYk..',
  '..kYk..kYk.',
  '..kY....Yk.',
  '..kk....kk.',
  '...........',
]

// ─── 部屋の極小番人 4 種（8×9 px） ───

const SLIME_0 = [
  '........',
  '..kkkk..',
  '.kmmmmk.',
  'kmlmkmkk',
  'kmmmmmmk',
  'kmMMMMmk',
  'kMMMMMMk',
  '.kkkkkk.',
]

const SLIME_1 = [
  '..kkkk..',
  '.kmmmmk.',
  '.kmlmmk.',
  'kmmkmkmk',
  'kmmmmmmk',
  'kMMMMMMk',
  '.kkkkkk.',
  '........',
]

const WISP_0 = [
  '..kkkk..',
  '.kVVVVk.',
  'kVckckVk',
  'kVVvvVVk',
  '.kVvvVk.',
  '.kVVVVk.',
  '..kVkVk.',
  '...k.k..',
]

const WISP_1 = [
  '........',
  '..kkkk..',
  '.kVVVVk.',
  'kVckckVk',
  'kVVvvVVk',
  '.kVvvVk.',
  '..kVkVk.',
  '..k...k.',
]

const SENTRY_0 = [
  '..kkkk.k',
  '.khhhhks',
  '.khehkks',
  '..kddkks',
  '.kdSSdks',
  '..kddkko',
  '..kdkkko',
  '..kk.kko',
]

const SENTRY_1 = [
  '..kkkk.k',
  '.khhhhks',
  '.khehkks',
  '..kddkks',
  '.kdSSdko',
  '..kddkko',
  '..kdkkko',
  '..kk.kk.',
]

const KEEPER_0 = [
  '..kyyk..',
  '.kyyyyk.',
  '.kqkqkq.',
  '..kqqk..',
  '.koOOok.',
  '.koYYok.',
  '..kook..',
  '..kkkk..',
]

const KEEPER_1 = [
  '..kyyk..',
  '.kyyyyk.',
  '.kqkqkq.',
  '..kqqk..',
  '.koOOok.',
  '.koYYok.',
  '.ko..ok.',
  '.kk..kk.',
]

// ─── 環境・背景の細かい書き込みスタンプ（化石・蜘蛛の巣・木・看板・育つ城） ───

export type DecorKind =
  | 'ammonite'
  | 'skull'
  | 'cobweb'
  | 'oak'
  | 'pine'
  | 'sign'
  | 'castle1'
  | 'castle2'
  | 'castle3'

const AMMONITE = [
  '..kkkk..',
  '.khShhk.',
  'khkhhkhk',
  'khkShkhk',
  'khhkkhhk',
  '.khhhhk.',
  '..kkkk..',
]

const SKULL = [
  '..kkkk..',
  '.khhhhk.',
  'khkhhkhk',
  'khhhhhhk',
  '.khkhhk.',
  '..kkkk..',
]

const COBWEB = [
  'ssssssss',
  's..s..s.',
  's.s..s..',
  'ss..s...',
  's..s....',
  's.s.....',
  'ss......',
  's.......',
]

const OAK_TREE = [
  '.....kkkkkk.....',
  '...kkggllggkk...',
  '..kggllllggGGk..',
  '.kggllggggGGggk.',
  '.kgllggggGGggGk.',
  'kgggGGggGGggGGgk',
  'kggGGGGGGGGGGggk',
  'kGGGGgGGGGgGGGGk',
  '.kGGGGGGGGGGGGk.',
  '..kkGGkOOkkGGkk.',
  '....kkkOOkkk....',
  '......kOok......',
  '......kOok......',
  '.....kOook......',
  '.....koOOok.....',
  '....kOOooOOk....',
]

const PINE_TREE = [
  '.....kk.....',
  '....kggk....',
  '...kglggk...',
  '..kggllggk..',
  '...kGGGGk...',
  '..kggllggk..',
  '.kgggGGggGk.',
  '..kGGGGGGk..',
  '.kggGGGGggk.',
  'kGGGGGGGGGGk',
  '.kkGGkOkGGkk',
  '....kOOk....',
  '....kOOk....',
  '...kOOook...',
]

const SIGNPOST = [
  '.kkkkkk.',
  'koYYYYok',
  'kOooooOk',
  '.kkOkkk.',
  '...kOk..',
  '...kOk..',
  '..kkOkk.',
]

const CASTLE_1 = [
  '...kk..kk..kk...',
  '...kssssssssk...',
  '...ksSSssSSsk...',
  '...ksSkkkSssk...',
  '...ksSkkkSssk...',
  '..kssssssssssk..',
]

const CASTLE_2 = [
  '......krrk......',
  '......k..k......',
  '..kk..kkkk..kk..',
  '..kssskssskssk..',
  '..ksSSswwsSSsk..',
  '..kssssssskssk..',
  '..ksSskkkssSsk..',
  '..ksSskkkssSsk..',
  '.kssssssssssssk.',
]

const CASTLE_3 = [
  '........krk.........',
  '........krrk........',
  '..kk....k..k....kk..',
  '..ksk..kkkkkk..ksk..',
  '..ksk.kssssssk.ksk..',
  '.kssskksSwwSskksssk.',
  '.ksSSsksssssskksSSk.',
  '.kssskksSyySskksssk.',
  '.ksSSsksssssskksSSk.',
  '.ksSssskkkkkssssSsk.',
  '.ksSssskkkkkssssSsk.',
  'kssssssssssssssssssk',
]

let raiderCache: Record<RaiderRole, SpritePair> | null = null
let residentCache: Record<ResidentKind, SpritePair> | null = null
let decorCache: Record<DecorKind, HTMLCanvasElement> | null = null

export function getRaiderSprites(): Record<RaiderRole, SpritePair> {
  if (!raiderCache) {
    raiderCache = {
      knight: makeSprite(KNIGHT_0, KNIGHT_1),
      rogue: makeSprite(ROGUE_0, ROGUE_1),
      mage: makeSprite(MAGE_0, MAGE_1),
      explorer: makeSprite(EXPLORER_0, EXPLORER_1),
      goldHero: makeSprite(GOLD_HERO_0, GOLD_HERO_1),
    }
  }
  return raiderCache
}

export function getResidentSprites(): Record<ResidentKind, SpritePair> {
  if (!residentCache) {
    residentCache = {
      slime: makeSprite(SLIME_0, SLIME_1),
      wisp: makeSprite(WISP_0, WISP_1),
      sentry: makeSprite(SENTRY_0, SENTRY_1),
      keeper: makeSprite(KEEPER_0, KEEPER_1),
    }
  }
  return residentCache
}

export function getDecorSprites(): Record<DecorKind, HTMLCanvasElement> {
  if (!decorCache) {
    decorCache = {
      ammonite: bakePattern(AMMONITE),
      skull: bakePattern(SKULL),
      cobweb: bakePattern(COBWEB),
      oak: bakePattern(OAK_TREE),
      pine: bakePattern(PINE_TREE),
      sign: bakePattern(SIGNPOST),
      castle1: bakePattern(CASTLE_1),
      castle2: bakePattern(CASTLE_2),
      castle3: bakePattern(CASTLE_3),
    }
  }
  return decorCache
}

/** 足元中心 (cx, bottomY) 基準でくっきりピクセル描画 */
export function drawPixelSprite(
  ctx: CanvasRenderingContext2D,
  pair: SpritePair,
  frameIdx: number,
  cx: number,
  bottomY: number,
  flipX: boolean,
  flash: boolean,
  rotRad = 0,
  alpha = 1,
) {
  const img = (flash ? pair.flashFrames : pair.frames)[frameIdx % pair.frames.length]
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(Math.round(cx), Math.round(bottomY))
  if (rotRad !== 0) ctx.rotate(rotRad)
  if (flipX) ctx.scale(-1, 1)
  ctx.drawImage(img, -Math.floor(pair.w / 2), -pair.h)
  ctx.restore()
}
