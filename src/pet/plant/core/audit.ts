/** 验收自检：初始反应矩阵、两两不撞型、同动作差异配额 */
import { ACTION_IDS, ACTIONS, STAT_META, type ActionId, type Delta, type PetId, type Trigger } from './types'
import { PETS, PET_ORDER } from './pets'
import { PetEngine, type Decision } from './engine'
import { REACTIONS } from './reactions'
import { ALL_RULES, HARD_RULES } from './rules'

/** 固定的初始对照时刻（全表用同一时刻，保证可复现） */
export const MATRIX_AT = 1_700_000_000_000

export function initialMatrix(): Record<PetId, Record<ActionId, Decision>> {
  const out = {} as Record<PetId, Record<ActionId, Decision>>
  for (const petId of PET_ORDER) {
    const row = {} as Record<ActionId, Decision>
    for (const action of ACTION_IDS) {
      // 每个格子都用完全独立的初始引擎，互不干扰
      const engine = new PetEngine({ now: MATRIX_AT })
      row[action] = engine.interact(petId, action, MATRIX_AT)
    }
    out[petId] = row
  }
  return out
}

export interface PairDiff {
  a: PetId
  b: PetId
  dominant: boolean
  signatureMove: boolean
  primaryTrigger: boolean
  keyStat: boolean
  differentCount: number
  reason: string
}

/** 两两差异：主导反应 / 标志动作 / 首要触发条件 / 最关键状态变量，四项中至少三项不同 */
export function pairwiseDiffs(): PairDiff[] {
  const list: PairDiff[] = []
  for (let i = 0; i < PET_ORDER.length; i++) {
    for (let j = i + 1; j < PET_ORDER.length; j++) {
      const a = PETS[PET_ORDER[i]]
      const b = PETS[PET_ORDER[j]]
      const d = {
        dominant: a.dominant !== b.dominant,
        signatureMove: a.signatureMove !== b.signatureMove,
        primaryTrigger: a.primaryTrigger.id !== b.primaryTrigger.id || a.primaryTrigger.label !== b.primaryTrigger.label,
        keyStat: a.keyStat.stat !== b.keyStat.stat || a.keyStat.why !== b.keyStat.why
      }
      const n = Number(d.dominant) + Number(d.signatureMove) + Number(d.primaryTrigger) + Number(d.keyStat)
      const same = [
        !d.dominant ? '主导反应同' : '',
        !d.signatureMove ? '标志动作同' : '',
        !d.primaryTrigger ? '首要触发同' : '',
        !d.keyStat ? '关键状态同' : ''
      ].filter(Boolean)
      list.push({
        a: a.id,
        b: b.id,
        ...d,
        differentCount: n,
        reason: n >= 3 ? `${n}/4 项不同（${same.length ? '仅' + same.join('、') : '全部不同'}）` : `仅 ${n}/4 项不同，不合格`
      })
    }
  }
  return list
}

export interface ActionComboResult {
  action: ActionId
  distinctReactionTypes: number
  distinctReactionKinds: string[]
  /** 以「反应类型 + 标志动作」为组合键，统计相同组合的最大共用只数 */
  maxSameCombo: number
  groups: { key: string; reaction: string; signatureMove: string; pets: PetId[] }[]
}

export function actionComboReport(matrix = initialMatrix()): ActionComboResult[] {
  return ACTION_IDS.map((action) => {
    const map = new Map<string, PetId[]>()
    for (const petId of PET_ORDER) {
      const reaction = matrix[petId][action].reaction
      const key = `${reaction}||${PETS[petId].signatureMove}`
      const arr = map.get(key) ?? []
      arr.push(petId)
      map.set(key, arr)
    }
    const groups = [...map.entries()].map(([key, pets]) => {
      const reaction = key.split('||')[0]
      return { key, reaction, signatureMove: PETS[pets[0]].signatureMove, pets }
    })
    const kinds = new Set(PET_ORDER.map((id) => matrix[id][action].reaction))
    return {
      action,
      distinctReactionTypes: kinds.size,
      distinctReactionKinds: [...kinds].map((k) => REACTIONS[k].label),
      maxSameCombo: Math.max(...groups.map((g) => g.pets.length)),
      groups
    }
  })
}

