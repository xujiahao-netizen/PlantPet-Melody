/**
 * 持久化 + 会话编排：把纯判定引擎与 localStorage、日志、当前选择解耦挂接。
 *  - 任何互动 / 休息 / 重置后立即写入 localStorage（刷新后恢复）
 *  - 切换宠物只改 selectedPetId，不重建、不重置任何宠物状态
 *  - 重置全部 → 八只状态回到固定初值、清空日志、写回存储
 */
import { ACTION_IDS, PET_IDS, STAT_KEYS, type ActionId, type LogEntry, type PetId, type PetState } from './types'
import { PET_ORDER, PETS, cloneStats } from './pets'
import { PetEngine, createInitialSnapshot, normalizeState, type Decision, type RestResult } from './engine'
import { formatDelta } from './audit'

export const STORAGE_KEY = 'plant-persona-studio.v1'
export const MAX_LOGS = 80

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface PersistedBundle {
  version: 1
  savedAt: number
  states: Record<PetId, PetState>
  logs: LogEntry[]
  selected: PetId
}

export interface StoreOptions {
  storage?: StorageLike | null
  now?: number
}

function sanitizeStates(input: unknown): Record<PetId, PetState> | null {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>
  const fresh = createInitialSnapshot()
  for (const id of PET_IDS) {
    const s = raw[id]
    if (s && typeof s === 'object') fresh[id] = normalizeState(s as Partial<PetState>, id)
  }
  return fresh
}

function sanitizeLogs(input: unknown): LogEntry[] {
  if (!Array.isArray(input)) return []
  const out: LogEntry[] = []
  for (const l of input) {
    if (!l || typeof l !== 'object') continue
    const e = l as Partial<LogEntry>
    if (typeof e.at !== 'number' || typeof e.kind !== 'string') continue
    out.push({
      id: typeof e.id === 'string' ? e.id : `log-${out.length}`,
      at: e.at,
      kind: e.kind as LogEntry['kind'],
      ...(e.petId && PET_IDS.includes(e.petId) ? { petId: e.petId } : {}),
      ...(e.action ? { action: e.action } : {}),
      ...(e.ruleId ? { ruleId: e.ruleId } : {}),
      ...(e.reaction ? { reaction: e.reaction } : {}),
      ...(e.line ? { line: e.line } : {}),
      ...(e.delta ? { delta: e.delta } : {}),
      ...(e.note ? { note: e.note } : {})
    })
  }
  return out.slice(0, MAX_LOGS)
}

export class PetStore {
  readonly engine: PetEngine
  logs: LogEntry[]
  selected: PetId
  private storage: StorageLike | null
  private seq = 0

