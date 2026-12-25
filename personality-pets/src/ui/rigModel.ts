/**
 * 3D 舞台「部件表演」的纯数据模型（不依赖 three / DOM，可被 Vitest 直接测试）
 *
 * 主舞台始终保留真实 GLB 模型本体；在模型坐标系（归一化后脚底 y=0、高约 1、x 居中）
 * 内叠加两层：
 *   1) 人脸上半部的动态表情层：眉毛、眼睛、瞳孔、眼睑与嘴，翻白眼在模型脸上真实可见；
 *   2) 与模型物种一致的植物器官骨架：尖刺/粉花、花瓣、心形叶、草莓果、嫩芽叶、细藤、松果、伞盖孢子。
 *
 * 本文件只负责：每只宠物的骨架定位、状态基线（心情/精力）、每个反应对应的器官姿态与标签。
 */
import type { PetId, ReactionKind, Stats } from '../core/types'

export type OrganKind = 'cactus' | 'sunflower' | 'clover' | 'strawberry' | 'sprout' | 'ivy' | 'pine' | 'mushroom'
export type FaceEyeStyle =
  | 'normal'
  | 'angry'
  | 'half'
  | 'roll'
  | 'wide'
  | 'happy'
  | 'droop'
  | 'sly'
  | 'wink'
  | 'tired'
  | 'sparkle'
export type FaceBrowStyle = 'flat' | 'angry' | 'worried' | 'raised' | 'sly' | 'soft'
export type FaceMouthStyle =
  | 'smile'
  | 'bigSmile'
  | 'flat'
  | 'frown'
  | 'pout'
  | 'wobble'
  | 'open'
  | 'yawn'
  | 'smirk'
  | 'smallO'
  | 'laugh'

export interface FaceSpec {
  /** 归一化模型坐标：表情层中心 x / y / z（y=0 脚底，模型高约 1；z 取各模型脸部表面实测深度，避免转头时错位） */
  x: number
  y: number
  z: number
  /** 相对标准尺寸的缩放（1 = 宽 0.25、高 0.1875 个模型高度） */
  scale: number
}

export interface RigSpec {
  petId: PetId
  organ: OrganKind
  /** 表情层位置 */
  face: FaceSpec
  /** 植物器官骨架挂点（头顶 / 发侧） */
  organAnchor: [number, number, number]
  /** 需要贴到手腕的细藤起点（仅绿萝使用） */
  vineAnchor?: [number, number, number]
  /** 植物器官主色（与角色档案配色一致，便于一眼识别） */
  colors: { main: string; light: string; dark: string; glow: string }
}

export interface OrganPose {
  /** 当前展示的相似表情；null 表示待机中性脸 */
  face: ReactionKind | null
  /** 0 = 完全收拢/合拢，1 = 完全舒展/张开 */
  open: number
  /** 0 = 挺立，1 = 低垂 */
  droop: number
  /** -1 = 后压/缩回，+1 = 竖起/抬高 */
  lift: number
  /** -1..1 左右抖动/摆动 */
  shake: number
  /** 0..1 细藤伸出/缠绕程度（绿萝；其余宠物复用为叶片/花瓣的卷曲） */
  vine: number
  /** 0..1 孢子/发光粒子的蓬起强度（蘑菇；其余宠物为花粉/光泽） */
  spores: number
  /** 0..1 发光 / 光泽强度 */
  glow: number
  /** 0..1 呼吸脉冲 */
  pulse: number
  /** 当前反应对应的植物器官短标签（用于舞台实时提示与测试） */
  label: string
  /** 本次反应是否真的带动了部件运动（无动于衷为 false，保持纹丝不动） */
  active: boolean
}

