/**
 * 桌面漫游模式（桌面图标视觉互动）：
 *   8 只植物手办缩小到与桌面文件夹图标相近的尺寸（≈ 图标 × 1.3），生活在整块桌面（主屏工作区）上，
 *   识别真实的桌面软件图标 / 文件夹 / 文件，并只在图标顶部 / 表面 / 边缘做纯视觉动作：
 *     - 站立 / 坐下：落在图标顶边，按图标尺寸与上方空间自动缩放
 *     - 趴着：趴在图标表面，上方有其它图标或顶部拥挤时自动采用
 *     - 悬挂：脚勾住图标下沿倒垂或勾住侧边斜挂，贴屏幕边缘 / 顶部被挡时自动采用
 *     - 攀爬：沿图标左右边缘从下往上爬，爪子吸附边缘
 *     - 跳跃 / 跨图标移动：按网格邻接关系一跃到相邻图标或沿图标序列移动
 *   严格约束：绝不打开、启动或触发任何桌面图标的默认操作；覆盖窗默认整窗鼠标穿透，
 *   仅在鼠标真的落在宠物 / 互动条 / 亮度面板上时临时接收事件，桌面图标与软件始终可正常使用。
 *   没有可互动图标（或图标快照为空）时，自动回到默认桌面散步 / 鼠标跟随行为。
 */

import type { DesktopIconInfo, DesktopIconsPayload } from '../shared/types'
import { DesktopPet3D, type DeskPetDraw } from './pet/DesktopPet3D'
import {
  airPose, availablePerchActions, chooseNextIcon, choosePerchAction, climbAt,
  planPerch, type GripMark, type PerchAction, type PerchContext, type PerchPlan, type PerchPose
} from './desktopPet/iconPerch'
import {
  approach, approachPose, bounceArc, breathWave, clamp as mClamp, smoothstep,
  type MotionPose
} from './pet/motion'
import type { PetSpecies } from './pet/PetRenderer'
import { PETS } from './pet/plant/core/pets'
import type { ActionId, ReactionKind } from './pet/plant/core/types'
import { PlantRulesSession, briefOf, fmtDelta, type ReactionBrief } from './pet/plant/session'
import {
  MODEL_BRIGHTNESS_DEFAULT,
  MODEL_BRIGHTNESS_STEP,
  brightnessToFrac,
  clampModelBrightness,
  fracToBrightness,
  loadModelBrightness,
  saveModelBrightness
} from './pet/brightness'

const cvs = document.getElementById('dpet-canvas') as HTMLCanvasElement
const ctx = cvs.getContext('2d')!

const errs: string[] = []
;(window as unknown as { __dpetErrors?: string[] }).__dpetErrors = errs
window.addEventListener('error', (e) => errs.push(String(e.message || e.error)))
window.addEventListener('unhandledrejection', (e) => errs.push('rejection: ' + String((e as PromiseRejectionEvent).reason)))

// —— preload 桥接（纯浏览器预览时退化为一组空操作）——
const noop = () => {}
const noopSub = () => noop
const api: typeof window.plantPet = window.plantPet ?? ({
  desktopHitTest: noop, onDesktopIcons: noopSub, onDesktopLayout: noopSub,
  getDesktopIcons: async () => null, refreshDesktopIcons: async () => null,
  desktopOpenItem: async () => ({ ok: false }),
  showContextMenu: noop, showMiniPanel: noop, openSolo: noop,
  petDrag: noop, petHitTest: noop, petToggle: noop, petHide: noop, setClickThrough: noop,
  emitPlayerState: noop, onPetPlayerState: noopSub, onPetCommand: noopSub,
  setModelBrightness: noop, onModelBrightness: noopSub,
  syncPlantRules: noop, onPlantRulesSync: noopSub,
  publishPlantDecision: noop, onPlantDecision: noopSub, getPlantDecision: async () => '',
  listTracks: async () => [], removeTrack: async () => true, importFolder: async () => 0,
  onLibraryChanged: noopSub, search: async () => [], download: async () => ({ ok: false }),
  cancelDownload: noop, onDownloadProgress: noopSub, getPaths: async () => ({ data: '', music: '' }),
  openExternal: noop, minimize: noop, closeToTray: noop, quit: noop
} as typeof window.plantPet)

// 视觉互动硬约束：本窗口代码不调用 api.desktopOpenItem（桌面项目打开次数恒为 0）
const openItemCalls = 0

// ---------------------------------------------------------------------------
// 画布与尺寸
// ---------------------------------------------------------------------------

let W = Math.max(320, window.innerWidth || 1920)
let H = Math.max(240, window.innerHeight || 1040)
const DPR = (): number => Math.min(2, Math.max(1.5, window.devicePixelRatio || 1))

function setupCanvas(): void {
  const ss = DPR()
  cvs.width = Math.round(W * ss)
  cvs.height = Math.round(H * ss)
  ctx.setTransform(ss, 0, 0, ss, 0, 0)
}
setupCanvas()

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rng = mulberry32(20261224)

// ---------------------------------------------------------------------------
// 桌面图标快照
// ---------------------------------------------------------------------------

let icons: DesktopIconInfo[] = []
let iconById = new Map<string, DesktopIconInfo>()
let iconSize = 48
let cellW = 76
let cellH = 104
let payloadSource: DesktopIconsPayload['source'] = 'none'
let screenW = W
let screenH = H
let petH = 64
let petW = 46

function updatePetScale(): void {
  petH = Math.max(42, Math.round(iconSize * 1.3))
  petW = Math.max(30, Math.round(petH * 0.74))
}

/** 图标是否可用于视觉互动（空快照 / 无来源时一律按“没有可互动目标”处理） */
function hasPerchTargets(): boolean {
  return icons.length > 0 && payloadSource !== 'none'
}

/** 构造一份随当前图标布局实时生成的几何适配上下文 */
function makePerchContext(self: DPet | null): PerchContext {
  return {
    icons,
    iconById,
    iconSize,
    cellW: cellW || iconSize * 1.6,
    cellH: cellH || iconSize * 2.0,
    W, H, petW, petH,
    occupied: (x, y, radius) => {
      if (self) return occupiedByOther(x, y, self, radius, radius)
      for (const q of pets) {
        if (Math.abs(q.x - x) < radius && Math.abs(q.y - y) < radius) return true
      }
      return false
    },
    rng
  }
}

/** 没有可互动目标 / 目标消失时，干净地回到默认桌面行为 */
function fallbackToDefault(p: DPet, message?: string): void {
  p.perch = null
  p.perchIconId = null
  p.perchAction = null
  p.perchT = 0
  p.perchDur = 0
  p.perchDirty = false
  setPoseTarget(p, null, false)
  p.poseSway = 0
  p.grips = []
  p.edge = null
  // 空中失去目标时自然回落，不把高度直接清零
  if (p.lift > 0.5) p.liftV = Math.min(p.liftV, -140)
  else { p.lift = 0; p.liftV = 0 }
  p.targetIconId = null
  p.afterWalk = 'idle'
  p.state = 'idle'
  p.stateT = 0
  p.nextThinkAt = nowSec() + 0.5 + rng() * 0.8
  if (message) say(p, message, undefined, 1.6)
}

function applyPayload(payload: DesktopIconsPayload): void {
  if (!payload || !Array.isArray(payload.icons)) return
  icons = payload.icons.map((ic) => ({ ...ic }))
  iconById = new Map(icons.map((ic) => [ic.id, ic]))
  payloadSource = payload.source
  if (payload.iconSize && payload.iconSize !== iconSize) {
    iconSize = payload.iconSize
    updatePetScale()
  }
  if (payload.cellW && payload.cellW > 0) cellW = payload.cellW
  if (payload.cellH && payload.cellH > 0) cellH = payload.cellH
  if (payload.screen) {
    screenW = payload.screen.width
    screenH = payload.screen.height
  }

  // 无任何可互动目标：所有宠物回到默认桌面漫游
  if (!hasPerchTargets()) {
    for (const p of pets) {
      p.bondedId = null
      fallbackToDefault(p)
    }
    dropTargetId = null
    return
  }

  // 图标消失 / 位置尺寸变化后的状态清理与锚点重算
  for (const p of pets) {
    if (p.bondedId && !iconById.has(p.bondedId)) {
      p.bondedId = null
      say(p, '图标不见了…', undefined, 1.6)
    }
    const perchId = p.perchIconId ?? p.targetIconId
    if (perchId && !iconById.has(perchId)) {
      if (p.state === 'perch' || p.state === 'bond') fallbackToDefault(p)
      else {
        p.targetIconId = null
        if (p.state === 'walk') { p.state = 'idle'; p.stateT = 0; p.nextThinkAt = nowSec() + 0.4 }
      }
    } else if (perchId) {
      // 图标还在，只是位置 / 大小 / 排列变了：标记重算，下一帧平滑跟到新锚点
      p.perchDirty = true
    }
  }
  if (dropTargetId && !iconById.has(dropTargetId)) dropTargetId = null
}

function iconAt(x: number, y: number, pad = 6): DesktopIconInfo | null {
  for (let i = icons.length - 1; i >= 0; i--) {
    const ic = icons[i]
    if (x >= ic.x - pad && x <= ic.x + ic.w + pad && y >= ic.y - pad && y <= ic.y + ic.h + pad) return ic
  }
  return null
}

function shortName(s: string, max = 9): string {
  return s.length > max ? s.slice(0, max - 1) + '…' : s
}

// ---------------------------------------------------------------------------
// 音效（Web Audio 合成小风铃）
// ---------------------------------------------------------------------------

let audioCtx: AudioContext | null = null
function chime(notes: number[], vol = 0.045): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    audioCtx = audioCtx ?? new AC()
    const t0 = audioCtx.currentTime
    notes.forEach((f, i) => {
      const o = audioCtx!.createOscillator()
      const g = audioCtx!.createGain()
      o.type = 'sine'
      o.frequency.value = f
      const s = t0 + i * 0.075
      g.gain.setValueAtTime(0, s)
      g.gain.linearRampToValueAtTime(vol, s + 0.012)
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.38)
      o.connect(g)
      g.connect(audioCtx!.destination)
      o.start(s)
      o.stop(s + 0.42)
    })
  } catch { /* 静音环境忽略 */ }
}

const PET_CHIME: Record<string, number[]> = {
  leaf: [523.25, 659.25, 783.99],
  flower: [587.33, 783.99, 880.0],
  sapling: [493.88, 587.33, 783.99],
  mushroom: [783.99, 659.25, 587.33],
  sprout: [587.33, 740.0, 880.0],
  berry: [880.0, 783.99, 659.25],
  clover: [659.25, 783.99, 1046.5],
  cactus: [523.25, 659.25, 740.0]
}

// ---------------------------------------------------------------------------
// 宠物定义与状态
// ---------------------------------------------------------------------------

interface PetDef {
  id: string
  species: PetSpecies
  name: string
  accent: string
}

const PET_DEFS: PetDef[] = [
  { id: 'd-leaf', species: 'leaf', name: '萝萝', accent: '#8FC08A' },
  { id: 'd-flower', species: 'flower', name: '葵葵', accent: '#F4C86A' },
  { id: 'd-sapling', species: 'sapling', name: '松果', accent: '#7FB583' },
  { id: 'd-mushroom', species: 'mushroom', name: '菇菇', accent: '#E8928C' },
  { id: 'd-sprout', species: 'sprout', name: '芽芽', accent: '#CFE2A4' },
  { id: 'd-berry', species: 'berry', name: '莓莓', accent: '#F0707E' },
  { id: 'd-clover', species: 'clover', name: '四叶', accent: '#63AD7F' },
  { id: 'd-cactus', species: 'cactus', name: '棘棘', accent: '#6FB8A2' }
]

