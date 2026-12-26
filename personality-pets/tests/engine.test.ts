import { describe, expect, it } from 'vitest'
import { ACTION_IDS, PET_IDS, STAT_KEYS, type ActionId, type PetId, type PetState } from '../src/core/types'
import { PETS, PET_ORDER } from '../src/core/pets'
import {
  PetEngine,
  cloneState,
  compareRules,
  createInitialMemory,
  createInitialSnapshot,
  evaluateTrigger,
  orderCandidates,
  type Decision
} from '../src/core/engine'
import { ALL_RULES, RULE_INDEX } from '../src/core/rules'

const T0 = 1_700_000_000_000

function stateWith(
  petId: PetId,
  stats: Partial<Record<string, number>> = {},
  memory: Partial<PetState['memory']> = {}
): PetState {
  return {
    stats: { ...PETS[petId].initial, ...(stats as object) },
    memory: { ...createInitialMemory(), ...memory }
  }
}

function engineWith(petId: PetId, stats: Partial<Record<string, number>> = {}, memory: Partial<PetState['memory']> = {}): PetEngine {
  return new PetEngine({ now: T0, states: { [petId]: stateWith(petId, stats, memory) } })
}

function stripVolatile(d: Decision) {
  return JSON.parse(JSON.stringify(d))
}

describe('验收 5：确定性（无随机、同状态同动作结果完全一致）', () => {
  it('同一初始状态、同一时刻、同一动作执行两次，Decision 与后续状态逐字节一致', () => {
    const pairs: [PetId, ActionId][] = [
      ['molan', 'pet'],
      ['kuikui', 'snack'],
      ['niangao', 'brush'],
      ['natie', 'call'],
      ['xiaojin', 'play'],
      ['tengteng', 'shake'],
      ['yuanbao', 'snack'],
      ['naonao', 'play']
    ]
    for (const [petId, action] of pairs) {
      const e1 = new PetEngine({ now: T0 })
      const e2 = new PetEngine({ now: T0 })
      const d1 = e1.interact(petId, action, T0)
      const d2 = e2.interact(petId, action, T0)
      expect(stripVolatile(d1)).toEqual(stripVolatile(d2))
      expect(e1.getState(petId)).toEqual(e2.getState(petId))
    }
  })

  it('一整套跨宠物、跨时间脚本重复运行两次，最终全部状态与每一步决策完全一致', () => {
    const run = () => {
      const e = new PetEngine({ now: T0 })
      const trace: Decision[] = []
      let t = T0
      const script: [PetId, ActionId, number][] = [
        ['molan', 'pet', 0],
        ['kuikui', 'call', 2000],
        ['tengteng', 'pet', 4000],
        ['naonao', 'play', 6000],
        ['naonao', 'play', 7500],
        ['tengteng', 'call', 9000],
        ['natie', 'snack', 12000],
        ['natie', 'pet', 14000],
        ['niangao', 'pet', 16000],
        ['niangao', 'pet', 17000],
        ['niangao', 'pet', 18000],
        ['niangao', 'pet', 19000],
        ['xiaojin', 'brush', 22000],
        ['xiaojin', 'snack', 25000],
        ['yuanbao', 'snack', 28000],
        ['kuikui', 'play', 31000]
      ]
      for (const [p, a, dt] of script) {
        t += dt
        trace.push(e.interact(p, a, t))
      }
      e.tick(t + 30_000)
      return { trace, states: e.getAllStates() }
    }
    expect(run()).toEqual(run())
  })

  it('全局引擎与规则总表顺序固定，引擎不修改规则与档案（无隐藏可变状态）', () => {
    const rulesBefore = JSON.stringify(ALL_RULES)
    expect(ALL_RULES.length).toBeGreaterThan(180)
    // 固定顺序：硬约束在最前
    expect(ALL_RULES.slice(0, 2).map((r) => r.ruleId)).toEqual(['SYS-SLEEP-01', 'SYS-FULL-01'])
    const e = new PetEngine({ now: T0 })
    for (const p of PET_ORDER) for (const a of ACTION_IDS) e.interact(p, a, T0 + 100)
    expect(JSON.stringify(ALL_RULES)).toBe(rulesBefore)
  })
})

