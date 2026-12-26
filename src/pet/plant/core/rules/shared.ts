import type { ActionId, Delta, PetId, ReactionKind, Rule, Trigger } from '../types'
import { PETS } from '../pets'

/** 规则构造辅助：自动补齐 personality，其余字段全部显式声明 */
export function mk(
  petId: PetId,
  ruleId: string,
  action: ActionId,
  priority: number,
  trigger: Trigger,
  reaction: ReactionKind,
  pose: string,
  expression: string,
  plant: string,
  line: string,
  delta: Delta,
  cooldown?: number
): Rule {
  return {
    ruleId,
    petId,
    personality: PETS[petId].personality,
    action,
    priority,
    trigger,
    reaction,
    pose,
    expression,
    plant,
    line,
    delta,
    ...(cooldown ? { cooldown } : {})
  }
}

/**
 * 全局硬约束（先于一切宠物规则判定）：
 *  - SYS-SLEEP-01：精力 < 10 时睡着，任何互动都无动于衷；
 *  - SYS-FULL-01：喂零食且饱腹 >= 97 时，任何宠物都吃不下。
 */
export const HARD_RULES: Rule[] = [
  {
    ruleId: 'SYS-SLEEP-01',
    petId: '*',
    personality: 'system',
    action: '*',
    priority: 10000,
    trigger: { system: 'asleep' },
    reaction: 'indifferent',
    pose: '靠着花盆 / 墙角蜷着睡着了，肩膀随呼吸轻轻起伏',
    expression: '闭着眼，睡得很沉，睫毛偶尔轻颤',
    plant: '叶片（花瓣 / 孢子 / 松针）都安静地垂着，随着呼吸轻轻起伏',
    line: '……（睡熟了，没有反应）',
    delta: {},
    hard: true
  },
  {
    ruleId: 'SYS-FULL-01',
    petId: '*',
    personality: 'system',
    action: 'snack',
    priority: 9000,
    trigger: { system: 'full' },
    reaction: 'indifferent',
    pose: '把递来的零食轻轻推开，往后靠了靠，摸着肚子摇了摇头',
    expression: '眉头微蹙，一脸「真的吃不下了」',
    plant: '叶片（花瓣 / 孢子）有气无力地垂着',
    line: '实在吃不下了…（硬塞也不行）',
    delta: {},
    hard: true
  }
]
