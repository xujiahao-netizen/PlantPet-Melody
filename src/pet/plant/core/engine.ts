/**
 * 可解释、可复现的判定引擎（纯函数式核心，不依赖 DOM，不调用任何随机源）
 *
 * 每次互动严格按以下顺序执行一次：
 *  1) 用「互动前」状态 + 上下文记忆构建判定上下文（先按自然时间结算 tick 到互动时刻）
 *  2) 硬约束优先：精力 < 10 → 睡着（SYS-SLEEP-01）；喂零食且饱腹 ≥ 97 → 吃不下（SYS-FULL-01）
 *  3) 取该宠物 × 该动作的候选规则（固定总表顺序），剔除仍在冷却中的规则
 *  4) 按 priority 降序稳定排序；同优先级按固定规则表顺序 tie-break（确定性）
 *  5) 按序逐条检查 trigger（全部条件为「且」）；第一条满足者锁定为唯一命中规则
 *  6) 只结算一次：把规则 delta 应用到五项状态（clamp 0..100）和闹闹的 boredom/play 计量
 *  7) 更新记忆：连续动作、最近记录、上次时间、规则冷却、藤藤的被忽略计数
 *  8) 输出完整 Decision（命中了什么、为什么、跳过了谁、状态前后值、实际生效 delta）
 */
import {
  ACTION_IDS,
  ACTIONS,
  PET_IDS,
  STAT_KEYS,
  STAT_META,
  type ActionId,
  type Delta,
  type Memory,
  type MemoryRecord,
  type MeterKey,
  type PetId,
  type PetState,
  type Rule,
  type StatKey,
  type Stats,
  type Trigger
} from './types'
import { PETS, cloneStats } from './pets'
import { RULE_INDEX, RULES_BY_PET_ACTION, ALL_RULES, HARD_RULES } from './rules'
import { REACTIONS } from './reactions'

const MIN = 0
const MAX = 100
const RECENT_KEEP = 24
const RECENT_WINDOW_MS = 90_000
const NATURAL_PATIENCE_DELAY_MS = 8_000

export interface EngineOptions {
  /** 初始时刻（毫秒）；测试中固定它即可完全复现 */
  now?: number
  /** 仅用于测试/回放：覆盖部分宠物的初始状态（会做合法性归一化） */
  states?: Partial<Record<PetId, PetState>>
}

export interface RestResult {
  petId: PetId
  at: number
  applied: Delta
  before: Stats
  after: Stats
  metersBefore: { boredom: number; play: number }
  metersAfter: { boredom: number; play: number }
  note: string
}

export interface TriggerCheck {
  text: string
  ok: boolean
}

export interface TriggerEval {
  ok: boolean
  checks: TriggerCheck[]
}

export interface SkippedRule {
  ruleId: string
  priority: number
  reaction: string
  unmet: string[]
}

export interface Decision {
  petId: PetId
  action: ActionId
  at: number
  /** 命中的规则（唯一） */
  ruleId: string
  /** 命中规则的优先级数值 */
  priority: number
  personality: string
  reaction: Rule['reaction']
  pose: string
  expression: string
  plant: string
  line: string
  /** 规则声明的原始增减 */
  delta: Delta
  /** 实际生效的增减（考虑 0..100 截断后；包含 boredom / play） */
  applied: Delta
  before: Stats
  after: Stats
  metersBefore: { boredom: number; play: number }
  metersAfter: { boredom: number; play: number }
  hard: boolean
  cooldown?: number
  /** 本次动作的连续次数（含本次） */
  streak: number
  /** 供 UI 与验收使用的可解释轨迹 */
  explanation: {
    headline: string
    hardConstraint: boolean
    effectiveStreak: number
    candidateCount: number
    availableCount: number
    cooldownSkipped: string[]
    skipped: SkippedRule[]
    matchedConditions: string[]
    process: string[]
  }
}

const METER_KEYS: MeterKey[] = ['boredom', 'play']

