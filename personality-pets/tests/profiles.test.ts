import { describe, expect, it } from 'vitest'
import { ACTION_IDS, PET_IDS, STAT_KEYS } from '../src/core/types'
import { PETS, PET_ORDER } from '../src/core/pets'
import { REACTIONS, REACTION_ORDER } from '../src/core/reactions'
import { ALL_RULES, HARD_RULES, RULES_BY_PET_ACTION } from '../src/core/rules'
import { PetEngine, auditRuleTable } from '../src/core/engine'
import { actionComboReport, initialMatrix, pairwiseDiffs } from '../src/core/audit'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(__dirname, '..')

const EXPECTED: { id: string; name: string; species: string; personality: string; model: string }[] = [
  { id: 'molan', name: '棘棘', species: '仙人掌', personality: 'contrarian', model: 'cactus.glb' },
  { id: 'kuikui', name: '葵葵', species: '向日葵', personality: 'devoted', model: 'sunflower.glb' },
  { id: 'niangao', name: '四叶', species: '四叶草', personality: 'serene', model: 'clover.glb' },
  { id: 'natie', name: '莓莓', species: '草莓', personality: 'sardonic', model: 'strawberry.glb' },
  { id: 'xiaojin', name: '芽芽', species: '豆芽', personality: 'cautious', model: 'bean.glb' },
  { id: 'tengteng', name: '萝萝', species: '绿萝', personality: 'clingy', model: 'leaf3d.glb' },
  { id: 'yuanbao', name: '松果', species: '松树', personality: 'pragmatic', model: 'pine.glb' },
  { id: 'naonao', name: '菇菇', species: '发光蘑菇', personality: 'mischievous', model: 'mushroom.glb' }
]

