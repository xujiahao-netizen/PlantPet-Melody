/**
 * 宠物窗口主循环 v2：桌面小花园。
 *
 * 20 只小生命住在一块 1240×360 的透明小草坪上：
 *   - 4 只大号：绿萝叶灵 / 向日葵团子 / 松树苗苗 / 发光蘑菇崽
 *   - 16 只小号：8 个物种 × 2 套色相变体（小豆芽 / 小莓果 / 四叶草 / 仙人掌宝宝 / 叶灵 / 向日葵 / 松树 / 蘑菇）
 *
 * 交互：
 *   - 悬停：探头看你（视线跟随鼠标）+ 冒环绕光点
 *   - 单击：蹦跳 + 爱心/花瓣/星光 + 一颗由物种决定的五声音阶风铃音
 *   - 双击：唤起主窗口迷你播放条
 *   - 拖拽：整座花园跟着走，被抓住的小家伙会被"拎起来"晃悠，松手落地
 *   - 右键：菜单（换一批小家伙 / 换肤 / 打招呼 / 喂水 / 点击穿透 …）
 *
 * 音乐联动：播放时随 BPM 踩点轮流轻跳（大号更沉稳、小号更活泼），
 * 高治愈分曲目会让它们眯眼微笑并飘出小音符；长时间无交互会趴下打瞌睡。
 */

import type { AudioLinkState, PetConfig } from '../shared/types'
import { ParticlePool, type ParticleKind, type MotionMode } from './pet/PetParticles'
import { PetRenderer, hueShift, CLIMB_VINES, vinePoint, type VineDef, type PetDef, type PetDraw, type PetSpecies } from './pet/PetRenderer'
import { approach, smoothstep } from './pet/motion'
import { Pet3DRenderer } from './pet/Pet3DRenderer'
import { AudioLinker } from './pet/AudioLinker'
import { PETS } from './pet/plant/core/pets'
import { REACTIONS } from './pet/plant/core/reactions'
import type { ActionId, ReactionKind } from './pet/plant/core/types'
import { PlantRulesSession, SPECIES_PET, briefOf, fmtDelta, type ReactionBrief } from './pet/plant/session'
import {
  MODEL_BRIGHTNESS_STEP,
  clampModelBrightness,
  loadModelBrightness,
  saveModelBrightness
} from './pet/brightness'

const canvas = document.getElementById('pet-canvas') as HTMLCanvasElement
const ctx = canvas.getContext('2d')!

// 诊断用：把启动/运行错误暴露到 window，便于通过 CDP 排查（不影响正常使用）
;(window as unknown as { __petErrors?: string[] }).__petErrors = []
window.addEventListener('error', (e) => {
  ;(window as unknown as { __petErrors?: string[] }).__petErrors?.push(String(e.message || e.error))
})
window.addEventListener('unhandledrejection', (e) => {
  ;(window as unknown as { __petErrors?: string[] }).__petErrors?.push('rejection: ' + String((e as PromiseRejectionEvent).reason))
})

// 同一个页面两种形态：
//   - 花园模式（默认）：1240×360 草地上住 4 大 16 小共 20 只
//   - 单宠模式（#solo=1... 或 ?solo=1...）：248×300 透明小窗里只养一只（"单独拿出来用"）
// solo 参数优先从 location.hash 读取（主进程用 hash 传参，兼容 file:// 打包环境），
// 也兼容 location.search（开发模式 / 浏览器直接预览）。
const rawSoloParams = new URLSearchParams(
  (location.hash && location.hash.startsWith('#')) ? location.hash.slice(1) : location.search.slice(1)
)
const soloQuery = rawSoloParams.get('solo') === '1' ? rawSoloParams : null
const W = soloQuery ? 248 : 1240
const H = soloQuery ? 300 : 360
const GRAVITY = 980

// 清晰度：超采样渲染（画布内部像素数 ≥ 物理显示像素的 2 倍），
// 即使在 125%/150% 缩放屏或透明窗口被系统合成缩放时也能保持边缘锐利
const dpr = Math.min(window.devicePixelRatio || 1, 3)
const SS = Math.max(soloQuery ? 2.5 : 2, dpr)
canvas.width = Math.round(W * SS)
canvas.height = Math.round(H * SS)
ctx.setTransform(SS, 0, 0, SS, 0, 0)

// preload 未注入时的兜底：纯浏览器预览或桥接异常时宠物仍能正常渲染
const noop = () => {}
const noopSub = () => noop
const api: typeof window.plantPet = window.plantPet ?? ({
  petDrag: noop, petHitTest: noop, showMiniPanel: noop, showContextMenu: noop, openSolo: noop,
  petToggle: noop, petHide: noop, petShow: noop, minimize: noop,
  closeToTray: noop, quit: noop, setClickThrough: noop,
  emitPlayerState: noop, onPetPlayerState: noopSub, onPetCommand: noopSub,
  listTracks: async () => [], removeTrack: async () => true, importFolder: async () => 0,
  onLibraryChanged: noopSub, search: async () => [], download: async () => ({ ok: false }),
  cancelDownload: noop, onDownloadProgress: noopSub, getPaths: async () => ({ data: '', music: '' }),
  openExternal: noop,
  desktopHitTest: noop, getDesktopIcons: async () => null, refreshDesktopIcons: async () => null,
  desktopOpenItem: async () => ({ ok: false }), onDesktopIcons: noopSub, onDesktopLayout: noopSub,
  setModelBrightness: noop, onModelBrightness: noopSub,
  syncPlantRules: noop, onPlantRulesSync: noopSub,
  publishPlantDecision: noop, onPlantDecision: noopSub, getPlantDecision: async () => ''
} as typeof window.plantPet)

// ---------------------------------------------------------------------------
// 配置
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: PetConfig = {
  version: '2.0.0', defaultPet: 'leaf_sprite', scale: 1, soundEnabled: true,
  physics: { gravity: 0.55, bounce: 0.42, friction: 0.92, springK: 0.08, damping: 0.82, edgeMagnet: 24 },
  particles: { maxCount: 420, spawnRate: 1 },
  care: { decayPerMin: 0.8, interactGain: 3.5, musicGainPerMin: 2.2 },
  pets: [],
  skins: [
    { id: 'spring', name: '春芽', seasons: [], palette: { tint: '#CDEFB8', accent: '#F7B7C4' } },
    { id: 'summer', name: '夏花', seasons: [], palette: { tint: '#BFE8B0', accent: '#FFD98A' } },
    { id: 'autumn', name: '秋叶', seasons: [], palette: { tint: '#E8C08A', accent: '#E39A6A' } },
    { id: 'winter', name: '冬雪', seasons: [], palette: { tint: '#DCE8F0', accent: '#BFD6E8' } }
  ]
}

async function loadConfig(): Promise<PetConfig> {
  try {
    const res = await fetch('/pets/PetConfig.json')
    if (res.ok) {
      const json = (await res.json()) as PetConfig
      if (json && Array.isArray(json.skins) && json.skins.length) return json
    }
  } catch { /* 回退到默认配置 */ }
  return DEFAULT_CONFIG
}

// ---------------------------------------------------------------------------
// 8 个物种的基础设定
// ---------------------------------------------------------------------------

interface SpeciesInfo {
  id: string
  name: string
  species: PetSpecies
  palette: Record<string, string>
}

const SPECIES_INFO: SpeciesInfo[] = [
  {
    id: 'leaf_sprite', name: '萝萝', species: 'leaf',
    palette: { body: '#8FC08A', bodyLight: '#BFE0B0', bodyDark: '#5E9660', ink: '#4E7A50', cheek: '#F3B8AE', eye: '#3B4A3A', glow: '#DFF6C8' }
  },
  {
    id: 'flower_bud', name: '葵葵', species: 'flower',
    palette: { body: '#F4C86A', bodyLight: '#FFE3A3', bodyDark: '#D9A23E', ink: '#B9832E', cheek: '#F1A79C', eye: '#4A3B2A', glow: '#FFF3C4' }
  },
  {
    id: 'sapling', name: '松果', species: 'sapling',
    palette: { body: '#7FB583', bodyLight: '#A9D6A6', bodyDark: '#4E8557', ink: '#3E6B47', cheek: '#F0B5AA', eye: '#37452F', glow: '#D6F0D2' }
  },
  {
    id: 'mushroom', name: '菇菇', species: 'mushroom',
    palette: { body: '#E8928C', bodyLight: '#F7C1B8', bodyDark: '#C46E6C', ink: '#A85A58', cheek: '#F6B4AB', eye: '#4A3230', glow: '#FFE9A8' }
  },
  {
    id: 'sprout', name: '芽芽', species: 'sprout',
    palette: { body: '#CFE2A4', bodyLight: '#E4EFC4', bodyDark: '#8EAE63', ink: '#718C4D', cheek: '#F4B8AE', eye: '#44502F', glow: '#F2F9D8' }
  },
  {
    id: 'berry', name: '莓莓', species: 'berry',
    palette: { body: '#F0707E', bodyLight: '#FFB3B8', bodyDark: '#C94F63', ink: '#A83C4E', cheek: '#FFC2C0', eye: '#4A2A30', glow: '#FFE0E4' }
  },
  {
    id: 'clover', name: '四叶', species: 'clover',
    palette: { body: '#63AD7F', bodyLight: '#B7E4B0', bodyDark: '#3F7A55', ink: '#2F5E40', cheek: '#F5B3AE', eye: '#2F4A3A', glow: '#DCF6D2' }
  },
  {
    id: 'cactus', name: '棘棘', species: 'cactus',
    palette: { body: '#6FB8A2', bodyLight: '#B9E8D6', bodyDark: '#3F8676', ink: '#2F6B5D', cheek: '#F3B0A6', eye: '#2F4A44', glow: '#DFF8EC' }
  }
]