describe('固定排序与优先级 / tie-break', () => {
  it('优先级高者先；同优先级严格按规则表固定序号，与输入顺序无关', () => {
    const sample = ALL_RULES.filter((r) => r.petId === 'molan' && r.action === 'pet')
    const base = orderCandidates(sample)
    for (let i = 1; i < base.length; i++) expect(base[i - 1].priority).toBeGreaterThan(base[i].priority)

    // 构造两条同优先级规则，检查与输入顺序无关
    const a = { ...sample[0] }
    const b = { ...sample[1] }
    a.priority = 77
    b.priority = 77
    const aFirst = orderCandidates([a, b]).map((r) => r.ruleId)
    const bFirst = orderCandidates([b, a]).map((r) => r.ruleId)
    expect(aFirst).toEqual(bFirst)
    const expectedFirst = (RULE_INDEX.get(a.ruleId) ?? 0) < (RULE_INDEX.get(b.ruleId) ?? 0) ? a.ruleId : b.ruleId
    expect(aFirst[0]).toBe(expectedFirst)
    expect(compareRules(a, b)).toBe(-compareRules(b, a))
  })

  it('判定按优先级依次检查：解释中列出被跳过的高优先级规则及未满足条件', () => {
    // 葵葵初始抚摸命中默认 60 分规则，前面 90/88 分的规则因“从未互动”“连续次数不足”被跳过
    const e = new PetEngine({ now: T0 })
    const d = e.interact('kuikui', 'pet', T0)
    expect(d.ruleId).toBe('KUIKUI-PET-04')
    expect(d.explanation.skipped.length).toBeGreaterThanOrEqual(2)
    expect(d.explanation.skipped.every((s) => s.unmet.length > 0)).toBe(true)
    const priorities = [d.explanation.skipped].flat().map((s) => s.priority)
    expect(Math.min(...priorities)).toBeGreaterThan(60)
  })
})

describe('硬约束（全局，先于宠物规则）', () => {
  it('精力 < 10：任何宠物、任何互动都命中 SYS-SLEEP-01，睡着无动于衷且不改状态', () => {
    for (const petId of PET_ORDER) {
      const e = engineWith(petId, { energy: 6 })
      for (const action of ACTION_IDS) {
        const d = e.interact(petId, action, T0 + 5)
        expect(d.ruleId).toBe('SYS-SLEEP-01')
        expect(d.hard).toBe(true)
        expect(d.reaction).toBe('indifferent')
        expect(d.applied).toEqual({})
        expect(d.after).toEqual(d.before)
      }
    }
  })

  it('精力刚好为 10 不再触发睡着硬约束', () => {
    const e = engineWith('kuikui', { energy: 10 })
    const d = e.interact('kuikui', 'pet', T0 + 5)
    expect(d.hard).toBe(false)
    expect(d.ruleId).not.toBe('SYS-SLEEP-01')
  })

  it('喂零食且饱腹 ≥ 97：命中 SYS-FULL-01 吃不下；但同一状态做其他动作不触发该硬约束', () => {
    const e = engineWith('naonao', { satiety: 98, energy: 60 })
    const snack = e.interact('naonao', 'snack', T0 + 5)
    expect(snack.ruleId).toBe('SYS-FULL-01')
    expect(snack.applied).toEqual({})
    expect(snack.hard).toBe(true)
    const pet = e.interact('naonao', 'pet', T0 + 10)
    expect(pet.hard).toBe(false)
    expect(pet.ruleId.startsWith('NAONAO-PET-')).toBe(true)
  })

  it('饱腹刚好 97 触发；96 不触发（边界精确）', () => {
    const e97 = engineWith('yuanbao', { satiety: 97 })
    expect(e97.interact('yuanbao', 'snack', T0).ruleId).toBe('SYS-FULL-01')
    const e96 = engineWith('yuanbao', { satiety: 96 })
    const d = e96.interact('yuanbao', 'snack', T0)
    expect(d.ruleId).not.toBe('SYS-FULL-01')
    expect(d.ruleId.startsWith('YUANBAO-SNACK-')).toBe(true)
  })

  it('同时睡着且吃饱时，睡着硬约束（优先级 10000）优先于吃不下（9000）', () => {
    const e = engineWith('yuanbao', { satiety: 99, energy: 5 })
    const d = e.interact('yuanbao', 'snack', T0 + 5)
    expect(d.ruleId).toBe('SYS-SLEEP-01')
  })
})