/** 植物系性格规则会话：与花园 / 单宠小窗共享同一份 localStorage 快照 */
const rules = new PlantRulesSession()

type PetState = 'idle' | 'walk' | 'greet' | 'bond' | 'drag' | 'perch'
type AfterWalk = 'idle' | 'greet' | 'bond' | 'stroll' | 'perch' | 'jump' | 'travel'

interface Bubble {
  title: string
  sub?: string
  until: number
  tone: 'info' | 'hint' | 'happy'
  /** reaction：规则互动/休息的判定气泡（带规则编号与状态变化），优先级高于漫游旁白 */
  kind?: 'say' | 'reaction'
  /** 「为什么这样反应」：命中的条件说明（仅规则判定气泡） */
  why?: string
}

interface DPet {
  def: PetDef
  idx: number
  x: number
  y: number
  facing: number
  tilt: number
  lift: number
  liftV: number
  phase: number
  state: PetState
  stateT: number
  nextThinkAt: number
  targetIconId: string | null
  bondedId: string | null
  afterWalk: AfterWalk
  strollX: number
  strollY: number
  bubble: Bubble | null
  joy: number
  walking: boolean
  hover: boolean
  hoverT: number
  turnT: number
  lastFacing: number
  /** 最近一次命中的规则编号（调试/自检） */
  lastRuleId: string | null
  /** —— 桌面图标视觉互动状态 —— */
  perch: PerchPlan | null
  perchIconId: string | null
  perchAction: PerchAction | null
  perchT: number
  perchDur: number
  perchDirty: boolean
  /** 当前帧的 3D 姿势 / 2D 抓握点与边缘高亮 */
  pose: PerchPose | null
  grips: GripMark[]
  edge: PerchPlan['edge']
  /** 连续视觉朝向（-1..1，逻辑 facing 保持离散不变） */
  facingFrac: number
  /** 当前渲染姿势 / 目标姿势（帧间阻尼追踪，避免姿势瞬跳） */
  poseCur: MotionPose | null
  poseTarget: MotionPose | null
  /** 姿势上的轻量次级摆动（呼吸/悬挂摇曳/攀爬起伏） */
  poseSway: number
  /** 起跳蓄力 / 落地缓冲的压扁弹簧 */
  squash: number
  squashV: number
  /** 悬停淡入淡出，避免硬冻结 */
  hoverBlend: number
  /** 图标间跳跃 / 移动的起止锚点与抛物线参数 */
  moveFromX: number
  moveFromY: number
  moveToX: number
  moveToY: number
  moveDur: number
  moveArc: number
}

const pets: DPet[] = []

function nowSec(): number {
  return performance.now() / 1000
}

function say(p: DPet, title: string, sub: string | undefined, dur = 2.2, tone: Bubble['tone'] = 'info'): void {
  // 规则互动的判定气泡（规则编号 + 台词 + 状态变化）展示期间，不被「发现图标」等漫游旁白顶掉
  if (p.bubble && p.bubble.kind === 'reaction' && nowSec() < p.bubble.until) return
  p.bubble = { title, sub, until: nowSec() + dur, tone, kind: 'say' }
}

function initPets(): void {
  pets.length = 0
  const baseX = W * 0.5
  const baseY = H - 44
  PET_DEFS.forEach((def, i) => {
    const x = clamp(baseX + (i - 3.5) * (petW + 14), 40, W - 40)
    pets.push({
      def,
      idx: i,
      x,
      y: baseY + (i % 2) * 6,
      facing: i < 4 ? 1 : -1,
      tilt: 0,
      lift: 0,
      liftV: 0,
      phase: rng() * Math.PI * 2,
      state: 'idle',
      stateT: 0,
      nextThinkAt: nowSec() + 0.8 + i * 0.45 + rng() * 0.6,
      targetIconId: null,
      bondedId: null,
      afterWalk: 'idle',
      strollX: x,
      strollY: baseY,
      bubble: null,
      joy: 0,
      walking: false,
      hover: false,
      hoverT: 0,
      turnT: 0,
      lastFacing: i < 4 ? 1 : -1,
      lastRuleId: null,
      facingFrac: i < 4 ? 1 : -1,
      poseCur: null,
      poseTarget: null,
      poseSway: 0,
      squash: 0,
      squashV: 0,
      hoverBlend: 0,
      perch: null,
      perchIconId: null,
      perchAction: null,
      perchT: 0,
      perchDur: 0,
      perchDirty: false,
      pose: null,
      grips: [],
      edge: null,
      moveFromX: x,
      moveFromY: baseY,
      moveToX: x,
      moveToY: baseY,
      moveDur: 1,
      moveArc: 0
    })
  })
}

/** 判断 (x, y) 附近是否已有别的小家伙站着（避免叠在一起） */
function occupiedByOther(x: number, y: number, self: DPet, gapX = petW * 0.82, gapY = petH * 0.46): boolean {
  for (const q of pets) {
    if (q === self) continue
    if (Math.abs(q.x - x) < gapX && Math.abs(q.y - y) < gapY) return true
  }
  return false
}

/** 宠物站到某个图标旁边时的落脚点（优先右侧；右侧被占/贴边时改左侧，再挤就错开一格） */
function iconAnchor(ic: DesktopIconInfo, p: DPet): { x: number; y: number } {
  const rightX = ic.x + ic.w + 10 + petW * 0.5
  const leftX = ic.x - 10 - petW * 0.5
  const baseY = clamp(ic.y + ic.h + 8, 50, H - 12)
  const lo = 18
  const hi = W - 18
  const cands: Array<{ x: number; y: number }> = []
  const push = (x: number, y: number): void => { if (x >= lo && x <= hi) cands.push({ x, y }) }
  push(rightX, baseY)
  push(leftX, baseY)
  push(rightX + petW * 0.95, baseY)
  push(leftX - petW * 0.95, baseY)
  push(rightX, baseY + petH * 0.62)
  push(leftX, baseY + petH * 0.62)
  for (const c of cands) if (!occupiedByOther(c.x, c.y, p)) return c
  // 四周都挤：退回贴图标右侧
  return { x: clamp(rightX <= W - 14 ? rightX : leftX, lo, hi), y: baseY }
}

/** 在附近挑一个不压到别人的散步落点 */
function pickStrollSpot(p: DPet): { x: number; y: number } {
  for (let i = 0; i < 10; i++) {
    const ang = rng() * Math.PI * 2
    const r = 70 + rng() * 170
    const x = clamp(p.x + Math.cos(ang) * r, 44, W - 44)
    const y = clamp(p.y + Math.sin(ang) * r * 0.55, petH + 20, H - 22)
    if (!occupiedByOther(x, y, p, petW * 1.05, petH * 0.58)) return { x, y }
  }
  return { x: clamp(p.x + petW * 1.15, 44, W - 44), y: p.y }
}

function faceTo(p: DPet, tx: number): void {
  if (Math.abs(tx - p.x) < 3) return
  p.facing = tx >= p.x ? 1 : -1
}

const DEFAULT_MOTION_POSE: MotionPose = {
  scale: 1, scaleX: 1, scaleY: 1, rotZ: 0, shadow: true, shadowAlpha: 1
}

/** 设置姿势目标；首次进入姿势时从当前姿态无缝起步，之后逐帧阻尼过渡 */
function setPoseTarget(p: DPet, target: MotionPose | null, snap = false): void {
  if (target) {
    p.poseTarget = { ...target }
    if (snap || !p.poseCur) p.poseCur = { ...target }
  } else {
    p.poseTarget = null
    if (snap) p.poseCur = null
  }
}

/** 叠加压扁弹簧与次级摆动，得到这一帧真正交给渲染器的姿势 */
function renderPose(p: DPet): PerchPose | null {
  const base = p.poseCur
  if (!base && Math.abs(p.squash) < 0.002 && Math.abs(p.poseSway) < 0.001) return null
  const b = base ?? DEFAULT_MOTION_POSE
  const sq = mClamp(p.squash, -0.16, 0.2)
  return {
    scale: b.scale,
    scaleX: b.scaleX * (1 - sq * 0.55),
    scaleY: b.scaleY * (1 + sq),
    rotZ: b.rotZ + p.poseSway,
    shadow: b.shadow,
    shadowAlpha: b.shadowAlpha
  }
}

function landSquash(p: DPet, strength = 0.12): void {
  // 通过弹簧速度蓄压而不是直接改位置，落地缓冲在 ~70ms 内自然压下去
  p.squashV = Math.max(p.squashV, strength * 17)
}

function hop(p: DPet, power = 150): void {
  p.liftV = Math.max(p.liftV, power)
  // 起跳前的轻微下蹲蓄力，让起势不再突兀
  if (p.lift <= 0.5) {
    p.squash = Math.min(p.squash, -0.035)
    p.squashV = Math.min(p.squashV, -0.55)
  }
}

// ---------------------------------------------------------------------------
// 粒子（爱心 / 星光 / 小火花）
// ---------------------------------------------------------------------------

interface Fx {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  kind: 'heart' | 'star' | 'spark'
  color: string
  size: number
  rot: number
}

const fx: Fx[] = []

function burst(x: number, y: number, kind: Fx['kind'], color: string, n: number, power = 70): void {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2
    const v = power * (0.35 + rng() * 0.75)
    fx.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - 46,
      life: 0.55 + rng() * 0.45,
      max: 1,
      kind,
      color,
      size: (kind === 'heart' ? 8 : kind === 'star' ? 8 : 4) * (0.7 + rng() * 0.6),
      rot: rng() * Math.PI * 2
    })
    const f = fx[fx.length - 1]
    f.max = f.life
  }
  if (fx.length > 220) fx.splice(0, fx.length - 220)
}

function updateFx(dt: number): void {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i]
    f.life -= dt
    if (f.life <= 0) { fx.splice(i, 1); continue }
    f.vy += 90 * dt
    f.x += f.vx * dt
    f.y += f.vy * dt
    f.vx *= 0.985
    f.rot += dt * 2
  }
}

// ---------------------------------------------------------------------------
// 指针与交互状态
// ---------------------------------------------------------------------------

const mouse = { x: -1, y: -1, inside: false }
let hoverPet: DPet | null = null
let dragPet: DPet | null = null
let dragOffset = { x: 0, y: 0 }
let press = { x: 0, y: 0, moved: false }
let dropTargetId: string | null = null
let lastClickAt = 0
let lastClickPet: DPet | null = null
let hintHideAt = 0
/** 调试辅助：画出真实图标矩形，便于核对宠物与图标顶边/表面/边缘的对齐（默认关闭） */
let debugIconGuides = false

// —— 模型亮度调试面板（底部滑块，右键菜单 / 点击提示条里的「☀ 亮度」打开）——
let brightness = loadModelBrightness()
let brightPanelOpen = false
let brightDragging = false
let hintRect = { x: 0, y: 0, w: 0, h: 0 }
let brightCard = { x: 0, y: 0, w: 0, h: 0 }
let brightTrack = { x: 0, w: 0, y: 0 }

