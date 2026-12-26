/**
 * 八只植物系人型宠物的固定档案（identity + 性格 + 状态初值 + 真实模型绑定）
 *
 * 角色名与植物种类按八个真实 GLB 模型的实际物种设定（逐一对应，不重复、不遗漏）：
 *   棘棘 → cactus.glb（青绿短发、头顶仙人掌球与尖刺、脸侧粉花，作仙人掌人型）
 *   葵葵 → sunflower.glb（金发、头顶向日葵花盘与金色花瓣，作向日葵人型）
 *   四叶 → clover.glb（绿发、头顶嫩芽、发间四叶草，作四叶草人型）
 *   莓莓 → strawberry.glb（粉发、草莓发饰与草莓裙，作草莓人型）
 *   芽芽 → bean.glb（黄绿短发、头顶两片会合拢的嫩芽叶，作豆芽人型）
 *   萝萝 → leaf3d.glb（绿白发、心形叶饰与嫩枝，作绿萝人型）
 *   松果 → pine.glb（墨绿发、头顶松针与松果，作松树人型）
 *   菇菇 → mushroom.glb（白发、红底白斑蘑菇伞盖，作发光蘑菇人型）
 *
 * 每只宠物的固定性格档案终身不变，只有五项状态与记忆随互动变化。
 */
import type { PetId, PetProfile, Stats } from './types'

