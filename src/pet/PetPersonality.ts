/**
 * 宠物性格与互动反应系统 v1
 * ============================================================
 * 目标：每只小家伙都有「独立且稳定」的性格；同一只面对同一互动时反应一致，
 * 不同小家伙对同一互动给出明显不同的反馈（顺从 / 反抗 / 无动于衷 / 翻白眼…）。
 *
 * 三层模型：
 *  1) 性格层 PERSONALITIES（稳定、写在物种上，不随随机数改变）
 *     - gentle   温顺治愈（绿萝叶灵）  → 以「顺从 comply」为主
 *     - sunny    元气黏人（向日葵团子）→ 以「热情欣喜 delight」为主
 *     - aloof    高冷沉稳（松树苗苗）  → 以「无动于衷 ignore / 翻白眼 eyeRoll」为主
 *     - timid    胆小敏感（发光蘑菇崽）→ 以「受惊 startle / 害羞 shy」为主
 *     - curious  好奇宝宝（小豆芽）    → 以「好奇 curious」为主
 *     - tsundere 傲娇嘴硬（小莓果）    → 以「翻白眼 eyeRoll / 反抗 resist」为主
 *     - zen      佛系淡定（四叶草）    → 几乎永远「无动于衷 ignore」
 *     - prickly  带刺暴躁（仙人掌宝宝）→ 以「反抗 resist / 烦躁 grumpy」为主
 *
 *  2) 反应层 REACTIONS（反应类型 → 动作姿态、表情气泡、粒子、基础状态变化）
 *     9 种反应：comply 顺从 / delight 热情欣喜 / resist 反抗 / ignore 无动于衷 /
 *               eyeRoll 翻白眼 / shy 害羞 / curious 好奇 / startle 受惊 / grumpy 烦躁戒备
 *
 *  3) 状态层 PersonaState（每只独立：trust 信任、patience 耐心、mood 心情、combo 连击）
 *     - 同一互动在状态阈值变化后可以进入下一档反应（例：松树苗苗 trust≥55 才肯收下投喂；
 *       小莓果 trust≥65 才「看在你的份上」顺从收下）
 *     - 反复戳（combo≥3）会升级为反抗 / 害羞 / 受惊等（各性格不同）
 *     - 耐心随时间回复；心情在数秒后回落到 calm（或低耐心时保持 annoyed）
 *
 * 触发条件：hover 悬停 / tap 单击（含连击 tap×3 的升级规则）/ dragStart 拎起 /
 *           dragEnd 放下 / feed 投喂 / greet 打招呼 / wake 吵醒
 */

import type { PetSpecies } from './PetRenderer'
import type { ParticleKind, MotionMode } from './PetParticles'

export type PersonalityId =
  | 'gentle' | 'sunny' | 'aloof' | 'timid'
  | 'curious' | 'tsundere' | 'zen' | 'prickly'

export type InteractionKind =
  | 'hover' | 'tap' | 'dragStart' | 'dragEnd' | 'feed' | 'greet' | 'wake'

export type ReactionKind =
  | 'comply' | 'delight' | 'resist' | 'ignore'
  | 'eyeRoll' | 'shy' | 'curious' | 'startle' | 'grumpy'

export type EmoteKind =
  | 'smile' | 'heart' | 'sparkle' | 'anger' | 'dots'
  | 'eyeRoll' | 'blush' | 'question' | 'exclaim' | 'steam'

export type PersonaMood = 'calm' | 'happy' | 'shy' | 'curious' | 'annoyed' | 'guarded'

// ---------------------------------------------------------------------------
// 反应层：9 种反应各自的姿态 / 表情 / 粒子 / 基础状态变化
// ---------------------------------------------------------------------------

export interface ReactionFx {
  kind: ParticleKind
  color: string
  mode: MotionMode
  count: number
  /** 尺寸倍率（相对粒子默认大小） */
  sizeMul?: number
}

export interface ReactionDef {
  id: ReactionKind
  /** 反应类型中文名（说明/调试用） */
  category: string
  /** 表情气泡里画哪种颜文字图标 */
  emote: EmoteKind
  /** 气泡描边与粒子主色 */
  color: string
  /** 基础持续时长（秒） */
  duration: number
  /** 该反应下风铃音效的增益（0 = 不响） */
  chime: number
  /** 反应触发的粒子 */
  fx: ReactionFx[]
  /** 基础状态变化（个别性格会在 bias 里覆盖） */
  delta: { trust: number; patience: number; mood: PersonaMood }
}