export function clampStat(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.min(MAX, Math.max(MIN, n))
}

/**
 * 固定候选排序（纯函数、可单测）：
 *  1) priority 越高越先；
 *  2) 同优先级时，按规则在全局固定总表中的序号升序（先声明者优先），绝不依赖输入顺序或随机。
 */
export function compareRules(a: Rule, b: Rule): number {
  if (b.priority !== a.priority) return b.priority - a.priority
  const ia = RULE_INDEX.get(a.ruleId) ?? Number.MAX_SAFE_INTEGER
  const ib = RULE_INDEX.get(b.ruleId) ?? Number.MAX_SAFE_INTEGER
  return ia - ib
}

export function orderCandidates(rules: Rule[]): Rule[] {
  return rules.slice().sort(compareRules)
}

export function createInitialMemory(): Memory {
  return {
    recent: [],
    streakAction: null,
    streakCount: 0,
    lastActionAt: null,
    lastAction: null,
    lastReaction: null,
    totalActions: 0,
    ruleFiredAt: {},
    companion: 0,
    boredom: 35,
    play: 0
  }
}

export function createInitialState(petId: PetId): PetState {
  return {
    stats: cloneStats(PETS[petId].initial),
    memory: createInitialMemory()
  }
}

export function cloneMemory(m: Memory): Memory {
  return {
    ...m,
    recent: m.recent.map((r) => ({ ...r })),
    ruleFiredAt: { ...m.ruleFiredAt }
  }
}

export function cloneState(s: PetState): PetState {
  return { stats: cloneStats(s.stats), memory: cloneMemory(s.memory) }
}

/** 将外部快照归一化，保证状态有界、字段齐全（持久化恢复 / 测试覆盖共用） */
export function normalizeState(input: Partial<PetState> | undefined, petId: PetId): PetState {
  const base = createInitialState(petId)
  if (!input) return base
  const statsIn = (input.stats ?? {}) as Partial<Stats>
  for (const k of STAT_KEYS) {
    const v = statsIn[k]
    if (typeof v === 'number' && Number.isFinite(v)) base.stats[k] = clampStat(v)
  }
  const memIn = (input.memory ?? {}) as Partial<Memory>
  const m = base.memory
  if (Array.isArray(memIn.recent)) {
    m.recent = memIn.recent
      .filter(
        (r): r is MemoryRecord =>
          !!r &&
          typeof r === 'object' &&
          typeof r.at === 'number' &&
          Number.isFinite(r.at) &&
          ACTION_IDS.includes(r.action as ActionId) &&
          typeof r.ruleId === 'string'
      )
      .slice(-RECENT_KEEP)
      .map((r) => ({ ...r }))
  }
  if (typeof memIn.streakAction === 'string' && ACTION_IDS.includes(memIn.streakAction as ActionId)) m.streakAction = memIn.streakAction
  if (typeof memIn.streakCount === 'number' && Number.isFinite(memIn.streakCount)) m.streakCount = Math.max(0, Math.min(999, Math.floor(memIn.streakCount)))
  if (typeof memIn.lastActionAt === 'number' && Number.isFinite(memIn.lastActionAt)) m.lastActionAt = memIn.lastActionAt
  if (typeof memIn.lastAction === 'string' && ACTION_IDS.includes(memIn.lastAction as ActionId)) m.lastAction = memIn.lastAction
  if (typeof memIn.lastReaction === 'string') m.lastReaction = memIn.lastReaction as Memory['lastReaction']
  if (typeof memIn.totalActions === 'number' && Number.isFinite(memIn.totalActions)) m.totalActions = Math.max(0, Math.floor(memIn.totalActions))
  if (memIn.ruleFiredAt && typeof memIn.ruleFiredAt === 'object') {
    const rf: Record<string, number> = {}
    for (const [k, v] of Object.entries(memIn.ruleFiredAt)) {
      if (typeof v === 'number' && Number.isFinite(v)) rf[k] = v
    }
    m.ruleFiredAt = rf
  }
  if (typeof memIn.companion === 'number' && Number.isFinite(memIn.companion)) m.companion = Math.max(0, Math.min(99, Math.floor(memIn.companion)))
  if (typeof memIn.boredom === 'number' && Number.isFinite(memIn.boredom)) m.boredom = clampStat(memIn.boredom)
  if (typeof memIn.play === 'number' && Number.isFinite(memIn.play)) m.play = clampStat(memIn.play)
  return base
}