export const RIG_SPECS: Record<PetId, RigSpec> = {
  molan: {
    petId: 'molan',
    organ: 'cactus',
    face: { x: 0.062, y: 0.587, z: 0.128, scale: 1.17 },
    organAnchor: [-0.02, 0.935, 0.05],
    colors: { main: '#f28aa8', light: '#ffd3df', dark: '#3f8676', glow: '#ffe3ea' }
  },
  kuikui: {
    petId: 'kuikui',
    organ: 'sunflower',
    face: { x: 0.006, y: 0.676, z: 0.115, scale: 1.32 },
    organAnchor: [0.0, 0.95, 0.05],
    colors: { main: '#f6b83c', light: '#ffe59a', dark: '#b9832e', glow: '#fff3c4' }
  },
  niangao: {
    petId: 'niangao',
    organ: 'clover',
    face: { x: -0.104, y: 0.658, z: 0.12, scale: 1.24 },
    organAnchor: [-0.107, 0.95, 0.04],
    colors: { main: '#58ad78', light: '#b7e4b0', dark: '#2f6b47', glow: '#dcf6d2' }
  },
  natie: {
    petId: 'natie',
    organ: 'strawberry',
    face: { x: -0.012, y: 0.707, z: 0.135, scale: 1.28 },
    organAnchor: [0.12, 0.9, 0.1],
    colors: { main: '#e8566c', light: '#ffb3b8', dark: '#a83245', glow: '#ffe0e4' }
  },
  xiaojin: {
    petId: 'xiaojin',
    organ: 'sprout',
    face: { x: 0.001, y: 0.637, z: 0.133, scale: 1.28 },
    organAnchor: [0.0, 0.955, 0.035],
    colors: { main: '#b8d86d', light: '#e4efc4', dark: '#718c4d', glow: '#f2f9d8' }
  },
  tengteng: {
    petId: 'tengteng',
    organ: 'ivy',
    face: { x: 0.012, y: 0.63, z: 0.135, scale: 1.33 },
    organAnchor: [0.015, 0.945, 0.035],
    vineAnchor: [0.205, 0.475, 0.13],
    colors: { main: '#6fbf7c', light: '#bfe0b0', dark: '#3e7a50', glow: '#dff6c8' }
  },
  yuanbao: {
    petId: 'yuanbao',
    organ: 'pine',
    face: { x: 0.038, y: 0.641, z: 0.119, scale: 1.24 },
    organAnchor: [0.02, 0.945, 0.04],
    colors: { main: '#4f8a58', light: '#a9d6a6', dark: '#2f5e3b', glow: '#e7d3a8' }
  },
  naonao: {
    petId: 'naonao',
    organ: 'mushroom',
    face: { x: -0.014, y: 0.673, z: 0.11, scale: 1.24 },
    organAnchor: [0.0, 0.95, 0.03],
    colors: { main: '#e85c5c', light: '#ffe9a8', dark: '#a83c3c', glow: '#fff2b8' }
  }
}

export const ORGAN_NAMES: Record<OrganKind, string> = {
  cactus: '仙人掌尖刺与粉花',
  sunflower: '向日葵花瓣与花盘',
  clover: '四片心形叶',
  strawberry: '草莓发饰与绿叶',
  sprout: '两片嫩芽叶',
  ivy: '细藤与心形叶',
  pine: '松果与松针枝',
  mushroom: '伞盖与发光孢子'
}

