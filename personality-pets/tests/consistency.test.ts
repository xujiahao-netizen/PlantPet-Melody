import { describe, expect, it } from 'vitest'
import { ACTION_IDS, STAT_KEYS, type ActionId, type PetId } from '../src/core/types'
import { PETS, PET_ORDER } from '../src/core/pets'
import { PetEngine, createInitialMemory, evaluateTrigger, type Decision } from '../src/core/engine'
import { ALL_RULES } from '../src/core/rules'
import { initialMatrix } from '../src/core/audit'
import { explainDecision } from '../src/core/store'

const T0 = 1_700_000_000_000
const RULE_BY_ID: ReadonlyMap<string, (typeof ALL_RULES)[number]> = new Map(ALL_RULES.map((r) => [r.ruleId, r]))

function molanEngine(statsOverride: Partial<Record<string, number>> = {}): PetEngine {
  const stats = { ...PETS.molan.initial, trust: 60, patience: 62, mood: 60, energy: 80, satiety: 60, ...statsOverride }
  return new PetEngine({
    now: T0,
    states: { molan: { stats: stats as never, memory: createInitialMemory() } }
  })
}

describe('规则冷却（cooldown）：命中后暂时剔除、到期恢复可命中', () => {
  it('墨兰在信任 60 / 耐心 62 下抚摸：首次命中 MOLAN-PET-04（傲娇默许），冷却期内被剔除并回退到兜底，冷却结束后再次命中', () => {
    const e = molanEngine()
    const d1 = e.interact('molan', 'pet', T0)
    expect(d1.ruleId).toBe('MOLAN-PET-04')
    expect(RULE_BY_ID.get('MOLAN-PET-04')?.cooldown).toBe(3)
    expect(d1.explanation.cooldownSkipped).toEqual([])
    expect(d1.applied).toEqual({ trust: 3, mood: 3, patience: 1 })

    // 冷却 3 秒：2 秒后（先休息清零连续计数，让 MOLAN-PET-04 的 maxStreak 1 重新满足）仍被冷却剔除
    e.rest('molan', T0 + 500)
    expect(e.getState('molan').memory.streakCount).toBe(0)
    const d2 = e.interact('molan', 'pet', T0 + 2000)
    expect(d2.explanation.cooldownSkipped).toContain('MOLAN-PET-04')
    expect(d2.ruleId).not.toBe('MOLAN-PET-04')
    expect(d2.ruleId).toBe('MOLAN-PET-05')
    expect(d2.reaction).toBe('indifferent')
    expect(d2.explanation.effectiveStreak).toBe(1)
    expect(d2.explanation.process.some((p) => p.includes('冷却中剔除') && p.includes('MOLAN-PET-04'))).toBe(true)

    // 冷却结束（> 3 秒）后，同一动作再次命中 MOLAN-PET-04
    e.rest('molan', T0 + 2500)
    const d3 = e.interact('molan', 'pet', T0 + 7000)
    expect(d3.explanation.cooldownSkipped).toEqual([])
    expect(d3.ruleId).toBe('MOLAN-PET-04')
    expect(d3.reaction).toBe('tsundere')
  })

  it('冷却不改变「每次只结算一次」：冷却期间被剔除的规则不产生任何状态变化', () => {
    const e = molanEngine()
    e.interact('molan', 'pet', T0)
    e.rest('molan', T0 + 500)
    const before = { ...e.getState('molan').stats }
    const d2 = e.interact('molan', 'pet', T0 + 2000)
    const after = e.getState('molan').stats
    // 兜底规则 MOLAN-PET-05 的 delta 是 { patience: -1, mood: -1 }，与 MOLAN-PET-04 的 { trust +3, mood +3, patience +1 } 完全不同
    expect(d2.applied).toEqual({ patience: -1, mood: -1 })
    expect(after.trust).toBe(before.trust)
    expect(Math.round((after.mood - before.mood) * 100) / 100).toBe(-1)
    expect(Math.round((after.patience - before.patience) * 100) / 100).toBe(-1)
  })

  it('带冷却的规则在全部 232 条中恰有 48 条，且冷却秒数为正数', () => {
    const withCd = ALL_RULES.filter((r) => r.cooldown !== undefined)
    expect(withCd.length).toBe(48)
    expect(withCd.every((r) => typeof r.cooldown === 'number' && r.cooldown > 0)).toBe(true)
  })
})