export const REACTIONS: Record<ReactionKind, ReactionDef> = {
  comply: {
    id: 'comply', category: '顺从', emote: 'smile', color: '#5FA873', duration: 1.35, chime: 1.0,
    fx: [
      { kind: 'sparkle', color: '#FFF0A8', mode: 'hover', count: 3, sizeMul: 0.95 },
      { kind: 'heart', color: '#F7C1B8', mode: 'float', count: 2, sizeMul: 0.85 }
    ],
    delta: { trust: 3, patience: 2, mood: 'happy' }
  },
  delight: {
    id: 'delight', category: '热情欣喜', emote: 'heart', color: '#E4879F', duration: 1.3, chime: 1.15,
    fx: [
      { kind: 'heart', color: '#FFB3C0', mode: 'float', count: 4, sizeMul: 0.95 },
      { kind: 'petal', color: '#FFD6E0', mode: 'burst', count: 4, sizeMul: 0.95 },
      { kind: 'star', color: '#FFE082', mode: 'burst', count: 3, sizeMul: 0.85 }
    ],
    delta: { trust: 4, patience: 4, mood: 'happy' }
  },
  resist: {
    id: 'resist', category: '反抗', emote: 'anger', color: '#E2603F', duration: 1.45, chime: 0.45,
    fx: [
      { kind: 'star', color: '#FF9A6B', mode: 'burst', count: 3, sizeMul: 0.85 },
      { kind: 'sparkle', color: '#FFB199', mode: 'burst', count: 3, sizeMul: 0.9 }
    ],
    delta: { trust: -2, patience: -12, mood: 'annoyed' }
  },
  ignore: {
    id: 'ignore', category: '无动于衷', emote: 'dots', color: '#8899A0', duration: 1.65, chime: 0.25,
    fx: [{ kind: 'sparkle', color: '#C3D0CE', mode: 'hover', count: 1, sizeMul: 0.8 }],
    delta: { trust: 0, patience: 0, mood: 'calm' }
  },
  eyeRoll: {
    id: 'eyeRoll', category: '翻白眼', emote: 'eyeRoll', color: '#7180B5', duration: 1.75, chime: 0.45,
    fx: [
      { kind: 'sparkle', color: '#C6CCEA', mode: 'hover', count: 2, sizeMul: 0.85 },
      { kind: 'star', color: '#B9C2E8', mode: 'float', count: 1, sizeMul: 0.8 }
    ],
    delta: { trust: 1, patience: -4, mood: 'calm' }
  },
  shy: {
    id: 'shy', category: '害羞', emote: 'blush', color: '#E58BA6', duration: 1.6, chime: 0.7,
    fx: [
      { kind: 'heart', color: '#FFB8C6', mode: 'hover', count: 2, sizeMul: 0.85 },
      { kind: 'sparkle', color: '#FFD6E0', mode: 'hover', count: 2, sizeMul: 0.9 }
    ],
    delta: { trust: 3, patience: -1, mood: 'shy' }
  },
  curious: {
    id: 'curious', category: '好奇', emote: 'question', color: '#6F9EC4', duration: 1.45, chime: 0.9,
    fx: [
      { kind: 'sparkle', color: '#FFF0A8', mode: 'hover', count: 2, sizeMul: 0.95 },
      { kind: 'star', color: '#DFF1FF', mode: 'burst', count: 2, sizeMul: 0.8 }
    ],
    delta: { trust: 2, patience: 1, mood: 'curious' }
  },
  startle: {
    id: 'startle', category: '受惊', emote: 'exclaim', color: '#6E9BC4', duration: 1.15, chime: 0.55,
    fx: [
      { kind: 'star', color: '#CFE6FF', mode: 'burst', count: 2, sizeMul: 0.85 },
      { kind: 'sparkle', color: '#DCEFFF', mode: 'hover', count: 2, sizeMul: 0.9 }
    ],
    delta: { trust: 1, patience: -3, mood: 'guarded' }
  },
  grumpy: {
    id: 'grumpy', category: '烦躁戒备', emote: 'steam', color: '#D97A45', duration: 1.3, chime: 0.3,
    fx: [
      { kind: 'star', color: '#FFAE7A', mode: 'burst', count: 3, sizeMul: 0.85 },
      { kind: 'sparkle', color: '#FFC49E', mode: 'burst', count: 2, sizeMul: 0.9 }
    ],
    delta: { trust: -1, patience: -8, mood: 'annoyed' }
  }
}