function findSpecies(idOrSpecies: string): SpeciesInfo {
  return SPECIES_INFO.find((s) => s.id === idOrSpecies || s.species === idOrSpecies) ?? SPECIES_INFO[0]
}

/** 大号四只：各占一种经典物种 */
const BIG_SPECIES: PetSpecies[] = ['leaf', 'flower', 'sapling', 'mushroom']

/** 大号站位（地面接触点 x, y 与缩放） */
const BIG_SLOTS: Array<{ x: number; y: number; s: number }> = [
  { x: 150, y: 312, s: 1.30 },
  { x: 455, y: 318, s: 1.24 },
  { x: 770, y: 310, s: 1.36 },
  { x: 1090, y: 317, s: 1.28 }
]

/** 小号后排（6 只，站在坡上稍远） */
const BACK_ROW: Array<{ x: number; y: number; s: number }> = [
  { x: 44, y: 292, s: 0.66 },
  { x: 300, y: 288, s: 0.68 },
  { x: 566, y: 292, s: 0.62 },
  { x: 662, y: 287, s: 0.66 },
  { x: 932, y: 291, s: 0.64 },
  { x: 1200, y: 290, s: 0.64 }
]

/** 小号前排（10 只，靠近观众，更活泼） */
const FRONT_ROW: Array<{ x: number; y: number; s: number }> = [
  { x: 46, y: 346, s: 0.76 },
  { x: 196, y: 342, s: 0.72 },
  { x: 322, y: 347, s: 0.80 },
  { x: 432, y: 343, s: 0.74 },
  { x: 552, y: 347, s: 0.78 },
  { x: 668, y: 342, s: 0.72 },
  { x: 792, y: 347, s: 0.80 },
  { x: 908, y: 343, s: 0.74 },
  { x: 1032, y: 347, s: 0.78 },
  { x: 1176, y: 343, s: 0.74 }
]

/** 16 只小号的物种序列：每个物种恰好出现两次（2D 旧版保留） */
const SMALL_SPECIES_SEQ: PetSpecies[] = [
  'sprout', 'berry', 'clover', 'cactus', 'leaf', 'flower', 'sapling', 'mushroom',
  'clover', 'sprout', 'berry', 'cactus', 'flower', 'leaf', 'mushroom', 'sapling'
]

/**
 * 3D 花园：8 个物种各一只，均匀站成一排。
 * 图生 3D 是 2.5D 浮雕模型，背面无贴图；数量少、间距大才能每只都正面朝你、看得清。
 */
const GARDEN8_SPECIES: PetSpecies[] = [
  'leaf', 'flower', 'sapling', 'mushroom', 'sprout', 'berry', 'clover', 'cactus'
]
const GARDEN8_SLOTS: Array<{ x: number; y: number; s: number }> = [
  { x: 92, y: 318, s: 1.0 },
  { x: 246, y: 318, s: 1.0 },
  { x: 400, y: 318, s: 1.0 },
  { x: 554, y: 318, s: 1.0 },
  { x: 708, y: 318, s: 1.0 },
  { x: 862, y: 318, s: 1.0 },
  { x: 1016, y: 318, s: 1.0 },
  { x: 1170, y: 318, s: 1.0 }
]

// ---------------------------------------------------------------------------
// 音效：点击时的五声音阶风铃 / 八音盒短句（Web Audio 实时合成，无需音频文件）
// ---------------------------------------------------------------------------

const PENTA = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98, 1760.0]

/** 每个物种一小段专属动机（五声音阶音级偏移），点击时听起来像它自己的"叫声" */
const SPECIES_MOTIF: Record<PetSpecies, number[]> = {
  leaf: [0, 2, 4],
  flower: [2, 4, 5],
  sapling: [0, 1, 3],
  mushroom: [5, 4, 2],
  sprout: [1, 3, 4],
  berry: [4, 2, 0],
  clover: [2, 3, 5],
  cactus: [0, 2, 3]
}

/** 每个物种的基音落点：让不同小家伙音色/音高各有辨识度，但都在同一条五声音阶上，怎么点都和谐 */
const SPECIES_TONE: Record<PetSpecies, number> = {
  leaf: 0, flower: 2, sapling: 4, mushroom: 6, sprout: 1, berry: 3, clover: 5, cactus: 7
}

// ---------------------------------------------------------------------------
// 物种常驻粒子：每只小家伙身边持续冒出的专属小特效
// ---------------------------------------------------------------------------

interface SpeciesFx {
  kind: ParticleKind
  color: string
  mode: MotionMode
  /** 发射间隔（毫秒） */
  interval: number
  /** 基础字号（像素，按体型缩放） */
  size: number
  /** 发射点高度：y = 地面 - height*scale - lift */
  height: number
  /** 水平散布（逻辑像素） */
  spread: number
}

const SPECIES_FX: Record<PetSpecies, SpeciesFx> = {
  // 绿萝叶灵：头顶时不时飘下一片嫩叶
  leaf: { kind: 'leaf', color: '#A9D8A0', mode: 'fall', interval: 1650, size: 12, height: 98, spread: 32 },
  // 向日葵团子：花瓣纷纷落下
  flower: { kind: 'petal', color: '#FFD6E0', mode: 'fall', interval: 1400, size: 12, height: 100, spread: 34 },
  // 松树苗苗：枝头冒金光
  sapling: { kind: 'sparkle', color: '#FFF2B8', mode: 'hover', interval: 1150, size: 11, height: 80, spread: 36 },
  // 发光蘑菇崽：伞盖周围悬浮着发光孢子
  mushroom: { kind: 'glow', color: '#FFE9A8', mode: 'orbit', interval: 1500, size: 11, height: 58, spread: 0 },
  // 小豆芽：嫩芽边冒出小闪光
  sprout: { kind: 'sparkle', color: '#F2F9D8', mode: 'hover', interval: 1250, size: 10, height: 66, spread: 28 },
  // 小莓果：偶尔飘出一颗甜甜的小爱心
  berry: { kind: 'heart', color: '#FFC2C0', mode: 'float', interval: 2400, size: 11, height: 70, spread: 24 },
  // 四叶草：幸运的小星星
  clover: { kind: 'star', color: '#FFF2B8', mode: 'hover', interval: 1500, size: 10, height: 76, spread: 30 },
  // 仙人掌宝宝：暖洋洋的金色微光
  cactus: { kind: 'sparkle', color: '#FFF0A8', mode: 'hover', interval: 1500, size: 10, height: 74, spread: 26 }
}

let audioCtx: AudioContext | null = null
let masterGain: GainNode | null = null

function getAudio(): AudioContext | null {
  if (!audioCtx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    try {
      audioCtx = new Ctor()
      masterGain = audioCtx.createGain()
      masterGain.gain.value = 0.85
      // 轻微压限，多个音同时响也不炸耳
      const comp = audioCtx.createDynamicsCompressor()
      comp.threshold.value = -18
      comp.knee.value = 18
      comp.ratio.value = 6
      masterGain.connect(comp)
      comp.connect(audioCtx.destination)
    } catch {
      return null
    }
  }
  if (audioCtx.state === 'suspended') void audioCtx.resume()
  return audioCtx
}

/** 八音盒式泛音正弦音：基频 + 2/3/4 次泛音，指数衰减 */
function bell(ac: AudioContext, dest: AudioNode, freq: number, at: number, gain: number, dur: number): void {
  const partials: Array<[number, number, OscillatorType]> = [
    [1, 1, 'sine'],
    [2.0, 0.30, 'sine'],
    [3.01, 0.12, 'triangle'],
    [4.18, 0.05, 'sine']
  ]
  for (const [mul, amp, type] of partials) {
    const osc = ac.createOscillator()
    osc.type = type
    osc.frequency.value = freq * mul
    const g = ac.createGain()
    const peak = Math.max(0.0003, gain * amp)
    const tail = Math.max(0.05, dur * (1 - (mul - 1) * 0.13))
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(peak, at + 0.009)
    g.gain.exponentialRampToValueAtTime(0.0001, at + tail)
    osc.connect(g)
    g.connect(dest)
    osc.start(at)
    osc.stop(at + tail + 0.05)
  }
}

let lastChimeAt = 0
let chimeCount = 0

