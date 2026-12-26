import { describe, expect, it } from 'vitest'
import { ACTION_IDS, STAT_KEYS, type ActionId, type PetId, type PetState } from '../src/core/types'
import { PETS, PET_ORDER } from '../src/core/pets'
import { PetEngine, createInitialMemory, createInitialState, type Decision } from '../src/core/engine'
import { ALL_RULES } from '../src/core/rules'

const T0 = 1_700_000_000_000

function engineWith(petId: PetId, stats: Partial<Record<string, number>> = {}, memory: Partial<PetState['memory']> = {}): PetEngine {
  return new PetEngine({
    now: T0,
    states: { [petId]: { stats: { ...PETS[petId].initial, ...(stats as object) }, memory: { ...createInitialMemory(), ...memory } } }
  })
}

function memoryWithSnack(nowMs: number, agoMs: number, extra: Partial<PetState['memory']> = {}): Partial<PetState['memory']> {
  return {
    recent: [{ action: 'snack', at: nowMs - agoMs, reaction: 'reluctant', ruleId: 'NATIE-SNACK-05' }],
    lastActionAt: nowMs - agoMs,
    lastAction: 'snack',
    streakAction: 'snack',
    streakCount: 1,
    ...extra
  }
}

describe('长期一致性：重复动作疲劳升级 + 休息恢复 + 跨阈值切换与回落', () => {
  it('八只宠物各自连续 5 次同一动作，规则/动作/台词都会随连续次数升级（至少出现 2 种规则），且不越出固定性格允许的反应', () => {
    for (const petId of PET_ORDER) {
      const e = new PetEngine({ now: T0 })
      const ds: Decision[] = []
      for (let i = 0; i < 5; i++) ds.push(e.interact(petId, 'pet', T0 + i * 100))
      const rules = new Set(ds.map((d) => d.ruleId))
      const lines = new Set(ds.map((d) => d.line))
      expect(rules.size, `${petId} 连续抚摸 5 次应至少切换 2 条规则`).toBeGreaterThanOrEqual(2)
      expect(lines.size, `${petId} 连续抚摸 5 次台词应随升级变化`).toBeGreaterThanOrEqual(2)
      for (const d of ds) expect(PETS[petId].allowedReactions).toContain(d.reaction)
      // 连续次数单调累加
      expect(ds.map((d) => d.streak)).toEqual([1, 2, 3, 4, 5])
    }
  })

  it('四叶：连续 3 次无动于衷 → 第 4 次警觉回避；休息片刻后连续计数清零、耐心精力恢复，再次互动回落到无动于衷', () => {
    const e = new PetEngine({ now: T0 })
    const seq: Decision[] = []
    for (let i = 0; i < 4; i++) seq.push(e.interact('niangao', 'pet', T0 + i * 100))
    expect(seq.slice(0, 3).map((d) => d.reaction)).toEqual(['indifferent', 'indifferent', 'indifferent'])
    expect(seq[3].ruleId).toBe('NIANG-PET-02')
    expect(seq[3].reaction).toBe('avoid')
    expect(seq[3].streak).toBe(4)

    const sBefore = e.getState('niangao')
    const r = e.rest('niangao', T0 + 500)
    const sAfter = e.getState('niangao')
    expect(sAfter.memory.streakCount).toBe(0)
    expect(sAfter.memory.streakAction).toBeNull()
    expect(sAfter.stats.patience).toBeGreaterThan(sBefore.stats.patience)
    expect(sAfter.stats.energy).toBeGreaterThan(sBefore.stats.energy)
    expect(r.applied.patience).toBeGreaterThan(0)
    expect(r.applied.energy).toBeGreaterThan(0)
    expect(sAfter.stats.patience).toBeLessThanOrEqual(100)
    expect(sAfter.stats.energy).toBeLessThanOrEqual(100)

    const d = e.interact('niangao', 'pet', T0 + 800)
    expect(d.streak).toBe(1)
    expect(d.reaction).toBe('indifferent')
    expect(d.ruleId).toBe('NIANG-PET-04')
  })

  it('棘棘：信任 ≥55 且耐心足时从反抗切到傲娇默许；连续越界把信任拉回 55 以下后，休息恢复连续计数，再次抚摸回到反抗', () => {
    const e = engineWith('molan', { trust: 55, patience: 80, mood: 50, energy: 72, satiety: 55 })
    const first = e.interact('molan', 'pet', T0)
    expect(first.ruleId).toBe('MOLAN-PET-04')
    expect(first.reaction).toBe('tsundere')
    expect(e.getState('molan').stats.trust).toBeGreaterThan(55)

    // 连续呼唤：前两次仍傲娇默许（+信任），从第 3 次起升级为反抗（-信任）
    const calls: Decision[] = []
    for (let i = 1; i <= 6; i++) calls.push(e.interact('molan', 'call', T0 + i * 6000))
    expect(calls[0].reaction).toBe('tsundere')
    expect(calls[1].reaction).toBe('tsundere')
    expect(calls[2].ruleId).toBe('MOLAN-CALL-01')
    expect(calls[2].reaction).toBe('resist')
    expect(e.getState('molan').stats.trust).toBeLessThan(55)

    e.rest('molan', T0 + 37_000)
    const again = e.interact('molan', 'pet', T0 + 38_000)
    expect(again.streak).toBe(1)
    expect(again.ruleId).toBe('MOLAN-PET-01')
    expect(again.reaction).toBe('resist')
    expect(e.getState('molan').stats.trust).toBeLessThan(55)
  })

  it('葵葵：连续抚摸 5 次不反抗，第 5 次进入更克制的顺从台词；休息后回到默认顺从', () => {
    const e = new PetEngine({ now: T0 })
    const ds: Decision[] = []
    for (let i = 0; i < 5; i++) ds.push(e.interact('kuikui', 'pet', T0 + i * 100))
    for (const d of ds) expect(d.reaction).toBe('comply')
    expect(ds[4].ruleId).toBe('KUIKUI-PET-03')
    expect(ds[4].line).not.toBe(ds[0].line)
    e.rest('kuikui', T0 + 600)
    const d = e.interact('kuikui', 'pet', T0 + 700)
    expect(d.ruleId).toBe('KUIKUI-PET-04')
    expect(d.reaction).toBe('comply')
  })

  it('芽芽：信任 28 / 40（<45）→ 警觉回避；信任 52 且耐心足 → 试探靠近；信任 72 且耐心精力充足 → 顺从；信任 72 但精力不足 → 回避', () => {
    const at = (trust: number) => {
      const e = engineWith('xiaojin', { trust, patience: 60, energy: 50 })
      return e.interact('xiaojin', 'pet', T0)
    }
    const d28 = at(28)
    expect(d28.ruleId).toBe('XIAO-PET-01')
    expect(d28.reaction).toBe('avoid')

    const d40 = at(40)
    expect(d40.ruleId).toBe('XIAO-PET-01')
    expect(d40.reaction).toBe('avoid')
    expect(d40.explanation.matchedConditions.join('')).toContain('互动前信任 40 < 45')

    // 边界：信任 45 且耐心 ≥40（安全感达标、环境安静）→ 试探靠近
    const d45 = at(45)
    expect(d45.ruleId).toBe('XIAO-PET-06')
    expect(d45.reaction).toBe('tentative')

    const d52 = at(52)
    expect(d52.ruleId).toBe('XIAO-PET-06')
    expect(d52.reaction).toBe('tentative')

    // 信任 60 但耐心 38（环境不安静 / 耐心不足 40）→ 无动于衷观望
    const uneasy = engineWith('xiaojin', { trust: 60, patience: 38, energy: 50 }).interact('xiaojin', 'pet', T0)
    expect(uneasy.ruleId).toBe('XIAO-PET-07')
    expect(uneasy.reaction).toBe('indifferent')

    const d72 = at(72)
    expect(d72.ruleId).toBe('XIAO-PET-05')
    expect(d72.reaction).toBe('comply')
    // 信任 ≥70 但精力不足（<30）时不进入顺从，落入警觉回避（依然不越出固定性格）
    const tired = engineWith('xiaojin', { trust: 72, patience: 60, energy: 20 }).interact('xiaojin', 'pet', T0)
    expect(tired.ruleId).toBe('XIAO-PET-04')
    expect(tired.reaction).toBe('avoid')
  })

  it('芽芽：低信任时可借「温和梳理 + 休息」把信任从 28 养到 45（试探阈值），再用小心试探的喂零食养到 ≥70 进入顺从', () => {
    const e = new PetEngine({ now: T0 })
    expect(e.getState('xiaojin').stats.trust).toBe(28)
    let t = T0
    // 信任 <45：每次梳理命中 XIAO-BRUSH-04（信任 +2），中间休息清零连续计数
    const warmRules: string[] = []
    for (let i = 0; i < 9; i++) {
      t += 12_000
      const b = e.interact('xiaojin', 'brush', t)
      warmRules.push(b.ruleId)
      expect(b.reaction).toBe('avoid')
      t += 500
      e.rest('xiaojin', t)
    }
    expect(warmRules.every((r) => r === 'XIAO-BRUSH-04')).toBe(true)
    expect(e.getState('xiaojin').stats.trust).toBe(46)

    // 信任 46 ≥45 且耐心 ≥40 → 喂零食进入 XIAO-SNACK-05 试探靠近（每次信任 +3）
    const snacks: Decision[] = []
    for (let i = 0; i < 5; i++) {
      t += 12_000
      snacks.push(e.interact('xiaojin', 'snack', t))
    }
    expect(snacks.every((d) => d.reaction === 'tentative')).toBe(true)
    expect(snacks.every((d) => d.ruleId === 'XIAO-SNACK-05')).toBe(true)
    expect(e.getState('xiaojin').stats.trust).toBe(61)
    // 吃饱后第 6 次递零食：无动于衷（饱食 ≥88），信任不再上涨
    t += 12_000
    const full = e.interact('xiaojin', 'snack', t)
    expect(full.ruleId).toBe('XIAO-SNACK-03')
    expect(full.reaction).toBe('indifferent')
    expect(e.getState('xiaojin').stats.trust).toBe(61)

    // 每次只梳一下，中间休息片刻清掉连续计数：信任 61 → 65 → 69 → 73（试探 → 顺从阈值 70）
    const brushRules: string[] = []
    for (let i = 0; i < 3; i++) {
      t += 12_000
      const b = e.interact('xiaojin', 'brush', t)
      brushRules.push(b.ruleId)
      t += 500
      e.rest('xiaojin', t)
    }
    expect(brushRules).toEqual(['XIAO-BRUSH-06', 'XIAO-BRUSH-06', 'XIAO-BRUSH-06'])
    expect(e.getState('xiaojin').stats.trust).toBe(73)
    // 信任 ≥70、耐心 ≥45、精力 ≥30、非连续 → 安心顺从
    t += 500
    const comply = e.interact('xiaojin', 'pet', t)
    expect(comply.ruleId).toBe('XIAO-PET-05')
    expect(comply.reaction).toBe('comply')
  })
})