describe('解释一致性：命中规则、跳过清单、匹配条件与实际结算互相对得上', () => {
  const matrix = initialMatrix()

  it('48 个初始格：跳过原因非空、候选数守恒、matchedConditions 数量与规则条件一致、applied 等于前后差值', () => {
    for (const petId of PET_ORDER) {
      for (const action of ACTION_IDS) {
        const d: Decision = matrix[petId][action]
        const rule = RULE_BY_ID.get(d.ruleId)
        expect(rule, `未知规则 ${d.ruleId}`).toBeTruthy()
        expect(rule!.action === action || rule!.action === '*').toBe(true)
        expect(rule!.reaction).toBe(d.reaction)
        expect(d.personality).toBe(rule!.personality)

        const ex = d.explanation
        expect(ex.process.length).toBeGreaterThanOrEqual(4)
        // 无条件兜底规则没有条件文本；其余规则至少有一条能够展示的匹配条件
        if (Object.keys(rule!.trigger).length === 0) expect(ex.matchedConditions).toEqual([])
        else expect(ex.matchedConditions.length).toBeGreaterThanOrEqual(1)
        for (const sc of ex.skipped) expect(sc.unmet.length, `${petId}/${action} 跳过 ${sc.ruleId} 却无未满足原因`).toBeGreaterThan(0)
        if (!d.hard) {
          // 命中后不再检查更低优先级候选，所以「已跳过 + 命中」不超过候选总数；可用数 = 候选 − 冷却剔除
          expect(ex.skipped.length + 1).toBeLessThanOrEqual(ex.availableCount)
          expect(ex.availableCount).toBe(ex.candidateCount - ex.cooldownSkipped.length)
        } else {
          expect(d.ruleId.startsWith('SYS-')).toBe(true)
          expect(d.applied).toEqual({})
        }
        // 跳过清单中的规则优先级都不低于（或按顺序排在）命中规则之前
        for (const sc of ex.skipped) expect(sc.ruleId).not.toBe(d.ruleId)

        // applied 必须等于 after − before（只结算一次，且按 0..100 截断）
        for (const k of STAT_KEYS) {
          const diff = Math.round((d.after[k] - d.before[k]) * 100) / 100
          expect(d.applied[k] ?? 0, `${petId}/${action} ${k}`).toBe(diff)
          expect(d.after[k]).toBeGreaterThanOrEqual(0)
          expect(d.after[k]).toBeLessThanOrEqual(100)
        }
      }
    }
  })

  it('每个初始格的解释文案都包含规则编号与关键触发文本（可在 UI 直接展示）', () => {
    for (const petId of PET_ORDER) {
      for (const action of ACTION_IDS) {
        const d = matrix[petId][action]
        const rule = RULE_BY_ID.get(d.ruleId)!
        expect(d.explanation.headline.length).toBeGreaterThan(0)
        const text = explainDecision(d)
        expect(text).toContain(d.ruleId)
        expect(text).toContain('触发条件：')
        expect(text).toContain('状态变化：')
        expect(d.line).toBe(rule.line)
        expect(d.pose).toBe(rule.pose)
        // matchedConditions 就是该规则 trigger 的中文求值结果
        const ctx = {
          stats: d.before,
          memory: { ...createInitialMemory(), totalActions: 0 },
          action,
          nowMs: T0,
          effectiveStreak: 1
        }
        const checked = evaluateTrigger(rule.trigger, ctx as never).checks.length
        if (rule.trigger.system === undefined) expect(d.explanation.matchedConditions.length).toBe(checked)
      }
    }
  })
})

describe('反雷同文案：不同宠物之间不共用同一句台词 / 表情 / 植物器官 / 姿态', () => {
  it('全部 232 条规则里，跨宠物的 line / expression / plant / pose 无任何重复', () => {
    for (const field of ['line', 'expression', 'plant', 'pose'] as const) {
      const owners = new Map<string, Set<string>>()
      for (const r of ALL_RULES) {
        const key = r[field]
        if (!owners.has(key)) owners.set(key, new Set())
        owners.get(key)!.add(r.petId)
      }
      const cross = [...owners.entries()].filter(([, pets]) => pets.size > 1)
      expect(cross, `${field} 跨宠物重复：${cross.map(([k, v]) => `${k.slice(0, 20)}=>${[...v].join('/')}`).join('；')}`).toEqual([])
    }
  })

  it('初始 48 格：台词全部不同；同动作下的「反应类型 + 标志动作 + 台词」八只各不相同', () => {
    const m = initialMatrix()
    const lines = new Set<string>()
    for (const action of ACTION_IDS as readonly ActionId[]) {
      const combos = new Set<string>()
      for (const petId of PET_ORDER as readonly PetId[]) {
        const d = m[petId][action]
        lines.add(d.line)
        combos.add(`${d.reaction}|${PETS[petId].signatureMove}|${d.line}`)
      }
      expect(combos.size, `动作 ${action} 组合撞车`).toBe(PET_ORDER.length)
    }
    expect(lines.size).toBe(PET_ORDER.length * ACTION_IDS.length)
  })
})