/** 应用亮度系数：更新 3D 曝光 + 写入 localStorage；broadcast=true 时同步给其它宠物窗口 */
function applyBrightness(v: number, broadcast = true): void {
  brightness = clampModelBrightness(v)
  renderer3d?.setBrightness(brightness)
  saveModelBrightness(brightness)
  if (broadcast) api.setModelBrightness(brightness)
}

function brightKnobX(): number {
  return brightTrack.x + brightTrack.w * brightnessToFrac(brightness)
}

/** 命中检测：返回 'track'（滑轨/滑块上）| 'card'（卡片其它区域）| null */
function brightPanelHit(x: number, y: number): 'track' | 'card' | null {
  if (!brightPanelOpen) return null
  const c = brightCard
  if (c.w <= 0 || x < c.x || y < c.y || x > c.x + c.w || y > c.y + c.h) return null
  if (y > brightTrack.y - 24 && y < brightTrack.y + 26 && x > brightTrack.x - 22 && x < brightTrack.x + brightTrack.w + 22) return 'track'
  return 'card'
}

function setBrightnessFromX(clientX: number): void {
  const f = (clientX - brightTrack.x) / Math.max(1, brightTrack.w)
  applyBrightness(fracToBrightness(f))
}

function sendHit(active: boolean): void {
  // 每次指针移动都同步一次（主进程侧有状态去重），避免窗口重显后状态错位
  api.desktopHitTest(active)
}

/** 宠物当前身体包围盒（随悬挂 / 趴着 / 攀爬 / 跳跃姿势同步变化） */
function petBounds(p: DPet): { x: number; y: number; w: number; h: number } {
  const rot = p.pose?.rotZ ?? 0
  const k = p.pose?.scale ?? 1
  const sx = p.pose?.scaleX ?? 1
  const sy = p.pose?.scaleY ?? 1
  const cx = p.x - Math.sin(rot) * petH * 0.5 * k * sy
  const cy = p.y - p.lift - Math.cos(rot) * petH * 0.5 * k * sy
  const rx = Math.max(14, petW * 0.64 * k * (Math.abs(Math.cos(rot)) * sx + Math.abs(Math.sin(rot)) * sy))
  const ry = Math.max(14, petH * 0.68 * k * (Math.abs(Math.cos(rot)) * sy + Math.abs(Math.sin(rot)) * sx))
  return { x: cx - rx, y: cy - ry, w: rx * 2, h: ry * 2 }
}

function petAt(x: number, y: number): DPet | null {
  for (let i = pets.length - 1; i >= 0; i--) {
    const b = petBounds(pets[i])
    const nx = (x - (b.x + b.w * 0.5)) / (b.w * 0.5)
    const ny = (y - (b.y + b.h * 0.5)) / (b.h * 0.5)
    if (nx * nx + ny * ny <= 1) return pets[i]
  }
  return null
}

function releasePet(p: DPet): void {
  if (p.state === 'drag') {
    p.state = 'idle'
    p.stateT = 0
    p.nextThinkAt = nowSec() + 0.25
  }
}

function bondPet(p: DPet, ic: DesktopIconInfo): void {
  // 一个图标只认一只小家伙（认住 = 常驻在这个图标上做视觉动作，绝不打开它）
  for (const q of pets) {
    if (q !== p && q.bondedId === ic.id) {
      q.bondedId = null
      if (q.state === 'bond' || q.perchIconId === ic.id) fallbackToDefault(q, '那我去找别的好朋友～')
      say(q, '那我去找别的好朋友～', undefined, 1.6, 'info')
    }
  }
  p.bondedId = ic.id
  p.targetIconId = ic.id
  p.afterWalk = 'perch'
  p.state = 'walk'
  p.stateT = 0
  p.joy = 1
  startIconTravel(p, ic, 'travel')
  say(p, `认住「${shortName(ic.name)}」啦`, '只在图标上玩，不会打开', 2.6, 'happy')
  burst(p.x, p.y - petH * 0.6 - p.lift, 'heart', '#F7A8B0', 5)
  burst(p.x, p.y - petH * 0.7 - p.lift, 'star', '#F5D97A', 4, 90)
  chime(PET_CHIME[p.def.species] ?? [523.25, 659.25, 783.99])
}

function reactionTone(r: ReactionKind): Bubble['tone'] {
  if (r === 'indifferent' || r === 'tentative') return 'info'
  if (r === 'resist' || r === 'avoid' || r === 'eyeRoll' || r === 'reluctant') return 'info'
  return 'happy'
}

/** 把规则判定变成桌面漫游气泡：反应类型 + 规则编号 + 台词 + 状态变化 */
function showDecision(p: DPet, d: ReturnType<PlantRulesSession['interact']>): ReactionBrief {
  const brief = briefOf(d)
  const tone = reactionTone(d.reaction)
  p.lastRuleId = d.ruleId
  const reason = d.explanation.matchedConditions.join(' 且 ') || '没有满足特殊条件，按默认规则回应'
  p.bubble = {
    title: `${brief.name} · ${brief.reactionLabel} [${brief.ruleId}]`,
    sub: `${brief.line}  (${brief.deltaText})`,
    why: `原因：${reason}`,
    until: nowSec() + 4.6,
    tone,
    kind: 'reaction'
  }
  return brief
}

/** 规则驱动的互动（抚摸/呼唤/握手/梳理/喂零食/逗玩），桌面漫游与右键菜单共用 */
function performAction(p: DPet, action: ActionId): void {
  const d = rules.interact(p.def.species, action, Date.now())
  const tone = reactionTone(d.reaction)
  showDecision(p, d)
  p.joy = tone === 'happy' ? 1 : Math.min(p.joy, 0.15)
  if (tone === 'happy') {
    hop(p, 120)
    burst(p.x, p.y - petH * 0.62 - p.lift, 'heart', '#F7A8B0', 3)
    burst(p.x, p.y - petH * 0.7 - p.lift, 'star', '#F5D97A', 2, 60)
    chime(PET_CHIME[p.def.species] ?? [523.25, 659.25, 783.99], 0.04)
  } else if (d.reaction === 'indifferent') {
    burst(p.x, p.y - petH * 0.55 - p.lift, 'spark', '#CBD8C4', 2, 45)
  } else {
    hop(p, 40)
    burst(p.x, p.y - petH * 0.55 - p.lift, 'spark', '#C9D6C0', 2, 45)
  }
}

/** 悬停宠物时浮出的桌面直接互动条：六种互动 + 休息片刻，点一下即在桌面上按规则判定并表演 */
type DesktopAction = ActionId | 'rest'
interface QuickAction { action: DesktopAction; icon: string; label: string }
const QUICK_ACTIONS: QuickAction[] = [
  { action: 'pet', icon: '🤚', label: '抚摸' },
  { action: 'call', icon: '📣', label: '呼唤' },
  { action: 'shake', icon: '🤝', label: '握手' },
  { action: 'brush', icon: '🪮', label: '梳理' },
  { action: 'snack', icon: '🍬', label: '零食' },
  { action: 'play', icon: '🪶', label: '逗玩' },
  { action: 'rest', icon: '😴', label: '休息' }
]
const Q_BTN_W = 34
const Q_BTN_H = 36
const Q_GAP = 4
const Q_PAD = 7
const Q_BAR_W = Q_PAD * 2 + QUICK_ACTIONS.length * Q_BTN_W + (QUICK_ACTIONS.length - 1) * Q_GAP
const Q_BAR_H = Q_BTN_H + Q_PAD * 2

function runQuickAction(p: DPet, action: DesktopAction): void {
  if (action === 'rest') restPet(p)
  else performAction(p, action)
}

function actionBarRect(p: DPet): { x: number; y: number; w: number; h: number } {
  const b = petBounds(p)
  const hasBubble = !!(p.bubble && p.bubble.until > nowSec())
  // 有判定气泡时把互动条放到身体下方，避免挡住规则台词；否则浮在身体上方（随悬挂/趴着姿势一起移动）
  const y = hasBubble
    ? Math.min(H - Q_BAR_H - 8, b.y + b.h + 8)
    : Math.max(8, Math.min(b.y - Q_BAR_H - 10, H - Q_BAR_H - 8))
  return { x: clamp(b.x + b.w * 0.5 - Q_BAR_W * 0.5, 6, Math.max(6, W - Q_BAR_W - 6)), y, w: Q_BAR_W, h: Q_BAR_H }
}

function actionButtonAt(x: number, y: number, p: DPet): DesktopAction | null {
  const r = actionBarRect(p)
  if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) return null
  const local = x - r.x - Q_PAD
  const idx = Math.floor(local / (Q_BTN_W + Q_GAP))
  if (idx < 0 || idx >= QUICK_ACTIONS.length) return null
  const bx = r.x + Q_PAD + idx * (Q_BTN_W + Q_GAP)
  if (x > bx + Q_BTN_W || y < r.y + Q_PAD || y > r.y + Q_PAD + Q_BTN_H) return null
  return QUICK_ACTIONS[idx].action
}

function drawActionBar(p: DPet): void {
  const r = actionBarRect(p)
  const active = mouse.inside ? actionButtonAt(mouse.x, mouse.y, p) : null
  ctx.save()
  ctx.fillStyle = 'rgba(42, 58, 43, 0.86)'
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
  ctx.lineWidth = 1
  roundRect(ctx, r.x, r.y, r.w, r.h, 14)
  ctx.fill()
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let i = 0; i < QUICK_ACTIONS.length; i++) {
    const a = QUICK_ACTIONS[i]
    const bx = r.x + Q_PAD + i * (Q_BTN_W + Q_GAP)
    const by = r.y + Q_PAD
    const on = active === a.action
    ctx.fillStyle = on ? 'rgba(255, 251, 234, 0.96)' : 'rgba(255, 255, 255, 0.10)'
    roundRect(ctx, bx, by, Q_BTN_W, Q_BTN_H, 9)
    ctx.fill()
    ctx.font = `15px ${FONT}`
    ctx.fillStyle = on ? '#2f3f2d' : '#f6f9ef'
    ctx.fillText(a.icon, bx + Q_BTN_W * 0.5, by + 13)
    ctx.font = `600 9px ${FONT}`
    ctx.fillText(a.label, bx + Q_BTN_W * 0.5, by + 27)
  }
  ctx.restore()
}

function restPet(p: DPet): void {
  const nowMs = Date.now()
  const res = rules.rest(p.def.species, nowMs)
  p.lastRuleId = 'REST'
  p.bubble = {
    title: `${p.def.name} · 休息片刻 [REST]`,
    sub: `呼……歇一会儿。(${fmtDelta(res.applied)})`,
    until: nowSec() + 3.6,
    tone: 'hint',
    kind: 'reaction'
  }
  p.joy = Math.max(p.joy, 0.5)
  burst(p.x, p.y - petH * 0.6 - p.lift, 'spark', '#DCEFC8', 3, 50)
}