describe('验收 1：八只固定档案、八种性格、八个真实模型全部绑定', () => {
  it('八只宠物的名字与植物种类按真实模型物种替换，不再沿用占位名', () => {
    const oldPlaceholders = ['墨兰', '墨色兰花', '白玉多肉', '蓝雪花', '含羞草', '常春藤', '金桔', '蒲公英', '年糕', '拿铁', '小谨', '藤藤', '元宝', '闹闹']
    const corpus = PET_ORDER.map((id) => `${PETS[id].name} ${PETS[id].plant} ${PETS[id].summary} ${PETS[id].signatureMove}`).join('\n')
    for (const old of oldPlaceholders) expect(corpus.includes(old), `不应再出现占位名「${old}」`).toBe(false)
    const nameSpecies: [string, string, string][] = [
      ['棘棘', '仙人掌', 'cactus'],
      ['葵葵', '向日葵', 'sunflower'],
      ['四叶', '四叶草', 'clover'],
      ['莓莓', '草莓', 'strawberry'],
      ['芽芽', '豆芽', 'bean'],
      ['萝萝', '绿萝', 'leaf3d'],
      ['松果', '松树', 'pine'],
      ['菇菇', '发光蘑菇', 'mushroom']
    ]
    for (const [name, species, key] of nameSpecies) {
      const p = Object.values(PETS).find((x) => x.name === name)
      expect(p, `角色 ${name} 应存在`).toBeTruthy()
      expect(p!.plant).toBe(species)
      expect(p!.asset.model.toLowerCase()).toContain(key)
    }
  })

  it('八只宠物身份、性格原型与展示顺序完全固定', () => {
    expect(PET_ORDER).toEqual(EXPECTED.map((e) => e.id))
    expect(PET_IDS.slice().sort()).toEqual(PET_ORDER.slice().sort())
    expect(new Set(PET_ORDER.map((id) => PETS[id].personality)).size).toBe(8)
    for (const e of EXPECTED) {
      const p = PETS[e.id as keyof typeof PETS]
      expect(p.id).toBe(e.id)
      expect(p.name).toBe(e.name)
      expect(p.plant).toBe(e.species)
      expect(p.personality).toBe(e.personality)
      expect(p.asset.model.endsWith(e.model)).toBe(true)
      expect(p.asset.modelLabel).toContain(e.model)
    }
  })

  it('八个提供的 GLB 模型与八张真实预览图全部被使用且一一对应，不重复不遗漏', () => {
    const models = PET_ORDER.map((id) => PETS[id].asset.model)
    const labels = PET_ORDER.map((id) => PETS[id].asset.modelLabel.split(' ')[0])
    const previews = PET_ORDER.map((id) => PETS[id].asset.preview)
    expect(new Set(labels).size).toBe(8)
    expect(new Set(previews).size).toBe(8)
    for (const m of labels) {
      expect(existsSync(resolve(ROOT, '..', 'public', 'models', m)), `主工程模型 ${m} 应存在`).toBe(true)
    }
    for (const p of previews) {
      expect(existsSync(resolve(ROOT, 'public', p.replace(/^\//, ''))), `预览图 ${p} 应存在`).toBe(true)
    }
    expect(models.every((m) => m.startsWith('/models/') && m.endsWith('.glb'))).toBe(true)
  })

  it('每只宠物固定档案字段完整，性格参数固定（互动不修改档案）', () => {
    const before = JSON.stringify(PETS)
    for (const id of PET_ORDER) {
      const p = PETS[id]
      expect(p.dominant).toBeTruthy()
      expect(p.signatureMove.length).toBeGreaterThan(20)
      expect(p.primaryTrigger.id).toBeTruthy()
      expect(p.primaryTrigger.label).toBeTruthy()
      expect(p.keyStat.stat).toBeTruthy()
      expect(p.keyStat.why.length).toBeGreaterThan(10)
      expect(p.allowedReactions[0]).toBe(p.dominant)
      // 至少 2 种次要反应
      expect(p.allowedReactions.length).toBeGreaterThanOrEqual(3)
      expect(p.memoryFocus.length).toBeGreaterThan(10)
      expect(p.growth.length).toBeGreaterThanOrEqual(3)
      expect(Object.keys(p.params).sort()).toEqual(['appetite', 'autonomy', 'sensitivity', 'stability', 'vitality', 'warmth'])
      for (const k of STAT_KEYS) {
        expect(p.initial[k]).toBeGreaterThanOrEqual(0)
        expect(p.initial[k]).toBeLessThanOrEqual(100)
      }
    }
    // 固定参数不因互动而变
    const engine = new PetEngine({ now: 1_700_000_000_000 })
    let t = 1_700_000_000_000
    for (const id of PET_ORDER) {
      for (const a of ACTION_IDS) {
        t += 1000
        engine.interact(id, a, t)
      }
    }
    expect(JSON.stringify(PETS)).toBe(before)
  })
})

describe('验收 2：两两不撞型（四项至少三项不同）', () => {
  it('28 对宠物逐对满足，并给出差异依据', () => {
    const diffs = pairwiseDiffs()
    expect(diffs.length).toBe(28)
    const bad = diffs.filter((d) => d.differentCount < 3)
    expect(bad, bad.map((b) => `${b.a}-${b.b} ${b.reason}`).join('; ')).toEqual([])
    for (const d of diffs) {
      expect(d.dominant).toBe(true) // 八种主导反应两两不同
      expect(d.signatureMove).toBe(true)
      expect(d.primaryTrigger).toBe(true)
      expect(d.differentCount).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('验收 3：同一动作看八宠（初始反应矩阵差异配额）', () => {
  const matrix = initialMatrix()

  it('每个动作至少出现 4 种不同反应类型', () => {
    for (const action of ACTION_IDS) {
      const kinds = new Set(PET_ORDER.map((id) => matrix[id][action].reaction))
      expect(kinds.size, `${action} 的反应种类`).toBeGreaterThanOrEqual(4)
    }
  })

  it('任意同动作下，「反应类型 + 标志动作」完全相同的组合最多 2 只', () => {
    const report = actionComboReport(matrix)
    for (const r of report) {
      expect(r.maxSameCombo, `${r.action} 相同组合数`).toBeLessThanOrEqual(2)
    }
  })

  it('每个动作的 8 只里至少出现 2 种核心四反应，且四种核心反应在对照表中全部出现', () => {
    const core = new Set(['resist', 'comply', 'indifferent', 'eyeRoll'])
    for (const action of ACTION_IDS) {
      const rows = PET_ORDER.map((id) => matrix[id][action])
      expect(rows.filter((r) => core.has(r.reaction)).length).toBeGreaterThanOrEqual(2)
    }
    // 四种核心反应在整个矩阵中都真实出现
    const all = new Set(Object.values(matrix).flatMap((row) => ACTION_IDS.map((a) => row[a].reaction)))
    for (const k of core) expect(all.has(k as never), `核心反应 ${k} 应出现`).toBe(true)
  })

  it('八只各自动作都绑定真实模型来源（Decision 中的宠物与档案一致）', () => {
    for (const id of PET_ORDER) {
      for (const a of ACTION_IDS) {
        const d = matrix[id][a]
        expect(d.petId).toBe(id)
        expect(d.action).toBe(a)
        const rule = ALL_RULES.find((r) => r.ruleId === d.ruleId)
        expect(rule?.petId).toBe(id)
        expect(rule?.action).toBe(a)
        expect(d.line.length).toBeGreaterThan(2)
        expect(d.pose.length).toBeGreaterThan(5)
        expect(d.expression.length).toBeGreaterThan(1)
        expect(d.plant.length).toBeGreaterThan(1)
      }
    }
  })
})

describe('验收 4：规则完整性', () => {
  it('规则表自检通过：每只 × 每个动作有规则与无条件兜底，反应不越界', () => {
    const audit = auditRuleTable()
    expect(audit.errors).toEqual([])
    expect(audit.ok).toBe(true)
    expect(audit.totalRules).toBeGreaterThan(180)
  })

  it('每条规则字段完整，优先级为数字，所有 delta 合法，反应类型合法', () => {
    for (const r of ALL_RULES) {
      expect(r.ruleId, 'ruleId').toBeTruthy()
      expect(REACTION_ORDER).toContain(r.reaction)
      expect(REACTIONS[r.reaction]).toBeTruthy()
      expect(typeof r.priority).toBe('number')
      expect(Number.isFinite(r.priority)).toBe(true)
      if (!r.hard) {
        expect(typeof r.petId === 'string' && r.petId !== '*').toBe(true)
        expect(ACTION_IDS).toContain(r.action as never)
        expect(r.pose.length).toBeGreaterThan(5)
        expect(r.expression.length).toBeGreaterThan(1)
        expect(r.plant.length).toBeGreaterThan(1)
        expect(r.line.length).toBeGreaterThan(2)
        if (r.cooldown !== undefined) expect(r.cooldown).toBeGreaterThan(0)
      } else {
        expect(r.priority).toBeGreaterThan(5000)
      }
      for (const [k, v] of Object.entries(r.delta)) {
        expect([...STAT_KEYS, 'boredom', 'play']).toContain(k)
        expect(typeof v).toBe('number')
        expect(Number.isFinite(v)).toBe(true)
        expect(Math.abs(v as number)).toBeLessThanOrEqual(30)
      }
    }
  })

  it('硬约束规则存在且覆盖睡着 / 吃不下两种系统情形；核心代码不含随机源', () => {
    expect(HARD_RULES.map((r) => r.ruleId).sort()).toEqual(['SYS-FULL-01', 'SYS-SLEEP-01'])
    const files = [
      'src/core/engine.ts',
      'src/core/rules/index.ts',
      'src/core/rules/shared.ts',
      'src/core/pets.ts',
      'src/core/audit.ts'
    ]
    for (const f of files) {
      const txt = readFileSync(resolve(ROOT, f), 'utf-8')
      expect(txt.includes('Math.random'), `${f} 不应使用随机数`).toBe(false)
      expect(txt.includes('crypto.'), `${f} 不应使用加密随机`).toBe(false)
    }
    for (const id of PET_ORDER) {
      for (const a of ACTION_IDS) {
        const base = RULES_BY_PET_ACTION.get(`${id}:${a}`) ?? []
        expect(base.length).toBeGreaterThanOrEqual(3)
        expect(base.filter((r) => r.priority >= 60 && Object.keys(r.trigger).length === 0)).toHaveLength(1)
      }
    }
  })
})