/** 14 种反应在当前物种上的植物器官表现（与规则表中的 plant 描述一一呼应，但更短、可上屏） */
export const ORGAN_LABELS: Record<OrganKind, Record<ReactionKind, string>> = {
  cactus: {
    resist: '尖刺骤然后压绷紧，顶生粉花合拢',
    comply: '尖刺服帖收下，顶生粉花张开',
    indifferent: '尖刺与顶生粉花纹丝不动',
    eyeRoll: '刺尖往后一压，顶生粉花半合',
    avoid: '尖刺缩着往后压，粉花合上',
    anxious: '尖刺轻轻发颤，粉花半开',
    conditional: '顶生粉花一下张开，刺尖发亮',
    tease: '粉花一鼓一鼓，刺尖得意地翘',
    tsundere: '尖刺悄悄服帖，粉花微张一线',
    tiredComply: '尖刺软软垂下，粉花半垂',
    tentative: '一根软刺尖先探出去，粉花微张',
    reluctant: '尖刺半收，粉花不情不愿地半合',
    closeComply: '尖刺全收，粉花贴近你绽开',
    fulfilled: '粉花完全张开，刺尖轻快轻颤'
  },
  sunflower: {
    resist: '金色花瓣向后收，花盘压低',
    comply: '金色花瓣张开，花盘轻颤',
    indifferent: '花瓣与花盘纹丝不动',
    eyeRoll: '花瓣半收，花盘不动声色',
    avoid: '花瓣缩成一圈，花盘垂下去',
    anxious: '花瓣小幅张开又合，花盘直晃',
    conditional: '花瓣一下张满，花盘亮起来',
    tease: '花瓣乱颤，花盘跟着一点一点',
    tsundere: '花瓣只肯张一半，花盘别开',
    tiredComply: '花瓣软软下垂，花盘微沉',
    tentative: '花瓣试探着张开一两片',
    reluctant: '花瓣慢半拍地半开',
    closeComply: '花瓣舒展贴近，花盘轻蹭',
    fulfilled: '花瓣完全张满，花盘轻快地颤'
  },
  clover: {
    resist: '四片心形叶合拢护住自己',
    comply: '四片心形叶舒展开',
    indifferent: '四片心形叶纹丝不动',
    eyeRoll: '叶缘微卷，纹丝不动',
    avoid: '四片心形叶合紧，转身挪开',
    anxious: '心形叶轻轻打颤，叶尖缩着',
    conditional: '四片心形叶一下摊开',
    tease: '心形叶一开一合地逗你',
    tsundere: '一片叶尖探出来，其余三片不动',
    tiredComply: '四片心形叶低低垂着',
    tentative: '一片叶尖探出去，其余三片稳着',
    reluctant: '心形叶慢吞吞半开',
    closeComply: '四片心形叶舒舒服服摊开',
    fulfilled: '四片心形叶摊平，叶面泛柔光'
  },
  strawberry: {
    resist: '草莓发饰与绿叶往后一缩',
    comply: '草莓发饰轻晃，绿叶舒展开',
    indifferent: '草莓发饰安静挂着，绿叶不动',
    eyeRoll: '草莓发饰一抖，绿叶轻颤',
    avoid: '草莓发饰藏到发侧，绿叶合拢',
    anxious: '草莓发饰抖个不停，绿叶发紧',
    conditional: '草莓发饰一下翘起，绿叶张开',
    tease: '草莓发饰蹦跳，绿叶跟着抖',
    tsundere: '草莓发饰轻晃一下，绿叶半展',
    tiredComply: '绿叶低垂，草莓发饰微沉',
    tentative: '草莓发饰探出半寸，绿叶轻张',
    reluctant: '草莓发饰不情愿地一抖',
    closeComply: '草莓发饰贴过去，绿叶舒展',
    fulfilled: '草莓发饰欢快地晃，绿叶摊开'
  },
  sprout: {
    resist: '两片嫩芽叶唰地合拢护住头',
    comply: '两片嫩芽叶舒展开',
    indifferent: '两片嫩芽叶纹丝不动',
    eyeRoll: '芽叶半合，叶尖轻轻一颤',
    avoid: '两片嫩芽叶唰地合紧，缩到花盆后',
    anxious: '嫩芽叶合了又张，轻轻发抖',
    conditional: '两片嫩芽叶一下张满',
    tease: '两片嫩芽叶一开一合地晃',
    tsundere: '芽叶只肯张开一条缝',
    tiredComply: '两片嫩芽叶耷拉下来',
    tentative: '芽叶先合后张，探出一点叶尖',
    reluctant: '两片嫩芽叶磨磨蹭蹭半开',
    closeComply: '两片嫩芽叶完全舒展，蹭你的手',
    fulfilled: '两片嫩芽叶张开，轻快地摆'
  },
  ivy: {
    resist: '细藤缩回腕边，心形叶合拢',
    comply: '心形叶舒展，细藤轻轻缠上来',
    indifferent: '心形叶安静垂着，细藤不动',
    eyeRoll: '细藤缩在腕边，叶片半合',
    avoid: '细藤松开缩回，心形叶合拢',
    anxious: '细藤先缠上去，心形叶轻颤',
    conditional: '心形叶一下张开，细藤伸得笔直',
    tease: '细藤甩来甩去，心形叶跟着晃',
    tsundere: '细藤悄悄探出去，叶片半展',
    tiredComply: '细藤软软垂着，心形叶低垂',
    tentative: '细藤试探着往前伸',
    reluctant: '细藤慢半拍伸出一小截',
    closeComply: '细藤一圈圈缠上，心形叶贴过去',
    fulfilled: '细藤舒展，心形叶欢快地晃'
  },
  pine: {
    resist: '松针枝向后压，松果缩回去',
    comply: '松果轻晃，松针枝舒展',
    indifferent: '松果与松针枝纹丝不动',
    eyeRoll: '松果不动，松针枝懒得抬',
    avoid: '松针枝贴回头侧，松果藏起来',
    anxious: '松果乱晃，松针枝跟着抖',
    conditional: '松果和松针枝一下竖起来',
    tease: '松果一弹一弹，松针枝乱晃',
    tsundere: '松果歪了歪，松针枝轻动',
    tiredComply: '松针枝垂下来，松果微沉',
    tentative: '松果探出一点，松针轻张',
    reluctant: '松果慢慢晃一下',
    closeComply: '松果贴过去，松针枝舒展',
    fulfilled: '松果与松针枝欢快地晃'
  },
  mushroom: {
    resist: '伞盖压低，发光孢子缩回去',
    comply: '伞盖圆润发亮，孢子轻轻飘',
    indifferent: '伞盖与发光孢子纹丝不动',
    eyeRoll: '伞盖不动，孢子光往下沉',
    avoid: '伞盖耷拉下来，孢子躲回伞下',
    anxious: '孢子怯怯地绕着伞盖边转',
    conditional: '伞盖一下鼓圆，孢光亮起来',
    tease: '伞盖一鼓，发光孢子围着你转圈',
    tsundere: '伞盖轻轻一鼓，孢子只绕半圈',
    tiredComply: '伞盖垂着，孢子光暗下去',
    tentative: '伞盖微微抬起，飘出几粒孢子',
    reluctant: '伞盖不情愿地一鼓',
    closeComply: '伞盖暖暖发亮，孢子贴着你转',
    fulfilled: '伞盖圆鼓鼓，孢子欢快飞一圈'
  }
}