export function createInitialSnapshot(): Record<PetId, PetState> {
  const out = {} as Record<PetId, PetState>
  for (const id of PET_IDS) out[id] = createInitialState(id)
  return out
}

interface EvalContext {
  stats: Stats
  memory: Memory
  action: ActionId
  nowMs: number
  effectiveStreak: number
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}

function statName(k: StatKey): string {
  return STAT_META[k].label
}

/** 纯函数：按互动前状态 + 记忆求值一个 trigger（所有字段为「且」） */
export function evaluateTrigger(trigger: Trigger, ctx: EvalContext): TriggerEval {
  const checks: TriggerCheck[] = []
  const { stats, memory, action, nowMs, effectiveStreak } = ctx

  if (trigger.minStats) {
    for (const k of STAT_KEYS) {
      const v = trigger.minStats[k]
      if (v === undefined) continue
      checks.push({ text: `互动前${statName(k)} ${fmt(stats[k])} ≥ ${fmt(v)}`, ok: stats[k] >= v })
    }
  }
  if (trigger.maxStats) {
    for (const k of STAT_KEYS) {
      const v = trigger.maxStats[k]
      if (v === undefined) continue
      checks.push({ text: `互动前${statName(k)} ${fmt(stats[k])} < ${fmt(v)}`, ok: stats[k] < v })
    }
  }
  if (trigger.minStreak !== undefined) {
    checks.push({
      text: `本次连续${ACTIONS[action].label}第 ${effectiveStreak} 次 ≥ ${trigger.minStreak} 次`,
      ok: effectiveStreak >= trigger.minStreak
    })
  }
  if (trigger.maxStreak !== undefined) {
    checks.push({
      text: `本次连续${ACTIONS[action].label}第 ${effectiveStreak} 次 ≤ ${trigger.maxStreak} 次`,
      ok: effectiveStreak <= trigger.maxStreak
    })
  }
  if (trigger.recent) {
    const { action: a, min, withinSec } = trigger.recent
    const count = memory.recent.filter((r) => r.action === a && nowMs - r.at <= withinSec * 1000 && nowMs - r.at >= 0).length
    checks.push({
      text: `最近 ${withinSec} 秒内「${ACTIONS[a].label}」记录 ${count} 次 ≥ ${min} 次（互动前记忆）`,
      ok: count >= min
    })
  }
  if (trigger.recentCount) {
    const { action: a, min, last } = trigger.recentCount
    const tail = memory.recent.slice(-Math.max(1, Math.floor(last)))
    const count = tail.filter((r) => r.action === a).length
    checks.push({
      text: `最近 ${last} 次互动内「${ACTIONS[a].label}」记录 ${count} 次 ≥ ${min} 次（互动前记忆）`,
      ok: count >= min
    })
  }
  if (trigger.either && trigger.either.length > 0) {
    const evals = trigger.either.map((alt) => evaluateTrigger(alt, ctx))
    const text =
      '满足其一：' +
      evals.map((ev) => `〔${ev.checks.map((c) => c.text).join(' 且 ')}〕`).join(' 或 ') +
      `（当前${evals.some((e) => e.ok) ? '满足' : '均不满足'}）`
    checks.push({ text, ok: evals.some((e) => e.ok) })
  }
  if (trigger.sinceLastActionMinSec !== undefined) {
    const gap = memory.lastActionAt === null ? null : (nowMs - memory.lastActionAt) / 1000
    checks.push({
      text: gap === null ? '此前从未互动（不满足「距上次互动」条件）' : `距上次互动 ${fmt(Math.max(0, gap))} 秒 ≥ ${trigger.sinceLastActionMinSec} 秒`,
      ok: gap !== null && gap >= trigger.sinceLastActionMinSec
    })
  }
  if (trigger.minCompanion !== undefined) {
    checks.push({
      text: `被忽略计数 ${memory.companion} ≥ ${trigger.minCompanion}（每关注别的宠物 +1，藤藤被互动清零）`,
      ok: memory.companion >= trigger.minCompanion
    })
  }
  if (trigger.minBoredom !== undefined) {
    checks.push({ text: `互动前无聊度 ${fmt(memory.boredom)} ≥ ${fmt(trigger.minBoredom)}`, ok: memory.boredom >= trigger.minBoredom })
  }
  if (trigger.maxBoredom !== undefined) {
    checks.push({ text: `互动前无聊度 ${fmt(memory.boredom)} < ${fmt(trigger.maxBoredom)}`, ok: memory.boredom < trigger.maxBoredom })
  }
  if (trigger.minPlay !== undefined) {
    checks.push({ text: `互动前玩耍满足度 ${fmt(memory.play)} ≥ ${fmt(trigger.minPlay)}`, ok: memory.play >= trigger.minPlay })
  }
  if (trigger.maxPlay !== undefined) {
    checks.push({ text: `互动前玩耍满足度 ${fmt(memory.play)} < ${fmt(trigger.maxPlay)}`, ok: memory.play < trigger.maxPlay })
  }
  if (trigger.system) {
    if (trigger.system === 'asleep') {
      checks.push({ text: `硬约束：精力 ${fmt(stats.energy)} < 10（睡着了）`, ok: stats.energy < 10 })
    } else if (trigger.system === 'full') {
      checks.push({ text: `硬约束：本次喂零食且互动前饱食 ${fmt(stats.satiety)} ≥ 97（吃不下）`, ok: action === 'snack' && stats.satiety >= 97 })
    }
  }

  return { ok: checks.every((c) => c.ok), checks }
}

