import type { ReactionKind } from './types'

export interface ReactionDef {
  id: ReactionKind
  label: string
  group: 'core' | 'dominant' | 'secondary'
  color: string
  soft: string
  desc: string
  /** 演出动画时长（毫秒），之后回到待机姿态；台词与气泡保留 */
  animMs: number
}

export const REACTIONS: Record<ReactionKind, ReactionDef> = {
  resist: {
    id: 'resist', label: '反抗', group: 'core', color: '#c94b4b', soft: '#fbe9e7', animMs: 1250,
    desc: '明确的肢体拒绝：后撤、抬臂挡开、压叶、转身离开'
  },
  comply: {
    id: 'comply', label: '顺从', group: 'core', color: '#3f8f62', soft: '#e8f4ea', animMs: 1150,
    desc: '主动或愿意配合：靠近、伸手、偏头进手心、摊开双手'
  },
  indifferent: {
    id: 'indifferent', label: '无动于衷', group: 'core', color: '#6f7f86', soft: '#eef1f2', animMs: 1400,
    desc: '不回应、不改变当前行为：继续原地待着、叶片不动、缓慢眨眼'
  },
  eyeRoll: {
    id: 'eyeRoll', label: '翻白眼', group: 'core', color: '#5f55ad', soft: '#eceaf8', animMs: 1500,
    desc: '脸上清晰可见：半眯眼、眼球上翻、侧瞥、嘴角下压、抱臂抬下巴'
  },
  avoid: {
    id: 'avoid', label: '警觉回避', group: 'dominant', color: '#2f7f96', soft: '#e5f2f6', animMs: 1350,
    desc: '受惊或戒备：缩肩、后退半步、躲藏、只露出半张脸和一只眼'
  },
  anxious: {
    id: 'anxious', label: '焦虑讨好', group: 'dominant', color: '#c65a7f', soft: '#fbeaf0', animMs: 1300,
    desc: '黏着求确认：细藤缠衣角 / 手腕、跟着脚边、反复抬头看、拉袖子'
  },
  conditional: {
    id: 'conditional', label: '条件顺从', group: 'dominant', color: '#b57a16', soft: '#fbf2df', animMs: 1200,
    desc: '有明确好处才配合：见到零食立刻坐直、双手伸出、眼睛发亮'
  },
  tease: {
    id: 'tease', label: '游戏式挑衅', group: 'dominant', color: '#d1652b', soft: '#fceee4', animMs: 1250,
    desc: '把互动当成游戏：抢走道具、点了手又跳开、躲门后探头、假装没听见'
  },
  tsundere: {
    id: 'tsundere', label: '傲娇默许', group: 'secondary', color: '#94508f', soft: '#f5ebf4', animMs: 1300,
    desc: '嘴上不承认，身体却默许了：侧脸、叶尖轻扫、花瓣微张、耳尖泛红'
  },
  tiredComply: {
    id: 'tiredComply', label: '疲惫顺从', group: 'secondary', color: '#5e8a74', soft: '#ecf3ef', animMs: 1400,
    desc: '精力见底仍温和配合：动作慢半拍、声音软下来、笑着靠过来'
  },
  tentative: {
    id: 'tentative', label: '试探靠近', group: 'secondary', color: '#3f77b8', soft: '#e8f0fa', animMs: 1350,
    desc: '小心翼翼确认安全后再靠近：探头、伸出一根叶尖、挪近半步'
  },
  reluctant: {
    id: 'reluctant', label: '勉强配合', group: 'secondary', color: '#9c6a3c', soft: '#f6ede3', animMs: 1300,
    desc: '不情愿但给面子：脸别向一边、动作慢半拍、嘴角下压'
  },
  closeComply: {
    id: 'closeComply', label: '亲近顺从', group: 'secondary', color: '#c06486', soft: '#faeaf0', animMs: 1200,
    desc: '信任足够后的主动亲近：主动贴近、把手 / 叶尖交给你、轻轻蹭'
  },
  fulfilled: {
    id: 'fulfilled', label: '尽兴配合', group: 'secondary', color: '#6b8f2f', soft: '#eff5e4', animMs: 1250,
    desc: '玩够了 / 满足了：主动配合、坐下休息、安静下来'
  }
}

export const REACTION_ORDER: ReactionKind[] = [
  'resist', 'comply', 'indifferent', 'eyeRoll',
  'avoid', 'anxious', 'conditional', 'tease',
  'tsundere', 'tiredComply', 'tentative', 'reluctant', 'closeComply', 'fulfilled'
]