function onClickPet(p: DPet): void {
  p.joy = 1
  hop(p, 150)
  burst(p.x, p.y - petH * 0.75 - p.lift, 'heart', '#F7A8B0', 3)
  burst(p.x, p.y - petH * 0.8 - p.lift, 'star', '#F5D97A', 2, 60)

  // 点击宠物只换视觉姿势 / 换图标 + 走性格规则，绝不打开或启动任何桌面目标
  if (p.perchIconId || p.targetIconId) {
    const ic = iconById.get(p.perchIconId ?? p.targetIconId ?? '')
    if (ic) {
      const ctx = makePerchContext(p)
      const pool = availablePerchActions(ic, ctx).filter((a) => a !== p.perchAction)
      const next = pool.length ? pool[Math.floor(rng() * pool.length)] : choosePerchAction(ic, ctx, p.perchAction)
      beginPerch(p, ic, next)
      chime([783.99, 1046.5], 0.035)
      performAction(p, 'call')
      return
    }
  }
  // 没有可互动图标：按性格规则回应
  performAction(p, 'call')
}

window.addEventListener('mousemove', (e) => {
  mouse.x = e.clientX
  mouse.y = e.clientY
  mouse.inside = true

  // 亮度滑块拖动中：按指针位置实时改亮度
  if (brightDragging) {
    setBrightnessFromX(e.clientX)
    sendHit(true)
    return
  }
  // 指针在亮度面板上：面板需要接收点击，且不让下面的宠物抢悬停
  if (brightPanelHit(e.clientX, e.clientY)) {
    if (hoverPet) hoverPet.hover = false
    hoverPet = null
    sendHit(true)
    return
  }

  // 指针停在悬停互动条上：保持窗口可点击、保持 hoverPet，不触发宠物拖拽
  if (hoverPet && !dragPet && actionButtonAt(mouse.x, mouse.y, hoverPet)) {
    sendHit(true)
    return
  }

  if (dragPet) {
    if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) {
      press.moved = true
      dragPet.state = 'drag'
      dragPet.stateT = 0
      dragPet.bubble = null
    }
    if (press.moved) {
      const p = dragPet
      p.x = clamp(e.clientX - dragOffset.x, 10, W - 10)
      p.y = clamp(e.clientY - dragOffset.y, petH * 0.5, H - 8)
      p.facing = p.x < W * 0.5 ? -1 : 1
      const over = iconAt(p.x, p.y - petH * 0.45, 10)
      dropTargetId = over ? over.id : null
      p.tilt = clamp((e.movementX || 0) * 0.03, -0.2, 0.2)
    }
    sendHit(true)
    return
  }

  const hit = petAt(mouse.x, mouse.y)
  if (hit !== hoverPet) {
    if (hoverPet) hoverPet.hover = false
    hoverPet = hit
    if (hit) {
      hit.hover = true
      hit.hoverT = 0
      // 若正在走向图标途中被打断（悬停只是暂停），保持原状态
    }
  }
  sendHit(!!hit)
})

window.addEventListener('mouseleave', () => {
  mouse.inside = false
  if (dragPet) return
  if (hoverPet) hoverPet.hover = false
  hoverPet = null
  sendHit(false)
})

window.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return
  // 亮度面板优先：点/拖滑轨改亮度；点卡片空白处不穿透到桌面
  const bpHit = brightPanelHit(e.clientX, e.clientY)
  if (bpHit) {
    e.preventDefault()
    if (bpHit === 'track' || Math.abs(e.clientX - brightKnobX()) <= 22) {
      brightDragging = true
      setBrightnessFromX(e.clientX)
    }
    return
  }
  if (brightPanelOpen) brightPanelOpen = false
  // 悬停互动条优先于宠物拖拽：直接按提示词六互动 / 休息在桌面上判定
  if (hoverPet && !dragPet) {
    const quick = actionButtonAt(e.clientX, e.clientY, hoverPet)
    if (quick) {
      e.preventDefault()
      runQuickAction(hoverPet, quick)
      sendHit(true)
      return
    }
  }
  const hit = petAt(e.clientX, e.clientY)
  if (!hit) return
  mouse.x = e.clientX
  mouse.y = e.clientY
  e.preventDefault()
  dragPet = hit
  dragOffset = { x: e.clientX - hit.x, y: e.clientY - hit.y }
  press = { x: e.clientX, y: e.clientY, moved: false }
  dropTargetId = null
  hit.hover = true
  hoverPet = hit
  sendHit(true)
})

window.addEventListener('mouseup', (e) => {
  if (brightDragging) {
    brightDragging = false
    sendHit(true)
    return
  }
  if (!dragPet) return
  const p = dragPet
  dragPet = null
  const wasMoved = press.moved
  press.moved = false

  if (!wasMoved) {
    // 单击（同时识别双击）
    const t = performance.now()
    const isDouble = lastClickPet === p && t - lastClickAt < 320
    lastClickPet = p
    lastClickAt = t
    onClickPet(p)
    if (isDouble && !p.bondedId) {
      // 双击未绑定的宠物：唤起主窗口
      api.showMiniPanel()
    }
    releasePet(p)
    return
  }

  // 拖拽松手：落在图标上 → 认住并选中该图标
  const target = dropTargetId ? iconById.get(dropTargetId) ?? null : null
  dropTargetId = null
  if (target) {
    bondPet(p, target)
  } else {
    p.state = 'idle'
    p.stateT = 0
    p.nextThinkAt = nowSec() + 0.4 + rng() * 0.5
    p.tilt = 0
    hop(p, 60)
    burst(p.x, p.y - 2, 'spark', '#DCEFC8', 4, 50)
  }
  const hit = petAt(e.clientX, e.clientY)
  hoverPet = hit && hit !== p ? hit : null
  sendHit(!!hoverPet)
})

window.addEventListener('dblclick', (e) => {
  if (brightPanelHit(e.clientX, e.clientY)) {
    e.preventDefault()
    applyBrightness(MODEL_BRIGHTNESS_DEFAULT)
  }
})

window.addEventListener('mousewheel', (e: Event) => {
  const we = e as WheelEvent
  if (!brightPanelHit(we.clientX, we.clientY)) return
  we.preventDefault()
  const dir = we.deltaY < 0 ? 1 : -1
  applyBrightness(brightness + dir * MODEL_BRIGHTNESS_STEP)
}, { passive: false })

window.addEventListener('contextmenu', (e) => {
  e.preventDefault()
  const hit = petAt(e.clientX, e.clientY)
  api.showContextMenu({
    desktop: true,
    solo: false,
    id: hit?.def.id ?? 'd-leaf',
    species: hit?.def.species ?? 'leaf',
    name: hit?.def.name ?? '小家伙',
    big: false,
    variant: hit?.idx ?? 0
  })
})

// ---------------------------------------------------------------------------
// 行为更新
// ---------------------------------------------------------------------------

const PERCH_LABEL: Record<PerchAction, string> = {
  stand: '站在', sit: '坐在', hang: '挂在', lie: '趴在',
  climb: '爬上', jump: '跳向', travel: '跑向'
}

/** 进入某个图标上的视觉动作（站立 / 坐下 / 悬挂 / 趴着 / 攀爬） */
function beginPerch(p: DPet, ic: DesktopIconInfo, action?: PerchAction): void {
  const ctx = makePerchContext(p)
  const act = action && availablePerchActions(ic, ctx).includes(action)
    ? action
    : choosePerchAction(ic, ctx, p.perchAction)
  const plan = planPerch(ic, act, ctx)
  p.perch = plan
  p.perchIconId = ic.id
  p.perchAction = act
  p.perchT = 0
  p.perchDur = act === 'climb' ? 2.6 + rng() * 1.6 : 3.6 + rng() * 3.4
  p.perchDirty = false
  p.targetIconId = ic.id
  p.state = 'perch'
  p.stateT = 0
  p.afterWalk = 'perch'
  p.lift = 0
  p.liftV = 0
  // 姿势与锚点都平滑过渡，不在同一图标换姿势 / 落地时瞬跳
  setPoseTarget(p, plan.pose, false)
  p.poseSway = 0
  p.grips = plan.grips
  p.edge = plan.edge
  p.facing = plan.facing
  p.joy = Math.max(p.joy, 0.45)
  if (!p.bubble || p.bubble.kind !== 'reaction') {
    say(p, `${PERCH_LABEL[act]}「${shortName(ic.name)}」`, undefined, 1.8, 'info')
  }
  burst(p.x, p.y - petH * 0.45, 'spark', '#FFF0A8', 3, 50)
}

/** 从当前位置起跳 / 跨图标移动到目标图标 */
function startIconTravel(p: DPet, ic: DesktopIconInfo, mode: 'jump' | 'travel'): void {
  const ctx = makePerchContext(p)
  const plan = planPerch(ic, 'stand', ctx)
  p.moveFromX = p.x
  p.moveFromY = p.y
  p.moveToX = plan.x
  p.moveToY = plan.y
  const dist = Math.hypot(plan.x - p.x, plan.y - p.y)
  p.moveDur = mode === 'jump' ? clamp(0.42 + dist / 680, 0.42, 0.95) : clamp(0.65 + dist / 320, 0.65, 2.1)
  p.moveArc = mode === 'jump' ? clamp(dist * 0.32, 26, 92) : clamp(dist * 0.12, 12, 46)
  p.targetIconId = ic.id
  p.afterWalk = mode
  p.state = 'walk'
  p.stateT = 0
  p.lift = 0
  p.liftV = 0
  p.squash = Math.min(p.squash, -0.07)
  setPoseTarget(p, airPose(mode, clamp(plan.pose.scale, 0.62, 1.18)), false)
  p.poseSway = 0
  p.perch = null
  p.perchIconId = null
  p.grips = []
  p.edge = null
}

function chooseNext(p: DPet, now: number): void {
  if (!hasPerchTargets()) {
    const spot = pickStrollSpot(p)
    p.strollX = spot.x
    p.strollY = spot.y
    p.targetIconId = null
    p.afterWalk = 'stroll'
    p.state = 'walk'
    p.stateT = 0
    return
  }

  const ctx = makePerchContext(p)
  const claimed = new Set<string>()
  for (const q of pets) {
    if (q === p) continue
    if (q.targetIconId) claimed.add(q.targetIconId)
    if (q.bondedId) claimed.add(q.bondedId)
    if (q.perchIconId) claimed.add(q.perchIconId)
  }

  // 认住的图标：优先回到它身上继续做视觉动作
  const bonded = p.bondedId ? iconById.get(p.bondedId) ?? null : null
  if (bonded && rng() < 0.86) {
    startIconTravel(p, bonded, 'travel')
    return
  }

  // 86% 概率去图标上玩（优先相邻图标，形成跨图标跳跃 / 移动），否则地面散步
  if (rng() < 0.86) {
    let hop = p.perchIconId && iconById.has(p.perchIconId)
      ? chooseNextIcon(iconById.get(p.perchIconId)!, ctx, claimed)
      : null
    if (!hop) {
      const cands = icons.filter((ic) => {
        if (claimed.has(ic.id)) return false
        const a = planPerch(ic, 'stand', ctx)
        return !occupiedByOther(a.x, a.y, p, petW * 0.55, petH * 0.35)
      })
      const pool = cands.length ? cands : icons.filter((ic) => !claimed.has(ic.id))
      const fallback = pool.length ? pool : icons
      if (fallback.length) {
        const near = fallback
          .map((ic) => ({ ic, d: Math.hypot(ic.x + ic.w * 0.5 - p.x, ic.y + ic.h * 0.5 - p.y) }))
          .sort((a, b) => a.d - b.d)
        const pick = near[Math.floor(rng() * Math.min(6, near.length))].ic
        hop = { ic: pick, mode: 'travel', via: [] }
      }
    }
    if (hop) {
      startIconTravel(p, hop.ic, hop.mode)
      return
    }
  }

  const spot = pickStrollSpot(p)
  p.strollX = spot.x
  p.strollY = spot.y
  p.targetIconId = null
  p.afterWalk = 'stroll'
  p.state = 'walk'
  p.stateT = 0
}