/** 3D 动作姿态：由反应类型 + 进度 u(0..1) 计算，正交相机世界坐标（y 向上，单位=逻辑像素） */
export interface ReactionPose {
  /** 水平位移（像素） */
  dx: number
  /** 向上抬升（像素） */
  dy: number
  /** 整体倾斜（弧度，绕 z） */
  tilt: number
  /** 绕竖轴小幅转动（弧度） */
  yaw: number
  /** 横向缩放倍率 */
  sx: number
  /** 纵向缩放倍率（1 = 原高） */
  sy: number
}

export function reactionPose(kind: ReactionKind, uRaw: number): ReactionPose {
  const u = Math.max(0, Math.min(1, uRaw))
  const w = Math.sin(Math.PI * u)
  const zero: ReactionPose = { dx: 0, dy: 0, tilt: 0, yaw: 0, sx: 1, sy: 1 }
  switch (kind) {
    case 'comply':
      // 顺从：轻轻点头 / 俯身（纵向压一下再回弹），小幅靠近
      return { dx: 0, dy: -2.5 * w, tilt: 0.05 * w, yaw: 0.05 * w, sx: 1 + 0.02 * w, sy: 1 - 0.075 * w }
    case 'delight': {
      // 热情：原地连蹦两下 + 左右扭动
      const hop = Math.abs(Math.sin(Math.PI * 2 * u))
      return {
        dx: Math.sin(Math.PI * 4 * u) * 3 * w,
        dy: 19 * hop,
        tilt: Math.sin(Math.PI * 4 * u) * 0.11 * w,
        yaw: Math.sin(Math.PI * 2 * u) * 0.26 * w,
        sx: 1 + 0.03 * w, sy: 1 + 0.055 * hop
      }
    }
    case 'resist':
      // 反抗：剧烈左右摇头挣扎 + 后仰
      return {
        dx: Math.sin(Math.PI * 8 * u) * 8 * w,
        dy: 2 * w,
        tilt: -0.1 * w + Math.sin(Math.PI * 6 * u) * 0.055 * w,
        yaw: Math.sin(Math.PI * 8 * u) * 0.13 * w,
        sx: 1 + 0.025 * w, sy: 1 - 0.03 * w
      }
    case 'ignore':
      // 无动于衷：几乎不动，只慢慢别过脸去（很"佛"）
      return { dx: 0, dy: -1.2 * w, tilt: 0.03 * w, yaw: 0.11 * w, sx: 1, sy: 1 - 0.008 * w }
    case 'eyeRoll':
      // 翻白眼：微微仰头、身体后倾、头往一边撇
      return {
        dx: Math.sin(Math.PI * 2 * u) * 2 * w,
        dy: 7 * w,
        tilt: -0.095 * w,
        yaw: -0.07 * w,
        sx: 1, sy: 1 + 0.03 * w
      }
    case 'shy': {
      // 害羞：缩成一团、别过脸，再慢慢探出来
      const shrink = Math.pow(Math.sin(Math.PI * u), 0.7)
      return { dx: 0, dy: -2 * shrink, tilt: 0.09 * shrink, yaw: 0.14 * shrink, sx: 1 + 0.065 * shrink, sy: 1 - 0.13 * shrink }
    }
    case 'curious': {
      // 好奇：歪头盯着看、微微凑近
      const hold = u < 0.7 ? Math.min(1, u / 0.22) : Math.max(0, (1 - u) / 0.3)
      return { dx: 2 * hold, dy: 3 * w, tilt: 0.24 * hold, yaw: 0.11 * hold, sx: 1, sy: 1 + 0.02 * hold }
    }
    case 'startle': {
      // 受惊：猛地一缩往后躲，再怯怯地回位
      const k = Math.min(1, u / 0.16)
      const back = k * (1 - Math.max(0, (u - 0.55) / 0.45))
      return {
        dx: Math.sin(Math.PI * 6 * u) * 2.4 * (1 - u),
        dy: 9 * Math.sin(Math.PI * Math.min(1, u * 1.5)),
        tilt: -0.085 * back, yaw: -0.12 * back, sx: 1 + 0.055 * back, sy: 1 - 0.125 * back
      }
    }
    case 'grumpy':
      // 烦躁戒备：绷紧竖起来 + 高频小幅发抖
      return {
        dx: Math.sin(Math.PI * 12 * u) * 4 * w,
        dy: 1 * w,
        tilt: Math.sin(Math.PI * 12 * u) * 0.035 * w,
        yaw: 0.04 * w,
        sx: 1 - 0.02 * w, sy: 1 + 0.07 * w
      }
  }
  return zero
}