/** 当前状态的同动作组合报告（用于 UI 的「同一动作看八宠」实时演示） */
export function currentActionReport(engine: PetEngine, action: ActionId, nowMs: number): { petId: PetId; decision: Decision }[] {
  return PET_ORDER.map((petId) => ({ petId, decision: engine.interact(petId, action, nowMs) }))
}

export function formatDelta(d: Delta): string {
  const names: Record<string, string> = {
    trust: '信任', mood: '心情', patience: '耐心', energy: '精力', satiety: '饱食', boredom: '无聊', play: '玩耍'
  }
  const keys = Object.keys(names).filter((k) => typeof d[k as keyof Delta] === 'number')
  if (keys.length === 0) return '无变化'
  return keys.map((k) => `${names[k]} ${d[k as keyof Delta]! > 0 ? '+' : ''}${d[k as keyof Delta]}`).join('  ')
}


/** 把触发条件翻译成规则表里使用的中文说明（UI 规则总表 / README 共用） */
export function describeTrigger(t: Trigger): string {
  const parts: string[] = []
  if (t.minStats) for (const [k, v] of Object.entries(t.minStats)) parts.push(`${STAT_META[k as keyof typeof STAT_META].label} ≥ ${v}`)
  if (t.maxStats) for (const [k, v] of Object.entries(t.maxStats)) parts.push(`${STAT_META[k as keyof typeof STAT_META].label} < ${v}`)
  if (t.minStreak !== undefined) parts.push(`连续同动作（含本次）≥ ${t.minStreak} 次`)
  if (t.maxStreak !== undefined) parts.push(`连续同动作（含本次）≤ ${t.maxStreak} 次`)
  if (t.recent) parts.push(`最近 ${t.recent.withinSec} 秒内「${ACTIONS[t.recent.action].label}」≥ ${t.recent.min} 次`)
  if (t.recentCount) parts.push(`最近 ${t.recentCount.last} 次互动内「${ACTIONS[t.recentCount.action].label}」≥ ${t.recentCount.min} 次`)
  if (t.either && t.either.length) parts.push(`满足其一（${t.either.map((alt) => describeTrigger(alt)).join(' 或 ')}）`)
  if (t.sinceLastActionMinSec !== undefined) parts.push(`距上次互动 ≥ ${t.sinceLastActionMinSec} 秒`)
  if (t.minCompanion !== undefined) parts.push(`被忽略计数 ≥ ${t.minCompanion}`)
  if (t.minBoredom !== undefined) parts.push(`无聊度 ≥ ${t.minBoredom}`)
  if (t.maxBoredom !== undefined) parts.push(`无聊度 < ${t.maxBoredom}`)
  if (t.minPlay !== undefined) parts.push(`玩耍满足度 ≥ ${t.minPlay}`)
  if (t.maxPlay !== undefined) parts.push(`玩耍满足度 < ${t.maxPlay}`)
  if (t.system === 'asleep') parts.push('硬约束：精力 < 10（睡着）')
  if (t.system === 'full') parts.push('硬约束：喂零食且饱腹 ≥ 97（吃不下）')
  return parts.length ? parts.join(' 且 ') : '默认兜底（无额外条件）'
}

/** 规则数量统计（供页面「验收自检」与 README 输出） */
export function ruleStats(): { total: number; hard: number; byPet: { id: PetId; name: string; count: number }[] } {
  return {
    total: ALL_RULES.length,
    hard: HARD_RULES.length,
    byPet: PET_ORDER.map((id) => ({
      id,
      name: PETS[id].name,
      count: ALL_RULES.filter((r) => r.petId === id).length
    }))
  }
}