function updatePets(dt: number, now: number): void {
  for (const p of pets) {
    p.stateT += dt
    p.joy = Math.max(0, p.joy - dt * 0.55)
    p.walking = false

    // 朝向变化时给一个轻微“转身”缓冲
    if (p.facing !== p.lastFacing) {
      p.lastFacing = p.facing
      p.turnT = 0.22
    }
    if (p.turnT > 0) p.turnT = Math.max(0, p.turnT - dt)

    // 连续转向 + 姿势阻尼追踪（帧率无关，启动/停止/切换不瞬跳）
    p.facingFrac = approach(p.facingFrac, p.facing, dt, 0.15)
    // 次级摆动默认柔和归零，由悬停/栖息分支各自写入
    p.poseSway = approach(p.poseSway, 0, dt, 0.12)
    if (p.poseTarget) {
      // 悬吊 ↔ 站立这类大角度切换放慢收势，小调整保持轻快
      const turnGap = p.poseCur ? Math.abs(p.poseTarget.rotZ - p.poseCur.rotZ) : 0
      const poseTau = 0.13 + 0.14 * Math.min(1, turnGap / 2.2)
      p.poseCur = p.poseCur ? approachPose(p.poseCur, p.poseTarget, dt, poseTau) : { ...p.poseTarget }
    } else if (p.poseCur) {
      p.poseCur = approachPose(p.poseCur, DEFAULT_MOTION_POSE, dt, 0.18)
      if (Math.abs(p.poseCur.rotZ) < 0.008 && Math.abs(p.poseCur.scaleY - 1) < 0.008 &&
          Math.abs(p.poseCur.scaleX - 1) < 0.008) {
        p.poseCur = null
      }
    }
    // 压扁弹簧：起跳蓄力 / 落地缓冲自然回弹
    p.squashV += (-p.squash * 175 - p.squashV * 17) * dt
    p.squash = clamp(p.squash + p.squashV * dt, -0.16, 0.2)
    p.pose = renderPose(p)

    // 垂直弹跳（图标上的动作 / 跳跃 / 跨图标移动由各自状态直接控制 lift，不套重力）
    const customLift = p.state === 'perch' || p.state === 'bond' ||
      (p.state === 'walk' && (p.afterWalk === 'jump' || p.afterWalk === 'travel'))
    if (!customLift && (p.lift > 0 || p.liftV !== 0)) {
      if (p.state === 'drag') {
        p.lift += (8 - p.lift) * Math.min(1, dt * 10)
        p.liftV = 0
      } else {
        p.liftV -= 900 * dt
        p.lift += p.liftV * dt
        if (p.lift <= 0) {
          p.lift = 0
          if (p.liftV < -140) {
            landSquash(p, clamp(-p.liftV / 1100, 0.05, 0.15))
            p.liftV = -p.liftV * 0.26
          } else p.liftV = 0
        }
      }
    } else if (p.state === 'drag') {
      p.lift += (8 - p.lift) * Math.min(1, dt * 10)
    }

    if (p.state === 'drag') {
      p.tilt += (clamp(p.tilt, -0.26, 0.26) - p.tilt) * Math.min(1, dt * 8)
      p.walking = false
      continue
    }

    // —— 悬停：暂停路径进度，柔和转身看鼠标；姿态插值与呼吸继续，不硬冻结 ——
    const hovering = hoverPet === p
    p.hoverBlend = approach(p.hoverBlend, hovering ? 1 : 0, dt, hovering ? 0.14 : 0.2)
    if (hovering) {
      p.hoverT += dt
      faceTo(p, mouse.x)
      let targetTilt = clamp((mouse.x - p.x) / 260, -0.16, 0.16)
      if (mouse.y < p.y - petH * 0.8) targetTilt += 0.06
      p.tilt = approach(p.tilt, targetTilt, dt, 0.11)
      p.poseSway = Math.sin(now * 1.6 + p.phase) * 0.012
      continue
    }
    p.hoverT = 0

    // —— 图标视觉互动：站立 / 坐下 / 悬挂 / 趴着 / 攀爬 ——
    if (p.state === 'perch') {
      const ic = p.perchIconId ? iconById.get(p.perchIconId) ?? null : null
      if (!ic || !hasPerchTargets()) {
        if (p.bondedId && !ic) p.bondedId = null
        fallbackToDefault(p)
        continue
      }
      const ctx = makePerchContext(p)
      const wasDirty = p.perchDirty
      if (wasDirty || !p.perch) {
        const act = p.perchAction && availablePerchActions(ic, ctx).includes(p.perchAction)
          ? p.perchAction
          : choosePerchAction(ic, ctx, p.perchAction)
        p.perch = planPerch(ic, act, ctx)
        p.perchAction = act
        p.perchDirty = false
      }
      p.perchT += dt
      const plan = p.perch
      let ax = plan.x
      let ay = plan.y
      let grips = plan.grips
      let lift = 0
      if (plan.action === 'climb') {
        const prog = clamp(p.perchT / Math.max(0.4, p.perchDur), 0, 1)
        const c = climbAt(ic, plan, prog, ctx)
        ax = c.x; ay = c.y; lift = c.lift; grips = c.grips
        p.poseSway = Math.sin(now * 11 + p.phase) * 0.05
      } else if (plan.action === 'hang') {
        const sway = Math.sin(now * 2.3 + p.phase)
        p.poseSway = sway * 0.075
        ax = plan.x + sway * ic.w * 0.06
      } else {
        p.poseSway = Math.sin(now * 1.7 + p.phase) * 0.025
      }
      p.facing = plan.facing
      setPoseTarget(p, plan.pose, false)
      const follow = wasDirty ? 1 : Math.min(1, dt * 10)
      p.x += (ax - p.x) * follow
      p.y += (ay - p.y) * follow
      p.lift = lift
      p.grips = grips
      p.edge = plan.edge
      p.tilt = approach(p.tilt, Math.sin(now * 1.7 + p.phase) * 0.025, dt, 0.14)

      if (p.perchT >= p.perchDur) {
        p.perchT = 0
        const stay = p.bondedId === ic.id && rng() < 0.6
        const hop = stay ? null : chooseNextIcon(ic, ctx, new Set())
        if (hop) startIconTravel(p, hop.ic, hop.mode)
        else if (stay || rng() < 0.45) beginPerch(p, ic, choosePerchAction(ic, ctx, p.perchAction))
        else fallbackToDefault(p)
      }
      continue
    }

    // 兼容旧 bond 状态：直接转为图标上的视觉动作
    if (p.state === 'bond' && p.bondedId) {
      const ic = iconById.get(p.bondedId)
      if (!ic) { p.bondedId = null; fallbackToDefault(p); continue }
      beginPerch(p, ic, p.perchAction ?? undefined)
      continue
    }

    // —— 鼠标靠近：跟随 / 注视（不打断“去图标”与“图标动作”状态） ——
    const cursorNear = mouse.inside && !dragPet
    const cdx = mouse.x - p.x
    const cdy = mouse.y - (p.y - petH * 0.5)
    const cdist = Math.hypot(cdx, cdy)

    // 跟随鼠标：只在地面散步/发呆且鼠标在附近
    if (cursorNear && cdist < 190 && p.state !== 'greet') {
      const goingToIcon = p.afterWalk === 'greet' || p.afterWalk === 'jump' || p.afterWalk === 'travel' || p.afterWalk === 'perch'
      if (!goingToIcon) {
        faceTo(p, mouse.x)
        if (cdist > 78) {
          const speed = 58
          const step = Math.min(cdist - 70, speed * dt)
          p.x = clamp(p.x + (cdx / cdist) * step, 26, W - 26)
          p.y = clamp(p.y + (cdy / cdist) * step, petH * 0.55, H - 16)
          p.walking = step > 0.3
        }
        const targetTilt = p.walking ? Math.sin(now * 9 + p.phase) * 0.055 : Math.sin(now * 1.8 + p.phase) * 0.03
        p.tilt += (targetTilt - p.tilt) * Math.min(1, dt * 8)
        // 跟随途中若原地发呆，顺手安排下一次思考
        if (p.state === 'idle' && p.nextThinkAt < now) p.nextThinkAt = now + 0.6
        if (p.state === 'walk' && p.afterWalk === 'stroll') { p.state = 'idle'; p.stateT = 0; p.nextThinkAt = now + 1.0 }
        continue
      }
    }

    if (p.state === 'idle') {
      const targetTilt = Math.sin(now * 1.8 + p.phase) * 0.035 + Math.sin(now * 0.6 + p.phase * 2) * 0.02
      p.tilt += (targetTilt - p.tilt) * Math.min(1, dt * 7)
      if (now >= p.nextThinkAt) chooseNext(p, now)
      continue
    }

    if (p.state === 'greet') {
      const ic = p.targetIconId ? iconById.get(p.targetIconId) : null
      if (ic) faceTo(p, ic.x + ic.w * 0.5)
      const targetTilt = Math.sin(now * 2.4 + p.phase) * 0.05 - 0.05
      p.tilt += (targetTilt - p.tilt) * Math.min(1, dt * 7)
      if (p.stateT > 2.4) {
        // 只收起打招呼的旁白气泡；若期间用户触发了规则互动，判定气泡留着播完
        if (p.bubble && p.bubble.kind !== 'reaction') p.bubble = null
        p.targetIconId = null
        p.state = 'idle'
        p.stateT = 0
        p.nextThinkAt = now + 0.5 + rng() * 1.4
      }
      continue
    }

    // state === 'walk'
    if (p.afterWalk === 'jump' || p.afterWalk === 'travel') {
      const ic = p.targetIconId ? iconById.get(p.targetIconId) ?? null : null
      if (!ic || !hasPerchTargets()) { fallbackToDefault(p); continue }
      const ctx = makePerchContext(p)
      const dest = planPerch(ic, 'stand', ctx)
      p.moveToX = dest.x
      p.moveToY = dest.y
      if (p.perchDirty) { p.moveFromX = p.x; p.moveFromY = p.y; p.perchDirty = false }
      const prog = clamp(p.stateT / Math.max(0.15, p.moveDur), 0, 1)
      const ease = smoothstep(prog)
      p.x = p.moveFromX + (p.moveToX - p.moveFromX) * ease
      p.y = p.moveFromY + (p.moveToY - p.moveFromY) * ease
      // 触地一阶导数为 0 的平滑小跳弧，消除 abs(sin) 的折角抖动
      const hops = Math.max(1, Math.round(p.moveDur / 0.42))
      const arc = p.afterWalk === 'travel'
        ? bounceArc((prog * hops) % 1)
        : bounceArc(prog)
      p.lift = arc * p.moveArc
      p.facing = p.moveToX >= p.moveFromX ? 1 : -1
      p.walking = true
      p.tilt = approach(p.tilt, Math.sin(prog * Math.PI * 2 + p.phase) * 0.06, dt, 0.08)
      p.poseSway = 0
      setPoseTarget(p, airPose(p.afterWalk, dest.pose.scale), false)
      if (prog >= 1) {
        p.lift = 0
        p.liftV = 0
        landSquash(p, 0.09)
        beginPerch(p, ic, choosePerchAction(ic, ctx, p.perchAction))
        burst(p.x, p.y - petH * 0.7, 'star', '#FFF0A8', 3, 60)
      }
      continue
    }

    let tx: number
    let ty: number
    let speed: number
    let ic: DesktopIconInfo | null = null
    if (p.afterWalk === 'stroll') {
      tx = p.strollX
      ty = p.strollY
      speed = 82
    } else {
      ic = p.targetIconId ? iconById.get(p.targetIconId) ?? null : null
      if (!ic) {
        p.state = 'idle'
        p.stateT = 0
        p.nextThinkAt = now + 0.2
        continue
      }
      const a = iconAnchor(ic, p)
      tx = a.x
      ty = a.y
      speed = p.afterWalk === 'bond' ? 120 : 108
    }
    const dx = tx - p.x
    const dy = ty - p.y
    const d = Math.hypot(dx, dy)
    if (d <= 4) {
      p.x = tx
      p.y = ty
      p.walking = false
      if (p.afterWalk === 'greet' && ic) {
        p.state = 'greet'
        p.stateT = 0
        p.joy = 1
        hop(p, 105)
        faceTo(p, ic.x + ic.w * 0.5)
        say(p, `发现「${shortName(ic.name)}」`, undefined, 2.0, 'info')
        burst(p.x, p.y - petH * 0.8, 'spark', '#FFF0A8', 4, 60)
        chime(PET_CHIME[p.def.species] ?? [523.25, 659.25, 783.99], 0.03)
      } else if (p.afterWalk === 'bond' && ic) {
        p.state = 'bond'
        p.stateT = 0
        p.nextThinkAt = now + 3.5 + rng() * 2
        p.joy = 1
        hop(p, 95)
        faceTo(p, ic.x + ic.w * 0.5)
        say(p, `认住「${shortName(ic.name)}」啦`, '只在图标上玩，不会打开', 2.6, 'happy')
        burst(p.x, p.y - petH * 0.8, 'heart', '#F7A8B0', 4)
        burst(p.x, p.y - petH * 0.85, 'star', '#F5D97A', 4, 88)
      } else {
        p.state = 'idle'
        p.stateT = 0
        p.nextThinkAt = now + 0.8 + rng() * 2.2
      }
      continue
    }
    const step = Math.min(d, speed * dt)
    p.x = clamp(p.x + (dx / d) * step, 24, W - 24)
    p.y = clamp(p.y + (dy / d) * step, petH * 0.5, H - 12)
    if (Math.abs(dx) > 2) p.facing = dx > 0 ? 1 : -1
    p.walking = true
    const targetTilt = Math.sin(now * 9.5 + p.phase) * 0.055 * (1 - Math.min(1, p.turnT / 0.22))
    p.tilt += (targetTilt - p.tilt) * Math.min(1, dt * 10)
  }
  separatePets()
}