export class PetEngine {
  private states: Record<PetId, PetState>
  private lastTickAt: number

  constructor(opts: EngineOptions = {}) {
    const now = opts.now ?? Date.now()
    this.lastTickAt = now
    this.states = createInitialSnapshot()
    if (opts.states) {
      for (const id of PET_IDS) {
        if (opts.states[id]) this.states[id] = normalizeState(opts.states[id], id)
      }
    }
  }

  /** 只读快照（深拷贝，外部修改不会污染引擎） */
  getState(petId: PetId): PetState {
    return cloneState(this.states[petId])
  }

  /** 逐帧渲染用的只读引用（不要修改返回值） */
  peekState(petId: PetId): PetState {
    return this.states[petId]
  }

  getAllStates(): Record<PetId, PetState> {
    const out = {} as Record<PetId, PetState>
    for (const id of PET_IDS) out[id] = cloneState(this.states[id])
    return out
  }

  /** 自然时间流逝：精力/饱食/耐心/无聊度/玩耍满足度按固定速率与性格参数变化（确定性） */
  tick(nowMs: number = Date.now()): void {
    const dtMs = nowMs - this.lastTickAt
    if (dtMs <= 0) return
    const dt = Math.min(1800, dtMs / 1000)
    for (const id of PET_IDS) {
      const st = this.states[id]
      const p = PETS[id].params
      const s = st.stats
      const asleep = s.energy < 10
      // 精力自然恢复；睡着时恢复慢一些
      s.energy = clampStat(s.energy + dt * (0.025 + 0.06 * (p.vitality / 100)) * (asleep ? 0.55 : 1))
      // 饱食缓慢下降，食欲越高消耗越快
      s.satiety = clampStat(s.satiety - dt * (0.006 + 0.012 * (p.appetite / 100)))
      // 一段时间没有被互动，耐心回升（稳定越高恢复越快）
      const since = st.memory.lastActionAt === null ? Infinity : nowMs - st.memory.lastActionAt
      if (since >= NATURAL_PATIENCE_DELAY_MS) {
        s.patience = clampStat(s.patience + dt * (0.06 + 0.22 * (p.stability / 100)))
      }
      // 闹闹的专属计量：玩耍满足度随时间回落，无聊度随精力和时间上涨
      if (id === 'naonao') {
        st.memory.play = clampStat(st.memory.play - dt * 0.16)
        st.memory.boredom = clampStat(
          st.memory.boredom + dt * (0.06 + 0.2 * (s.energy / 100)) * (st.memory.play > 50 ? 0.55 : 1)
        )
      }
    }
    this.lastTickAt = nowMs
  }