export interface FaceLayerSpec {
  eye: FaceEyeStyle
  brow: FaceBrowStyle
  mouth: FaceMouthStyle
  /** 单眼：一只眼眨起 / 眯起；wink 用于 game 挑衅 */
  wink?: boolean
  /** 翻白眼时眼球上翻 + 侧瞥幅度（0..1），驱动逐帧滚动 */
  roll?: boolean
  extras: ('anger' | 'sweat' | 'tear' | 'spark' | 'heart' | 'zzz' | 'blush' | 'glance')[]
}

/** 每种反应的面部表情规格；翻白眼使用真实眼球上翻、上眼睑压下与侧瞥 */
export const FACE_LAYERS: Record<ReactionKind, FaceLayerSpec> = {
  resist: { eye: 'angry', brow: 'angry', mouth: 'frown', extras: ['anger'] },
  comply: { eye: 'sparkle', brow: 'soft', mouth: 'smile', extras: ['blush'] },
  indifferent: { eye: 'half', brow: 'flat', mouth: 'flat', extras: [] },
  eyeRoll: { eye: 'roll', brow: 'sly', mouth: 'frown', roll: true, extras: ['glance'] },
  avoid: { eye: 'wide', brow: 'worried', mouth: 'smallO', extras: ['sweat'] },
  anxious: { eye: 'sparkle', brow: 'worried', mouth: 'wobble', extras: ['tear'] },
  conditional: { eye: 'sparkle', brow: 'raised', mouth: 'bigSmile', extras: ['spark'] },
  tease: { eye: 'wink', brow: 'raised', mouth: 'smirk', wink: true, extras: ['spark'] },
  tsundere: { eye: 'half', brow: 'sly', mouth: 'pout', extras: ['blush'] },
  tiredComply: { eye: 'droop', brow: 'soft', mouth: 'yawn', extras: ['zzz'] },
  tentative: { eye: 'sparkle', brow: 'worried', mouth: 'wobble', extras: ['sweat'] },
  reluctant: { eye: 'sly', brow: 'sly', mouth: 'wobble', extras: [] },
  closeComply: { eye: 'happy', brow: 'soft', mouth: 'bigSmile', extras: ['heart', 'blush'] },
  fulfilled: { eye: 'happy', brow: 'soft', mouth: 'laugh', extras: ['spark'] }
}