/** 软分离：贴得太近的两只沿水平方向轻轻让开，避免叠成一只（拖拽中的不参与） */
function separatePets(): void {
  const sepX = petW * 0.88
  const sepY = petH * 0.5
  for (let i = 0; i < pets.length; i++) {
    const a = pets[i]
    if (a.state === 'drag') continue
    for (let j = i + 1; j < pets.length; j++) {
      const b = pets[j]
      if (b.state === 'drag') continue
      const dx = b.x - a.x
      const dy = b.y - a.y
      if (Math.abs(dx) >= sepX || Math.abs(dy) >= sepY) continue
      const dir = dx === 0 ? (a.idx < b.idx ? 1 : -1) : dx > 0 ? 1 : -1
      const overlap = sepX - Math.abs(dx)
      // 只推还在地面走动/发呆的那只，正在图标上做动作或跨图标移动的尽量不动
      const aFixed = a.state === 'greet' || a.state === 'bond' || a.state === 'perch' ||
        (a.state === 'walk' && (a.afterWalk === 'jump' || a.afterWalk === 'travel'))
      const bFixed = b.state === 'greet' || b.state === 'bond' || b.state === 'perch' ||
        (b.state === 'walk' && (b.afterWalk === 'jump' || b.afterWalk === 'travel'))
      let aMove = overlap * 0.5
      let bMove = overlap * 0.5
      if (aFixed && !bFixed) { aMove = 0; bMove = overlap }
      else if (bFixed && !aFixed) { bMove = 0; aMove = overlap }
      a.x = clamp(a.x - dir * aMove, 20, W - 20)
      b.x = clamp(b.x + dir * bMove, 20, W - 20)
    }
  }
}

// ---------------------------------------------------------------------------
// 2D 叠加层：图标高亮框 / 名称标签 / 气泡 / 粒子 / 提示
// ---------------------------------------------------------------------------

const FONT = '"Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif'

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w * 0.5, h * 0.5)
  g.beginPath()
  g.moveTo(x + rr, y)
  g.lineTo(x + w - rr, y)
  g.quadraticCurveTo(x + w, y, x + w, y + rr)
  g.lineTo(x + w, y + h - rr)
  g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h)
  g.lineTo(x + rr, y + h)
  g.quadraticCurveTo(x, y + h, x, y + h - rr)
  g.lineTo(x, y + rr)
  g.quadraticCurveTo(x, y, x + rr, y)
  g.closePath()
}

function drawHeart(g: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, alpha = 1): void {
  g.save()
  g.globalAlpha *= alpha
  g.fillStyle = color
  g.beginPath()
  g.moveTo(x, y + s * 0.32)
  g.bezierCurveTo(x, y, x - s * 0.5, y - s * 0.1, x - s * 0.5, y - s * 0.36)
  g.bezierCurveTo(x - s * 0.5, y - s * 0.68, x - s * 0.08, y - s * 0.68, x, y - s * 0.36)
  g.bezierCurveTo(x + s * 0.08, y - s * 0.68, x + s * 0.5, y - s * 0.68, x + s * 0.5, y - s * 0.36)
  g.bezierCurveTo(x + s * 0.5, y - s * 0.1, x, y, x, y + s * 0.32)
  g.fill()
  g.restore()
}

function drawStar(g: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, alpha = 1, rot = 0): void {
  g.save()
  g.globalAlpha *= alpha
  g.translate(x, y)
  g.rotate(rot)
  g.fillStyle = color
  g.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * 2 * i) / 8
    const r = i % 2 === 0 ? s * 0.5 : s * 0.17
    if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    else g.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  g.closePath()
  g.fill()
  g.restore()
}

function drawIconMarkers(now: number): void {
  const t = now
  // 绑定的图标：柔光绿框 + 爱心徽章
  for (const p of pets) {
    if (!p.bondedId) continue
    const ic = iconById.get(p.bondedId)
    if (!ic) continue
    const x = ic.x - 9
    const y = ic.y - 9
    const w = ic.w + 18
    const h = ic.h + 18
    const pulse = 0.72 + 0.28 * Math.sin(t * 2.4 + p.phase)
    ctx.save()
    ctx.shadowColor = 'rgba(122, 190, 118, 0.9)'
    ctx.shadowBlur = 12
    ctx.strokeStyle = `rgba(126, 196, 122, ${0.82 + 0.18 * pulse})`
    ctx.lineWidth = 2.2
    roundRect(ctx, x, y, w, h, 14)
    ctx.stroke()
    ctx.restore()
    // 角落爱心徽章
    const bx = ic.x + ic.w + 2
    const by = ic.y - 2
    ctx.save()
    ctx.beginPath()
    ctx.arc(bx, by, 10, 0, Math.PI * 2)
    ctx.fillStyle = '#F0707E'
    ctx.shadowColor = 'rgba(240,112,126,0.55)'
    ctx.shadowBlur = 8
    ctx.fill()
    ctx.restore()
    drawHeart(ctx, bx, by + 1, 11, '#FFFFFF')
  }

  // 拖拽悬停目标：橙色高亮 + 标签
  if (dropTargetId) {
    const ic = iconById.get(dropTargetId)
    if (ic) {
      const x = ic.x - 11
      const y = ic.y - 11
      const w = ic.w + 22
      const h = ic.h + 22
      ctx.save()
      ctx.fillStyle = 'rgba(255, 190, 118, 0.18)'
      roundRect(ctx, x, y, w, h, 16)
      ctx.fill()
      ctx.shadowColor = 'rgba(255, 160, 86, 0.95)'
      ctx.shadowBlur = 14
      ctx.strokeStyle = '#FF9F58'
      ctx.lineWidth = 2.6
      ctx.setLineDash([8, 5])
      ctx.lineDashOffset = -((t * 26) % 13)
      roundRect(ctx, x, y, w, h, 16)
      ctx.stroke()
      ctx.restore()
      // 目标标签
      const label = `松手：选中「${shortName(ic.name, 11)}」`
      ctx.save()
      ctx.font = `600 12px ${FONT}`
      const tw = ctx.measureText(label).width
      const pw = tw + 18
      const ph = 24
      let px = clamp(ic.x + ic.w * 0.5 - pw * 0.5, 6, W - pw - 6)
      let py = ic.y - 11 - ph - 8
      if (py < 4) py = ic.y + ic.h + 26
      ctx.shadowColor = 'rgba(40, 40, 30, 0.22)'
      ctx.shadowBlur = 8
      ctx.shadowOffsetY = 2
      ctx.fillStyle = '#FF9F58'
      roundRect(ctx, px, py, pw, ph, 12)
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.fillStyle = '#FFFFFF'
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillText(label, px + pw * 0.5, py + ph * 0.5 + 0.5)
      ctx.restore()
    }
  }
}

/** 图标视觉互动的轻量接触提示：边缘高亮 + 小爪抓握点（纯装饰，不遮挡图标文字、不接收点击） */
function drawPerchVisuals(now: number): void {
  if (debugIconGuides) {
    ctx.save()
    ctx.setLineDash([3, 3])
    ctx.lineWidth = 1
    ctx.font = `9px ${FONT}`
    for (const ic of icons) {
      ctx.strokeStyle = 'rgba(70, 130, 90, 0.55)'
      ctx.strokeRect(ic.x, ic.y, ic.w, ic.h)
      ctx.fillStyle = 'rgba(40, 80, 50, 0.75)'
      ctx.fillText(shortName(ic.name, 8), ic.x, ic.y + ic.h + 10)
    }
    ctx.restore()
  }
  for (const p of pets) {
    const ic = p.perchIconId ? iconById.get(p.perchIconId) : null
    if (!ic || !p.pose || p.state !== 'perch') continue
    const pulse = 0.68 + 0.32 * Math.sin(now * 2.6 + p.phase)
    if (p.edge) {
      ctx.save()
      ctx.strokeStyle = p.def.accent
      ctx.globalAlpha = 0.42 * pulse
      ctx.lineWidth = 2.4
      ctx.lineCap = 'round'
      ctx.shadowColor = p.def.accent
      ctx.shadowBlur = 6
      ctx.beginPath()
      ctx.moveTo(p.edge.x1, p.edge.y1)
      ctx.lineTo(p.edge.x2, p.edge.y2)
      ctx.stroke()
      ctx.restore()
    }
    if (p.grips.length) {
      for (const g of p.grips) {
        ctx.save()
        ctx.globalAlpha = 0.85 * pulse
        ctx.beginPath()
        ctx.arc(g.x, g.y, 3.2, 0, Math.PI * 2)
        ctx.fillStyle = '#FFFDF4'
        ctx.fill()
        ctx.lineWidth = 1.3
        ctx.strokeStyle = p.def.accent
        ctx.stroke()
        ctx.restore()
      }
    }
  }
}

