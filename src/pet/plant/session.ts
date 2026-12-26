/**
 * 桌面端植物系性格规则会话：
 *  - 复用 personality-pets 的 PetEngine（8 只 × 6 动作 × 232 条规则，完全确定性）
 *  - 把窗口里的「物种」映射到规则引擎里的 PetId
 *  - 记录最近一次互动反应（驱动 3D 部件表演 + 气泡），并持久化到 localStorage
 *  - 花园 / 单宠小窗 / 桌面漫游三个窗口通过 localStorage 的最新快照互相同步
 */
import type { PetSpecies } from '../PetRenderer'
import { PetEngine, type Decision, type RestResult } from './core/engine'
import { PETS } from './core/pets'
import { REACTIONS } from './core/reactions'
import {
  ACTIONS,
  STAT_META,
  type ActionId,
  type Delta,
  type PetId,
  type PetState,
  type ReactionKind,
  type Stats
} from './core/types'

/** 真实模型物种 → 规则引擎固定性格档案 */
export const SPECIES_PET: Record<PetSpecies, PetId> = {
  leaf: 'tengteng',   // 萝萝（绿萝）
  flower: 'kuikui',   // 葵葵（向日葵）
  sapling: 'yuanbao', // 松果（松树）
  mushroom: 'naonao', // 菇菇（发光蘑菇）
  sprout: 'xiaojin',  // 芽芽（豆芽）
  berry: 'natie',     // 莓莓（草莓）
  clover: 'niangao',  // 四叶（四叶草）
  cactus: 'molan'     // 棘棘（仙人掌）
}

export const PET_SPECIES: Record<PetId, PetSpecies> = {
  tengteng: 'leaf',
  kuikui: 'flower',
  yuanbao: 'sapling',
  naonao: 'mushroom',
  xiaojin: 'sprout',
  natie: 'berry',
  niangao: 'clover',
  molan: 'cactus'
}

export const SPECIES_ACTION_MENU: Array<{ action: ActionId; label: string }> = [
  { action: 'pet', label: '🤚 抚摸' },
  { action: 'call', label: '📣 呼唤' },
  { action: 'shake', label: '🤝 握手' },
  { action: 'brush', label: '🪮 梳理叶片' },
  { action: 'snack', label: '🍬 喂零食' },
  { action: 'play', label: '🪶 逗玩' }
]

/** 各反应在 3D 舞台上的表演时长（毫秒）；冷却由规则判定负责，不影响表演长度 */
const REACTION_MS: Record<ReactionKind, number> = {
  resist: 2500,
  comply: 2400,
  indifferent: 2200,
  eyeRoll: 2800,
  avoid: 2400,
  anxious: 2500,
  conditional: 2500,
  tease: 2600,
  tsundere: 2500,
  tiredComply: 2600,
  tentative: 2500,
  reluctant: 2500,
  closeComply: 2500,
  fulfilled: 2600
}

export interface ActiveReaction {
  decision: Decision
  startedAt: number
  duration: number
}

/** 某种反应的舞台表演时长（毫秒）；主窗口小舞台与花园 / 桌面漫游保持一致 */
export function reactionDurationMs(kind: ReactionKind): number {
  return REACTION_MS[kind] ?? 2500
}

/** 渲染层一帧需要的植物规则视图 */
export interface PlantView {
  petId: PetId
  reaction: ReactionKind | null
  /** 0→1 表演进度（无反应时为 0） */
  progress: number
  stats: Stats
  decision: Decision | null
}

export function petIdOfSpecies(sp: PetSpecies): PetId {
  return SPECIES_PET[sp]
}

export function fmtDelta(applied: Delta | undefined): string {
  if (!applied) return '状态无变化'
  const names: Record<string, string> = {
    trust: '信任',
    mood: '心情',
    patience: '耐心',
    energy: '精力',
    satiety: '饱食',
    boredom: '无聊',
    play: '玩耍'
  }
  const keys = Object.keys(names).filter((k) => typeof applied[k as keyof Delta] === 'number' && applied[k as keyof Delta] !== 0)
  if (!keys.length) return '状态无变化'
  return keys
    .map((k) => {
      const raw = applied[k as keyof Delta] as number
      // 时间流逝带来的小数增量（如 14.6400000001）四舍五入到一位小数，避免气泡文案出现长小数
      const v = Math.round(raw * 10) / 10
      return `${names[k]} ${v > 0 ? '+' : ''}${v}`
    })
    .join(' · ')
}