export const IDLE_FACE: FaceLayerSpec = { eye: 'normal', brow: 'soft', mouth: 'smile', extras: [] }

interface OrganTarget {
  open: number
  droop: number
  lift: number
  shake: number
  vine: number
  spores: number
  glow: number
  weight: number
}

const TARGETS: Record<ReactionKind, OrganTarget> = {
  resist: { open: 0.04, droop: 0.32, lift: -0.55, shake: 1.0, vine: 0.12, spores: 0.15, glow: 0.32, weight: 1 },
  comply: { open: 0.92, droop: 0.05, lift: 0.45, shake: 0.2, vine: 0.85, spores: 0.55, glow: 0.75, weight: 1 },
  indifferent: { open: 0.52, droop: 0.22, lift: 0, shake: 0, vine: 0.45, spores: 0.25, glow: 0.35, weight: 0.08 },
  eyeRoll: { open: 0.38, droop: 0.25, lift: -0.1, shake: 0.45, vine: 0.35, spores: 0.2, glow: 0.38, weight: 1 },
  avoid: { open: 0.0, droop: 0.75, lift: -0.85, shake: 0.5, vine: 0.05, spores: 0.1, glow: 0.25, weight: 1 },
  anxious: { open: 0.82, droop: 0.1, lift: 0.35, shake: 0.8, vine: 1.0, spores: 0.5, glow: 0.6, weight: 1 },
  conditional: { open: 1.0, droop: 0.0, lift: 0.95, shake: 0.25, vine: 0.6, spores: 0.5, glow: 1.0, weight: 1 },
  tease: { open: 0.9, droop: 0.05, lift: 0.85, shake: 0.95, vine: 0.85, spores: 1.0, glow: 0.85, weight: 1 },
  tsundere: { open: 0.62, droop: 0.12, lift: 0.12, shake: 0.25, vine: 0.65, spores: 0.35, glow: 0.55, weight: 1 },
  tiredComply: { open: 0.42, droop: 0.9, lift: -0.25, shake: 0.15, vine: 0.5, spores: 0.25, glow: 0.4, weight: 1 },
  tentative: { open: 0.5, droop: 0.12, lift: 0.18, shake: 0.2, vine: 0.7, spores: 0.35, glow: 0.5, weight: 1 },
  reluctant: { open: 0.32, droop: 0.25, lift: -0.1, shake: 0.3, vine: 0.3, spores: 0.3, glow: 0.35, weight: 1 },
  closeComply: { open: 1.0, droop: 0.0, lift: 0.55, shake: 0.2, vine: 1.0, spores: 0.65, glow: 0.95, weight: 1 },
  fulfilled: { open: 1.0, droop: 0.0, lift: 0.8, shake: 0.4, vine: 0.8, spores: 0.9, glow: 0.9, weight: 1 }
}

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.min(1, Math.max(0, v))
}