  /**
   * 执行一次互动：判定→锁定唯一规则→结算一次→更新记忆→返回 Decision。
   * 全流程无随机数；同一初始状态、同一时刻、同一动作必然得到同一结果。
   */
  interact(petId: PetId, action: ActionId, nowMs: number = Date.now()): Decision {
    if (!PET_IDS.includes(petId)) throw new Error(`未知宠物: ${petId}`)
    if (!ACTION_IDS.includes(action)) throw new Error(`未知互动: ${action}`)

    this.tick(nowMs)
    const st = this.states[petId]
    const profile = PETS[petId]
    const before = cloneStats(st.stats)
    const memBefore = cloneMemory(st.memory)
    const metersBefore = { boredom: memBefore.boredom, play: memBefore.play }
    const effectiveStreak = (memBefore.streakAction === action ? memBefore.streakCount : 0) + 1

    const ctx: EvalContext = {
      stats: before,
      memory: memBefore,
      action,
      nowMs,
      effectiveStreak
    }

    const process: string[] = []
    const skipped: SkippedRule[] = []
    const cooldownSkipped: string[] = []
    let candidateCount = 0
    let availableCount = 0
    let matched: Rule | null = null
    let hardConstraint = false
    let matchedConditions: string[] = []

    // ① 硬约束（全局，永远先于宠物规则）
    const hardMatched = HARD_RULES.filter((r) => evaluateTrigger(r.trigger, ctx).ok).sort((a, b) => b.priority - a.priority)
    if (hardMatched.length > 0) {
      matched = hardMatched[0]
      hardConstraint = true
      candidateCount = HARD_RULES.length
      availableCount = HARD_RULES.length
      matchedConditions = evaluateTrigger(matched.trigger, ctx).checks.map((c) => c.text)
      process.push(`① 硬约束检查：命中 ${matched.ruleId}（优先级 ${matched.priority}），跳过宠物个性规则`)
    } else {
      process.push('① 硬约束检查：未触发（精力 ≥ 10；且非「喂零食时饱腹 ≥ 97」）')
      // ② 候选规则：固定总表中的 宠物 × 动作；剔除冷却中的规则
      const all = RULES_BY_PET_ACTION.get(`${petId}:${action}`) ?? []
      candidateCount = all.length
      const available: Rule[] = []
      for (const r of all) {
        const firedAt = memBefore.ruleFiredAt[r.ruleId]
        if (r.cooldown && firedAt !== undefined) {
          const elapsed = (nowMs - firedAt) / 1000
          if (elapsed < r.cooldown) {
            cooldownSkipped.push(r.ruleId)
            continue
          }
        }
        available.push(r)
      }
      availableCount = available.length
      // ④ 优先级降序；同优先级按固定规则表序号升序（唯一确定的 tie-break）
      available.sort(compareRules)
      process.push(
        `② 候选规则：${profile.name} × ${ACTIONS[action].label} 共 ${candidateCount} 条` +
          (cooldownSkipped.length ? `；冷却中剔除 ${cooldownSkipped.length} 条（${cooldownSkipped.join('、')}）` : '；无规则在冷却中')
      )
      process.push(`③ 固定排序：按优先级降序 + 规则表固定序号 tie-break，对 ${availableCount} 条候选逐一检查`)
      // ⑤ 依次检查，第一条触发条件全部满足者锁定
      for (const r of available) {
        const ev = evaluateTrigger(r.trigger, ctx)
        if (ev.ok) {
          matched = r
          matchedConditions = ev.checks.map((c) => c.text)
          break
        }
        skipped.push({
          ruleId: r.ruleId,
          priority: r.priority,
          reaction: r.reaction,
          unmet: ev.checks.filter((c) => !c.ok).map((c) => c.text)
        })
      }
      if (!matched) throw new Error(`规则表不完整：${petId}/${action} 没有可命中的兜底规则`)
      process.push(`④ 锁定唯一规则：${matched.ruleId}（优先级 ${matched.priority}，跳过 ${skipped.length} 条更高优先级规则）`)
    }
    const rule: Rule = matched

    // ⑥ 只结算一次：状态 + 计量
    const after = cloneStats(before)
    for (const k of STAT_KEYS) {
      const d = rule.delta[k]
      if (typeof d === 'number') after[k] = clampStat(before[k] + d)
    }
    for (const k of METER_KEYS) {
      const d = rule.delta[k]
      if (typeof d === 'number') {
        st.memory[k] = clampStat(st.memory[k] + d)
      }
    }
    const metersAfter = { boredom: st.memory.boredom, play: st.memory.play }
    const applied: Delta = {}
    for (const k of STAT_KEYS) {
      const d = Math.round((after[k] - before[k]) * 100) / 100
      if (d !== 0) applied[k] = d
    }
    for (const k of METER_KEYS) {
      const d = Math.round((metersAfter[k] - metersBefore[k]) * 100) / 100
      if (d !== 0) applied[k] = d
    }
    st.stats = after

    // ⑦ 更新记忆（全部基于互动前记忆快照计算，再统一落账）
    const mem = st.memory
    mem.recent.push({ action, at: nowMs, reaction: rule.reaction, ruleId: rule.ruleId })
    mem.recent = mem.recent.filter((r) => nowMs - r.at <= RECENT_WINDOW_MS && nowMs - r.at >= -1000).slice(-RECENT_KEEP)
    mem.streakAction = action
    mem.streakCount = effectiveStreak
    mem.lastActionAt = nowMs
    mem.lastAction = action
    mem.lastReaction = rule.reaction
    mem.totalActions += 1
    mem.ruleFiredAt[rule.ruleId] = nowMs
    // 藤藤的被忽略计数：任何「其他宠物」被互动 +1；藤藤自己被互动清零
    if (petId !== 'tengteng') {
      const tt = this.states['tengteng'].memory
      tt.companion = Math.min(9, tt.companion + 1)
    } else {
      mem.companion = 0
    }
    process.push(`⑤ 统一结算一次：应用 ${rule.ruleId} 的数值变化，clamp 到 0~100`)
    process.push('⑥ 更新记忆：连续次数、最近记录、规则冷却时间、被忽略计数（如适用）并持久化')

    const headline = hardConstraint
      ? `${profile.name} 触发了全局硬约束 ${rule.ruleId}`
      : `${profile.name} 命中 ${rule.ruleId}：${describeReaction(rule.reaction)}`

    return {
      petId,
      action,
      at: nowMs,
      ruleId: rule.ruleId,
      priority: rule.priority,
      personality: rule.personality,
      reaction: rule.reaction,
      pose: rule.pose,
      expression: rule.expression,
      plant: rule.plant,
      line: rule.line,
      delta: { ...rule.delta },
      applied,
      before,
      after: cloneStats(after),
      metersBefore,
      metersAfter,
      hard: hardConstraint,
      cooldown: rule.cooldown,
      streak: effectiveStreak,
      explanation: {
        headline,
        hardConstraint,
        effectiveStreak,
        candidateCount,
        availableCount,
        cooldownSkipped,
        skipped,
        matchedConditions,
        process
      }
    }
  }