// ---------------------------------------------------------------------------
// 性格层
// ---------------------------------------------------------------------------

export interface RuleCtx {
  kind: InteractionKind
  now: number
  /** 本次点击后的连击数（仅 tap 累加） */
  combo: number
  /** 是否属于连击升级（tap 且 combo≥3） */
  repeat: boolean
}

export interface ReactionRule {
  /** 触发条件；省略 = 兜底规则（每个互动最后一条必须无条件） */
  when?: (st: PersonaState, ctx: RuleCtx) => boolean
  reaction: ReactionKind
  /** 该性格在该反应下的固定台词（短句，同一只永远说同一句 → 行为稳定） */
  line: string
}

export interface PersonalityTraits {
  /** 亲和：越高越容易亲近、信任涨得越快 */
  warmth: number
  /** 顺从：越高越配合互动 */
  obedience: number
  /** 耐心：越高越不容易被惹恼 */
  patience: number
  /** 自尊/嘴硬：越高越爱翻白眼、嘴硬 */
  pride: number
  /** 胆量：越高越不容易受惊 */
  courage: number
}

export interface PersonalityDef {
  id: PersonalityId
  species: PetSpecies
  /** 性格名（中文） */
  title: string
  /** 一句话画像 */
  summary: string
  /** 代表色（UI/调试展示用） */
  accent: string
  traits: PersonalityTraits
  initial: { trust: number; patience: number }
  /** 该性格在各互动下的反应规则（按顺序取第一条满足条件的；末条无条件兜底） */
  rules: Record<InteractionKind, ReactionRule[]>
  /** 个别性格对特定反应的状态变化修正（覆盖 REACTIONS 的基础 delta） */
  bias?: Partial<Record<ReactionKind, Partial<{ trust: number; patience: number }>>>
}

const S = (reaction: ReactionKind, line: string, when?: ReactionRule['when']): ReactionRule =>
  when ? { when, reaction, line } : { reaction, line }

