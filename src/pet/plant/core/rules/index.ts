import type { Rule } from '../types'
import { HARD_RULES } from './shared'
import { MOLAN_RULES } from './molan'
import { KUIKUI_RULES } from './kuikui'
import { NIANGAO_RULES } from './niangao'
import { NATIE_RULES } from './natie'
import { XIAOJIN_RULES } from './xiaojin'
import { TENGTENG_RULES } from './tengteng'
import { YUANBAO_RULES } from './yuanbao'
import { NAONAO_RULES } from './naonao'

/**
 * 全局固定规则表顺序（唯一权威顺序）：
 *  硬约束（SYS-SLEEP-01, SYS-FULL-01）永远最先检查；
 *  其后按 棘棘 → 葵葵 → 四叶 → 莓莓 → 芽芽 → 萝萝 → 松果 → 菇菇 的固定档案顺序；
 *  同一宠物内按文件声明顺序（同一优先级时用于稳定 tie-break）。
 * 判定时只筛选「petId + action」并剔除冷却中的规则，再按 priority 降序稳定排序。
 */
export const ALL_RULES: Rule[] = [
  ...HARD_RULES,
  ...MOLAN_RULES,
  ...KUIKUI_RULES,
  ...NIANGAO_RULES,
  ...NATIE_RULES,
  ...XIAOJIN_RULES,
  ...TENGTENG_RULES,
  ...YUANBAO_RULES,
  ...NAONAO_RULES
]

/** 规则 → 在固定总表中的序号（tie-break 的最后依据） */
export const RULE_INDEX: ReadonlyMap<string, number> = new Map(ALL_RULES.map((r, i) => [r.ruleId, i]))

export const RULES_BY_PET_ACTION: ReadonlyMap<string, Rule[]> = (() => {
  const m = new Map<string, Rule[]>()
  for (const r of ALL_RULES) {
    if (r.petId === '*') continue
    const k = `${r.petId}:${r.action}`
    const arr = m.get(k) ?? []
    arr.push(r)
    m.set(k, arr)
  }
  return m
})()

export {
  HARD_RULES,
  MOLAN_RULES,
  KUIKUI_RULES,
  NIANGAO_RULES,
  NATIE_RULES,
  XIAOJIN_RULES,
  TENGTENG_RULES,
  YUANBAO_RULES,
  NAONAO_RULES
}