function playChime(p: GardenPet): void {
  if (!cfg.soundEnabled) return
  const nowMs = performance.now()
  if (nowMs - lastChimeAt < 55) return
  lastChimeAt = nowMs
  const ac = getAudio()
  if (!ac || !masterGain) return

  const sp = p.def.species
  const motif = SPECIES_MOTIF[sp] ?? [0, 2, 4]
  // 每次点击在物种基准上做一点小变化：同类不同个体音高略有差异
  const base = SPECIES_TONE[sp] + (p.variant % 3) + (p.big ? 0 : 1)
  const octave = p.big ? 0.5 : 1
  const t0 = ac.currentTime + 0.012
  const step = p.big ? 0.095 : 0.072

  motif.forEach((deg, i) => {
    const idx = (((base + deg) % PENTA.length) + PENTA.length) % PENTA.length
    const freq = PENTA[idx] * octave
    const last = i === motif.length - 1
    bell(ac, masterGain!, freq, t0 + i * step + Math.random() * 0.01, 0.15 * (last ? 1.15 : 0.9), last ? 1.35 : 1.0)
  })
  // 尾音加一颗高八度小星光，像风铃轻碰
  const spark = PENTA[(base + 5 + (chimeCount++ % 3)) % PENTA.length] * 2
  bell(ac, masterGain, spark, t0 + motif.length * step + 0.03, 0.045, 0.9)
}

// ---------------------------------------------------------------------------
// 花园状态
// ---------------------------------------------------------------------------

interface GardenPet {
  def: PetDef
  big: boolean
  /** 个体编号（配色/音高变体） */
  variant: number
  /** 排序/错拍用槽位 */
  slot: number
  x: number
  y: number
  vx: number
  homeX: number
  homeY: number
  /** 离地高度（跳跃 / 被拎起） */
  lift: number
  liftV: number
  tilt: number
  scale: number
  phase: number
  joy: number
  sleepT: number
  blinkT: number
  /** <0 未在眨眼；0..1 眨眼进度 */
  blinkAge: number
  blinkDur: number
  doubleBlink: boolean
  gazeX: number
  gazeY: number
  hover: boolean
  dragging: boolean
  /** 被单独拿出去养时（out=true），花园里暂时不画也不可交互 */
  out: boolean
  /** 单宠小窗里的唯一标识（= 花园里的 key，用于"放回花园"时归位） */
  soloKey: string
  /** 下一次物种常驻粒子的发射时间（ms，0 = 尚未初始化） */
  fxAt: number
  /** 下一次悬停星光的时间 */
  hoverFxAt: number
  /** 下一次环绕光点的时间 */
  orbitAt: number
  /** 下一次打呼噜 Zzz 的时间 */
  zzzAt: number
  /** 爬藤：ground 地面 / up 爬上去 / hang 挂着 / down 爬下来 */
  climbMode: 'ground' | 'up' | 'hang' | 'down'
  /** 当前攀爬的藤 */
  climbVine: VineDef | null
  /** 在藤上的位置 0(顶)~1(末端) */
  climbU: number
  /** 挂藤时上下爬动方向 */
  climbDir: number
  /** 当前爬藤阶段已持续 ms */
  climbT: number
  /** 下次自动爬藤的模拟时间 ms */
  nextClimbAt: number
  /** 爬藤起点：从当前站位平滑接近藤端，避免开始攀爬时横向瞬移 */
  climbFromX: number
  climbFromY: number
  /** 规则反应气泡（规则编号 + 反应类型 + 台词 + 数值变化） */
  bubble: { brief: ReactionBrief; until: number; tone: BubbleTone } | null
  /** 最近一次命中的规则编号（调试/自检用） */
  lastRuleId: string | null
}

type BubbleTone = 'pos' | 'neg' | 'calm' | 'tease'

let cfg: PetConfig = DEFAULT_CONFIG
let skinId = 'spring'
let skinAccent = '#F7B7C4'
let animPaused = false
let gardenSeed = 0
let soloMode = false
let particles = new ParticlePool(DEFAULT_CONFIG.particles.maxCount)
/** 植物系性格规则会话（8 只固定档案 + 五项状态 + 上下文记忆，localStorage 持久化） */
const rules = new PlantRulesSession()
const linker = new AudioLinker()
let renderer: PetRenderer | Pet3DRenderer | null = null

const pets: GardenPet[] = []
let lastFrame = performance.now()

// 交互状态
let mouse = { x: W / 2, y: H / 2 }
let hovered: GardenPet | null = null
let dragPet: GardenPet | null = null
let lastTap: { pet: GardenPet | null; t: number } = { pet: null, t: 0 }
let press = { moved: false }

// 音乐节拍
let lastBeatPhase = 0
let beatCount = 0

// 环境粒子节流
let lastGlowAt = 0
let lastSparkAt = 0
let lastNoteAt = 0

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}

/** 小巧的确定性伪随机数生成器 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function cfgName(id: string, fallback: string): string {
  return cfg.pets.find((p) => p.id === id)?.name ?? fallback
}

/** 色相变体：让同一物种的几只小家伙颜色各不相同（色相旋转 + 亮度/饱和度微调） */
function variantPalette(base: Record<string, string>, deg: number, lightMul = 1, satMul = 1): Record<string, string> {
  const out: Record<string, string> = { ...base }
  for (const k of ['body', 'bodyLight', 'bodyDark', 'glow']) {
    if (base[k]) out[k] = hueShift(base[k], deg, satMul, lightMul)
  }
  return out
}

function makePet(def: PetDef, big: boolean, slot: number, x: number, y: number, scale: number, rng: () => number): GardenPet {
  return {
    def, big, variant: slot, slot,
    x, y, vx: 0, homeX: x, homeY: y,
    lift: 150 + (slot % 5) * 26 + rng() * 50, liftV: 0,
    tilt: 0, scale, phase: rng() * Math.PI * 2,
    joy: 0, sleepT: 0,
    blinkT: 1 + rng() * 4, blinkAge: -1, blinkDur: 0.16, doubleBlink: false,
    gazeX: 0, gazeY: 0, hover: false, dragging: false,
    out: false, soloKey: `${def.id}#${slot}`,
    fxAt: 0, hoverFxAt: 0, orbitAt: 0, zzzAt: 0,
    climbMode: 'ground', climbVine: null, climbU: 1, climbDir: -1,
    climbT: 0, nextClimbAt: 8000 + rng() * 40000,
    climbFromX: x, climbFromY: y,
    bubble: null, lastRuleId: null
  }
}

/** 单宠模式：只养一只。配色/名字/体型从查询参数读取，兜底用配置里的物种设定 */
function initSolo(q: URLSearchParams): void {
  soloMode = true
  const info = findSpecies(q.get('species') || q.get('id') || 'leaf')
  const idRaw = q.get('id') || info.id
  const conf = cfg.pets.find((p) => p.id === idRaw) ?? cfg.pets.find((p) => p.species === info.species)

  let palette: Record<string, string> = { ...info.palette }
  if (conf?.palette) palette = { ...palette, ...conf.palette }

  const variant = Math.abs(parseInt(q.get('variant') || '0', 10) || 0)
  const palRaw = q.get('palette')
  if (palRaw) {
    try {
      palette = { ...palette, ...(JSON.parse(palRaw) as Record<string, string>) }
    } catch { /* 忽略非法配色参数，用默认 */ }
  } else if (variant > 0) {
    palette = variantPalette(palette, ((variant * 47) % 50) - 25, 1, 1)
  }

  const name = q.get('name') || cfgName(idRaw, conf?.name ?? info.name)
  const big = q.get('big') !== '0'
  const scaleRaw = parseFloat(q.get('scale') || '')
  const scale = Number.isFinite(scaleRaw) && scaleRaw > 0.8
    ? clamp(scaleRaw, 1.1, 2.1)
    : (big ? 1.72 : 1.52)

  const def: PetDef = { id: idRaw, name, species: info.species, palette }
  const rng = mulberry32(0x51f15e + variant * 131 + info.id.length * 17)
  const p = makePet(def, big, 0, W / 2, H - 42, scale, rng)
  p.variant = variant
  p.soloKey = q.get('key') || idRaw
  p.phase = rng() * Math.PI * 2
  // 登场：从上方轻轻落进小窗
  p.lift = 128
  p.liftV = 0
  p.fxAt = 0
  pets.push(p)
}