export const PERSONALITIES: Record<PersonalityId, PersonalityDef> = {
  // —— 绿萝叶灵：温顺治愈，乖顺软萌，有求必应（顺从型代表）——
  gentle: {
    id: 'gentle', species: 'leaf', title: '温顺治愈', accent: '#6FAE7C',
    summary: '软乎乎的好脾气，被摸会乖乖凑过来，被连续戳只会害羞地求饶。',
    traits: { warmth: 95, obedience: 92, patience: 78, pride: 15, courage: 55 },
    initial: { trust: 68, patience: 88 },
    bias: { comply: { trust: 3, patience: 3 }, delight: { trust: 5, patience: 4 }, shy: { trust: 3, patience: 0 } },
    rules: {
      hover: [S('comply', '你好呀～')],
      tap: [
        S('shy', '慢、慢一点嘛…', (st, c) => c.repeat && c.combo >= 6),
        S('shy', '太、太多啦…', (st, c) => c.repeat),
        S('delight', '被摸头好开心～', (st) => st.trust >= 82),
        S('comply', '嗯…好舒服～')
      ],
      dragStart: [S('comply', '轻、轻一点哦…')],
      dragEnd: [S('comply', '谢谢你放我下来～')],
      feed: [S('delight', '啊呜，谢谢投喂！')],
      greet: [S('comply', '你好呀，今天也加油～')],
      wake: [S('shy', '唔…醒啦…')]
    }
  },

  // —— 向日葵团子：元气黏人，热情、越互动越嗨（热情型代表）——
  sunny: {
    id: 'sunny', species: 'flower', title: '元气黏人', accent: '#E8A93E',
    summary: '永远精力旺盛，被戳会蹦起来撒花，被拎起来当成荡秋千，越互动越开心。',
    traits: { warmth: 98, obedience: 80, patience: 92, pride: 20, courage: 85 },
    initial: { trust: 72, patience: 94 },
    bias: { delight: { trust: 4, patience: 5 }, comply: { trust: 4, patience: 3 } },
    rules: {
      hover: [S('delight', '嘿！我在这儿！')],
      tap: [
        S('delight', '超——开心！', (st, c) => c.repeat && c.combo >= 4),
        S('delight', '再来再来！')
      ],
      dragStart: [S('delight', '哇！飞起来啦——')],
      dragEnd: [S('delight', '还要再飞一次！')],
      feed: [S('delight', '嗷呜一大口！')],
      greet: [S('delight', '嗨嗨嗨！想我了吗？')],
      wake: [S('delight', '天亮啦！玩吧！')]
    }
  },

  // —— 松树苗苗：高冷沉稳，无动于衷、慢半拍、偶尔翻个白眼（无动于衷型代表）——
  aloof: {
    id: 'aloof', species: 'sapling', title: '高冷沉稳', accent: '#5F8A6E',
    summary: '话少表情淡，被戳通常纹丝不动；只有信任够深才肯别扭地顺从，被烦多了会翻白眼。',
    traits: { warmth: 35, obedience: 22, patience: 62, pride: 88, courage: 80 },
    initial: { trust: 46, patience: 76 },
    bias: { comply: { trust: 5, patience: 2 }, ignore: { trust: 0, patience: 1 }, eyeRoll: { trust: 0, patience: -3 }, resist: { trust: 0, patience: -8 } },
    rules: {
      hover: [S('ignore', '……')],
      tap: [
        S('comply', '……手给我。', (st) => st.trust >= 72),
        S('ignore', '……有事？')
      ],
      dragStart: [S('resist', '放我下来。')],
      dragEnd: [S('ignore', '……')],
      feed: [
        S('comply', '……放着吧。', (st) => st.trust >= 55),
        S('ignore', '不必。')
      ],
      greet: [S('ignore', '嗯。')],
      wake: [S('eyeRoll', '被吵醒了。')]
    }
  },

  // —— 发光蘑菇崽：胆小敏感，一惊一乍、慢热，熟了才敢亲近（受惊/害羞型代表）——
  timid: {
    id: 'timid', species: 'mushroom', title: '胆小敏感', accent: '#C97B7E',
    summary: '一点动静就吓一跳，被戳会先缩起来；信任够了才会小声说谢谢。',
    traits: { warmth: 72, obedience: 65, patience: 46, pride: 10, courage: 12 },
    initial: { trust: 38, patience: 70 },
    bias: { startle: { trust: 1, patience: -2 }, shy: { trust: 4, patience: 0 }, comply: { trust: 5, patience: 2 } },
    rules: {
      hover: [S('startle', '呀！')],
      tap: [S('shy', '呜…别、别忽然碰我…', (st, c) => c.repeat), S('shy', '呜…别、别忽然碰我…')],
      dragStart: [S('startle', '呜哇——放我下去…')],
      dragEnd: [S('shy', '呼…吓、吓死了…')],
      feed: [
        S('comply', '谢、谢谢…', (st) => st.trust >= 60),
        S('shy', '可、可以吃吗…')
      ],
      greet: [S('shy', '你、你好…')],
      wake: [S('startle', '呀——！')]
    }
  },

  // —— 小豆芽：好奇宝宝，什么都要问一问，配合但脑回路清奇（好奇型代表）——
  curious: {
    id: 'curious', species: 'sprout', title: '好奇宝宝', accent: '#7FA55E',
    summary: '对一切都好奇，被戳会歪头打量，被拎起来反而兴奋地东张西望。',
    traits: { warmth: 82, obedience: 78, patience: 80, pride: 18, courage: 68 },
    initial: { trust: 62, patience: 88 },
    bias: { curious: { trust: 3, patience: 2 }, delight: { trust: 4, patience: 3 } },
    rules: {
      hover: [S('curious', '咦？你是什么？')],
      tap: [
        S('delight', '这个好好玩！', (st, c) => c.repeat),
        S('curious', '怎么啦怎么啦？')
      ],
      dragStart: [S('curious', '哇，变高了！')],
      dragEnd: [S('curious', '刚才那是什么感觉？')],
      feed: [S('curious', '能吃吗？我尝尝！')],
      greet: [S('curious', '你是谁呀？')],
      wake: [S('curious', '啊，我醒着呢！')]
    }
  },

  // —— 小莓果：傲娇嘴硬，先翻白眼再说，被连续戳会恼羞成怒（翻白眼型代表）——
  tsundere: {
    id: 'tsundere', species: 'berry', title: '傲娇嘴硬', accent: '#D95C72',
    summary: '嘴上嫌弃、身体诚实：被摸先翻白眼，但信任其实在涨；被多戳几下就炸毛反抗。',
    traits: { warmth: 58, obedience: 30, patience: 40, pride: 94, courage: 60 },
    initial: { trust: 50, patience: 68 },
    bias: {
      eyeRoll: { trust: 2, patience: -3 },
      resist: { trust: 0, patience: -9 },
      comply: { trust: 6, patience: 3 },
      grumpy: { trust: 0, patience: -6 }
    },
    rules: {
      hover: [S('eyeRoll', '哼，看什么看。')],
      tap: [
        S('resist', '别、别得寸进尺！', (st) => st.patience < 35),
        S('resist', '烦不烦呀！', (st, c) => c.repeat),
        S('eyeRoll', '哼，才不是开心…')
      ],
      dragStart: [S('resist', '放我下来！笨蛋！')],
      dragEnd: [S('eyeRoll', '哼，谁稀罕你放…')],
      feed: [
        S('comply', '…看在你的份上。', (st) => st.trust >= 65),
        S('eyeRoll', '哼，才没有想吃…')
      ],
      greet: [S('eyeRoll', '干嘛啦。')],
      wake: [S('resist', '谁吵我睡觉！')]
    }
  },

  // —— 四叶草：佛系淡定，几乎永远无动于衷，只有投喂会礼貌顺从（无动于衷型代表）——
  zen: {
    id: 'zen', species: 'clover', title: '佛系淡定', accent: '#4E9A6E',
    summary: '万事随缘，怎么戳都慢悠悠没反应；不生气也不反抗，唯有投喂会礼貌收下。',
    traits: { warmth: 60, obedience: 42, patience: 98, pride: 30, courage: 90 },
    initial: { trust: 58, patience: 96 },
    bias: { ignore: { trust: 1, patience: 0 }, comply: { trust: 3, patience: 2 }, delight: { trust: 4, patience: 3 } },
    rules: {
      hover: [S('ignore', '……')],
      tap: [S('ignore', '随缘吧…', (st, c) => !c.repeat), S('ignore', '万事皆空…', (st, c) => c.repeat)],
      dragStart: [S('ignore', '随风去吧…')],
      dragEnd: [S('ignore', '落地，安好。')],
      feed: [S('comply', '多谢款待。')],
      greet: [S('ignore', '你好，旅人。')],
      wake: [S('ignore', '醒了，也是缘。')]
    }
  },

  // —— 仙人掌宝宝：带刺暴躁，防御心重，一碰就反抗；信任很深才肯收下好意（反抗型代表）——
  prickly: {
    id: 'prickly', species: 'cactus', title: '带刺暴躁', accent: '#3F8A78',
    summary: '戒备心最重，碰一下就炸毛反抗；被连续戳会更凶；只有信任很深才别扭地接受投喂。',
    traits: { warmth: 24, obedience: 12, patience: 30, pride: 70, courage: 88 },
    initial: { trust: 32, patience: 58 },
    bias: {
      resist: { trust: 0, patience: -6 },
      grumpy: { trust: 0, patience: -5 },
      comply: { trust: 6, patience: 4 },
      ignore: { trust: 0, patience: 1 }
    },
    rules: {
      hover: [S('grumpy', '离我远点…')],
      tap: [
        S('resist', '还来？！', (st, c) => c.repeat),
        S('resist', '别碰我！扎你哦！')
      ],
      dragStart: [S('resist', '放开！刺可不长眼！')],
      dragEnd: [S('grumpy', '哼，算你识相。')],
      feed: [
        S('comply', '……谢了。', (st) => st.trust >= 70),
        S('grumpy', '放那儿，我自己会吃。')
      ],
      greet: [S('grumpy', '看什么看。')],
      wake: [S('resist', '吵死了！')]
    }
  }
}

