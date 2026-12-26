/**
 * 植物系多宠物性格互动系统 —— 核心类型定义
 *
 * 分层：
 *  1) 固定档案 PetProfile（名称、植物种类、性格、主导反应、标志动作、固定性格参数、资产绑定）
 *  2) 动态状态 PetState = { stats 五项状态(0-100), memory 上下文记忆 }
 *  3) 规则 Rule（宠物 + 动作 + 触发条件 + 优先级 + 反应类型 + 表演文本 + 台词 + 数值增减 + 冷却）
 *  4) 判定 Decision（命中规则、判定轨迹、结算前后状态、可解释原因）
 */

export type PetId =
  | 'molan' | 'kuikui' | 'niangao' | 'natie'
  | 'xiaojin' | 'tengteng' | 'yuanbao' | 'naonao'

export type PersonalityId =
  | 'contrarian'   // 逆反傲娇
  | 'devoted'      // 热情顺从
  | 'serene'       // 淡定佛系
  | 'sardonic'     // 毒舌高冷
  | 'cautious'     // 谨慎敏感
  | 'clingy'       // 黏人依赖
  | 'pragmatic'    // 务实吃货
  | 'mischievous'  // 顽皮挑衅

export type ActionId = 'pet' | 'call' | 'shake' | 'brush' | 'snack' | 'play'

/** 14 种反应类型：4 核心 + 4 主导标签 + 6 次要反应 */
export type ReactionKind =
  // 四类核心反应
  | 'resist'        // 反抗
  | 'comply'        // 顺从
  | 'indifferent'   // 无动于衷
  | 'eyeRoll'       // 翻白眼
  // 另外四种主导标签
  | 'avoid'         // 警觉回避
  | 'anxious'       // 焦虑讨好
  | 'conditional'   // 条件顺从
  | 'tease'         // 游戏式挑衅
  // 六种随状态切换的次要反应
  | 'tsundere'      // 傲娇默许
  | 'tiredComply'   // 疲惫顺从
  | 'tentative'     // 试探靠近
  | 'reluctant'     // 勉强配合
  | 'closeComply'   // 亲近顺从
  | 'fulfilled'     // 尽兴配合

export type StatKey = 'trust' | 'mood' | 'patience' | 'energy' | 'satiety'
/** 额外记忆计量：boredom 无聊度 / play 玩耍满足度（仅闹闹使用；属于记忆，不是五项状态） */
export type MeterKey = 'boredom' | 'play'

export type Stats = Record<StatKey, number>
export type Delta = Partial<Record<StatKey | MeterKey, number>>

/**
 * 触发条件（所有字段为“且”关系；全部对照互动前的状态与记忆求值）。
 *  - minStats:  对应状态 >= 阈值
 *  - maxStats:  对应状态 <  阈值（严格小于）
 *  - minStreak: 本次动作的连续次数（含本次）>= n
 *  - maxStreak: 本次动作的连续次数（含本次）<= n
 *  - recent:    互动前记忆里，最近 withinSec 秒内 target 动作已发生 >= min 次
 *  - recentCount: 互动前记忆里，最近 last 次互动记录中 target 动作出现 >= min 次（不看时间，只看「最近三次互动内」）
 *  - either:    满足其中任意一个子条件即可（子条件内部仍为「且」；与顶层其余字段仍是「且」关系）
 *  - sinceLastActionMinSec: 距该宠物上一次互动 >= n 秒（从未互动过时为 false）
 *  - minCompanion: 藤藤的被忽略计数 >= n
 *  - minBoredom/maxBoredom/minPlay/maxPlay: 闹闹的无聊度/玩耍满足度阈值
 *  - system: 'asleep'（精力 < 10）/ 'full'（喂零食且饱腹 >= 97）—— 全局硬约束
 */
export interface Trigger {
  minStats?: Partial<Record<StatKey, number>>
  maxStats?: Partial<Record<StatKey, number>>
  minStreak?: number
  maxStreak?: number
  recent?: { action: ActionId; min: number; withinSec: number }
  recentCount?: { action: ActionId; min: number; last: number }
  either?: Trigger[]
  sinceLastActionMinSec?: number
  minCompanion?: number
  minBoredom?: number
  maxBoredom?: number
  minPlay?: number
  maxPlay?: number
  system?: 'asleep' | 'full'
}

export interface Rule {
  ruleId: string
  /** 所属宠物；'*' 表示全局硬约束 */
  petId: PetId | '*'
  /** 所属固定性格 */
  personality: PersonalityId | 'system'
  /** 适用动作；'*' 表示任意动作（仅硬约束） */
  action: ActionId | '*'
  priority: number
  trigger: Trigger
  reaction: ReactionKind
  /** 人型肢体动作 / 姿态 */
  pose: string
  /** 面部表情（翻白眼等必须在这里写明可见变化） */
  expression: string
  /** 植物器官表现（叶片 / 花瓣 / 藤蔓 / 果实 / 种子） */
  plant: string
  /** 台词 */
  line: string
  /** 状态增减（五项状态 + 闹闹的 boredom/play 记忆计量） */
  delta: Delta
  /** 冷却秒数（同一规则触发后冷却期内不再参与匹配） */
  cooldown?: number
  /** 是否为全局硬约束 */
  hard?: boolean
}