/** 状态基线：心情/精力好时叶片花瓣更挺立，低落或疲惫时低垂 */
export function baselineOrgan(stats: Stats, time: number): Pick<OrganPose, 'open' | 'droop' | 'lift' | 'shake' | 'vine' | 'spores' | 'glow' | 'pulse'> {
  const mood = clamp01(stats.mood / 100)
  const energy = clamp01(stats.energy / 100)
  return {
    open: clamp01(0.52 + 0.3 * (mood - 0.5) + 0.18 * (energy - 0.5)),
    droop: clamp01(0.55 - 0.42 * energy + 0.18 * (0.5 - mood)) * 0.62,
    lift: 0.04 * Math.sin(time * 1.15),
    shake: 0.06 * Math.sin(time * 0.9 + 0.4),
    vine: clamp01(0.42 + 0.28 * energy + 0.1 * Math.sin(time * 1.1)),
    spores: clamp01(0.22 + 0.55 * energy + 0.06 * Math.sin(time * 1.7)),
    glow: clamp01(0.28 + 0.5 * mood + 0.05 * Math.sin(time * 1.9)),
    pulse: 0.5 + 0.5 * Math.sin(time * 2.2)
  }
}

/**
 * 计算当前帧的植物器官姿态。
 * - reaction=null：待机，仅随状态（心情/精力）做轻微挺立/下垂变化
 * - reaction 非空：p 为 0→1 的表演进度，前半段做动作、后半段回落，所以用 sin(πp) 包络
 * - indifferent（无动于衷）：所有部件保持近乎静止（weight 0.08，且不施加抖动）
 */
export function computeOrganPose(
  petId: PetId,
  reaction: ReactionKind | null,
  progress: number,
  time: number,
  stats: Stats
): OrganPose {
  const spec = RIG_SPECS[petId]
  const base = baselineOrgan(stats, time)
  if (!reaction) {
    return {
      face: null,
      ...base,
      label: `${ORGAN_NAMES[spec.organ]}待机`,
      active: false
    }
  }
  const tgt = TARGETS[reaction]
  const p = clamp01(progress)
  const env = Math.sin(Math.PI * p)
  const w = env * tgt.weight
  const shakeWave = Math.sin(p * Math.PI * 4) * env
  const isStill = reaction === 'indifferent'
  const idleAmp = isStill ? 0.1 : 0.35
  const pose: OrganPose = {
    face: reaction,
    open: clamp01(base.open * (1 - w) + tgt.open * w),
    droop: clamp01(base.droop * (1 - w) + tgt.droop * w),
    lift: base.lift * idleAmp * (1 - w) + tgt.lift * env,
    shake: base.shake * idleAmp * (1 - w) + (isStill ? 0 : tgt.shake * shakeWave),
    vine: clamp01(base.vine * (1 - w) + tgt.vine * w),
    spores: clamp01(base.spores * (1 - w) + tgt.spores * w),
    glow: clamp01(base.glow * (1 - w) + tgt.glow * w),
    pulse: 0.5 + 0.5 * Math.sin(time * 2.4 + p * Math.PI * 2),
    label: ORGAN_LABELS[spec.organ][reaction],
    active: !isStill
  }
  return pose
}

/** 舞台右下角实时提示用：中文器官名 + 当前反应器官表现 */
export function organLabelFor(petId: PetId, reaction: ReactionKind | null): string {
  const spec = RIG_SPECS[petId]
  return reaction ? ORGAN_LABELS[spec.organ][reaction] : `${ORGAN_NAMES[spec.organ]}待机`
}

/** 规范化的表情层尺寸（模型高度为 1 时的世界坐标，再乘 scale） */
export function facePlaneSize(spec: RigSpec): { width: number; height: number } {
  return { width: 0.25 * spec.face.scale, height: 0.1875 * spec.face.scale }
}