/** 物种 → 性格（一只物种一个稳定性格，换批次/重启都不变） */
export const PERSONALITY_BY_SPECIES: Record<PetSpecies, PersonalityId> = {
  leaf: 'gentle',
  flower: 'sunny',
  sapling: 'aloof',
  mushroom: 'timid',
  sprout: 'curious',
  berry: 'tsundere',
  clover: 'zen',
  cactus: 'prickly'
}

export function personalityFor(species: PetSpecies): PersonalityDef {
  return PERSONALITIES[PERSONALITY_BY_SPECIES[species] ?? 'gentle']
}

// ---------------------------------------------------------------------------
// 状态层 & 系统
// ---------------------------------------------------------------------------

export interface PersonaState {
  /** 信任/好感 0-100：随正面互动缓慢增长，决定部分阈值反应与信任台词 */
  trust: number
  /** 耐心 0-100：反抗/烦躁/连续戳会消耗，闲置几秒后回复 */
  patience: number
  /** 当前心情 */
  mood: PersonaMood
  /** 连续点击计数（2.6s 内再次点击累加） */
  combo: number
  /** 最近一次点击时间（秒） */
  lastTapAt: number
  /** 最近一次互动时间（秒） */
  lastAt: number
  /** 心情回落到 calm 的时间（秒） */
  moodUntil: number
  /** 累计互动次数 */
  interactions: number
  /** 最近一次悬停反应时间（用于冷却） */
  lastHoverAt: number
  /** 最近一次反应类型 */
  lastReaction: ReactionKind | null
}