describe('上下文记忆与专属计量', () => {
  it('萝萝的被忽略计数：每关注其他宠物一次 +1，做自己的互动即清零，且只影响它自己的记忆', () => {
    const e = new PetEngine({ now: T0 })
    expect(e.getState('tengteng').memory.companion).toBe(0)
    e.interact('molan', 'pet', T0 + 100)
    e.interact('kuikui', 'call', T0 + 200)
    e.interact('niangao', 'snack', T0 + 300)
    expect(e.getState('tengteng').memory.companion).toBe(3)
    expect(e.getState('tengteng').stats.trust).toBe(PETS.tengteng.initial.trust)
    expect(e.getState('tengteng').stats.mood).toBe(PETS.tengteng.initial.mood)

    // 被呼唤：companion=3 → 高优先级 TENG-CALL-01（细藤先缠衣角、小跑扑来）
    const d = e.interact('tengteng', 'call', T0 + 400)
    expect(d.ruleId).toBe('TENG-CALL-01')
    expect(d.reaction).toBe('anxious')
    expect(d.explanation.matchedConditions.join('')).toContain('被忽略计数 3 ≥ 3')
    expect(e.getState('tengteng').memory.companion).toBe(0)
    // 其他宠物的状态不因 companion 更新而改变
    expect(e.getState('molan').memory.totalActions).toBe(1)
    expect(e.getState('kuikui').memory.totalActions).toBe(1)
  })

  it('萝萝：companion=1 时呼唤已是焦虑讨好；companion=2 时抚摸也从亲近顺从切成焦虑讨好', () => {
    const e1 = engineWith('tengteng', {}, { companion: 1 })
    const call = e1.interact('tengteng', 'call', T0)
    expect(call.ruleId).toBe('TENG-CALL-02')
    expect(call.reaction).toBe('anxious')

    const e2 = engineWith('tengteng', {}, { companion: 2 })
    const pet = e2.interact('tengteng', 'pet', T0)
    expect(pet.ruleId).toBe('TENG-PET-03')
    expect(pet.reaction).toBe('anxious')
    expect(pet.explanation.matchedConditions.join('')).toContain('被忽略计数 2 ≥ 2')

    const e0 = engineWith('tengteng', {}, { companion: 0 })
    const pet0 = e0.interact('tengteng', 'pet', T0)
    expect(pet0.ruleId).toBe('TENG-PET-05')
    expect(pet0.reaction).toBe('closeComply')
  })

  it('莓莓：最近三次互动内喂过零食，或信任 ≥70 时才勉强配合；耐心 <40、连续 ≥2 次仍优先翻白眼', () => {
    const e = engineWith('natie', { trust: 55, patience: 60, satiety: 50, mood: 55, energy: 70 })
    // 无零食记录且信任 55 <70 → 兜底翻白眼
    const pet0 = e.interact('natie', 'pet', T0)
    expect(pet0.ruleId).toBe('NATIE-PET-06')
    expect(pet0.reaction).toBe('eyeRoll')

    // 喂零食（信任 55、未饱）→ 勉强收下，写入零食记录
    const snack = e.interact('natie', 'snack', T0 + 1000)
    expect(snack.ruleId).toBe('NATIE-SNACK-05')
    expect(snack.reaction).toBe('reluctant')

    // 4 秒后抚摸：最近三次互动内有零食记录 → 勉强配合（满足其一：信任 ≥70 或 最近 3 次互动内有零食）
    const pet1 = e.interact('natie', 'pet', T0 + 4000)
    expect(pet1.ruleId).toBe('NATIE-PET-05')
    expect(pet1.reaction).toBe('reluctant')
    const cond = pet1.explanation.matchedConditions.join('')
    expect(cond).toContain('满足其一')
    expect(cond).toContain('最近 3 次互动内「喂零食」记录 1 次 ≥ 1 次')

    // 同一动作再摸（连续第 2 次）→ 翻白眼条件优先
    const pet2 = e.interact('natie', 'pet', T0 + 5000)
    expect(pet2.ruleId).toBe('NATIE-PET-03')
    expect(pet2.reaction).toBe('eyeRoll')

    // 换动作绕过连续计数：此时最近三次互动为 [零食, 抚摸, 抚摸]，零食仍在窗口内 → 勉强配合
    const call = e.interact('natie', 'call', T0 + 6000)
    expect(call.ruleId).toBe('NATIE-CALL-05')
    expect(call.reaction).toBe('reluctant')
    // 再握手时最近三次互动已是 [抚摸, 抚摸, 呼唤]，零食被挤出窗口，信任 55 <70 → 回到翻白眼
    const shake = e.interact('natie', 'shake', T0 + 7000)
    expect(shake.ruleId).toBe('NATIE-SHAKE-06')
    expect(shake.reaction).toBe('eyeRoll')
    const shakeCond = shake.explanation.skipped.find((k) => k.ruleId === 'NATIE-SHAKE-05')
    expect(shakeCond?.unmet.join('')).toContain('最近 3 次互动内「喂零食」记录 0 次 ≥ 1 次')

    // 信任达到 70：即使最近三次互动里没有零食，也勉强配合
    const rich = engineWith('natie', { trust: 72, patience: 60, satiety: 50, mood: 55, energy: 70 })
    const byTrust = rich.interact('natie', 'pet', T0)
    expect(byTrust.ruleId).toBe('NATIE-PET-05')
    expect(byTrust.reaction).toBe('reluctant')
    // 但连续第 2 次抚摸仍优先翻白眼
    const again = rich.interact('natie', 'pet', T0 + 1000)
    expect(again.ruleId).toBe('NATIE-PET-03')
    expect(again.reaction).toBe('eyeRoll')

    // 信任 ≥70 且有零食，但耐心 38（<40）→ 翻白眼条件优先
    const low = new PetEngine({
      now: T0,
      states: {
        natie: {
          stats: { ...PETS.natie.initial, trust: 72, patience: 38, satiety: 50 },
          memory: { ...createInitialMemory(), ...memoryWithSnack(T0, 5000) }
        }
      }
    })
    const pet3 = low.interact('natie', 'pet', T0)
    expect(pet3.ruleId).toBe('NATIE-PET-02')
    expect(pet3.reaction).toBe('eyeRoll')
  })

  it('菇菇：逗玩把玩耍满足度 +26，累计跨过 68 后从游戏式挑衅切换到尽兴配合；精力见底改为顺从', () => {
    const e = new PetEngine({ now: T0 })
    const plays: Decision[] = []
    for (let i = 0; i < 4; i++) plays.push(e.interact('naonao', 'play', T0 + i * 100))
    expect(plays.slice(0, 3).map((d) => d.reaction)).toEqual(['tease', 'tease', 'tease'])
    expect(plays[0].ruleId).toBe('NAONAO-PLAY-04')
    expect(plays[0].applied.play).toBe(26)
    expect(plays[0].applied.boredom).toBeLessThan(0)
    expect(plays[3].ruleId).toBe('NAONAO-PLAY-02')
    expect(plays[3].reaction).toBe('fulfilled')
    expect(e.getState('naonao').memory.play).toBeLessThanOrEqual(100)
    expect(e.getState('naonao').memory.play).toBeGreaterThanOrEqual(0)

    // 精力 <28 → 顺从配合、交出逗弄物休息
    const tired = engineWith('naonao', { energy: 22, patience: 60 }, { play: 0 })
    const d = tired.interact('naonao', 'play', T0)
    expect(d.ruleId).toBe('NAONAO-PLAY-01')
    expect(d.reaction).toBe('comply')

    // 吃饱 ≥86 → 喂零食无动于衷；≥97 → 全局吃不下
    const full = engineWith('naonao', { satiety: 88, energy: 70 })
    const snack = full.interact('naonao', 'snack', T0)
    expect(snack.ruleId).toBe('NAONAO-SNACK-01')
    expect(snack.reaction).toBe('indifferent')
  })

  it('松果：喂零食按饱食阈值递减响应（条件顺从 → 勉强配合 → 无动于衷）', () => {
    const e = new PetEngine({ now: T0 })
    const seq: Decision[] = []
    let t = T0
    for (let i = 0; i < 6; i++) {
      t += 5000
      seq.push(e.interact('yuanbao', 'snack', t))
    }
    expect(seq[0].reaction).toBe('conditional')
    expect(seq[0].ruleId).toBe('YUANBAO-SNACK-04')
    expect(seq[1].reaction).toBe('conditional')
    expect(seq[2].reaction).toBe('conditional')
    expect(seq[3].reaction).toBe('reluctant')
    expect(seq[4].reaction).toBe('reluctant')
    expect(seq[5].ruleId).toBe('YUANBAO-SNACK-01')
    expect(seq[5].reaction).toBe('indifferent')
    const sat = e.getState('yuanbao').stats.satiety
    expect(sat).toBeGreaterThanOrEqual(85)
    expect(sat).toBeLessThanOrEqual(100)
    // 响应递减可见：第一次加饱食 12，饱后 0
    expect(seq[0].applied.satiety).toBeGreaterThan(0)
    expect(seq[5].applied.satiety ?? 0).toBe(0)
  })

  it('松果：饿到饱食 <25 时会主动嗅你的手（试探靠近）', () => {
    const e = engineWith('yuanbao', { satiety: 18 })
    const d = e.interact('yuanbao', 'pet', T0)
    expect(d.ruleId).toBe('YUANBAO-PET-01')
    expect(d.reaction).toBe('tentative')
  })
})