  /** 休息片刻：恢复耐心 / 精力，衰减连续动作计数，并让闹闹的无聊度回落 */
  rest(petId: PetId, nowMs: number = Date.now()): RestResult {
    this.tick(nowMs)
    const st = this.states[petId]
    const p = PETS[petId].params
    const before = cloneStats(st.stats)
    const metersBefore = { boredom: st.memory.boredom, play: st.memory.play }
    const dPatience = 14 + 8 * (p.stability / 100)
    const dEnergy = 10 + 8 * (p.vitality / 100)
    const dMood = 2
    st.stats.patience = clampStat(st.stats.patience + dPatience)
    st.stats.energy = clampStat(st.stats.energy + dEnergy)
    st.stats.mood = clampStat(st.stats.mood + dMood)
    st.memory.streakAction = null
    st.memory.streakCount = 0
    st.memory.boredom = clampStat(st.memory.boredom - 8)
    const applied: Delta = {}
    for (const k of STAT_KEYS) {
      const d = Math.round((st.stats[k] - before[k]) * 100) / 100
      if (d !== 0) applied[k] = d
    }
    for (const k of METER_KEYS) {
      const d = Math.round((st.memory[k] - metersBefore[k]) * 100) / 100
      if (d !== 0) applied[k] = d
    }
    return {
      petId,
      at: nowMs,
      applied,
      before,
      after: cloneStats(st.stats),
      metersBefore,
      metersAfter: { boredom: st.memory.boredom, play: st.memory.play },
      note: `休息片刻：耐心 +${dPatience.toFixed(1)}、精力 +${dEnergy.toFixed(1)}（受 100 上限截断），连续动作计数清零${petId === 'naonao' ? '，无聊度 -8' : ''}；不会改变固定性格参数`
    }
  }