interface DrawBubbleOpts {
  anchorX: number
  anchorY: number
  title: string
  sub?: string
  why?: string
  tone: Bubble['tone']
}

/** 桌面气泡旁白折行：按最大宽度逐字测量，最多两行 */
function wrapBubbleLines(g: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const ch of text) {
    const test = cur + ch
    if (g.measureText(test).width > maxW && cur) {
      lines.push(cur)
      cur = ch
    } else {
      cur = test
    }
  }
  if (cur) lines.push(cur)
  if (lines.length > maxLines) {
    const out = lines.slice(0, maxLines)
    const last = out[maxLines - 1]
    out[maxLines - 1] = last.length > 1 ? last.slice(0, -1) + '…' : '…'
    return out
  }
  return lines
}

function drawBubble(o: DrawBubbleOpts): void {
  const titleFont = `600 12px ${FONT}`
  const subFont = `11px ${FONT}`
  const whyFont = `10px ${FONT}`
  ctx.save()
  ctx.font = titleFont
  const tw = ctx.measureText(o.title).width
  ctx.font = subFont
  const sw = o.sub ? ctx.measureText(o.sub).width : 0
  ctx.font = whyFont
  const whyLines = o.why ? wrapBubbleLines(ctx, o.why, 250, 2) : []
  const ww = Math.max(0, ...whyLines.map((l) => ctx.measureText(l).width))
  const w = Math.ceil(Math.max(tw, sw, ww)) + 22
  const h = 10 + 17 + (o.sub ? 15 : 0) + whyLines.length * 13 + 8
  let bx = clamp(o.anchorX - w * 0.5, 6, W - w - 6)
  let by = o.anchorY - h - 9
  let below = false
  if (by < 8) {
    // 头顶放不下就放到脚边
    by = o.anchorY + 14
    below = true
  }
  by = clamp(by, 6, H - h - 8)

  // 气泡底板
  ctx.shadowColor = 'rgba(42, 58, 42, 0.22)'
  ctx.shadowBlur = 10
  ctx.shadowOffsetY = 2
  ctx.fillStyle = 'rgba(255, 252, 243, 0.97)'
  ctx.strokeStyle = o.tone === 'happy' ? '#F2B27C' : o.tone === 'hint' ? '#8FB98A' : '#B7CFA8'
  ctx.lineWidth = 1.3
  roundRect(ctx, bx, by, w, h, 11)
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.stroke()

  // 小尾巴
  const tailX = clamp(o.anchorX, bx + 14, bx + w - 14)
  const ty = below ? by : by + h
  ctx.beginPath()
  if (below) {
    ctx.moveTo(tailX - 6, ty + 0.5)
    ctx.lineTo(tailX, ty - 6.5)
    ctx.lineTo(tailX + 6, ty + 0.5)
  } else {
    ctx.moveTo(tailX - 6, ty - 0.5)
    ctx.lineTo(tailX, ty + 6.5)
    ctx.lineTo(tailX + 6, ty - 0.5)
  }
  ctx.closePath()
  ctx.fillStyle = 'rgba(255, 252, 243, 0.97)'
  ctx.fill()
  ctx.strokeStyle = o.tone === 'happy' ? '#F2B27C' : o.tone === 'hint' ? '#8FB98A' : '#B7CFA8'
  ctx.lineWidth = 1.2
  ctx.stroke()

  // 文本
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = titleFont
  ctx.fillStyle = o.tone === 'happy' ? '#A9542E' : '#3C4A3A'
  ctx.fillText(o.title, bx + 11, by + 8 + 8.5)
  let textY = by + 8 + 17 + 4 + 6
  if (o.sub) {
    ctx.font = subFont
    ctx.fillStyle = '#6E7F68'
    ctx.fillText(o.sub, bx + 11, textY)
    textY += 15
  }
  if (whyLines.length) {
    ctx.font = whyFont
    ctx.fillStyle = '#8B9484'
    for (const ln of whyLines) {
      ctx.fillText(ln, bx + 11, textY)
      textY += 13
    }
  }
  ctx.restore()
}

function drawFx(): void {
  for (const f of fx) {
    const a = clamp(f.life / f.max, 0, 1)
    if (f.kind === 'heart') drawHeart(ctx, f.x, f.y, f.size * 1.7, f.color, a)
    else if (f.kind === 'star') drawStar(ctx, f.x, f.y, f.size * 1.6, f.color, a, f.rot)
    else {
      ctx.save()
      ctx.globalAlpha = a
      ctx.fillStyle = f.color
      ctx.beginPath()
      ctx.arc(f.x, f.y, f.size * 0.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  }
}

function drawHintBar(now: number): void {
  if (hintHideAt === 0) hintHideAt = now + 11
  const remain = hintHideAt - now
  if (remain <= 0) return
  const alpha = remain < 1.5 ? clamp(remain / 1.5, 0, 1) : 1
  const text = '宠物在图标顶/表面/边缘站立·坐下·悬挂·趴着·攀爬·跳跃 · 不打开图标 · 悬停宠物可六互动 / 休息'
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.font = `12px ${FONT}`
  const tw = ctx.measureText(text).width
  const w = Math.min(W - 24, tw + 30)
  const h = 28
  const x = (W - w) * 0.5
  const y = H - 40
  hintRect = { x, y, w, h }
  ctx.fillStyle = 'rgba(44, 60, 44, 0.78)'
  roundRect(ctx, x, y, w, h, 14)
  ctx.fill()
  ctx.fillStyle = '#F4FAEC'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, W * 0.5, y + h * 0.5 + 0.5, w - 20)
  ctx.restore()
}

/** 模型亮度调试面板：底部居中的滑块卡片（拖动 / 滚轮 ±5% / 双击恢复 100% / 点空白处收起） */
function drawBrightPanel(): void {
  if (!brightPanelOpen) return
  const w = 392
  const h = 100
  const x = Math.round((W - w) * 0.5)
  const y = Math.round(H - 56 - h)
  brightCard = { x, y, w, h }
  ctx.save()
  // 卡片底
  ctx.shadowColor = 'rgba(28, 42, 34, 0.30)'
  ctx.shadowBlur = 20
  ctx.shadowOffsetY = 6
  ctx.fillStyle = 'rgba(252, 254, 246, 0.97)'
  roundRect(ctx, x, y, w, h, 18)
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0
  ctx.shadowOffsetY = 0
  ctx.strokeStyle = 'rgba(126, 158, 126, 0.45)'
  ctx.lineWidth = 1
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 18)
  ctx.stroke()

  // 标题 + 数值
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = '#2E4433'
  ctx.font = `600 13px ${FONT}`
  ctx.fillText('☀ 模型亮度', x + 22, y + 25)
  const pct = Math.round(brightness * 100)
  ctx.textAlign = 'right'
  ctx.fillStyle = pct > 100 ? '#C98A2E' : pct < 100 ? '#5F7F86' : '#4C7A55'
  ctx.font = `700 14px ${FONT}`
  ctx.fillText(`${pct}%`, x + w - 22, y + 25)

  // 滑轨：左暗右亮渐变
  const tx = x + 30
  const tw = w - 60
  const ty = y + 56
  brightTrack = { x: tx, w: tw, y: ty }
  const grad = ctx.createLinearGradient(tx, 0, tx + tw, 0)
  grad.addColorStop(0, '#B9C4B6')
  grad.addColorStop(0.38, '#8FB98C')
  grad.addColorStop(0.65, '#E9D07E')
  grad.addColorStop(1, '#F3A95E')
  ctx.strokeStyle = 'rgba(196, 208, 190, 0.9)'
  ctx.lineWidth = 8
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(tx, ty)
  ctx.lineTo(tx + tw, ty)
  ctx.stroke()
  const kx = tx + tw * brightnessToFrac(brightness)
  ctx.strokeStyle = grad
  ctx.beginPath()
  ctx.moveTo(tx, ty)
  ctx.lineTo(Math.max(tx + 0.5, kx), ty)
  ctx.stroke()
  // 100% 刻度
  const x100 = tx + tw * brightnessToFrac(1)
  ctx.fillStyle = 'rgba(52, 78, 56, 0.42)'
  ctx.fillRect(Math.round(x100) - 1, ty - 10, 2, 20)
  // 滑块圆钮
  ctx.shadowColor = 'rgba(30, 46, 32, 0.30)'
  ctx.shadowBlur = 6
  ctx.shadowOffsetY = 2
  ctx.beginPath()
  ctx.arc(kx, ty, 11, 0, Math.PI * 2)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0
  ctx.shadowOffsetY = 0
  ctx.lineWidth = 2.5
  ctx.strokeStyle = '#3E5C44'
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(kx, ty, 4, 0, Math.PI * 2)
  ctx.fillStyle = '#5F8F62'
  ctx.fill()

  // 底部提示
  ctx.font = `11px ${FONT}`
  ctx.fillStyle = '#7F9382'
  ctx.textAlign = 'center'
  ctx.fillText('拖动调亮 / 调暗 · 滚轮 ±5% · 双击恢复 100% · 点空白处收起', x + w * 0.5, y + h - 15)
  ctx.restore()
}