describe('恢复机制与长期稳定性', () => {
  it('自然时间流逝：耐心在 8 秒无互动后回升、饱食下降、菇菇无聊度随时间上涨', () => {
    const e = new PetEngine({ now: T0 })
    e.interact('kuikui', 'call', T0)
    const before = e.getState('kuikui')
    e.tick(T0 + 20_000)
    const after = e.getState('kuikui')
    expect(after.stats.patience).toBeGreaterThan(before.stats.patience)
    expect(after.stats.satiety).toBeLessThan(before.stats.satiety)
    expect(after.stats.energy).toBeGreaterThanOrEqual(before.stats.energy)

    const naoBefore = e.getState('naonao').memory.boredom
    e.tick(T0 + 60_000)
    expect(e.getState('naonao').memory.boredom).toBeGreaterThan(naoBefore)
  })

  it('休息片刻：恢复耐心/精力、连续计数清零；不会越过 0..100 上界，也不改变固定档案', () => {
    const e = engineWith('naonao', { patience: 97, energy: 98 })
    for (let i = 0; i < 3; i++) e.interact('naonao', 'pet', T0 + i * 100)
    const r = e.rest('naonao', T0 + 500)
    const s = e.getState('naonao')
    expect(s.stats.patience).toBe(100)
    expect(s.stats.energy).toBe(100)
    expect(s.memory.streakCount).toBe(0)
    expect(s.memory.streakAction).toBeNull()
    expect(s.memory.boredom).toBeLessThan(r.metersBefore.boredom)
    for (const k of STAT_KEYS) {
      expect(s.stats[k]).toBeGreaterThanOrEqual(0)
      expect(s.stats[k]).toBeLessThanOrEqual(100)
    }
  })

  it('睡着（精力 <10）时休息或时间流逝可以恢复精力，醒来后硬约束解除', () => {
    const e = engineWith('molan', { energy: 4 })
    expect(e.interact('molan', 'pet', T0).ruleId).toBe('SYS-SLEEP-01')
    e.rest('molan', T0 + 1000)
    const s = e.getState('molan')
    expect(s.stats.energy).toBeGreaterThan(10)
    expect(e.interact('molan', 'pet', T0 + 2000).ruleId).not.toBe('SYS-SLEEP-01')
  })

  it('长时间乱序互动的模糊测试：全部状态有界、反应不越界、无异常，重复运行结果一致', () => {
    const run = () => {
      const e = new PetEngine({ now: T0 })
      let t = T0
      for (let i = 0; i < 120; i++) {
        const petId = PET_ORDER[(i * 5 + 3) % PET_ORDER.length]
        const action: ActionId = i % 13 === 0 ? 'rest' as never : ACTION_IDS[(i * 7 + 1) % ACTION_IDS.length]
        t += 1500 + (i % 7) * 2300
        if ((action as string) === 'rest') {
          e.rest(petId, t)
        } else {
          const d = e.interact(petId, action, t)
          expect(PETS[petId].allowedReactions).toContain(d.reaction)
          if (!d.hard) expect(ALL_RULES.some((r) => r.ruleId === d.ruleId)).toBe(true)
        }
        for (const p of PET_ORDER) {
          const s = e.getState(p)
          for (const k of STAT_KEYS) {
            expect(s.stats[k]).toBeGreaterThanOrEqual(0)
            expect(s.stats[k]).toBeLessThanOrEqual(100)
            expect(Number.isFinite(s.stats[k])).toBe(true)
          }
        }
      }
      return e.getAllStates()
    }
    expect(run()).toEqual(run())
  })

  it('初始状态构造器独立：createInitialState 每次返回新对象', () => {
    const a = createInitialState('molan')
    a.stats.trust = 1
    expect(createInitialState('molan').stats.trust).toBe(PETS.molan.initial.trust)
  })
})
