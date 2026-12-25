import { describe, expect, it } from 'vitest'
import { PETS, PET_ORDER } from '../src/core/pets'
import { REACTION_ORDER } from '../src/core/reactions'
import type { ReactionKind, Stats } from '../src/core/types'
import {
  baselineOrgan,
  computeOrganPose,
  FACE_LAYERS,
  facePlaneSize,
  IDLE_FACE,
  ORGAN_LABELS,
  ORGAN_NAMES,
  organLabelFor,
  RIG_SPECS,
  type OrganKind
} from '../src/ui/rigModel'

const BASE: Stats = { trust: 50, mood: 60, patience: 50, energy: 60, satiety: 50 }

describe('验收 6：3D 主舞台的物种专属部件表演数据模型', () => {
  it('八只宠物分别装配八种不同的植物器官，且与真实模型物种一一对应', () => {
    const expected: Record<string, OrganKind> = {
      molan: 'cactus',
      kuikui: 'sunflower',
      niangao: 'clover',
      natie: 'strawberry',
      xiaojin: 'sprout',
      tengteng: 'ivy',
      yuanbao: 'pine',
      naonao: 'mushroom'
    }
    const organs = PET_ORDER.map((id) => RIG_SPECS[id].organ)
    expect(new Set(organs).size).toBe(8)
    for (const id of PET_ORDER) {
      expect(RIG_SPECS[id].organ).toBe(expected[id])
      expect(RIG_SPECS[id].petId).toBe(id)
      expect(ORGAN_NAMES[expected[id as keyof typeof expected]].length).toBeGreaterThan(2)
    }
  })

  it('表情层、器官标签覆盖全部 14 种反应，每只宠物的每个反应都有完整数据且同一物种内互不相同', () => {
    expect(Object.keys(FACE_LAYERS).sort()).toEqual([...REACTION_ORDER].sort())
    for (const kind of REACTION_ORDER) {
      const spec = FACE_LAYERS[kind]
      expect(spec.eye).toBeTruthy()
      expect(spec.brow).toBeTruthy()
      expect(spec.mouth).toBeTruthy()
      expect(Array.isArray(spec.extras)).toBe(true)
    }
    for (const id of PET_ORDER) {
      const organ = RIG_SPECS[id].organ
      const labels = ORGAN_LABELS[organ]
      expect(Object.keys(labels).sort()).toEqual([...REACTION_ORDER].sort())
      const texts = REACTION_ORDER.map((r) => labels[r])
      expect(new Set(texts).size).toBe(14)
      for (const t of texts) expect(t.length).toBeGreaterThan(5)
      for (const r of REACTION_ORDER) {
        expect(organLabelFor(id, r)).toBe(labels[r])
        expect(organLabelFor(id, null)).toContain('待机')
      }
    }
  })

  it('翻白眼是真实可执行的表情规格：眼球上翻 + 侧瞥 + 下压嘴角，而不是只在台词里', () => {
    const roll = FACE_LAYERS.eyeRoll
    expect(roll.roll).toBe(true)
    expect(roll.eye).toBe('roll')
    expect(roll.mouth).toBe('frown')
    expect(roll.extras).toContain('glance')
    // 待机中性脸不带翻白眼
    expect(IDLE_FACE.roll).toBeUndefined()
    expect(IDLE_FACE.eye).toBe('normal')
  })

  it('反应峰值姿态按反应类型明显分化：反抗收拢、顺从张开、疲惫下垂、焦虑伸藤、挑衅蓬起孢子', () => {
    for (const id of PET_ORDER) {
      const resist = computeOrganPose(id, 'resist', 0.5, 1, BASE)
      const comply = computeOrganPose(id, 'comply', 0.5, 1, BASE)
      const tired = computeOrganPose(id, 'tiredComply', 0.5, 1, BASE)
      const anxious = computeOrganPose(id, 'anxious', 0.5, 1, BASE)
      const tease = computeOrganPose(id, 'tease', 0.5, 1, BASE)
      expect(comply.open - resist.open).toBeGreaterThan(0.5)
      expect(comply.lift - resist.lift).toBeGreaterThan(0.6)
      expect(tired.droop).toBeGreaterThan(0.8)
      expect(anxious.vine).toBeGreaterThan(0.9)
      expect(tease.spores).toBeGreaterThan(0.9)
      expect(resist.active && comply.active && tired.active && anxious.active && tease.active).toBe(true)
    }
  })

  it('无动于衷时部件近乎静止（active=false，无抖动且姿态贴近基线），不抢核心反应类型', () => {
    const stats: Stats = { ...BASE, mood: 55, energy: 55 }
    const base = baselineOrgan(stats, 1.3)
    for (const id of PET_ORDER) {
      const pose = computeOrganPose(id, 'indifferent', 0.5, 1.3, stats)
      expect(pose.active).toBe(false)
      expect(pose.face).toBe('indifferent')
      expect(Math.abs(pose.shake)).toBeLessThan(Math.abs(base.shake) * 0.11 + 1e-9)
      expect(Math.abs(pose.shake - base.shake * 0.1)).toBeLessThan(0.01)
      expect(Math.abs(pose.open - base.open)).toBeLessThan(0.03)
      expect(Math.abs(pose.vine - base.vine)).toBeLessThan(0.03)
      expect(Math.abs(pose.spores - base.spores)).toBeLessThan(0.03)
      expect(pose.label).toBe(ORGAN_LABELS[RIG_SPECS[id].organ].indifferent)
    }
  })

  it('状态驱动待机外观：心情与精力高时挺立舒展，低落疲惫时下垂，孢子随精力蓬起，光泽随心情发亮', () => {
    const high: Stats = { ...BASE, mood: 95, energy: 95 }
    const low: Stats = { ...BASE, mood: 8, energy: 8 }
    const t = 0.7
    const bh = baselineOrgan(high, t)
    const bl = baselineOrgan(low, t)
    expect(bh.open - bl.open).toBeGreaterThan(0.15)
    expect(bl.droop - bh.droop).toBeGreaterThan(0.15)
    expect(bh.vine - bl.vine).toBeGreaterThan(0.15)
    expect(bh.spores - bl.spores).toBeGreaterThan(0.3)
    expect(bh.glow - bl.glow).toBeGreaterThan(0.3)
    for (const id of PET_ORDER) {
      const ph = computeOrganPose(id, null, 0, t, high)
      const pl = computeOrganPose(id, null, 0, t, low)
      expect(ph.active || pl.active).toBe(false)
      expect(ph.face).toBeNull()
      expect(ph.open).toBeCloseTo(bh.open, 6)
      expect(pl.droop).toBeCloseTo(bl.droop, 6)
      expect(ph.label).toContain('待机')
    }
  })

  it('确定性：同一宠物、反应、进度、时间与状态连续两次得到完全一致的姿态', () => {
    for (const id of PET_ORDER) {
      for (const r of REACTION_ORDER as ReactionKind[]) {
        const a = computeOrganPose(id, r, 0.37, 12.34, BASE)
        const b = computeOrganPose(id, r, 0.37, 12.34, BASE)
        expect(a).toEqual(b)
      }
    }
  })

  it('表演包络 0→1→0：反应开始与结束时姿态回到基线附近，中段到达反应目标；标签始终可解释', () => {
    for (const id of PET_ORDER) {
      const base = baselineOrgan(BASE, 3)
      const start = computeOrganPose(id, 'tease', 0, 3, BASE)
      const end = computeOrganPose(id, 'tease', 1, 3, BASE)
      expect(start.open).toBeCloseTo(base.open, 6)
      expect(end.open).toBeCloseTo(base.open, 6)
      expect(start.spores).toBeCloseTo(base.spores, 6)
      expect(end.spores).toBeCloseTo(base.spores, 6)
      const mid = computeOrganPose(id, 'tease', 0.5, 3, BASE)
      expect(mid.spores).toBeCloseTo(1, 6)
    }
  })

  it('骨架定位数据完整且有界：脸部表情层在头部高度范围，植物器官挂点位于头顶附近，表情层比例固定 4:3', () => {
    for (const id of PET_ORDER) {
      const spec = RIG_SPECS[id]
      expect(spec.face.x).toBeGreaterThan(-0.3)
      expect(spec.face.x).toBeLessThan(0.3)
      expect(spec.face.y).toBeGreaterThan(0.5)
      expect(spec.face.y).toBeLessThan(0.85)
      expect(spec.face.scale).toBeGreaterThanOrEqual(1)
      expect(spec.face.scale).toBeLessThanOrEqual(1.6)
      const size = facePlaneSize(spec)
      expect(size.width / size.height).toBeCloseTo(4 / 3, 6)
      expect(spec.organAnchor[1]).toBeGreaterThan(0.8)
      if (spec.organ === 'ivy') {
        expect(spec.vineAnchor).toBeTruthy()
      } else {
        expect(spec.vineAnchor).toBeUndefined()
      }
      expect(PETS[id].name.length).toBeGreaterThan(0)
    }
  })
})