function drawOverlay(now: number): void {
  ctx.clearRect(0, 0, W, H)
  drawPerchVisuals(now)
  drawIconMarkers(now)
  drawFx()

  for (const p of pets) {
    const lift = p.lift + (p.walking ? bounceArc((now * 1.6 + p.phase) % 1) * 3.2 : 0)
    const bodyBox = petBounds(p)
    const headY = bodyBox.y - lift + p.lift

    // WebGL 不可用时的降级：用物种代表色的圆团代替手办，保证图标动作仍可进行
    if (!renderer3d) {
      const cy = -petH * 0.5
      ctx.save()
      ctx.translate(p.x, p.y - p.lift)
      if (p.pose) {
        ctx.rotate(-p.pose.rotZ)
        ctx.scale(p.pose.scale * p.pose.scaleX, p.pose.scale * p.pose.scaleY)
      }
      ctx.fillStyle = p.def.accent
      ctx.beginPath()
      ctx.ellipse(0, cy, petW * 0.46, petH * 0.48, p.tilt, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#FFFFFF'
      const dx = p.facing * petW * 0.12
      ctx.beginPath()
      ctx.arc(-petW * 0.14 + dx, cy - petH * 0.08, petH * 0.07, 0, Math.PI * 2)
      ctx.arc(petW * 0.14 + dx, cy - petH * 0.08, petH * 0.07, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#33402F'
      ctx.beginPath()
      ctx.arc(-petW * 0.14 + dx, cy - petH * 0.08, petH * 0.032, 0, Math.PI * 2)
      ctx.arc(petW * 0.14 + dx, cy - petH * 0.08, petH * 0.032, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    const b = p.bubble
    if (b && now < b.until) {
      drawBubble({ anchorX: p.x, anchorY: headY, title: b.title, sub: b.sub, why: b.why, tone: b.tone })
    }
    // 悬停时在桌面上直接给出六种互动 + 休息的快捷条（按提示词在桌面进行互动）
    if (hoverPet === p && !dragPet) drawActionBar(p)
  }
  drawHintBar(now)
  drawBrightPanel()
}

// ---------------------------------------------------------------------------
// 主循环
// ---------------------------------------------------------------------------

let renderer3d: DesktopPet3D | null = null
let lastFrame = 0
let animPaused = false

api.onPetCommand('pet:pause-anim', (detail) => {
  animPaused = !!detail
})

// 右键菜单「互动」：{ action, id?, species?, key?, all? }
api.onPetCommand('pet:action', (detail) => {
  const payload = (detail && typeof detail === 'object' ? detail : {}) as {
    action?: string
    id?: string
    species?: string
    key?: string
    all?: boolean
  }
  const action = payload.action || 'pet'
  if (action === 'resetAll') {
    rules.resetAll(Date.now())
    for (const p of pets) {
      p.bubble = null
      p.lastRuleId = null
      p.joy = 0
    }
    burst(W * 0.5, H * 0.5, 'star', '#F5D97A', 10, 90)
    return
  }
  let targets: DPet[]
  if (payload.key) targets = pets.filter((q) => q.def.id === payload.key)
  else if (payload.all) targets = [...pets]
  else targets = pets.filter((q) => q.def.id === payload.id || q.def.species === payload.species)
  if (!targets.length) targets = [...pets]
  for (const p of targets) {
    if (action === 'rest') restPet(p)
    else performAction(p, action as ActionId)
  }
})

// 托盘/右键「喂零食」与「打个招呼」同步到桌面漫游
api.onPetCommand('pet:feed', () => {
  for (const p of pets) performAction(p, 'snack')
})
api.onPetCommand('pet:switch', (detail) => {
  const id = String(detail ?? '')
  if (id === 'all') {
    for (const p of pets) performAction(p, 'call')
    return
  }
  const p = pets.find((q) => q.def.id === id || q.def.species === id)
  if (p) performAction(p, 'call')
})

// 主进程右键菜单「打开亮度滑块」→ 展开面板
api.onPetCommand('pet:brightness-panel', () => {
  brightPanelOpen = true
  hintHideAt = Math.max(hintHideAt, nowSec() + 6)
})

// 其它窗口（或右键菜单 / 托盘）改了亮度 → 实时同步过来
api.onModelBrightness((v) => {
  if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v - brightness) > 0.0001) applyBrightness(v, false)
})

function buildDraws(now: number): DeskPetDraw[] {
  const out: DeskPetDraw[] = []
  for (const p of pets) {
    const lift = p.lift + (p.walking ? bounceArc((now * 1.6 + p.phase) % 1) * 3.2 : 0)
    const view = rules.view(p.def.species, Date.now())
    // 呼吸幅度随悬停淡入淡出连续变化，不在状态边界上突变
    const liveliness = 0.72 + 0.46 * (1 - p.hoverBlend)
    out.push({
      id: p.def.id,
      species: p.def.species,
      x: p.x,
      y: p.y,
      lift,
      modelH: petH,
      facing: p.facing,
      facingFrac: p.facingFrac,
      tilt: p.tilt,
      breath: breathWave(now, p.phase, liveliness) + (p.state === 'drag' ? 0.02 : 0),
      phase: p.phase,
      dragging: p.state === 'drag',
      pose: p.pose ?? undefined,
      plant: {
        petId: view.petId,
        reaction: view.reaction,
        progress: view.progress,
        profile: PETS[view.petId],
        stats: view.stats
      }
    })
  }
  return out
}

function frame(nowMs: number): void {
  const dt = Math.min(0.05, Math.max(0, (nowMs - lastFrame) / 1000))
  lastFrame = nowMs
  const now = nowMs / 1000

  updatePets(dt, now)
  updateFx(dt)
  if (animPaused) {
    // 暂停时保持画面：只重绘不推进
    if (renderer3d) {
      try { renderer3d.render(buildDraws(now)) } catch (err) { errs.push('render3d: ' + String(err)) }
    }
    drawOverlay(now)
    requestAnimationFrame(frame)
    return
  }

  if (renderer3d) {
    try { renderer3d.render(buildDraws(now)) } catch (err) { errs.push('render3d: ' + String(err)) }
  }
  drawOverlay(now)
  requestAnimationFrame(frame)
}

function onResize(): void {
  const nw = Math.max(320, window.innerWidth || screenW)
  const nh = Math.max(240, window.innerHeight || screenH)
  if (nw === W && nh === H) return
  W = nw
  H = nh
  setupCanvas()
  renderer3d?.resize(W, H)
  for (const p of pets) {
    p.x = clamp(p.x, 20, W - 20)
    p.y = clamp(p.y, petH * 0.5, H - 12)
  }
  if (icons.length) {
    void api.refreshDesktopIcons().then((p) => { if (p) applyPayload(p as DesktopIconsPayload) }).catch(() => {})
  }
}

window.addEventListener('resize', onResize)
api.onDesktopLayout(() => { window.setTimeout(onResize, 60) })
api.onDesktopIcons((raw) => {
  const p = raw as DesktopIconsPayload | null
  if (p) applyPayload(p)
})

async function boot(): Promise<void> {
  try {
    renderer3d = new DesktopPet3D('dpet-gl-canvas', W, H)
    renderer3d.setBrightness(brightness)
  } catch (err) {
    errs.push('init3d: ' + String(err))
    renderer3d = null
  }
  // 启动时把本机保存的亮度同步给主进程，再广播给花园 / 单宠小窗
  api.setModelBrightness(brightness)
  initPets()
  try {
    const p = (await api.getDesktopIcons()) as DesktopIconsPayload | null
    if (p) applyPayload(p)
  } catch { /* 主进程尚未就绪时等待推送 */ }
  lastFrame = performance.now()
  requestAnimationFrame(frame)
  // 诊断接口：便于自动化检查图标识别 / 宠物状态
  // 调试接口：直接设置模型亮度（0.55 ~ 1.9）/ 打开或收起亮度滑块面板
  ;(window as unknown as { __plantRules?: unknown }).__plantRules = {
    session: rules,
    interact: (species: string, action: string) => {
      const p = pets.find((q) => q.def.species === species) ?? pets[0]
      if (!p) return null
      if (action === 'rest') { restPet(p); return { rest: true } }
      performAction(p, action as ActionId)
      return rules.currentDecision(p.def.species) ?? null
    },
    doAt: (species: string, action: ActionId, nowMs: number) => {
      const p = pets.find((q) => q.def.species === species) ?? pets[0]
      const d = rules.interact(species as never, action, nowMs)
      if (p) showDecision(p, d)
      return d
    },
    resetAll: () => rules.resetAll(),
    bubbles: () => pets.map((p) => ({ name: p.def.name, species: p.def.species, ruleId: p.lastRuleId, bubble: p.bubble ?? null })),
    activePet: (species: string) => rules.view(species as never, Date.now())
  }
  ;(window as unknown as { __dpetSetBrightness?: (v: number) => void }).__dpetSetBrightness = (v: number) => applyBrightness(v)
  ;(window as unknown as { __dpetBrightPanel?: (open: boolean) => void }).__dpetBrightPanel = (open: boolean) => {
    brightPanelOpen = !!open
    if (brightPanelOpen) hintHideAt = Math.max(hintHideAt, nowSec() + 6)
  }
  ;(window as unknown as { __dpetDebug?: () => unknown }).__dpetDebug = () => ({
    icons: icons.length,
    source: payloadSource,
    iconSize,
    cellW,
    cellH,
    openItemCalls,
    screen: { w: W, h: H },
    brightness: renderer3d ? renderer3d.getBrightness() : brightness,
    brightPanelOpen,
    actionBar: hoverPet ? actionBarRect(hoverPet) : null,
    pets: pets.map((p) => ({
      id: p.def.id,
      x: Math.round(p.x),
      y: Math.round(p.y),
      state: p.state,
      bonded: p.bondedId,
      target: p.targetIconId,
      perchAction: p.perchAction,
      perchIconId: p.perchIconId,
      perchSpot: p.perch?.spot ?? null,
      pose: p.pose ? { ...p.pose } : null,
      facingFrac: Math.round(p.facingFrac * 100) / 100,
      squash: Math.round(p.squash * 1000) / 1000,
      hoverBlend: Math.round(p.hoverBlend * 100) / 100,
      available: p.perchIconId && iconById.has(p.perchIconId)
        ? availablePerchActions(iconById.get(p.perchIconId)!, makePerchContext(p))
        : [],
      bubble: p.bubble?.title ?? null
    }))
  })
  // 图标视觉互动调试入口：强制指定动作 / 图标，便于自动化验证七种动作与几何适配
  ;(window as unknown as { __dpetPerch?: (cmd: Record<string, unknown>) => unknown }).__dpetPerch = (cmd) => {
    const action = typeof cmd.action === 'string' ? cmd.action : undefined
    const species = typeof cmd.species === 'string' ? cmd.species : undefined
    const iconIndex = typeof cmd.iconIndex === 'number' ? cmd.iconIndex : -1
    const p = (species ? pets.find((q) => q.def.species === species) : undefined) ?? pets[0]
    const ic = iconIndex >= 0 ? icons[iconIndex] : (p.perchIconId ? iconById.get(p.perchIconId) : undefined) ?? icons[0]
    if (!p || !ic) return { ok: false, reason: 'no target' }
    if (action === 'jump' || action === 'travel' || action === 'move') {
      const hop = chooseNextIcon(ic, makePerchContext(p), new Set())
      const dest = hop?.ic ?? icons.find((o) => o.id !== ic.id)
      if (!dest) return { ok: false, reason: 'no neighboring icon' }
      if (action === 'move') { beginPerch(p, dest, 'stand'); return { ok: true, action: 'stand', iconId: dest.id } }
      startIconTravel(p, dest, action === 'jump' ? 'jump' : 'travel')
      return { ok: true, action, iconId: dest.id, from: ic.id }
    }
    beginPerch(p, ic, action as PerchAction | undefined)
    return { ok: true, action: p.perchAction, iconId: ic.id, spot: p.perch?.spot, x: Math.round(p.x), y: Math.round(p.y), pose: p.pose }
  }
  ;(window as unknown as { __dpetIconGuides?: (on: boolean) => void }).__dpetIconGuides = (on) => { debugIconGuides = !!on }
  // 调试：注入/清空图标快照，验证无目标降级与不同尺寸/排列下的自动适配（不影响真实桌面）
  ;(window as unknown as { __dpetSetIcons?: (payload: DesktopIconsPayload | null) => unknown }).__dpetSetIcons = (payload) => {
    applyPayload(payload ?? {
      icons: [], iconSize, cellW, cellH,
      screen: { x: 0, y: 0, width: W, height: H }, source: 'none', updatedAt: Date.now()
    })
    return (window as unknown as { __dpetDebug?: () => unknown }).__dpetDebug?.()
  }
  ;(window as unknown as { __dpetIconLayout?: () => unknown }).__dpetIconLayout = () => ({
    iconSize, cellW, cellH, source: payloadSource,
    icons: icons.map((ic) => ({ id: ic.id, name: ic.name, kind: ic.kind, x: ic.x, y: ic.y, w: ic.w, h: ic.h, actions: availablePerchActions(ic, makePerchContext(null)) }))
  })
}

void boot()
