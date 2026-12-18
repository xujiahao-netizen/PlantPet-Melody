/**
 * 治愈度评分器 —— 纯元数据规则打分，零外部依赖，开箱即跑。
 *
 * 设计意图：
 * 免 Key 音源（Wikimedia Commons / Internet Archive）只提供标题、描述、标签、
 * 时长、格式、授权等元数据，不含 BPM/energy/valence 等声学特征。因此评分器
 * 以「文本关键词加权 + 结构规则」为主，把需求文档的多维标准翻译成可计算规则。
 * 若将来接入本地音频分析（librosa 等），实现 AudioFeatureProvider 并传给
 * score() 的第二参数，即可在不改动调用方的前提下提升精度。
 */

import type {
  AudioFeatureProvider,
  AudioFeatures,
  HealingScore,
  Instrument
} from '../shared/types'

/** 核心情绪词（加分）与对应心情标签 */
const WARM_MOODS: Array<[RegExp, string]> = [
  [/\b(warm|warmth)\b|温暖|温馨/i, '温暖'],
  [/\bcozy\b|舒适|惬意/i, '温馨'],
  [/\b(comforting|comfort)\b|治愈|慰藉/i, '治愈'],
  [/\bgentle\b|轻柔|柔和/i, '温柔'],
  [/\bpeaceful\b|\bcalm\b|宁静|平静/i, '宁静'],
  [/\btender\b|温柔/i, '温柔'],
  [/\bhealing\b|\bsoothing\b|疗愈|舒缓/i, '治愈'],
  [/\bnostalgic\b|怀旧|回忆/i, '怀旧'],
  [/\bsafe\b|安心/i, '安心'],
  [/\bintimate\b|亲密/i, ' intimate']
]

/** 适用场景词（加分）与场景标签 */
const SCENE_WORDS: Array<[RegExp, string]> = [
  [/\b(sleep|bedtime|lullaby|sleepy)\b|睡前|安眠|摇篮曲/i, '睡前'],
  [/\b(reading|study|studying|focus)\b|阅读|学习|专注/i, '阅读学习'],
  [/\b(rain|rainy|drizzle)\b|雨声|雨天/i, '雨天'],
  [/\b(afternoon|sunshine|sunny)\b|午后|阳光/i, '午后阳光'],
  [/\b(meditation|meditative|relax|relaxing|spa)\b|冥想|放松/i, '冥想放松'],
  [/\b(ambient|background|mood)\b|背景|氛围/i, '背景氛围'],
  [/\b(windowsill|window|cozy\s+home)\b|窗边/i, '窗边'],
  [/\b(fireplace|bonfire|campfire)\b|篝火/i, '篝火']
]

/** 硬排除词：命中即一票否决（excluded），不进任何推荐列表 */
const HARD_EXCLUDE: RegExp =
  /\b(sad|depressing|depressed|anxious|anxiety|tense|tension|aggressive|aggression|epic|dark|chaotic|horror|scary|sinister|battle|war|scream|noise\s+music)\b|悲伤|压抑|焦虑|紧张|攻击|黑暗|恐怖|惊悚|大战|史诗/i

/** 软排除词：扣分但不否决 */
const SOFT_EXCLUDE: RegExp =
  /\b(melancholy|somber|grief|lonely|loneliness|dramatic|intense)\b|忧郁|孤寂|沉重/i

/** 明亮/大调倾向词（加分） */
const BRIGHT_WORDS: RegExp =
  /\b(major|bright|cheerful|happy|joy|joyful|hopeful|uplifting|sunny)\b|大调|明快|欢快|希望/i

/** 纯音乐信号词 */
const INSTRUMENTAL_WORDS: RegExp =
  /\b(instrumental|no\s+vocal|vocalless|pure\s+music)\b|纯音乐|无人声|伴奏/i

/** 人声/说唱信号词（扣分） */
const VOCAL_WORDS: RegExp =
  /\b(vocal|vocals|lyrics|singing|singer|rap|song\s+with|cover\s+by)\b|人声|演唱|歌词|说唱|翻唱/i

/** 乐器识别规则 */
const INSTRUMENT_RULES: Array<[Instrument, RegExp]> = [
  ['piano', /\b(piano|keyboard)\b|钢琴/i],
  ['violin', /\b(violin|strings|string\s+quartet)\b|小提琴|弦乐/i],
  ['erhu', /\b(erhu)\b|二胡/i],
  ['flute', /\b(flute|xiao|recorder|whistle)\b|笛|箫/i],
  ['guzheng', /\b(guzheng|koto|harp)\b|古筝|竖琴/i],
  ['guitar', /\b(guitar|acoustic\s+guitar)\b|吉他/i],
  ['musicbox', /\b(music\s*box|celesta|glockenspiel|kalimba)\b|八音盒|钢片琴|卡林巴/i]
]