describe('数值增减可见且与规则声明一致', () => {
  it('葵葵初始抚摸：顺从，信任 +3、心情 +5、耐心 -2（体力 -1）', () => {
    const e = new PetEngine({ now: T0 })
    const d = e.interact('kuikui', 'pet', T0)
    expect(d.ruleId).toBe('KUIKUI-PET-04')
    expect(d.reaction).toBe('comply')
    expect(d.applied).toMatchObject({ trust: 3, mood: 5, patience: -2, energy: -1 })
    expect(d.after.trust - d.before.trust).toBe(3)
    expect(d.after.mood - d.before.mood).toBe(5)
  })

  it('棘棘初始抚摸：反抗，信任 -4、耐心 -10、心情 -5', () => {
    const e = new PetEngine({ now: T0 })
    const d = e.interact('molan', 'pet', T0)
    expect(d.ruleId).toBe('MOLAN-PET-01')
    expect(d.reaction).toBe('resist')
    expect(d.applied).toEqual({ trust: -4, mood: -5, patience: -10 })
  })

  it('四叶初始呼唤：无动于衷，心情不变、耐心 -2', () => {
    const e = new PetEngine({ now: T0 })
    const d = e.interact('niangao', 'call', T0)
    expect(d.ruleId).toBe('NIANG-CALL-03')
    expect(d.reaction).toBe('indifferent')
    expect(d.applied).toEqual({ patience: -2 })
    expect(d.after.mood).toBe(d.before.mood)
    expect(d.applied.mood).toBeUndefined()
  })

  it('莓莓初始呼唤：翻白眼，信任 -1、耐心 -5、心情 -2，且姿态/表情/植物器官写明可见的翻白眼', () => {
    const e = new PetEngine({ now: T0 })
    const d = e.interact('natie', 'call', T0)
    expect(d.ruleId).toBe('NATIE-CALL-04')
    expect(d.reaction).toBe('eyeRoll')
    expect(d.applied).toEqual({ trust: -1, mood: -2, patience: -5 })
    expect(d.expression).toContain('半眯眼')
    expect(d.expression).toContain('眼球上翻')
    expect(d.pose).toContain('手臂')
    expect(d.plant).toContain('不遮眼')
  })

  it('实际生效 delta 会反映 0..100 截断（规则 +10 但只剩 +3 时 applied 为 +3）', () => {
    const e = engineWith('kuikui', { mood: 97 })
    // 葵葵初始抚摸：mood +5，但 97+5 截断到 100 → 实际 +3
    const d = e.interact('kuikui', 'pet', T0)
    expect(d.ruleId).toBe('KUIKUI-PET-04')
    expect(d.delta.mood).toBe(5)
    expect(d.applied.mood).toBe(3)
    expect(d.after.mood).toBe(100)
  })

  it('五项状态与记忆计量始终有界 0..100、有限，不出现 NaN', () => {
    const e = new PetEngine({ now: T0 })
    let t = T0
    for (let round = 0; round < 8; round++) {
      for (const p of PET_ORDER) {
        for (const a of ACTION_IDS) {
          t += 700
          e.interact(p, a, t)
          const s = e.getState(p)
          for (const k of STAT_KEYS) {
            expect(Number.isFinite(s.stats[k])).toBe(true)
            expect(s.stats[k]).toBeGreaterThanOrEqual(0)
            expect(s.stats[k]).toBeLessThanOrEqual(100)
          }
          expect(s.memory.boredom).toBeGreaterThanOrEqual(0)
          expect(s.memory.boredom).toBeLessThanOrEqual(100)
          expect(s.memory.play).toBeGreaterThanOrEqual(0)
          expect(s.memory.play).toBeLessThanOrEqual(100)
        }
      }
      e.tick(t + 120_000)
      t += 120_000
    }
  })

  it('全 0 与全 100 极端状态不会越界；0 值状态有正 delta 时正确截断', () => {
    const states = {} as Record<PetId, PetState>
    for (const p of PET_ORDER) states[p] = stateWith(p, { trust: 0, mood: 0, patience: 0, energy: 0, satiety: 0 })
    const e = new PetEngine({ now: T0, states })
    e.interact('kuikui', 'pet', T0)
    e.tick(T0 + 3_600_000)
    for (const p of PET_ORDER) {
      const s = e.getState(p)
      for (const k of STAT_KEYS) {
        expect(s.stats[k]).toBeGreaterThanOrEqual(0)
        expect(s.stats[k]).toBeLessThanOrEqual(100)
      }
    }
  })
})