/** 重建花园（首次或"换一批小家伙"）：按种子生成物种顺序与配色变体，从空中落下登场 */
function buildGarden(seedIn?: number): void {
  gardenSeed = seedIn ?? gardenSeed + 1
  const rng = mulberry32((gardenSeed * 2654435761 + 0x9e3779) >>> 0)
  dragPet = null
  hovered = null
  pets.length = 0

  // 3D 模式：8 个物种各一只，均匀排布，避免 2.5D 浮雕模型背面朝人、大小参差
  if (renderer instanceof Pet3DRenderer) {
    GARDEN8_SPECIES.forEach((sp, i) => {
      const info = findSpecies(sp)
      const slot = GARDEN8_SLOTS[i]
      const def: PetDef = {
        id: info.id,
        name: cfgName(info.id, info.name),
        species: sp,
        palette: variantPalette(info.palette, (rng() - 0.5) * 8, 0.97 + rng() * 0.06, 1)
      }
      pets.push(makePet(def, false, i, slot.x, slot.y, slot.s, rng))
    })
    renderer?.refreshGround(gardenSeed)
    return
  }

  // 4 只大号（2D 旧版）
  BIG_SPECIES.forEach((sp, i) => {
    const info = findSpecies(sp)
    const slot = BIG_SLOTS[i]
    const def: PetDef = {
      id: info.id,
      name: cfgName(info.id, info.name),
      species: sp,
      palette: variantPalette(info.palette, (rng() - 0.5) * 14, 0.97 + rng() * 0.06, 1)
    }
    pets.push(makePet(def, true, i, slot.x, slot.y, slot.s, rng))
  })

  // 16 只小号：物种顺序洗牌（每物种仍两只），颜色各自色相偏移
  const seq = [...SMALL_SPECIES_SEQ]
  for (let i = seq.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[seq[i], seq[j]] = [seq[j], seq[i]]
  }
  const slots = [...BACK_ROW, ...FRONT_ROW]
  slots.forEach((slot, i) => {
    const sp = seq[i]
    const info = findSpecies(sp)
    const palette = variantPalette(info.palette, (rng() - 0.5) * 46, 0.92 + rng() * 0.12, 0.9 + rng() * 0.2)
    const def: PetDef = { id: info.id, name: info.name, species: sp, palette }
    const x = slot.x + (rng() - 0.5) * 10
    pets.push(makePet(def, false, i, x, slot.y, slot.s, rng))
  })

  renderer?.refreshGround(gardenSeed)
}

// ---------------------------------------------------------------------------
// 命中检测
// ---------------------------------------------------------------------------

/** 绘制顺序：近的（y 大）后画；被拖拽的永远最上层 */
function sortedPets(): GardenPet[] {
  return pets.filter((p) => !p.out).sort((a, b) => {
    const ka = a.dragging ? 1e4 : a.y
    const kb = b.dragging ? 1e4 : b.y
    return ka - kb || a.slot - b.slot
  })
}

/** 鼠标下最上层的那只小家伙 */
function petAt(x: number, y: number): GardenPet | null {
  const order = sortedPets()
  for (let i = order.length - 1; i >= 0; i--) {
    const p = order[i]
    // 植物拟人形态更高：命中椭圆中心上移、纵向范围加大
    const cx = p.x
    const cy = p.y - p.lift - 52 * p.scale
    const rx = 46 * p.scale
    const ry = 68 * p.scale
    const nx = (x - cx) / rx
    const ny = (y - cy) / ry
    if (nx * nx + ny * ny <= 1) return p
  }
  return null
}

function relPos(e: MouseEvent): { x: number; y: number } {
  const r = canvas.getBoundingClientRect()
  return {
    x: ((e.clientX - r.left) / Math.max(1, r.width)) * W,
    y: ((e.clientY - r.top) / Math.max(1, r.height)) * H
  }
}

// ---------------------------------------------------------------------------
// 点击庆祝
// ---------------------------------------------------------------------------

function toneOfReaction(r: ReactionKind): BubbleTone {
  if (r === 'resist' || r === 'avoid' || r === 'eyeRoll' || r === 'reluctant') return 'neg'
  if (r === 'tease' || r === 'fulfilled' || r === 'conditional' || r === 'anxious') return 'tease'
  if (r === 'indifferent' || r === 'tentative') return 'calm'
  return 'pos'
}

/** 规则驱动的互动：判定 → 锁定唯一规则 → 部件表演（由渲染循环读 session 视图）→ 气泡（规则/反应/台词/数值） */
function performAction(p: GardenPet, action: ActionId): void {
  const nowMs = Date.now()
  const d = rules.interact(p.def.species, action, nowMs)
  const brief = briefOf(d)
  const tone = toneOfReaction(d.reaction)
  p.bubble = { brief, until: nowMs + 4600, tone }
  p.lastRuleId = d.ruleId
  p.sleepT = 0
  p.blinkAge = -1

  const cx = p.x
  const cy = p.y - p.lift - 44 * p.scale
  const react = d.reaction
  if (tone === 'neg') {
    p.joy = Math.min(p.joy, 0.12)
    p.liftV = Math.min(p.liftV, 0)
    particles.emit('sparkle', cx, cy - 20 * p.scale, p.big ? 3 : 2, '#C9D6C0', 'hover')
    particles.emitRing(p.x, p.y + 4 * p.scale, '#C9D6C0')
  } else if (tone === 'calm') {
    p.joy = Math.min(p.joy, 0.18)
    particles.emit('sparkle', cx + 16 * p.scale, cy - 28 * p.scale, 1, '#FFF3C4', 'hover')
  } else {
    p.joy = 1
    p.liftV = Math.max(p.liftV, 130 + Math.random() * 50)
    particles.emit('heart', cx, cy - 14, p.big ? 4 : 2, '#F3B8AE', 'float')
    if (react === 'tease' || react === 'fulfilled') {
      particles.emit('star', cx, cy, p.big ? 6 : 4, '#F5D97A', 'burst')
      particles.emit('sparkle', cx, cy - 6, p.big ? 4 : 2, '#FFF0A8')
    } else if (react === 'conditional' || react === 'anxious') {
      particles.emit('star', cx, cy, p.big ? 4 : 3, '#F5D97A', 'burst')
    } else {
      particles.emit('petal', cx, cy, p.big ? 6 : 3, '#F7C1B8', 'burst')
    }
    particles.emitRing(p.x, p.y + 4 * p.scale, '#FFF0A8')
    playChime(p)
  }
}

/** 单击庆祝 / 旧接口兼容：按规则执行一次「抚摸」 */
function celebrate(p: GardenPet): void {
  performAction(p, 'pet')
}

function restPet(p: GardenPet): void {
  const nowMs = Date.now()
  const res = rules.rest(p.def.species, nowMs)
  const brief: ReactionBrief = {
    ruleId: 'REST',
    reaction: 'tiredComply',
    reactionLabel: '休息片刻',
    name: PETS[rules.view(p.def.species, nowMs).petId]?.name ?? p.def.name,
    line: '呼……歇一会儿，攒点力气。',
    deltaText: fmtDelta(res.applied),
    why: res.note,
    pose: '舒舒服服坐好，伸了个小懒腰',
    expression: '闭眼放松，缓慢呼吸',
    plant: '叶片 / 花瓣 /  spores 慢慢舒展开'
  }
  p.bubble = { brief, until: nowMs + 4200, tone: 'calm' }
  p.lastRuleId = 'REST'
  p.joy = Math.max(p.joy, 0.5)
  p.sleepT = 0
  particles.emit('sparkle', p.x, p.y - p.lift - 70 * p.scale, 3, '#E8F6D8', 'hover')
}

function roundRectPath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}

/** 折行并限制行数：超出的末尾以「…」收束 */
function wrapTextClamped(g: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const all = wrapText(g, text, maxW)
  if (all.length <= maxLines) return all
  const out = all.slice(0, maxLines)
  const last = out[maxLines - 1]
  out[maxLines - 1] = last.length > 1 ? last.slice(0, -1) + '…' : '…'
  return out
}

/** 文案按最大宽度折行（中文逐字测量） */
function wrapText(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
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
  return lines
}

const BUBBLE_TONE: Record<BubbleTone, { border: string; title: string; glow: string }> = {
  pos: { border: '#8FBF8A', title: '#2F6B45', glow: 'rgba(143,191,138,0.20)' },
  neg: { border: '#E0A08A', title: '#A64B3C', glow: 'rgba(224,160,138,0.20)' },
  calm: { border: '#B7C7B0', title: '#5A6B58', glow: 'rgba(183,199,176,0.18)' },
  tease: { border: '#E6BF6A', title: '#996515', glow: 'rgba(230,191,106,0.22)' }
}

interface BubbleLayout {
  p: GardenPet
  until: number
  alpha: number
  tone: { border: string; title: string; glow: string }
  title: string
  lineLines: string[]
  deltaLines: string[]
  whyLines: string[]
  w: number
  h: number
  bx: number
  by: number
  below: boolean
  lh: number
  headerH: number
}