  resetAll(nowMs: number = Date.now()): void {
    this.states = createInitialSnapshot()
    this.lastTickAt = nowMs
  }

  exportSnapshot(): { version: 1; savedAt: number; states: Record<PetId, PetState> } {
    return { version: 1, savedAt: Date.now(), states: this.getAllStates() }
  }
}

const REACTION_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(REACTIONS).map(([k, v]) => [k, v.label])
)

export function describeReaction(kind: Rule['reaction']): string {
  return REACTION_LABELS[kind] ?? kind
}

/** 供 UI / 测试检查规则表完整性：每只宠物 × 每个动作都必须至少有一条兜底规则（trigger 为 {}） */
export function auditRuleTable(): { ok: boolean; errors: string[]; totalRules: number } {
  const errors: string[] = []
  const seen = new Set<string>()
  for (const r of ALL_RULES) {
    if (seen.has(r.ruleId)) errors.push(`规则编号重复：${r.ruleId}`)
    seen.add(r.ruleId)
    if (!r.hard && r.personality !== PETS[r.petId as PetId]?.personality) {
      errors.push(`规则 ${r.ruleId} 的 personality 与宠物固定档案不一致`)
    }
  }
  for (const id of PET_IDS) {
    const profile = PETS[id]
    for (const action of ACTION_IDS) {
      const list = RULES_BY_PET_ACTION.get(`${id}:${action}`) ?? []
      if (list.length === 0) {
        errors.push(`缺少规则：${id}/${action}`)
        continue
      }
      if (!list.some((r) => Object.keys(r.trigger).length === 0 && !r.cooldown)) {
        errors.push(`缺少无条件兜底规则：${id}/${action}`)
      }
      for (const r of list) {
        if (!profile.allowedReactions.includes(r.reaction)) {
          errors.push(`规则 ${r.ruleId} 的反应 ${r.reaction} 不在 ${profile.name} 的允许列表内`)
        }
      }
    }
  }
  return { ok: errors.length === 0, errors, totalRules: ALL_RULES.length }
}