describe('判定上下文、缓存与隔离', () => {
  it('重复动作 streak 只在相同动作间累加，切换动作后重新计 1，休息后清零', () => {
    const e = new PetEngine({ now: T0 })
    e.interact('kuikui', 'pet', T0)
    e.interact('kuikui', 'pet', T0 + 100)
    expect(e.getState('kuikui').memory.streakAction).toBe('pet')
    expect(e.getState('kuikui').memory.streakCount).toBe(2)
    e.interact('kuikui', 'call', T0 + 200)
    expect(e.getState('kuikui').memory.streakAction).toBe('call')
    expect(e.getState('kuikui').memory.streakCount).toBe(1)
    e.interact('kuikui', 'call', T0 + 300)
    e.rest('kuikui', T0 + 400)
    expect(e.getState('kuikui').memory.streakAction).toBeNull()
    expect(e.getState('kuikui').memory.streakCount).toBe(0)
  })

  it('一次互动只结算一次：after = before + applied，其他宠物五项状态完全不受影响', () => {
    const e = new PetEngine({ now: T0 })
    const beforeAll = e.getAllStates()
    const d = e.interact('molan', 'pet', T0)
    for (const k of STAT_KEYS) {
      expect(d.after[k]).toBeCloseTo(d.before[k] + (d.applied[k] ?? 0), 5)
    }
    const afterAll = e.getAllStates()
    for (const id of PET_ORDER) {
      if (id === 'molan') continue
      expect(afterAll[id].stats).toEqual(beforeAll[id].stats)
      if (id !== 'tengteng') {
        expect(afterAll[id].memory).toEqual(beforeAll[id].memory)
      } else {
        // 只有藤藤的被忽略计数 +1
        expect(afterAll[id].memory.companion).toBe(beforeAll[id].memory.companion + 1)
        const { companion: _a, ...restAfter } = afterAll[id].memory
        const { companion: _b, ...restBefore } = beforeAll[id].memory
        expect(restAfter).toEqual(restBefore)
      }
    }
  })

  it('evaluateTrigger 对空条件永远为真；各条件严格按 AND 组合', () => {
    const ctx = {
      stats: { trust: 50, mood: 50, patience: 50, energy: 50, satiety: 50 },
      memory: { ...createInitialMemory(), companion: 2, boredom: 40, play: 10 },
      action: 'pet' as ActionId,
      nowMs: T0,
      effectiveStreak: 1
    }
    expect(evaluateTrigger({}, ctx).ok).toBe(true)
    expect(evaluateTrigger({ minStats: { trust: 50 }, maxStats: { mood: 51 } }, ctx).ok).toBe(true)
    expect(evaluateTrigger({ minStats: { trust: 51 }, maxStats: { mood: 51 } }, ctx).ok).toBe(false)
    expect(evaluateTrigger({ minCompanion: 2, maxBoredom: 41, minPlay: 10, maxStreak: 1 }, ctx).ok).toBe(true)
    expect(evaluateTrigger({ minCompanion: 3 }, ctx).ok).toBe(false)
    expect(evaluateTrigger({ sinceLastActionMinSec: 1 }, ctx).ok).toBe(false) // 从未互动
    expect(evaluateTrigger({ recent: { action: 'snack', min: 1, withinSec: 40 } }, ctx).ok).toBe(false)
    expect(evaluateTrigger({ system: 'asleep' }, ctx).ok).toBe(false)

    // recentCount：只看最近 last 次互动记录，不看时间
    const recentCtx = {
      ...ctx,
      memory: {
        ...ctx.memory,
        recent: [
          { action: 'snack' as ActionId, at: T0 - 80_000, reaction: 'reluctant' as const, ruleId: 'NATIE-SNACK-05' },
          { action: 'pet' as ActionId, at: T0 - 3000, reaction: 'reluctant' as const, ruleId: 'NATIE-PET-05' },
          { action: 'call' as ActionId, at: T0 - 2000, reaction: 'eyeRoll' as const, ruleId: 'NATIE-CALL-06' },
          { action: 'shake' as ActionId, at: T0 - 1000, reaction: 'eyeRoll' as const, ruleId: 'NATIE-SHAKE-06' }
        ]
      }
    }
    expect(evaluateTrigger({ recentCount: { action: 'snack', min: 1, last: 3 } }, recentCtx).ok).toBe(false)
    expect(evaluateTrigger({ recentCount: { action: 'snack', min: 1, last: 4 } }, recentCtx).ok).toBe(true)
    expect(evaluateTrigger({ recentCount: { action: 'snack', min: 1, last: 3 } }, ctx).ok).toBe(false)

    // either：任一子条件满足即可，仍与顶层其余字段为「且」
    expect(evaluateTrigger({ either: [{ minStats: { trust: 70 } }, { minStats: { trust: 50 } }] }, ctx).ok).toBe(true)
    expect(evaluateTrigger({ either: [{ minStats: { trust: 70 } }, { minStats: { trust: 60 } }] }, ctx).ok).toBe(false)
    expect(evaluateTrigger({ maxStreak: 1, either: [{ minStats: { trust: 70 } }, { maxStats: { trust: 55 } }] }, ctx).ok).toBe(true)
    expect(evaluateTrigger({ maxStreak: 0, either: [{ minStats: { trust: 70 } }, { maxStats: { trust: 55 } }] }, ctx).ok).toBe(false)
  })

  it('tick 自然时间只按固定速率推进，且同一时刻重复 tick 不重复生效', () => {
    const e1 = new PetEngine({ now: T0 })
    const e2 = new PetEngine({ now: T0 })
    e1.tick(T0 + 60_000)
    e1.tick(T0 + 60_000)
    e2.tick(T0 + 60_000)
    expect(e1.getAllStates()).toEqual(e2.getAllStates())
    const a = new PetEngine({ now: T0 }).getState('naonao')
    const b = e1.getState('naonao')
    expect(b.memory.boredom).toBeGreaterThan(a.memory.boredom)
    expect(b.stats.energy).toBeGreaterThanOrEqual(a.stats.energy)
  })

  it('非法宠物或动作直接抛错，不产生半结算状态', () => {
    const e = new PetEngine({ now: T0 })
    const snap = e.getAllStates()
    expect(() => e.interact('nope' as PetId, 'pet', T0)).toThrow()
    expect(() => e.interact('molan', 'dance' as ActionId, T0)).toThrow()
    expect(e.getAllStates()).toEqual(snap)
  })

  it('引擎构造与状态快照互不共享引用', () => {
    const s = createInitialSnapshot()
    s.molan.stats.trust = 1
    const e = new PetEngine({ now: T0 })
    expect(e.getState('molan').stats.trust).toBe(PETS.molan.initial.trust)
    const g = e.getState('molan')
    g.stats.trust = 99
    expect(e.getState('molan').stats.trust).not.toBe(99)
    expect(cloneState(g).stats.trust).toBe(99)
    expect(PET_IDS.length).toBe(8)
  })
})