/** 规则互动气泡：规则编号 + 反应类型 + 台词 + 数值变化（解释为什么）——先量尺寸与首选位置 */
function layoutReactionBubble(p: GardenPet, nowMs: number): BubbleLayout | null {
  const b = p.bubble
  if (!b || nowMs >= b.until) return null
  const brief = b.brief
  const age = b.until - nowMs
  const alpha = age < 350 ? age / 350 : 1
  const tone = BUBBLE_TONE[b.tone]
  const maxW = soloMode ? 226 : 248
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = '600 11px "Microsoft YaHei", system-ui, sans-serif'
  const title = `${brief.name} · ${brief.reactionLabel}  [${brief.ruleId}]`
  ctx.font = '10px "Microsoft YaHei", system-ui, sans-serif'
  const contentW = maxW - 20
  const deltaLine = `状态：${brief.deltaText}`
  const lineLines = wrapText(ctx, brief.line, contentW)
  const deltaLines = wrapText(ctx, deltaLine, contentW)
  // 「为什么这样反应」：取判定说明里的命中条件（去掉标题前缀），最多两行
  const reason = brief.why.includes('｜') ? brief.why.slice(brief.why.indexOf('｜') + 1) : brief.why
  ctx.font = '9px "Microsoft YaHei", system-ui, sans-serif'
  const whyLines = wrapTextClamped(ctx, `原因：${reason}`, contentW, 2)
  const lh = 14
  const headerH = 19
  const h = 8 + headerH + lineLines.length * lh + deltaLines.length * 12 + whyLines.length * 11 + 6
  ctx.font = '600 11px "Microsoft YaHei", system-ui, sans-serif'
  const titleW = Math.min(maxW - 16, ctx.measureText(title).width + 22)
  ctx.font = '10px "Microsoft YaHei", system-ui, sans-serif'
  const bodyW = Math.max(...lineLines.map((l) => ctx.measureText(l).width), ...deltaLines.map((l) => ctx.measureText(l).width))
  ctx.font = '9px "Microsoft YaHei", system-ui, sans-serif'
  const whyW = Math.max(0, ...whyLines.map((l) => ctx.measureText(l).width))
  ctx.restore()
  const w = Math.max(titleW, Math.min(maxW, Math.max(bodyW, whyW) + 22))

  const headY = p.y - p.lift - 150 * p.scale
  const bx = clamp(p.x - w / 2, 6, Math.max(6, W - w - 6))
  let by = headY - h - 8
  let below = false
  if (by < 6) {
    by = headY + 10
    below = true
  }
  by = clamp(by, 6, Math.max(6, H - h - 6))
  return { p, until: b.until, alpha, tone, title, lineLines, deltaLines, whyLines, w, h, bx, by, below, lh, headerH }
}

/** 按排版结果绘制气泡（阴影底板 + 小尾巴 + 标题 + 台词 + 状态变化） */
function paintReactionBubble(L: BubbleLayout): void {
  const { p, alpha, tone, title, lineLines, deltaLines, whyLines, w, h, bx, by, below, lh, headerH } = L
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  // 阴影 + 底板
  ctx.shadowColor = 'rgba(40, 58, 42, 0.22)'
  ctx.shadowBlur = 10
  ctx.shadowOffsetY = 2
  ctx.fillStyle = 'rgba(255, 252, 243, 0.97)'
  ctx.strokeStyle = tone.border
  ctx.lineWidth = 1.3
  roundRectPath(ctx, bx, by, w, h, 11)
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.shadowOffsetY = 0
  ctx.stroke()

  // 小尾巴
  const tailX = clamp(p.x, bx + 16, bx + w - 16)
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
  ctx.stroke()

  // 标题条
  ctx.font = '600 11px "Microsoft YaHei", system-ui, sans-serif'
  ctx.fillStyle = tone.title
  ctx.fillText(title, bx + 11, by + 8 + 9)

  // 台词
  let y = by + 8 + headerH + 4
  ctx.font = '10px "Microsoft YaHei", system-ui, sans-serif'
  ctx.fillStyle = '#3C4A3A'
  for (const ln of lineLines) {
    ctx.fillText(ln, bx + 11, y)
    y += lh
  }
  // 数值变化
  ctx.fillStyle = p.bubble?.tone === 'neg' ? '#B0553F' : p.bubble?.tone === 'tease' ? '#8A6A20' : '#4F7A56'
  for (const ln of deltaLines) {
    ctx.fillText(ln, bx + 11, y - 2)
    y += 12
  }
  // 为什么这样反应（命中条件）
  ctx.font = '9px "Microsoft YaHei", system-ui, sans-serif'
  ctx.fillStyle = '#7E8A78'
  for (const ln of whyLines) {
    ctx.fillText(ln, bx + 11, y + 1)
    y += 11
  }
  ctx.restore()
}

/**
 * 悬停标识（清楚标出当前互动对象）：
 *  - 脚下呼吸脉动的虚线圆环（强调色）
 *  - 头顶名牌：宠物名（强调色加粗）+ 植物种类 +「点击互动」
 *  - 该宠物正在展示判定气泡时不叠加（气泡标题已写明名字与规则编号）
 */
function drawHoverMarker(nowMs: number): void {
  if (soloMode) return
  const p = hovered
  if (!p || p.out || p.dragging || !p.hover) return
  if (p.bubble && nowMs < p.bubble.until) return
  const prof = PETS[SPECIES_PET[p.def.species]]
  if (!prof) return
  const accent = prof.accent
  const sc = p.scale
  const pulse = 0.5 + 0.5 * Math.sin(nowMs / 260)

  // 1) 脚下圆环：只圈住宠物落脚处，半透明虚线缓慢呼吸
  const rx = clamp(p.x, 40, Math.max(40, W - 40))
  ctx.save()
  ctx.globalAlpha = 0.5 + 0.3 * pulse
  ctx.strokeStyle = accent
  ctx.lineWidth = 1.6
  ctx.setLineDash([5, 4])
  ctx.beginPath()
  ctx.ellipse(rx, p.y - p.lift + 3, 36 * sc + 2 * pulse, 9 * sc + 1.2 * pulse, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  // 2) 头顶名牌
  const name = prof.name
  const sub = `${prof.plant} · 点击互动`
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = '700 11px "Microsoft YaHei", system-ui, sans-serif'
  const nw = ctx.measureText(name).width
  ctx.font = '9.5px "Microsoft YaHei", system-ui, sans-serif'
  const sw = ctx.measureText(sub).width
  const bw = Math.ceil(nw + sw + 18 + 5)
  const bh = 21
  const headTop = p.y - p.lift - 152 * sc
  const bx = clamp(p.x - bw / 2, 6, Math.max(6, W - bw - 6))
  let by = headTop - bh - 8
  if (by < 4) by = 4
  // 小尾巴指向宠物头顶
  const tx = clamp(p.x, bx + 12, bx + bw - 12)
  ctx.shadowColor = 'rgba(40, 58, 42, 0.2)'
  ctx.shadowBlur = 8
  ctx.shadowOffsetY = 2
  ctx.fillStyle = 'rgba(255, 253, 246, 0.97)'
  roundRectPath(ctx, bx, by, bw, bh, 10)
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.shadowOffsetY = 0
  ctx.beginPath()
  ctx.moveTo(tx - 5, by + bh - 0.6)
  ctx.lineTo(tx, by + bh + 5)
  ctx.lineTo(tx + 5, by + bh - 0.6)
  ctx.closePath()
  ctx.fillStyle = 'rgba(255, 253, 246, 0.97)'
  ctx.fill()
  ctx.strokeStyle = accent
  ctx.globalAlpha = 0.8
  ctx.lineWidth = 1.1
  roundRectPath(ctx, bx, by, bw, bh, 10)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(tx - 5, by + bh)
  ctx.lineTo(tx, by + bh + 5)
  ctx.lineTo(tx + 5, by + bh)
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.fillStyle = accent
  ctx.font = '700 11px "Microsoft YaHei", system-ui, sans-serif'
  ctx.fillText(name, bx + 9, by + bh / 2 + 0.5)
  ctx.fillStyle = '#6E7A69'
  ctx.font = '9.5px "Microsoft YaHei", system-ui, sans-serif'
  ctx.fillText(sub, bx + 9 + nw + 5, by + bh / 2 + 0.5)
  ctx.restore()
}

function drawBubbles(nowMs: number): void {
  const items: BubbleLayout[] = []
  for (const p of pets) {
    if (p.out) continue
    const L = layoutReactionBubble(p, nowMs)
    if (L) items.push(L)
  }
  // 多只宠物在 4.6 秒内先后互动时：给每个气泡找不重叠的横向位置（新气泡优先占原位，旧的向两侧让位），
  // 并且新气泡永远画在最上层，不会被相邻宠物后画的旧气泡盖住标题或台词。
  if (items.length > 1) {
    const gap = 4
    const newestFirst = [...items].sort((a, b) => b.until - a.until)
    const placed: BubbleLayout[] = []
    for (const L of newestFirst) {
      for (let pass = 0; pass < 8; pass++) {
        const hit = placed.find((q) =>
          L.bx < q.bx + q.w + gap && L.bx + L.w + gap > q.bx &&
          L.by < q.by + q.h + gap && L.by + L.h + gap > q.by)
        if (!hit) break
        const right = hit.bx + hit.w + gap
        const left = hit.bx - L.w - gap
        const canR = right + L.w <= W - 6
        const canL = left >= 6
        if (canR && (!canL || Math.abs(right - L.bx) <= Math.abs(left - L.bx))) L.bx = right
        else if (canL) L.bx = left
        else break
      }
      placed.push(L)
    }
  }
  for (const L of items) paintReactionBubble(L)
}

// ---------------------------------------------------------------------------
// 交互事件// ---------------------------------------------------------------------------
// 交互事件
// ---------------------------------------------------------------------------

canvas.addEventListener('mousemove', (e) => {
  mouse = relPos(e)

  if (dragPet) {
    api.petDrag(e.movementX, e.movementY)
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) press.moved = true
    if (press.moved && Math.random() < 0.45) particles.emitTrail(mouse.x, mouse.y, '#DFF6C8')
    api.petHitTest(true)
    return
  }

  const hit = petAt(mouse.x, mouse.y)
  if (hit !== hovered) {
    if (hovered) hovered.hover = false
    hovered = hit
    if (hit) {
      hit.hover = true
      hit.sleepT = 0
      // 被关注时冒出一圈环绕光点，像被摸头后很开心
      particles.emitOrbit(hit.x, hit.y - 50 * hit.scale - hit.lift, '#FFF0A8', 2)
    }
  }
  api.petHitTest(!!hit)
})