export const PETS: Record<PetId, PetProfile> = {
  // ─────────────────────────────────────────────────────────────
  // 1. 棘棘 · 仙人掌 · 逆反傲娇
  molan: {
    id: 'molan',
    name: '棘棘',
    plant: '仙人掌',
    archetype: '逆反傲娇型',
    personality: 'contrarian',
    personalityTitle: '逆反傲娇 · 带刺但吃软不吃硬',
    summary: '自主性高，信任建立慢，吃软不吃硬，反感被命令。低信任时被摸、被使唤或连续越界会立刻竖起尖刺反抗；信任越过阈值且耐心充足后，只转为「傲娇默许」——尖刺服帖收下、刺尖轻扫你手背、头顶粉花微张，口头绝不承认。',
    dominant: 'resist',
    allowedReactions: ['resist', 'tsundere', 'indifferent'],
    signatureMove: '浑身仙人掌尖刺与刺座骤然后压绷紧，侧身抬臂挡开你的手，后退半步，扭头甩袖；傲娇默许时只让头顶粉花微张、软下来的刺尖轻扫你手背再迅速收回。',
    primaryTrigger: { id: 'low-trust-or-command', label: '信任不足（<55）或命令 / 越界式互动' },
    keyStat: { stat: 'trust', label: '信任', why: '信任 <55 时默认反抗；信任≥55 且耐心≥60 才进入傲娇默许。' },
    memoryFocus: '连续抚摸 / 逼近次数（≥2~3 次升级）与耐心阈值（<30 离开、<26 不吃零食）；喂零食属于「软」的示好，会收下。',
    accent: '#3F8676',
    palette: { body: '#6FB8A2', bodyLight: '#B9E8D6', bodyDark: '#3F8676', ink: '#2F6B5D', cheek: '#F3B0A6', eye: '#2F4A44', glow: '#DFF8EC' },
    initial: { trust: 32, mood: 50, patience: 48, energy: 72, satiety: 55 },
    params: { autonomy: 95, warmth: 30, stability: 45, sensitivity: 55, appetite: 35, vitality: 60 },
    likes: ['snack'],
    dislikes: ['pet', 'call', 'play'],
    look: { hair: '#57ab95', hairShade: '#2f6b5d', dress: '#b9e8d6', dressShade: '#3f8676', ribbon: '#f3b0a6', skin: '#fff1e4' },
    asset: { model: '/models/cactus.glb', modelLabel: 'cactus.glb · 棘棘（仙人掌）', preview: '/assets/pets/cactus.png', previewSource: 'preview/cactus_new_preview.png', motif: '仙人掌尖刺、刺座与顶生粉花' },
    growth: [
      '默认（信任<55）：抚摸 / 呼唤 / 握手 / 梳理 / 逗玩 → 尖刺绷紧、抬臂挡开、后退（反抗 resist）。',
      '喂零食（吃软不吃硬）：默认别过脸却收下（傲娇默许 tsundere）；太饱或连续 ≥3 次 → 抱臂拒绝（无动于衷）。',
      '信任 ≥55、耐心 ≥60 且未连续越界：抚摸 / 呼唤 / 握手 / 梳理转为尖刺服帖、刺尖轻扫（傲娇默许 tsundere）。',
      '信任≥64 时梳理升级为递出手臂的格外默许；连续 ≥3 次或耐心 <30 又回到反抗 / 冷处理。',
      '休息片刻或时间流逝耐心回到 60 以上后，可重新进入默许分支；信任回落到 55 以下则退回反抗分支。'
    ]
  },

  // ─────────────────────────────────────────────────────────────
  // 2. 葵葵 · 向日葵 · 热情顺从
  kuikui: {
    id: 'kuikui',
    name: '葵葵',
    plant: '向日葵',
    archetype: '热情顺从型',
    personality: 'devoted',
    personalityTitle: '热情顺从 · 依恋回应',
    summary: '依恋强、服从性高，渴望关注和回应。被摸、被叫、握手、梳花瓣、逗玩都会主动配合；被冷落后会低头委屈靠近，一旦得到回应就迅速恢复。它从不反抗、翻白眼或冷处理。',
    dominant: 'comply',
    allowedReactions: ['comply', 'closeComply', 'tiredComply', 'tentative', 'fulfilled'],
    signatureMove: '头顶与脸侧的金色花瓣张开，主动靠近，把头偏进你手心，双手摊开，身体轻快地上下点动，向日葵花盘随动作轻颤。',
    primaryTrigger: { id: 'default-comply', label: '常规互动默认主动配合' },
    keyStat: { stat: 'mood', label: '心情', why: '被回应时心情显著上升，被冷落或疲惫时下降，决定它亲近或委屈靠近。' },
    memoryFocus: '上次互动距现在的时间间隔（≥15 秒视为被冷落）；精力低于 20 进入疲惫顺从；连续同动作 4~5 次会轻微吃不消。',
    accent: '#D9A23E',
    palette: { body: '#F4C86A', bodyLight: '#FFE3A3', bodyDark: '#D9A23E', ink: '#B9832E', cheek: '#F1A79C', eye: '#4A3B2A', glow: '#FFF3C4' },
    initial: { trust: 70, mood: 78, patience: 80, energy: 78, satiety: 60 },
    params: { autonomy: 15, warmth: 96, stability: 70, sensitivity: 40, appetite: 55, vitality: 82 },
    likes: ['pet', 'call', 'shake', 'brush', 'play', 'snack'],
    dislikes: [],
    look: { hair: '#f0c258', hairShade: '#b9832e', dress: '#ffe3a3', dressShade: '#d9a23e', ribbon: '#f1a79c', skin: '#fff1e4' },
    asset: { model: '/models/sunflower.glb', modelLabel: 'sunflower.glb · 葵葵（向日葵）', preview: '/assets/pets/flower.png', previewSource: 'preview/sunflower_preview.png', motif: '向日葵花盘与金色花瓣' },
    growth: [
      '默认：主动靠近、把脸偏进你手心（顺从 comply）；高信任 + 高心情时转为更黏的亲近顺从。',
      '被冷落 ≥15 秒后再次互动：先低头委屈靠近再温和配合（试探靠近 tentative）。',
      '精力 <20：疲惫但依然温和配合（疲惫顺从 tiredComply），绝不反抗。',
      '逗玩：精力 ≥55 且心情 ≥70 时进入尽兴配合 fulfilled；连玩 4 次或精力不足时回落为顺从 / 疲惫顺从。'
    ]
  },

  // ─────────────────────────────────────────────────────────────
  // 3. 四叶 · 四叶草 · 淡定佛系
  niangao: {
    id: 'niangao',
    name: '四叶',
    plant: '四叶草',
    archetype: '淡定佛系型',
    personality: 'serene',
    personalityTitle: '淡定佛系 · 无动于衷',
    summary: '低唤醒、高耐受、低表达，不主动迎合。日常抚摸和呼唤默认不理会，继续原地晒太阳、四片心形叶纹丝不动、缓慢眨眼；给它零食并安静等待时会先抬眼观察，再缓慢伸出一片叶尖或挪近半步；只有反复越界才慢慢起身走开。',
    dominant: 'indifferent',
    allowedReactions: ['indifferent', 'tentative', 'comply', 'avoid'],
    signatureMove: '继续原地晒太阳，四片心形叶纹丝不动，缓慢眨眼，表情平静；顶多慢慢转一下叶尖或挪近半步。',
    primaryTrigger: { id: 'high-patience-baseline', label: '耐心充足时默认不理会' },
    keyStat: { stat: 'patience', label: '耐心', why: '初始耐心最高、波动最小；只有连续打扰把耐心磨到阈值以下才会起身走开。' },
    memoryFocus: '连续同动作次数与耐心阈值（25~30）；饱食 <55 时才愿意吃零食，且吃前会先观察等待。',
    accent: '#3F7A55',
    palette: { body: '#63AD7F', bodyLight: '#B7E4B0', bodyDark: '#3F7A55', ink: '#2F5E40', cheek: '#F5B3AE', eye: '#2F4A3A', glow: '#DCF6D2' },
    initial: { trust: 48, mood: 62, patience: 92, energy: 66, satiety: 58 },
    params: { autonomy: 55, warmth: 40, stability: 96, sensitivity: 25, appetite: 45, vitality: 38 },
    likes: ['brush', 'snack'],
    dislikes: ['call', 'play'],
    look: { hair: '#5fa87a', hairShade: '#2f5e40', dress: '#b7e4b0', dressShade: '#3f7a55', ribbon: '#f5b3ae', skin: '#fff1e4' },
    asset: { model: '/models/clover.glb', modelLabel: 'clover.glb · 四叶草', preview: '/assets/pets/clover.png', previewSource: 'preview/clover_preview.png', motif: '四片心形叶（纹丝不动）' },
    growth: [
      '默认（耐心 ≥25）：抚摸 / 呼唤 / 握手 / 梳理 / 逗玩全部无动于衷（indifferent），喂零食在饱食 ≥55 时也不吃。',
      '饱食 <55 喂零食：先抬眼观察，再慢慢伸出叶尖或挪近半步（试探靠近 tentative）；饿到 <35 才慢条斯理吃完（顺从 comply）。',
      '连续 4 次同动作或耐心 <25：缓缓起身换个地方晒太阳（警觉回避 avoid）；休息后耐心回复，回到无动于衷。',
      '信任 ≥72 且耐心 ≥50：梳理叶片时会难得配合；信任 ≥76 才肯握一下手。'
    ]
  },

  // ─────────────────────────────────────────────────────────────
  // 4. 莓莓 · 草莓 · 毒舌高冷
  natie: {
    id: 'natie',
    name: '莓莓',
    plant: '草莓',
    archetype: '毒舌高冷型',
    personality: 'sardonic',
    personalityTitle: '毒舌高冷 · 翻白眼',
    summary: '高自尊、低服从，重边界和等价交换，情绪不外放。耐心低于 40 或连续抚摸达到 2 次时翻白眼；最近三次互动内喂过零食，或信任达到 70 时，才看心情勉强配合，但翻白眼条件仍优先。脸上清晰可见地半眯眼、眼球上翻、侧瞥、嘴角下压、抬下巴扭头，同时抱臂；脸侧草莓发饰与绿叶轻轻一抖，叶片绝不会遮住眼睛。不采用激烈肢体反抗。',
    dominant: 'eyeRoll',
    allowedReactions: ['eyeRoll', 'reluctant', 'avoid'],
    signatureMove: '脸上清晰可见地半眯眼、眼球上翻，随后侧瞥，嘴角下压，抬下巴扭头，同时抱起手臂；脸侧草莓发饰与绿叶轻轻一抖（叶片不遮眼）。',
    primaryTrigger: { id: 'patience-or-repeat', label: '耐心不足（<40）或连续打扰（≥2 次）' },
    keyStat: { stat: 'satiety', label: '饱食', why: '等价交换：耐心 ≥40 且连续 ≤1 时，最近三次互动内喂过零食或信任 ≥70 才勉强配合；否则翻白眼。' },
    memoryFocus: '最近三次互动记录里是否喂过零食（recentCount，last=3）与连续同动作次数；翻白眼条件（耐心 <40 或连续 ≥2）始终优先于勉强配合。',
    accent: '#C94F63',
    palette: { body: '#F0707E', bodyLight: '#FFB3B8', bodyDark: '#C94F63', ink: '#A83C4E', cheek: '#FFC2C0', eye: '#4A2A30', glow: '#FFE0E4' },
    initial: { trust: 44, mood: 52, patience: 46, energy: 70, satiety: 48 },
    params: { autonomy: 88, warmth: 25, stability: 58, sensitivity: 45, appetite: 65, vitality: 55 },
    likes: ['snack'],
    dislikes: ['pet', 'call', 'play'],
    look: { hair: '#ec7684', hairShade: '#a83c4e', dress: '#ffb3b8', dressShade: '#c94f63', ribbon: '#fff0f1', skin: '#fff1e4' },
    asset: { model: '/models/strawberry.glb', modelLabel: 'strawberry.glb · 莓莓（草莓）', preview: '/assets/pets/berry.png', previewSource: 'preview/strawberry_preview.png', motif: '草莓发饰、草莓叶与果形裙饰' },
    growth: [
      '默认（耐心 <40、连续同动作 ≥2、信任 <50 或兜底）：半眯眼、眼球上翻、侧瞥、抱臂（翻白眼 eyeRoll）。',
      '耐心 ≥40 且连续 ≤1，且「最近三次互动内喂过零食」或「信任 ≥70」：看心情勉强配合（reluctant，NATIE-*-05）——耐心 <40 或连续 ≥2 的翻白眼条件仍优先；信任 <50 的翻白眼在无条件可用时（无零食且信任不足 70）生效。',
      '喂零食：信任 <50 先翻白眼怀疑动机；信任 ≥50 且未饱才勉强收下；饱食 ≥85 或连续喂 3 次又翻白眼。',
      '耐心 <22 且不被安抚：冷着脸退开半步（警觉回避 avoid）；休息片刻后回到原分支。'
    ]
  },

  // ─────────────────────────────────────────────────────────────
  // 5. 芽芽 · 豆芽 · 谨慎敏感
  xiaojin: {
    id: 'xiaojin',
    name: '芽芽',
    plant: '豆芽',
    archetype: '谨慎敏感型',
    personality: 'cautious',
    personalityTitle: '谨慎敏感 · 安全优先',
    summary: '高警觉、慢熟，容易受惊，安全感优先。信任低于 45，或连续逼近两次、遇到突然陌生动作用时，头顶两片嫩芽叶会唰地合拢，肩膀缩起躲到花盆后警觉回避；安全感达标（信任 ≥45）且环境安静（耐心 ≥40）时才探出叶尖试探靠近，信任 ≥70 且耐心、精力充足才安心配合。温柔规律的互动与安静等待能换到它慢慢靠近；它不会主动拍开或挑衅。',
    dominant: 'avoid',
    allowedReactions: ['avoid', 'tentative', 'comply', 'indifferent'],
    signatureMove: '头顶两片嫩芽叶唰地迅速合拢，肩膀缩起，后退半步，躲到花盆后只露出半张脸和一只眼睛；确认安全后才慢慢重新探出叶尖。',
    primaryTrigger: { id: 'trust-or-closeness', label: '信任不足或连续逼近' },
    keyStat: { stat: 'trust', label: '信任', why: '信任低于 45 时默认警觉回避；信任 ≥45 且耐心 ≥40（安全感达标、环境安静）才探出叶尖试探靠近；信任 ≥70 且耐心 ≥45、精力 ≥30 才安心配合（顺从）。' },
    memoryFocus: '连续逼近次数（同动作连击）、信任阈值 45、耐心阈值 40 与精力 30；温和的梳理与投喂是建立信任的主要途径。',
    accent: '#718C4D',
    palette: { body: '#CFE2A4', bodyLight: '#E4EFC4', bodyDark: '#8EAE63', ink: '#718C4D', cheek: '#F4B8AE', eye: '#44502F', glow: '#F2F9D8' },
    initial: { trust: 28, mood: 46, patience: 54, energy: 60, satiety: 52 },
    params: { autonomy: 30, warmth: 45, stability: 35, sensitivity: 96, appetite: 40, vitality: 42 },
    likes: ['brush', 'snack'],
    dislikes: ['play', 'call'],
    look: { hair: '#c3dd97', hairShade: '#8eae63', dress: '#e4efc4', dressShade: '#718c4d', ribbon: '#f4b8ae', skin: '#fff1e4' },
    asset: { model: '/models/bean.glb', modelLabel: 'bean.glb · 芽芽（豆芽）', preview: '/assets/pets/sprout.png', previewSource: 'preview/bean_preview.png', motif: '头顶两片会合拢的嫩芽叶' },
    growth: [
      '默认（信任 <45、连续逼近 ≥2、耐心 <36 或精力 <30）：芽叶合拢、缩肩躲到花盆后（警觉回避 avoid）；连续 4 次抚摸会整个人缩进花盆后。',
      '信任 <45 时喂零食也会先缩到花盆后回避（XIAO-SNACK-02）；温和梳理在低信任时从 XIAO-BRUSH-04 起步、每次 +2 信任，是建立信任的主要途径。',
      '信任 ≥45 且耐心 ≥40（安全感达标、环境安静）：探出半张脸、犹犹豫豫伸叶尖（试探靠近 tentative）；耐心不足 40 时退回无动于衷观望（indifferent）。',
      '信任 ≥70 且耐心 ≥45、精力 ≥30、非连续：允许靠近、安心闭眼（顺从 comply）；信任回落后退回原来分支。'
    ]
  },

  // ─────────────────────────────────────────────────────────────
  // 6. 萝萝 · 绿萝 · 黏人依赖
  tengteng: {
    id: 'tengteng',
    name: '萝萝',
    plant: '绿萝',
    archetype: '黏人依赖型',
    personality: 'clingy',
    personalityTitle: '黏人依赖 · 焦虑讨好',
    summary: '高依恋、低自我安抚，需要反复确认你在不在。被忽略时腕部细藤会先一步缠上你的衣角；得到安抚后心情很快回升。它的顺从是在求确认——你每关注别的宠物一次，它的「被忽略计数」就 +1，直到你回头理它才清零。',
    dominant: 'anxious',
    allowedReactions: ['anxious', 'closeComply', 'avoid', 'tiredComply'],
    signatureMove: '腕部细藤轻轻缠上你的衣角或手腕，跟在你脚边，反复抬头看你、拉一拉袖子，小声哼唧；被安抚后靠近贴贴。',
    primaryTrigger: { id: 'companion-count', label: '被忽略计数累积（你关注了别的宠物）' },
    keyStat: { stat: 'mood', label: '心情', why: '被冷落时心情下降最明显，得到安抚又最快回升，是它黏人与否的晴雨表。' },
    memoryFocus: '专属「被忽略计数 companion」：你每关注其他宠物一次 +1（只更新萝萝自己的记忆），它被互动一次则清零。',
    accent: '#5E9660',
    palette: { body: '#8FC08A', bodyLight: '#BFE0B0', bodyDark: '#5E9660', ink: '#4E7A50', cheek: '#F3B8AE', eye: '#3B4A3A', glow: '#DFF6C8' },
    initial: { trust: 58, mood: 56, patience: 62, energy: 72, satiety: 54 },
    params: { autonomy: 12, warmth: 88, stability: 25, sensitivity: 78, appetite: 45, vitality: 58 },
    likes: ['pet', 'shake', 'brush'],
    dislikes: ['play'],
    look: { hair: '#79b97e', hairShade: '#4e7a50', dress: '#bfe0b0', dressShade: '#5e9660', ribbon: '#f3b8ae', skin: '#fff1e4' },
    asset: { model: '/models/leaf3d.glb', modelLabel: 'leaf3d.glb · 萝萝（绿萝）', preview: '/assets/pets/leaf.png', previewSource: 'preview/leaf3d_preview.png', motif: '心形绿萝叶与腕部细藤' },
    growth: [
      '默认（companion=0）：抚摸 / 握手 / 梳理凑近贴贴（亲近顺从 closeComply）；呼唤 / 喂零食 / 逗玩带点求确认的黏人（焦虑讨好 anxious）。',
      '被忽略计数 ≥1：呼唤时细藤先缠衣角、小跑扑来；≥2 时抚摸 / 握手 / 梳理 / 喂零食 / 逗玩全部转为焦虑讨好。',
      '连续 4~5 次同类互动或耐心 <24：缩回角落偷看你（警觉回避 avoid）；休息或安抚后回落。',
      '精力 <20：仍会回应，但慢半拍、软软配合（疲惫顺从 tiredComply）。',
      '它被互动一次后 companion 清零；你关注其他宠物时 companion +1。'
    ]
  },

  // ─────────────────────────────────────────────────────────────
  // 7. 松果 · 松树 · 务实吃货
  yuanbao: {
    id: 'yuanbao',
    name: '松果',
    plant: '松树',
    archetype: '务实吃货型',
    personality: 'pragmatic',
    personalityTitle: '务实吃货 · 条件顺从',
    summary: '食物动机极高，无利不动，不懂矜持。见到零食时头顶松果和松针枝一下竖起、眼睛发亮、坐直伸出双手；没有零食或已经吃饱时打哈欠、松针枝背对你、敷衍地抬手。它没有面子和矜持包袱，也不会翻白眼。',
    dominant: 'conditional',
    allowedReactions: ['conditional', 'reluctant', 'indifferent', 'tentative'],
    signatureMove: '头顶松果和松针枝一下竖起，眼睛发亮，盯住零食，坐直并主动伸出双手；没吃的就打个哈欠、松针枝背过去、敷衍地抬一下手。',
    primaryTrigger: { id: 'food-and-hunger', label: '有零食且未饱腹' },
    keyStat: { stat: 'satiety', label: '饱食', why: '饱腹度是核心：越低越积极，越饱响应越弱，达到阈值直接无动于衷。' },
    memoryFocus: '连续喂零食次数；饱腹 68 / 85 两级阈值；饿到 <25 时会闻你的手找吃的（试探靠近）。',
    accent: '#4E8557',
    palette: { body: '#7FB583', bodyLight: '#A9D6A6', bodyDark: '#4E8557', ink: '#3E6B47', cheek: '#F0B5AA', eye: '#37452F', glow: '#D6F0D2' },
    initial: { trust: 50, mood: 60, patience: 70, energy: 74, satiety: 38 },
    params: { autonomy: 35, warmth: 40, stability: 70, sensitivity: 20, appetite: 98, vitality: 60 },
    likes: ['snack'],
    dislikes: ['call', 'pet'],
    look: { hair: '#6fa87a', hairShade: '#3e6b47', dress: '#a9d6a6', dressShade: '#4e8557', ribbon: '#f0b5aa', skin: '#fff1e4' },
    asset: { model: '/models/pine.glb', modelLabel: 'pine.glb · 松果（松树）', preview: '/assets/pets/sapling.png', previewSource: 'preview/pine_preview.png', motif: '头顶松果与松针枝叶' },
    growth: [
      '喂零食：饱食 <68 → 条件顺从 conditional（松果与松针枝竖起、双手伸出）；68~84 → 勉强配合 reluctant；≥85 → 无动于衷 / 打哈欠。',
      '其他动作默认无动于衷（无利不起早，敷衍抬手）；饿到饱食 <25 时会凑近嗅你的手找吃的（试探靠近 tentative）。',
      '连续喂 4 次（且已半饱）→ 勉强配合，越饱响应越弱；之后立刻恢复冷淡（无动于衷）。'
    ]
  },

  // ─────────────────────────────────────────────────────────────
  // 8. 菇菇 · 发光蘑菇 · 顽皮挑衅
  naonao: {
    id: 'naonao',
    name: '菇菇',
    plant: '发光蘑菇',
    archetype: '顽皮挑衅型',
    personality: 'mischievous',
    personalityTitle: '顽皮挑衅 · 游戏心态',
    summary: '高精力、爱刺激，把互动当成游戏。抢走梳理小刷子或零食，轻点你的手又跳开，躲到门后突然探头，假装没听见，顶起红伞盖让发光孢子围着你转。它和棘棘不同：不是厌恶控制而退缩，而是主动挑事求玩。',
    dominant: 'tease',
    allowedReactions: ['tease', 'fulfilled', 'comply', 'indifferent'],
    signatureMove: '一把抢走梳理用的小刷子或零食，轻点你的手背又跳开，躲到门后突然探头，假装没听见，顶起红底白斑伞盖、蓬起发光孢子围着你转圈。',
    primaryTrigger: { id: 'boredom-and-energy', label: '高精力且高无聊度' },
    keyStat: { stat: 'energy', label: '精力', why: '精力高才闹得动；精力耗尽会安静下来配合休息。' },
    memoryFocus: '无聊度 boredom（随时间与高精力上涨）与玩耍满足度 play（逗玩一次 +26，之后随时间下降）；逗玩对其影响最大。',
    accent: '#C46E6C',
    palette: { body: '#E8928C', bodyLight: '#F7C1B8', bodyDark: '#C46E6C', ink: '#A85A58', cheek: '#F6B4AB', eye: '#4A3230', glow: '#FFE9A8' },
    initial: { trust: 52, mood: 74, patience: 60, energy: 92, satiety: 52 },
    params: { autonomy: 60, warmth: 65, stability: 30, sensitivity: 30, appetite: 50, vitality: 97 },
    likes: ['play'],
    dislikes: ['call', 'snack'],
    look: { hair: '#e58a86', hairShade: '#a85a58', dress: '#f7c1b8', dressShade: '#c46e6c', ribbon: '#ffe9a8', skin: '#fff1e4' },
    asset: { model: '/models/mushroom.glb', modelLabel: 'mushroom.glb · 菇菇（发光蘑菇）', preview: '/assets/pets/mushroom.png', previewSource: 'preview/mushroom_preview.png', motif: '红底白斑伞盖与发光孢子' },
    growth: [
      '默认（精力高、玩得不够）：抢刷子 / 抢零食 / 躲门后探头 / 轻点手跳开（游戏式挑衅 tease）。',
      '逗玩 1 次：玩耍满足度 +26；累计 ≥68 后转为尽兴配合 fulfilled，主动乖乖坐下休息。',
      '精力 <28：服从配合、乖乖坐着休息（顺从 comply）；饱食 ≥86 对零食无动于衷。',
      '休息片刻或一段时间不玩：满足度回落、无聊度上涨，又会重新开始挑衅求玩。'
    ]
  }
}

/** 展示顺序：按最终版八只角色基线顺序（棘棘 / 葵葵 / 四叶 / 莓莓 / 芽芽 / 萝萝 / 松果 / 菇菇） */
export const PET_ORDER: PetId[] = ['molan', 'kuikui', 'niangao', 'natie', 'xiaojin', 'tengteng', 'yuanbao', 'naonao']

export function cloneStats(s: Stats): Stats {
  return { trust: s.trust, mood: s.mood, patience: s.patience, energy: s.energy, satiety: s.satiety }
}