/** 判定详情广播载荷：主窗口面板用它在界面上完整展示一次「表演」（规则/姿态/表情/植物器官/台词/状态/为什么） */
export type DecisionBroadcast =
  | { kind: 'interact'; petId: PetId; decision: Decision }
  | { kind: 'rest'; petId: PetId; at: number; applied: Delta; before: Stats; after: Stats; note: string }
  | { kind: 'reset'; at: number }

export interface ReactionBrief {
  /** 规则编号，如 MOLAN-PET-01 */
  ruleId: string
  reaction: ReactionKind
  /** 反应类型中文名，如 反抗 / 翻白眼 */
  reactionLabel: string
  /** 宠物中文名 */
  name: string
  /** 台词 */
  line: string
  /** 状态变化文案 */
  deltaText: string
  /** 规则解释（为什么） */
  why: string
  /** 姿态 / 表情 / 植物器官 / 台词（可解释展示用） */
  pose: string
  expression: string
  plant: string
}

export function briefOf(decision: Decision): ReactionBrief {
  return {
    ruleId: decision.ruleId,
    reaction: decision.reaction,
    reactionLabel: REACTIONS[decision.reaction]?.label ?? decision.reaction,
    name: PETS[decision.petId]?.name ?? decision.petId,
    line: decision.line,
    deltaText: fmtDelta(decision.applied),
    why: `${decision.explanation.headline}｜${decision.explanation.matchedConditions.join(' 且 ') || '默认兜底'}`,
    pose: decision.pose,
    expression: decision.expression,
    plant: decision.plant
  }
}

const SNAP_KEY = 'plant-pet-rules.v1'
const REV_KEY = 'plant-pet-rules.rev'
const SYNC_EVERY_MS = 650

function safeGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
  } catch {
    return null
  }
}

function safeSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
  } catch {
    /* 存储不可用时退化为单窗口内存状态 */
  }
}

let revSeq = 0

interface PlantBridge {
  syncPlantRules?: (snapshot: string) => void
  onPlantRulesSync?: (cb: (snapshot: string) => void) => void
  publishPlantDecision?: (json: string) => void
  onPlantDecision?: (cb: (json: string) => void) => void
}

function bridge(): PlantBridge | null {
  try {
    const b = (window as unknown as { plantPet?: PlantBridge }).plantPet
    return b && typeof b === 'object' ? b : null
  } catch {
    return null
  }
}

export class PlantRulesSession {
  private engine: PetEngine
  private active = new Map<PetId, ActiveReaction>()
  private lastRev = ''
  private lastSyncAt = 0

  constructor(now = Date.now()) {
    this.engine = new PetEngine({ now, states: this.loadStates() })
    this.lastRev = safeGet(REV_KEY) ?? ''
    // Electron 主进程广播：其它窗口判定后实时套用同一份快照（不依赖 file:// localStorage 是否共享）
    try {
      bridge()?.onPlantRulesSync?.((raw) => this.applyExternal(raw))
    } catch {
      /* 浏览器预览没有 bridge */
    }
  }

  /** 主窗口「宠物」面板：主动套用主进程缓存的最新快照（静默，不广播） */
  applySnapshot(raw: string): void {
    this.applyExternal(raw)
  }