canvas.addEventListener('mouseleave', () => {
  if (dragPet) return
  if (hovered) {
    hovered.hover = false
    hovered = null
  }
  api.petHitTest(false)
})

canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return
  const pos = relPos(e)
  const hit = petAt(pos.x, pos.y)
  if (!hit) return
  mouse = pos
  const now = performance.now()

  // 双击判定：320ms 内再次点到同一只 → 唤起主窗口迷你播放条
  if (lastTap.pet === hit && now - lastTap.t < 320) {
    lastTap = { pet: null, t: 0 }
    hit.dragging = false
    dragPet = null
    api.showMiniPanel()
    return
  }
  lastTap = { pet: hit, t: now }
  press = { moved: false }
  dragPet = hit
  hit.dragging = true
  hit.hover = true
  celebrate(hit)
})

// 松开鼠标：没怎么动 = 单击（原地再弹一下）；拖动了 = 拎起后松手落地
window.addEventListener('mouseup', () => {
  if (!dragPet) return
  const p = dragPet
  dragPet = null
  p.dragging = false
  if (press.moved) {
    p.liftV = -40
    p.joy = Math.min(1, p.joy + 0.3)
    particles.emit('star', p.x, p.y - 46 * p.scale, p.big ? 5 : 3, '#F5D97A', 'burst')
    particles.emitRing(p.x, p.y, '#FFF0A8')
  } else {
    p.liftV = Math.max(p.liftV, 190 + Math.random() * 70)
  }
})

window.addEventListener('blur', () => {
  if (dragPet) {
    dragPet.dragging = false
    dragPet = null
  }
})

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault()
  const pos = relPos(e)
  const hit = petAt(pos.x, pos.y)
  if (soloMode) {
    const p = hit ?? pets[0]
    if (!p) return
    api.showContextMenu({
      id: p.def.id, species: p.def.species, name: p.def.name,
      big: p.big, variant: p.variant, key: p.soloKey, solo: true
    })
    return
  }
  if (hit) {
    api.showContextMenu({
      id: hit.def.id, species: hit.def.species, name: hit.def.name,
      big: hit.big, variant: hit.variant, scale: hit.scale,
      key: hit.soloKey, palette: hit.def.palette, solo: false
    })
  } else {
    // 右键草地：仍可打开菜单（"单独拿出来养"目录 / 换一批 / 换肤…）
    api.showContextMenu({ solo: false })
  }
})

// ---------------------------------------------------------------------------
// 音乐联动 & 主进程指令
// ---------------------------------------------------------------------------

api.onPetPlayerState((raw) => {
  const link = raw as AudioLinkState
  linker.onPlayerState(link)
  if (link.playing) {
    // 音乐一响，打瞌睡的小家伙们都醒来听歌
    for (const p of pets) p.sleepT = Math.min(p.sleepT, 6)
  }
})

api.onPetCommand('pet:switch', (detail) => {
  const id = String(detail ?? '')
  if (id === 'all') {
    pets.forEach((p, i) => {
      p.joy = 1
      p.sleepT = 0
      p.liftV = Math.max(p.liftV, 170 + (i % 6) * 18 + Math.random() * 40)
    })
    return
  }
  const p = pets.find((q) => q.def.id === id) ?? pets.find((q) => q.def.species === id)
  // 「打个招呼」= 规则里的呼唤（call），按信任/耐心/连续次数判定真实反应
  if (p) performAction(p, 'call')
})

api.onPetCommand('pet:shuffle', () => {
  if (soloMode) {
    // 单宠小窗里没有"一批"可换：当作逗它玩一下（规则判定）
    const p = pets[0]
    if (p) performAction(p, 'play')
    particles.emit('sparkle', W / 2, H * 0.45, 10, '#FFF0A8', 'burst')
    return
  }
  buildGarden()
  particles.emit('sparkle', W / 2, 170, 14, '#FFF0A8')
})

api.onPetCommand('pet:skin', (detail) => {
  skinId = String(detail ?? skinId)
  const skin = cfg.skins.find((s) => s.id === skinId)
  if (skin) skinAccent = skin.palette.accent
  renderer?.setSkin(skinId)
  renderer?.refreshGround(gardenSeed + Math.floor(Math.random() * 1000))
})

api.onPetCommand('pet:feed', () => {
  // 喂零食：每只按自己的饱腹阈值 / 连续次数 / 硬约束（饱食 ≥97 吃不下）判定
  for (const p of pets) performAction(p, 'snack')
})

/** 规则互动指令（右键菜单「互动」/ 桌面漫游同步）：{ action, id?, species?, key?, all? } */
api.onPetCommand('pet:action', (detail) => {
  const payload = (detail && typeof detail === 'object' ? detail : {}) as {
    action?: string
    id?: string
    species?: string
    key?: string
    all?: boolean
  }
  const action = payload.action || 'pet'
  const nowMs = Date.now()
  if (action === 'resetAll') {
    rules.resetAll(nowMs)
    for (const p of pets) {
      p.bubble = null
      p.lastRuleId = null
      p.joy = 0
    }
    particles.emit('sparkle', W / 2, H * 0.42, 12, '#FFF0A8', 'burst')
    return
  }
  let targets: GardenPet[]
  if (soloMode) {
    targets = pets.slice(0, 1)
  } else if (payload.key) {
    targets = pets.filter((q) => q.soloKey === payload.key)
  } else if (payload.all) {
    targets = [...pets]
  } else {
    targets = pets.filter((q) => q.def.id === payload.id || q.def.species === payload.species)
  }
  if (!targets.length) targets = pets.filter((q) => !q.out)
  for (const p of targets) {
    if (action === 'rest') restPet(p)
    else performAction(p, action as ActionId)
  }
})

api.onPetCommand('pet:pause-anim', (detail) => {
  animPaused = !!detail
})

// 花园 ↔ 单宠小窗联动：被拿出去养的小家伙先在花园里歇着，放回花园时蹦跳着归位
api.onPetCommand('pet:solo-out', (detail) => {
  if (soloMode) return
  const key = String(detail ?? '')
  const p = pets.find((q) => q.soloKey === key)
  if (!p || p.out) return
  p.out = true
  p.hover = false
  p.dragging = false
  if (hovered === p) hovered = null
  if (dragPet === p) dragPet = null
  particles.emit('sparkle', p.x, p.y - 58 * p.scale - p.lift, 8, '#FFF0A8', 'burst')
})

api.onPetCommand('pet:solo-closed', (detail) => {
  if (soloMode) return
  const key = String(detail ?? '')
  const p = pets.find((q) => q.soloKey === key)
  if (!p || !p.out) return
  p.out = false
  p.joy = 1
  p.sleepT = 0
  p.lift = 46
  p.liftV = -120
  particles.emit('heart', p.x, p.y - 56 * p.scale - 46, 3, '#F7C1B8', 'float')
  particles.emit('sparkle', p.x, p.y - 60 * p.scale - 46, 6, '#FFF0A8', 'burst')
  particles.emit('star', p.x, p.y - 60 * p.scale - 46, 3, '#F5D97A', 'burst')
})

// ---------------------------------------------------------------------------
// 每帧更新
// ---------------------------------------------------------------------------

function updateMusic(): void {
  const playing = !!linker.state?.playing
  const beatPhase = linker.output.beatPhase
  if (playing && beatPhase < lastBeatPhase - 0.5) {
    beatCount++
    const energy = linker.state?.energy ?? 0.35
    const amp = (64 + energy * 105) * (0.75 + Math.random() * 0.45)
    for (let i = 0; i < pets.length; i++) {
      const p = pets[i]
      if (p.dragging || p.out) continue
      // 相邻的小家伙轮流踮脚，像跟着节拍轻轻蹦跶
      if ((beatCount + p.slot) % 2 === 0) {
        p.liftV = Math.max(p.liftV, amp * (p.big ? 0.85 : 0.68))
        p.joy = Math.min(1, p.joy + 0.1)
      }
    }
    // 踩点星光：每拍挑一两只小家伙头顶闪一下
    const active = sortedPets()
    for (let k = 0; k < Math.min(2, active.length); k++) {
      const p = active[Math.floor(Math.random() * active.length)]
      if (!p || p.dragging) continue
      const s = p.scale
      particles.emit('sparkle', p.x, p.y - p.lift - (66 + Math.random() * 26) * s, 1, '#FFF0A8', 'hover', 9 * (0.7 + 0.45 * s))
    }
  }
  lastBeatPhase = playing ? beatPhase : 0
}