export interface MemoryRecord {
  action: ActionId
  at: number
  reaction: ReactionKind
  ruleId: string
}

export interface Memory {
  /** 最近互动记录（最多 24 条，超过 90 秒的会被清理） */
  recent: MemoryRecord[]
  streakAction: ActionId | null
  streakCount: number
  lastActionAt: number | null
  lastAction: ActionId | null
  lastReaction: ReactionKind | null
  totalActions: number
  /** 规则 → 上次触发时间（秒），用于规则冷却 */
  ruleFiredAt: Record<string, number>
  /** 藤藤专属：被忽略计数（其他宠物被互动一次 +1；藤藤被互动时清零） */
  companion: number
  /** 闹闹专属：无聊度 */
  boredom: number
  /** 闹闹专属：玩耍满足度 */
  play: number
}

export interface PetState {
  stats: Stats
  memory: Memory
}

export interface PetParams {
  /** 自主性：越高越抵触被命令与控制 */
  autonomy: number
  /** 热情：越高越主动亲近 */
  warmth: number
  /** 稳定：影响耐心恢复速度 */
  stability: number
  /** 敏感：越高越容易被惊动 */
  sensitivity: number
  /** 食欲：影响饱腹下降速度 */
  appetite: number
  /** 活力：影响精力恢复速度 */
  vitality: number
}

export interface PetAsset {
  /** 原始 GLB 模型访问路径（由开发服务器映射到主工程 public/models 下的真实模型） */
  model: string
  /** 原始 3D 模型文件名（与主工程 public/models 对应） */
  modelLabel: string
  /** 原始模型的透明预览渲染图（相对本站 public/） */
  preview: string
  /** 预览图文件（相对主工程 preview/） */
  previewSource: string
  /** 头顶植物器官 / 造型母题 */
  motif: string
}

export interface PetProfile {
  id: PetId
  name: string
  plant: string
  archetype: string
  personality: PersonalityId
  personalityTitle: string
  summary: string
  dominant: ReactionKind
  /** 允许出现的反应类型（主导 + 次要；测试会校验规则不越界） */
  allowedReactions: ReactionKind[]
  /** 标志动作（人型肢体 + 植物器官） */
  signatureMove: string
  /** 首要触发条件 */
  primaryTrigger: { id: string; label: string }
  /** 最关键的状态变量 */
  keyStat: { stat: StatKey; label: string; why: string }
  /** 记忆重点 */
  memoryFocus: string
  /** 代表色（取自 PetConfig palette.body） */
  accent: string
  palette: {
    body: string
    bodyLight: string
    bodyDark: string
    ink: string
    cheek: string
    eye: string
    glow: string
  }
  initial: Stats
  params: PetParams
  likes: ActionId[]
  dislikes: ActionId[]
  /** 演出服色（独立于植物配色，用于分层立绘） */
  look: { hair: string; hairShade: string; dress: string; dressShade: string; ribbon: string; skin: string }
  asset: PetAsset
  /** 成长/演进示例（按状态阈值切换的分支说明） */
  growth: string[]
}

export const STAT_KEYS: StatKey[] = ['trust', 'mood', 'patience', 'energy', 'satiety']

export const STAT_META: Record<StatKey, { label: string; color: string; desc: string }> = {
  trust: { label: '信任', color: '#4e9a6e', desc: '对互动的安全感与好感；跨过阈值会解锁新的反应分支' },
  mood: { label: '心情', color: '#e0869c', desc: '当下情绪；正面互动提升，被冷落或冲突会下降' },
  patience: { label: '耐心', color: '#6f8fd6', desc: '对连续打扰的耐受度；降到阈值以下会回避、反抗或离开' },
  energy: { label: '精力', color: '#d9a43b', desc: '活动的动力；低于 10 会睡着，休息或时间流逝可恢复' },
  satiety: { label: '饱食', color: '#d97b4f', desc: '饱腹程度；越低对零食越积极，越高越敷衍甚至拒绝' }
}

export const ACTION_IDS: ActionId[] = ['pet', 'call', 'shake', 'brush', 'snack', 'play']

export const ACTIONS: Record<ActionId, { label: string; verb: string; desc: string }> = {
  pet: { label: '抚摸', verb: '摸了摸', desc: '伸手摸摸头或肩膀' },
  call: { label: '呼唤', verb: '呼唤了', desc: '轻声叫它的名字' },
  shake: { label: '握手', verb: '伸出手想握手', desc: '伸出手邀它握手' },
  brush: { label: '梳理叶片', verb: '帮它梳理了叶片', desc: '用软刷梳理叶片 / 花瓣 / 种子' },
  snack: { label: '喂零食', verb: '递上了零食', desc: '递上它最爱的小零食' },
  play: { label: '逗玩', verb: '拿着逗弄物逗它玩', desc: '用逗弄物邀请它玩耍' }
}

/** 日志条目 */
export interface LogEntry {
  id: string
  at: number
  kind: 'action' | 'system' | 'rest' | 'reset' | 'preset'
  petId?: PetId
  action?: ActionId
  ruleId?: string
  reaction?: ReactionKind
  line?: string
  delta?: Delta
  note?: string
}

export const PET_IDS: PetId[] = ['molan', 'kuikui', 'niangao', 'natie', 'xiaojin', 'tengteng', 'yuanbao', 'naonao']