  constructor(opts: StoreOptions = {}) {
    this.storage = opts.storage ?? null
    const now = opts.now ?? Date.now()
    this.selected = PET_ORDER[0]
    this.logs = []
    let states: Record<PetId, PetState> | undefined
    if (this.storage) {
      try {
        const raw = this.storage.getItem(STORAGE_KEY)
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<PersistedBundle>
          if (parsed && parsed.version === 1) {
            const st = sanitizeStates(parsed.states)
            if (st) states = st
            this.logs = sanitizeLogs(parsed.logs)
            if (typeof parsed.selected === 'string' && PET_IDS.includes(parsed.selected as PetId)) {
              this.selected = parsed.selected as PetId
            }
          }
        }
      } catch {
        // 损坏的存档不阻塞启动：忽略并回到初始状态
        states = undefined
        this.logs = []
        this.selected = PET_ORDER[0]
      }
    }
    this.engine = new PetEngine({ now, ...(states ? { states } : {}) })
  }

  /** 是否有可恢复的本地存档（用于 UI 标识「已从本地存档恢复」） */
  hasSaved(): boolean {
    if (!this.storage) return false
    try {
      const raw = this.storage.getItem(STORAGE_KEY)
      if (!raw) return false
      const p = JSON.parse(raw) as Partial<PersistedBundle>
      return p.version === 1
    } catch {
      return false
    }
  }

  serialize(): PersistedBundle {
    return {
      version: 1,
      savedAt: Date.now(),
      states: this.engine.getAllStates(),
      logs: this.logs.slice(0, MAX_LOGS),
      selected: this.selected
    }
  }

  save(): void {
    if (!this.storage) return
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.serialize()))
    } catch {
      // 存储已满或隐私模式：静默忽略，内存状态仍然有效
    }
  }

  select(petId: PetId): void {
    if (!PET_IDS.includes(petId)) return
    // 切换宠物绝不重置或修改任何状态，只记录当前查看对象
    this.selected = petId
    this.save()
  }

  private pushLog(entry: Omit<LogEntry, 'id'>): LogEntry {
    const e: LogEntry = { ...entry, id: `log-${entry.at}-${this.seq++}` }
    this.logs.unshift(e)
    if (this.logs.length > MAX_LOGS) this.logs.length = MAX_LOGS
    return e
  }

  act(action: ActionId, nowMs: number = Date.now(), petId: PetId = this.selected): Decision {
    if (!ACTION_IDS.includes(action)) throw new Error(`未知互动: ${action}`)
    const d = this.engine.interact(petId, action, nowMs)
    this.pushLog({
      at: nowMs,
      kind: 'action',
      petId,
      action,
      ruleId: d.ruleId,
      reaction: d.reaction,
      line: d.line,
      delta: d.applied
    })
    this.save()
    return d
  }

  rest(petId: PetId = this.selected, nowMs: number = Date.now()): RestResult {
    const r = this.engine.rest(petId, nowMs)
    this.pushLog({
      at: nowMs,
      kind: 'rest',
      petId,
      note: `${PETS[petId].name} 休息片刻：${formatDelta(r.applied)}`,
      delta: r.applied
    })
    this.save()
    return r
  }

  resetAll(nowMs: number = Date.now()): void {
    this.engine.resetAll(nowMs)
    this.logs = []
    this.selected = PET_ORDER[0]
    this.pushLog({
      at: nowMs,
      kind: 'reset',
      note: '重置全部：八只宠物回到初始状态，日志与记忆清空'
    })
    this.save()
  }

  tick(nowMs: number = Date.now()): void {
    this.engine.tick(nowMs)
  }
}

/** 将「为什么这样反应」整理成可朗读/可复制的文本（界面与测试共用） */
export function explainDecision(d: Decision): string {
  const lines: string[] = []
  lines.push(`【${PETS[d.petId].name} × ${d.action}】命中 ${d.ruleId}（优先级见规则表，唯一命中）`)
  lines.push(`触发条件：${d.explanation.matchedConditions.length ? d.explanation.matchedConditions.join('；') : '无额外条件（默认兜底规则）'}`)
  if (d.explanation.skipped.length) {
    lines.push(
      '优先级更高但未命中：' +
        d.explanation.skipped.map((s) => `${s.ruleId}（${s.unmet.join('；')}）`).join(' / ')
    )
  }
  if (d.explanation.cooldownSkipped.length) {
    lines.push(`冷却中跳过：${d.explanation.cooldownSkipped.join('、')}`)
  }
  lines.push(`状态变化：${formatDelta(d.applied)}`)
  return lines.join('\n')
}

/** 五项状态初值完整性守卫（供测试/启动检查） */
export function checkInitials(): string[] {
  const errs: string[] = []
  for (const id of PET_IDS) {
    const init = PETS[id].initial
    if (!init) {
      errs.push(`${id} 缺少初始状态`)
      continue
    }
    for (const k of STAT_KEYS) {
      if (typeof init[k] !== 'number' || init[k] < 0 || init[k] > 100) errs.push(`${id}.${k} 初值非法`)
    }
    cloneStats(init)
  }
  return errs
}