/** 柔和音色修饰词（加分） */
const SOFT_TIMBRE: RegExp =
  /\b(soft|gentle|mellow|delicate|warm\s+strings|acoustic|unplugged)\b|柔美|轻柔|原声|不插电/i

/** 自然白噪音词（轻微加分，过量不加分） */
const NATURE_WORDS: RegExp =
  /\b(rain|wind|birds|bird\s+song|bonfire|ocean|stream|forest)\b|雨声|风声|鸟鸣|篝火|溪流|森林/i

export interface ScoreInput {
  title: string
  artist?: string
  description?: string
  tags?: string[]
  /** 秒；未知传 0 */
  duration?: number
  /** 授权简称，如 CC0 / CC BY / PD */
  license?: string
  mime?: string
}

/** 把Seconds格式化为可读文本（仅用于 reasons） */
function fmtDuration(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

/**
 * 核心打分函数。
 * @param input 曲目元数据
 * @param provider 可选的特征提取器；缺省则走纯规则打分
 */
export async function scoreTrack(
  input: ScoreInput,
  provider?: AudioFeatureProvider
): Promise<HealingScore> {
  // 把所有文本信号拼接为一个大写不敏感的字符串，供关键词匹配
  const corpus = [
    input.title,
    input.artist ?? '',
    input.description ?? '',
    (input.tags ?? []).join(' ')
  ].join(' \n ')

  const reasons: string[] = []
  const mood = new Set<string>()
  const scenes = new Set<string>()
  const instruments = new Set<Instrument>()
  let total = 0

  // —— 硬排除：一票否决 ——
  if (HARD_EXCLUDE.test(corpus)) {
    return {
      total: 0,
      tier: 'excluded',
      mood: [],
      instruments: [],
      scenes: [],
      reasons: ['命中硬排除词（悲伤/紧张/黑暗/攻击性等），不进入推荐']
    }
  }

  // —— 维度1：核心情绪（0 ~ 2.5）——
  let moodHits = 0
  for (const [re, label] of WARM_MOODS) {
    if (re.test(corpus)) {
      mood.add(label)
      moodHits++
    }
  }
  const moodScore = Math.min(2.5, moodHits * 0.7)
  total += moodScore
  if (moodHits > 0) reasons.push(`温暖情绪词命中 ${moodHits} 个（+${moodScore.toFixed(1)}）`)

  // —— 维度2：场景适配（0 ~ 1.5）——
  let sceneHits = 0
  for (const [re, label] of SCENE_WORDS) {
    if (re.test(corpus)) {
      scenes.add(label)
      sceneHits++
    }
  }
  const sceneScore = Math.min(1.5, sceneHits * 0.5)
  total += sceneScore
  if (sceneHits > 0) reasons.push(`适用场景：${[...scenes].join('/')}（+${sceneScore.toFixed(1)}）`)

  // —— 维度3：乐器偏好（0 ~ 2）——
  const preferred: Instrument[] = ['piano', 'musicbox', 'guitar', 'guzheng']
  let insHits = 0
  for (const [instrument, re] of INSTRUMENT_RULES) {
    if (re.test(corpus)) {
      instruments.add(instrument)
      insHits++
    }
  }
  let instrumentScore = Math.min(2, insHits * 0.6)
  // 偏好乐器独奏/轻伴奏额外加权
  if ([...instruments].some((i) => preferred.includes(i))) {
    instrumentScore = Math.min(2, instrumentScore + 0.4)
    reasons.push('含优先乐器（钢琴/八音盒/吉他/古筝）（+0.4）')
  }
  total += instrumentScore
  if (insHits > 0) reasons.push(`识别乐器：${[...instruments].join('/')}（+${instrumentScore.toFixed(1)}）`)

  // —— 维度4：纯音乐度（0 ~ 1.5）——
  let instrumentalScore = 0
  if (INSTRUMENTAL_WORDS.test(corpus)) {
    instrumentalScore += 1.2
    reasons.push('明确标注纯音乐（+1.2）')
  }
  if (VOCAL_WORDS.test(corpus)) {
    instrumentalScore -= 1.0
    reasons.push('疑似含人声/演唱（-1.0）')
  }
  // 默认假设：没有明确人声词时给基础分（器乐音源占多数）
  if (!VOCAL_WORDS.test(corpus) && !INSTRUMENTAL_WORDS.test(corpus)) {
    instrumentalScore += 0.6
  }
  instrumentalScore = Math.max(0, Math.min(1.5, instrumentalScore))
  total += instrumentalScore

  // —— 维度5：柔和音色与明亮和声（0 ~ 1.5）——
  let timbreScore = 0
  if (SOFT_TIMBRE.test(corpus)) {
    timbreScore += 0.8
    reasons.push('柔和/原声音色（+0.8）')
  }
  if (BRIGHT_WORDS.test(corpus)) {
    timbreScore += 0.7
    reasons.push('明亮/大调倾向（+0.7）')
  }
  timbreScore = Math.min(1.5, timbreScore)
  total += timbreScore

  // —— 维度6：时长与结构（0 ~ 1）——
  let durationScore = 0
  const d = input.duration ?? 0
  if (d > 0) {
    if (d >= 120 && d <= 300) {
      durationScore = 1
      reasons.push(`时长 ${fmtDuration(d)} 落在 2-5 分钟黄金区间（+1.0）`)
    } else if (d > 90 && d < 360) {
      durationScore = 0.5
      reasons.push(`时长 ${fmtDuration(d)} 接近理想区间（+0.5）`)
    } else {
      durationScore = 0
      reasons.push(`时长 ${fmtDuration(d)} 偏离 2-5 分钟（+0）`)
    }
  } else {
    // 时长未知给中性分，避免因元数据缺失被误杀
    durationScore = 0.5
  }
  total += durationScore

  // —— 维度7：自然白噪音（0 ~ 0.3）——
  if (NATURE_WORDS.test(corpus)) {
    total += 0.3
    scenes.add('自然白噪音')
    reasons.push('含自然白噪音元素（+0.3）')
  }

  // —— 软排除扣分 ——
  if (SOFT_EXCLUDE.test(corpus)) {
    total -= 0.8
    reasons.push('存在轻微忧郁/沉重倾向（-0.8）')
  }

  // —— 授权可信度微调（CC0 / PD 更自由，+0.2）——
  const lic = (input.license ?? '').toLowerCase()
  if (/cc0|public\s+domain|\bpd\b|cc\s*by/.test(lic)) {
    total += 0.2
    reasons.push(`授权清晰：${input.license}（+0.2）`)
  }

  // —— 可选：真实声学特征修正（预留扩展点）——
  let features: AudioFeatures | undefined
  if (provider && input.mime) {
    // 注意：检索阶段通常没有本地文件，特征修正在下载入库后进行；此处仅示意接口调用位置
    // const f = await provider.extractFeatures(localPath)
    // if (f) { features = f; ... }
  }

  // 收敛到 0-10
  total = Math.round(Math.max(0, Math.min(10, total)) * 10) / 10

  // 分档：≥8 主推荐；5-8 备选；<5 淘汰
  const tier: HealingScore['tier'] = total >= 8 ? 'featured' : total >= 5 ? 'backup' : 'excluded'

  // 兜底标签：一个都没命中时标记为中性氛围
  if (mood.size === 0) mood.add('平和')
  if (scenes.size === 0) scenes.add('日常陪伴')

  return {
    total,
    tier,
    mood: [...mood],
    instruments: [...instruments],
    scenes: [...scenes],
    reasons,
    features
  }
}

/**
 * 入库后二次评分：用真实声学特征修正分数（当特征提供者可用时）。
 * 这是一个独立入口，避免让检索期打分依赖本地文件。
 */
export async function rescoreWithFeatures(
  base: HealingScore,
  features: AudioFeatures,
  providerDefined: boolean
): Promise<HealingScore> {
  if (!providerDefined) return base
  let delta = 0
  const reasons = [...base.reasons]

  // 需求标准：energy 中低、valence 中高、acousticness 高、instrumentalness 接近1、speechiness 低
  if (features.energy <= 0.5) { delta += 0.5; reasons.push('energy 中低（+0.5）') }
  if (features.valence >= 0.5) { delta += 0.5; reasons.push('valence 中高（+0.5）') }
  if (features.acousticness >= 0.6) { delta += 0.5; reasons.push('acousticness 高（+0.5）') }
  if (features.instrumentalness >= 0.8) { delta += 0.5; reasons.push('instrumentalness 接近1（+0.5）') }
  if (features.speechiness <= 0.1) { delta += 0.3; reasons.push('speechiness 低（+0.3）') }
  if (features.bpm >= 50 && features.bpm <= 90) { delta += 0.5; reasons.push(`BPM ${features.bpm} 落在 50-90（+0.5）`) }

  const total = Math.round(Math.max(0, Math.min(10, base.total + delta)) * 10) / 10
  const tier: HealingScore['tier'] = total >= 8 ? 'featured' : total >= 5 ? 'backup' : 'excluded'
  return { ...base, total, tier, reasons, features }
}