/** 选离宠物最近的藤（末端 x 最接近） */
function nearestVine(p: GardenPet): VineDef {
  let best = CLIMB_VINES[0]
  let bd = Infinity
  for (const v of CLIMB_VINES) {
    const end = vinePoint(v, 1)
    const d = Math.abs(end.x - p.homeX)
    if (d < bd) { bd = d; best = v }
  }
  return best
}

/** 爬藤状态机：地面→爬上去→挂着摇晃+上下爬→爬下来。返回是否处于爬藤中 */
function updateClimb(p: GardenPet, t: number, dt: number): boolean {
  // 3D 手办花园的站位与旧 2D 藤蔓坐标体系不一致：3D 模式下不再爬藤，
  // 否则多只小号会被拉到同一根藤上叠在一起（穿模）。
  if (renderer instanceof Pet3DRenderer) {
    if (p.climbMode !== 'ground') {
      p.climbMode = 'ground'
      p.climbVine = null
    }
    return false
  }
  const now = t * 1000
  if (p.climbMode === 'ground') {
    // 闲置一小会儿后自动找藤爬：只有小号爬，大号留地面；且同一时刻只让少数几只上藤
    if (!p.big && now > p.nextClimbAt && p.lift <= 0 && p.sleepT < 10 && Math.abs(p.vx) < 40) {
      p.climbVine = nearestVine(p)
      p.climbMode = 'up'
      p.climbT = 0
      p.climbU = 1
      p.climbFromX = p.x
      p.climbFromY = p.y
      p.lift = 0
      p.liftV = 0
    }
    return false
  }

  p.climbT += dt * 1000
  const v = p.climbVine!
  if (p.climbMode === 'up') {
    const dur = 1600
    const k = Math.min(1, p.climbT / dur)
    const ek = smoothstep(k)
    const tgt = vinePoint(v, 0.9)
    // 从当前站位平滑靠向藤端，起止速度为 0，避免进入爬藤时横向瞬移
    p.x = p.climbFromX + (tgt.x - p.climbFromX) * ek
    p.y = p.climbFromY + (tgt.y - p.climbFromY) * ek
    p.lift = 0
    p.tilt = approach(p.tilt, Math.sin(t * 2 + p.phase) * 0.12, dt, 0.11)
    if (k >= 1) {
      p.climbMode = 'hang'
      p.climbT = 0
      p.climbU = 0.9
      p.climbDir = -1
    }
  } else if (p.climbMode === 'hang') {
    p.climbU += p.climbDir * dt * 0.09
    if (p.climbU < 0.45) { p.climbU = 0.45; p.climbDir = 1 }
    if (p.climbU > 0.98) { p.climbU = 0.98; p.climbDir = -1 }
    const vp = vinePoint(v, p.climbU)
    p.x = vp.x + Math.sin(t * 2.2 + p.phase) * 1.5
    p.y = vp.y
    p.lift = 0
    p.tilt = approach(p.tilt, Math.sin(t * 1.8 + p.phase) * 0.14, dt, 0.11)
    if (p.climbT > 4500) {
      p.climbMode = 'down'
      p.climbT = 0
    }
  } else if (p.climbMode === 'down') {
    const dur = 1300
    const k = Math.min(1, p.climbT / dur)
    const ek = smoothstep(k)
    const cur = vinePoint(v, p.climbU)
    p.x = cur.x + (p.homeX - cur.x) * ek
    p.y = cur.y + (p.homeY - cur.y) * ek
    p.lift = 0
    p.tilt = approach(p.tilt, Math.sin(t * 2 + p.phase) * 0.1, dt, 0.11)
    if (k >= 1) {
      p.climbMode = 'ground'
      p.climbT = 0
      p.climbVine = null
      p.vx = 0
      p.nextClimbAt = now + 20000 + Math.random() * 30000
    }
  }
  return true
}

function updatePets(t: number, dt: number): void {
  const playing = !!linker.state?.playing
  const swayFreq = playing ? linker.output.swayFreq : 1

  for (const p of pets) {
    if (p.out) {
      p.hover = false
      continue
    }
    // 拖拽优先：被抓住时中断爬藤，回到地面待命
    if (p.dragging && p.climbMode !== 'ground') {
      p.climbMode = 'ground'
      p.climbVine = null
      p.nextClimbAt = t * 1000 + 6000 + Math.random() * 6000
    }
    // 爬藤状态推进（爬藤时接管 x/y/lift/tilt）
    const climbing = !p.dragging && updateClimb(p, t, dt)

    if (!climbing) {
      // 水平弹簧回到站位
      if (!p.dragging) {
        p.vx += ((p.homeX - p.x) * 22 - p.vx * 7) * dt
        p.x += p.vx * dt
      }

      // 垂直：拖拽 = 被拎在半空；否则受重力弹跳
      if (p.dragging) {
        p.lift += (36 - p.lift) * Math.min(1, dt * 10)
        p.liftV = 0
      } else if (p.lift > 0 || p.liftV > 0) {
        p.liftV -= GRAVITY * dt
        p.lift += p.liftV * dt
        if (p.lift <= 0) {
          p.lift = 0
          if (p.liftV < -120) {
            p.liftV = -p.liftV * 0.34
            if (Math.random() < 0.5) particles.emit('sparkle', p.x, p.y + 2, 2, '#E8F6D8')
          } else {
            p.liftV = 0
          }
        }
      }

      // 摇摆：移动惯性 + 呼吸微摆 + 被拎起时晃荡
      const targetTilt =
        clamp(p.vx * 0.0011, -0.26, 0.26) +
        Math.sin(t * 1.15 * swayFreq + p.phase) * 0.028 +
        (p.dragging ? Math.sin(t * 6.5 + p.phase) * 0.16 : 0)
      p.tilt = approach(p.tilt, targetTilt, dt, 0.11)
    }

    // 情绪与睡意（爬藤时保持清醒）
    p.joy = Math.max(0, p.joy - dt * 0.5)
    if (p.hover || p.dragging || climbing || p.joy > 0.08 || playing) {
      p.sleepT = Math.max(0, p.sleepT - dt * 4)
    } else {
      p.sleepT += dt
    }

    // 眨眼（偶尔连眨两下）
    if (p.blinkAge >= 0) {
      p.blinkAge += dt / p.blinkDur
      if (p.blinkAge >= 1) {
        p.blinkAge = -1
        if (!p.doubleBlink && Math.random() < 0.22) {
          p.doubleBlink = true
          p.blinkT = 0.12
        } else {
          p.doubleBlink = false
          p.blinkT = 2.2 + Math.random() * 4.6
        }
      }
    } else {
      p.blinkT -= dt
      if (p.blinkT <= 0) {
        p.blinkAge = 0
        p.blinkDur = 0.15
      }
    }

    // 视线：靠近时看鼠标，否则自己东张西望
    const dx = mouse.x - p.x
    const dy = mouse.y - (p.y - 40 * p.scale - p.lift)
    const near = Math.hypot(dx, dy) < 230
    const tgx = near || p.hover || p.dragging
      ? clamp(dx / 130, -1, 1)
      : Math.sin(t * 0.5 + p.phase) * 0.42
    const tgy = near || p.hover || p.dragging
      ? clamp(dy / 95, -1, 1)
      : Math.sin(t * 0.37 + p.phase * 1.7) * 0.18
    p.gazeX = approach(p.gazeX, tgx, dt, 0.16)
    p.gazeY = approach(p.gazeY, tgy, dt, 0.16)
  }
}