  /** 接收其它窗口广播的快照（不回声广播） */
  private applyExternal(raw: string): void {
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as { version?: number; states?: Record<PetId, PetState> }
      if (!parsed || parsed.version !== 1 || !parsed.states) return
      this.engine = new PetEngine({ now: Date.now(), states: parsed.states })
      safeSet(SNAP_KEY, raw)
      this.lastRev = this.readRev()
    } catch {
      /* 忽略非法快照 */
    }
  }

  private loadStates(): Record<PetId, PetState> | undefined {
    const raw = safeGet(SNAP_KEY)
    if (!raw) return undefined
    try {
      const parsed = JSON.parse(raw) as { version?: number; states?: Record<PetId, PetState> }
      if (parsed && parsed.version === 1 && parsed.states && typeof parsed.states === 'object') return parsed.states
    } catch {
      /* 损坏快照忽略，回到初始状态 */
    }
    return undefined
  }

  private readRev(): string {
    return safeGet(REV_KEY) ?? ''
  }

  /** 其他窗口改过状态时，按最新快照重建引擎（节流，避免逐帧读 localStorage） */
  private sync(now: number): void {
    if (now - this.lastSyncAt < SYNC_EVERY_MS) return
    this.lastSyncAt = now
    const rev = this.readRev()
    if (rev && rev !== this.lastRev) {
      const states = this.loadStates()
      if (states) {
        this.engine = new PetEngine({ now, states })
        this.lastRev = rev
      }
    }
  }

  private persist(now: number): void {
    const snap = this.engine.exportSnapshot()
    revSeq += 1
    const rev = `${now}-${revSeq}`
    const raw = JSON.stringify(snap)
    safeSet(SNAP_KEY, raw)
    safeSet(REV_KEY, rev)
    this.lastRev = rev
    this.lastSyncAt = now
    try {
      bridge()?.syncPlantRules?.(raw)
    } catch {
      /* 广播失败不影响本地状态 */
    }
  }

  /** 把一次判定/休息的完整详情广播出去（主窗口面板展示「表演全文」） */
  private publish(payload: DecisionBroadcast): void {
    try {
      bridge()?.publishPlantDecision?.(JSON.stringify(payload))
    } catch {
      /* 广播失败不影响判定结果 */
    }
  }

  /** 执行一次规则互动（物种 × 动作），返回完整判定（可解释） */
  interact(species: PetSpecies, action: ActionId, now = Date.now()): Decision {
    this.sync(now)
    const petId = SPECIES_PET[species]
    const decision = this.engine.interact(petId, action, now)
    this.active.set(petId, { decision, startedAt: now, duration: REACTION_MS[decision.reaction] ?? 2500 })
    this.persist(now)
    this.publish({ kind: 'interact', petId, decision })
    return decision
  }

  /** 休息片刻：恢复耐心/精力，衰减连续动作计数 */
  rest(species: PetSpecies, now = Date.now()): RestResult {
    this.sync(now)
    const petId = SPECIES_PET[species]
    const res = this.engine.rest(petId, now)
    this.active.delete(petId)
    this.persist(now)
    this.publish({ kind: 'rest', petId, at: res.at, applied: res.applied, before: res.before, after: res.after, note: res.note })
    return res
  }

  /** 重置全部状态与记忆 */
  resetAll(now = Date.now()): void {
    this.engine.resetAll(now)
    this.active.clear()
    this.persist(now)
  }

  /** 当前帧视图：反应（若仍在表演）+ 进度 + 五项状态 */
  view(species: PetSpecies, now = Date.now()): PlantView {
    this.sync(now)
    return this.viewOf(SPECIES_PET[species], now)
  }

  viewOf(petId: PetId, now: number): PlantView {
    const stats = this.engine.peekState(petId).stats
    const a = this.active.get(petId)
    let reaction: ReactionKind | null = null
    let progress = 0
    let decision: Decision | null = null
    if (a) {
      const p = (now - a.startedAt) / a.duration
      if (p >= 0 && p < 1) {
        reaction = a.decision.reaction
        progress = p
        decision = a.decision
      } else {
        this.active.delete(petId)
      }
    }
    return { petId, reaction, progress, stats, decision }
  }

  /** 当前正在表演的反应（没有则 null） */
  currentDecision(species: PetSpecies, now = Date.now()): Decision | null {
    return this.view(species, now).decision
  }

  getState(species: PetSpecies, now = Date.now()): PetState {
    this.sync(now)
    return this.engine.getState(SPECIES_PET[species])
  }

  getAllStates(): Record<PetId, PetState> {
    return this.engine.getAllStates()
  }

  /** 托盘/调试用：同步当前快照到存储 */
  flush(now = Date.now()): void {
    this.persist(now)
  }
}

/** 供调试面板/自动化检查用：动作 → 规则标签 */
export function actionLabel(a: ActionId): string {
  return ACTIONS[a]?.label ?? a
}

export function statLabel(k: keyof typeof STAT_META): string {
  return STAT_META[k]?.label ?? k
}