export interface ReactionOutcome {
  species: PetSpecies
  personality: PersonalityId
  personalityTitle: string
  kind: ReactionKind
  line: string
  def: ReactionDef
  duration: number
  /** 是否为连击升级反应（combo≥3） */
  escalated: boolean
  stateBefore: { trust: number; patience: number; mood: PersonaMood }
  stateAfter: { trust: number; patience: number; mood: PersonaMood }
}

export interface ActiveReaction {
  kind: ReactionKind
  def: ReactionDef
  line: string
  start: number
  end: number
  /** 0..1 进度 */
  u: number
}

const clampN = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x))

const STORAGE_KEY = 'plantpet.persona.v1'

export class PersonalitySystem {
  private states = new Map<PetSpecies, PersonaState>()
  private active = new Map<PetSpecies, ActiveReaction>()
  private lastTickAt = 0

  constructor() {
    this.load()
  }

  /** 取（或初始化）某物种的稳定状态 */
  getState(species: PetSpecies): PersonaState {
    let st = this.states.get(species)
    if (!st) {
      const p = personalityFor(species)
      st = {
        trust: p.initial.trust,
        patience: p.initial.patience,
        mood: 'calm',
        combo: 0,
        lastTapAt: -999,
        lastAt: -999,
        moodUntil: 0,
        interactions: 0,
        lastHoverAt: -999,
        lastReaction: null
      }
      this.states.set(species, st)
    }
    return st
  }

  /**
   * 核心：对某物种发起一次互动，按性格规则表决定反应并更新状态。
   * 返回 null 表示本次互动被忽略（悬停冷却 / 已有反应播放中）。
   */
  interact(species: PetSpecies, interaction: InteractionKind, now: number): ReactionOutcome | null {
    const p = personalityFor(species)
    const st = this.getState(species)

    // 悬停冷却 & 不打断进行中的反应
    if (interaction === 'hover') {
      if (now - st.lastHoverAt < 2.2) return null
      const cur = this.active.get(species)
      if (cur && now < cur.end - 0.15) return null
    }

    // 连击：只有 tap 累加
    if (interaction === 'tap') {
      st.combo = now - st.lastTapAt <= 2.6 ? st.combo + 1 : 1
      st.lastTapAt = now
    } else {
      st.combo = 0
    }
    const ctx: RuleCtx = {
      kind: interaction,
      now,
      combo: st.combo,
      repeat: interaction === 'tap' && st.combo >= 3
    }

    // 规则匹配（第一条满足条件的规则；无 when 即兜底）
    const rules = p.rules[interaction]
    let chosen: ReactionRule = rules[rules.length - 1]
    for (const r of rules) {
      if (!r.when || r.when(st, ctx)) { chosen = r; break }
    }
    const rd = REACTIONS[chosen.reaction]

    // 状态变化
    const before = { trust: st.trust, patience: st.patience, mood: st.mood }
    const bias = p.bias?.[chosen.reaction]
    st.trust = clampN(st.trust + (bias?.trust ?? rd.delta.trust), 0, 100)
    st.patience = clampN(st.patience + (bias?.patience ?? rd.delta.patience), 0, 100)
    let mood: PersonaMood = rd.delta.mood
    if (st.patience < 25 && (mood === 'happy' || mood === 'calm' || mood === 'curious')) mood = 'annoyed'
    else if (mood === 'calm' && st.patience < 40) mood = 'guarded'
    st.mood = mood
    st.moodUntil = now + (mood === 'calm' ? 2.5 : 5.5)
    st.lastReaction = chosen.reaction
    st.lastAt = now
    st.interactions++
    if (interaction === 'hover') st.lastHoverAt = now

    // 激活反应（记录开始/结束时间与固定台词）
    this.active.set(species, {
      kind: chosen.reaction,
      def: rd,
      line: chosen.line,
      start: now,
      end: now + rd.duration,
      u: 0
    })

    this.save()

    return {
      species,
      personality: p.id,
      personalityTitle: p.title,
      kind: chosen.reaction,
      line: chosen.line,
      def: rd,
      duration: rd.duration,
      escalated: ctx.repeat,
      stateBefore: before,
      stateAfter: { trust: st.trust, patience: st.patience, mood: st.mood }
    }
  }