function updateAmbient(now: number): void {
  // —— 每只小家伙身边的物种专属粒子（叶灵飘叶 / 团子落花瓣 / 蘑菇孢子环绕 / 莓果爱心…）——
  for (const p of pets) {
    if (p.out) continue
    const s = p.scale
    if (p.fxAt === 0) {
      // 首次：按各自相位错开，避免 20 只同时刷粒子
      p.fxAt = now + 280 + (p.phase / (Math.PI * 2)) * 1500 + Math.random() * 400
      p.hoverFxAt = now + Math.random() * 300
      p.orbitAt = now + Math.random() * 900
      p.zzzAt = now + 600
      continue
    }
    const fx = SPECIES_FX[p.def.species]
    const size = fx.size * (0.72 + 0.42 * s)

    // 每只小家伙身边缓慢旋转的柔光孢子：稀疏、柔和，不抢戏
    if (now >= p.orbitAt && !p.dragging) {
      p.orbitAt = now + 1600 + Math.random() * 900
      const glowColor = p.def.palette.glow || '#FFF0A8'
      const orbitR = (26 + Math.random() * 12) * s + 8
      particles.emitOrbit(p.x, p.y - p.lift - 46 * s, glowColor, 1, orbitR, 7 * (0.72 + 0.42 * s))
    }

    if (now >= p.fxAt && !p.dragging) {
      p.fxAt = now + fx.interval * (1.1 + Math.random() * 0.7)
      if (fx.mode === 'orbit') {
        particles.emitOrbit(p.x, p.y - p.lift - fx.height * s, fx.color, 1, (34 + Math.random() * 14) * s + 6, size)
      } else {
        const x = p.x + (Math.random() - 0.5) * 2 * fx.spread * s
        const y = p.y - p.lift - fx.height * s - Math.random() * 14 * s
        particles.emit(fx.kind, x, y, 1, fx.color, fx.mode, size)
      }
    }

    // 被鼠标关注时轻轻冒出小星光
    if (p.hover && !p.dragging && now >= p.hoverFxAt) {
      p.hoverFxAt = now + 480 + Math.random() * 260
      const hx = p.x + (Math.random() - 0.5) * 60 * s
      const hy = p.y - p.lift - (50 + Math.random() * 30) * s
      particles.emit('sparkle', hx, hy, 1, '#FFF3C4', 'hover', size)
    }

    // 打瞌睡：头顶慢悠悠飘 Zzz
    if (p.sleepT > 38 && !p.hover && now >= p.zzzAt) {
      p.zzzAt = now + 2400 + Math.random() * 1000
      particles.emit('zzz', p.x + 24 * s, p.y - p.lift - 92 * s, 1, '#B9C8D6', 'float', 11 * (0.72 + 0.4 * s))
    }
  }

  // 常驻柔光孢子：偶尔一两颗，营造"住在光里"的宁静感
  if (now - lastGlowAt > 3200) {
    lastGlowAt = now
    particles.emitAmbient('glow', 24 + Math.random() * (W - 48), H * (0.28 + Math.random() * 0.52), '#E8F6D8')
  }
  // 随机一只小家伙身边冒一颗小星星
  if (now - lastSparkAt > 4600) {
    lastSparkAt = now
    const list = sortedPets()
    const p = list[Math.floor(Math.random() * list.length)]
    if (p && !p.dragging) {
      particles.emit('sparkle', p.x + (Math.random() - 0.5) * 50 * p.scale, p.y - p.lift - (64 + Math.random() * 26) * p.scale, 1, '#FFF3C4', 'hover', 9 * (0.7 + 0.4 * p.scale))
    }
  }
  // 高治愈音乐：音符从随机一只头顶飘出
  if (linker.output.emitNotes && linker.state?.playing && now - lastNoteAt > 850) {
    lastNoteAt = now
    const list = sortedPets()
    const p = list[Math.floor(Math.random() * list.length)]
    if (p) particles.emit('note', p.x + 20 * p.scale, p.y - 78 * p.scale - p.lift, 1, '#9BC7A0', 'float', 16 * (0.72 + 0.36 * p.scale))
  }
}

// ---------------------------------------------------------------------------
// 渲染
// ---------------------------------------------------------------------------

function render(t: number): void {
  if (!renderer) return
  const playing = !!linker.state?.playing
  const link = linker.output
  const draws: PetDraw[] = []

  for (const p of sortedPets()) {
    const sleeping = p.sleepT > 38
    // 听歌时的"陶醉眯眼"改为间歇出现：每只小家伙按自己的相位时不时眯起眼睛笑一下，
    // 其余时间保留水灵灵的大眼睛，东张西望更灵动
    const smiling = playing && link.eyesClosed && !p.dragging && !sleeping &&
      Math.sin(t * 0.75 + p.phase * 2.3) > 0.62
    let eyeOpen = 1
    if (p.blinkAge >= 0) eyeOpen = 1 - Math.sin(Math.PI * Math.min(1, p.blinkAge))
    if (p.dragging) {
      eyeOpen = 1
    } else if (sleeping || (smiling && p.joy < 0.9)) {
      eyeOpen = 0
    }
    const closedMode: PetDraw['closedMode'] = sleeping && !p.dragging
      ? 'sleep'
      : eyeOpen <= 0.1
        ? 'smile'
        : 'none'
    const breath = sleeping
      ? 1 + Math.sin(t * 1.1 + p.phase) * 0.032
      : 1 + Math.sin(t * 2.3 + p.phase) * 0.017 + (playing ? (0.5 - link.beatPhase) * 0.035 * link.bounceAmp : 0)
    const glow = clamp(
      p.joy * 0.62 + (p.hover || p.dragging ? 0.38 : 0) + (playing ? 0.12 + link.glow * 0.24 : 0) +
      (p.climbMode === 'hang' ? 0.28 : 0),
      0, 1
    )
    const happy = clamp(
      0.3 + p.joy * 0.8 + (p.hover ? 0.22 : 0) + (smiling ? 0.2 : 0) + (p.dragging ? 0.2 : 0),
      0, 1
    )
    const view = rules.view(p.def.species, Date.now())
    draws.push({
      def: p.def,
      x: p.x,
      y: p.y,
      lift: p.lift,
      scale: p.scale,
      tilt: p.tilt,
      breath,
      eyeOpen,
      closedMode,
      happy,
      gazeX: p.gazeX,
      gazeY: p.gazeY,
      glow,
      phase: p.phase,
      alpha: 1,
      hovering: p.hover,
      dragging: p.dragging,
      sleeping: sleeping && !p.dragging,
      plant: {
        petId: view.petId,
        reaction: view.reaction,
        progress: view.progress,
        profile: PETS[view.petId],
        stats: view.stats
      }
    })
  }

  if (soloMode) {
    // 单宠小窗：透明背景只画这一只（无草地）
    if (draws[0]) renderer.drawSolo(draws[0], { time: t, skinAccent })
    return
  }
  renderer.draw(draws, { time: t, skinAccent })
}

function frame(now: number): void {
  const dtMs = Math.min(Math.max(now - lastFrame, 0), 50)
  lastFrame = now
  const dt = dtMs / 1000
  const t = now / 1000

  if (!animPaused) {
    linker.tick(dtMs)
    updateMusic()
    updatePets(t, dt)
    particles.update(dtMs)
    updateAmbient(now)
  }

  render(t)
  // 3D 渲染器不碰 2D 画布，粒子层需自行清屏，避免拖尾残影
  ctx.clearRect(0, 0, W, H)
  if (renderer) particles.draw(ctx)
  // 悬停标识（圆环 + 名牌）：先画在宠物下方，判定气泡再压在上层
  if (!animPaused) drawHoverMarker(Date.now())
  // 规则反应气泡：规则编号 + 反应类型 + 台词 + 状态变化（压在粒子层之上）
  if (!animPaused) drawBubbles(Date.now())
  requestAnimationFrame(frame)
}

// —— 模型亮度调试（与桌面漫游 / 单宠小窗共用同一个 localStorage 值，实时同步） ——
let modelBrightness = loadModelBrightness()
function applyModelBrightness(v: number, broadcast = true): void {
  modelBrightness = clampModelBrightness(v)
  saveModelBrightness(modelBrightness)
  if (renderer instanceof Pet3DRenderer) renderer.setBrightness(modelBrightness)
  if (broadcast) api.setModelBrightness(modelBrightness)
}
api.onModelBrightness((v) => {
  if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v - modelBrightness) > 0.0001) applyModelBrightness(v, false)
})
// 花园窗口获得焦点时： [ 调暗 · ] 调亮 · \ 或 0 恢复 100%
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) return
  if (e.key === '[') applyModelBrightness(modelBrightness - MODEL_BRIGHTNESS_STEP)
  else if (e.key === ']') applyModelBrightness(modelBrightness + MODEL_BRIGHTNESS_STEP)
  else if (e.key === '\\' || e.key === '0') applyModelBrightness(1)
})

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------

async function boot(): Promise<void> {
  cfg = await loadConfig()
  skinId = cfg.skins[0]?.id ?? 'spring'
  skinAccent = cfg.skins.find((s) => s.id === skinId)?.palette.accent ?? '#F7B7C4'
  particles = new ParticlePool(Math.max(240, cfg.particles.maxCount || 300))
  renderer = new Pet3DRenderer(ctx, W, H, cfg)
  renderer.setSkin(skinId)
  renderer.setBrightness(modelBrightness)
  api.setModelBrightness(modelBrightness)
  if (soloQuery) initSolo(soloQuery)
  else buildGarden(1)
  lastFrame = performance.now()
  requestAnimationFrame(frame)
}

// 调试 / 自动化验证接口：规则互动、会话快照、指定动作后的判定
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
    if (!p) return null
    const d = rules.interact(species as never, action, nowMs)
    p.bubble = { brief: briefOf(d), until: nowMs + 4600, tone: toneOfReaction(d.reaction) }
    p.lastRuleId = d.ruleId
    return d
  },
  restAt: (species: string, nowMs: number) => rules.rest(species as never, nowMs),
  resetAll: () => rules.resetAll(),
  bubbles: () => pets.map((p) => ({ name: p.def.name, species: p.def.species, ruleId: p.lastRuleId, bubble: p.bubble?.brief ?? null })),
  activePet: (species: string) => rules.view(species as never, Date.now())
}

void boot()