  /** 每帧推进：耐心回复、连击归零、心情回落、过期反应清理 */
  tick(now: number): void {
    const dt = this.lastTickAt > 0 ? clampN(now - this.lastTickAt, 0, 0.1) : 0
    this.lastTickAt = now
    if (dt > 0) {
      for (const [species, st] of this.states) {
        const idle = now - st.lastAt
        if (idle > 3 && st.patience < 100) {
          st.patience = Math.min(100, st.patience + dt * 5.5 * (personalityFor(species).traits.patience / 70))
        }
        if (st.combo > 0 && now - st.lastTapAt > 2.6) st.combo = 0
        if (now > st.moodUntil && st.mood !== 'calm') {
          st.mood = st.patience < 28 ? 'annoyed' : st.trust < 25 ? 'guarded' : 'calm'
        }
      }
    }
    for (const [species, a] of this.active) {
      if (now >= a.end) this.active.delete(species)
    }
  }

  /** 取某物种正在播放的反应（含 0..1 进度）；没有则返回 null */
  getActive(species: PetSpecies, now: number): ActiveReaction | null {
    const a = this.active.get(species)
    if (!a) return null
    if (now >= a.end) {
      this.active.delete(species)
      return null
    }
    return { ...a, u: Math.max(0, Math.min(1, (now - a.start) / (a.end - a.start))) }
  }

  /** 清空全部状态（回到初始信任/耐心，调试/重置用） */
  reset(): void {
    this.states.clear()
    this.active.clear()
    try { localStorage.removeItem(STORAGE_KEY) } catch { /* file:// 等环境忽略 */ }
  }

  /** 调试/展示用：导出当前所有物种的性格与状态快照 */
  snapshot(): Array<Record<string, unknown>> {
    return (Object.keys(PERSONALITY_BY_SPECIES) as PetSpecies[]).map((sp) => {
      const p = personalityFor(sp)
      const st = this.getState(sp)
      return {
        species: sp,
        personality: p.id,
        title: p.title,
        summary: p.summary,
        accent: p.accent,
        traits: p.traits,
        state: { trust: Math.round(st.trust), patience: Math.round(st.patience), mood: st.mood, combo: st.combo, interactions: st.interactions },
        rules: Object.fromEntries(
          (Object.keys(p.rules) as InteractionKind[]).map((k) => [
            k,
            p.rules[k].map((r) => ({ reaction: r.reaction, category: REACTIONS[r.reaction].category, line: r.line }))
          ])
        )
      }
    })
  }

  // —— 持久化（只保存信任值，让「相处久了性格会松动」跨会话延续）——
  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const data = JSON.parse(raw) as Record<string, { trust?: number }>
      for (const sp of Object.keys(data) as PetSpecies[]) {
        if (!(sp in PERSONALITY_BY_SPECIES)) continue
        const v = data[sp]?.trust
        if (typeof v === 'number' && Number.isFinite(v)) this.getState(sp).trust = clampN(v, 0, 100)
      }
    } catch { /* 忽略存储异常 */ }
  }

  private save(): void {
    try {
      const out: Record<string, { trust: number }> = {}
      for (const [sp, st] of this.states) out[sp] = { trust: Math.round(st.trust) }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(out))
    } catch { /* 忽略存储异常 */ }
  }
}
