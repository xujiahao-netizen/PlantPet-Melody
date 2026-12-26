/**
 * 宠物渲染器 v2：Q 版治愈系小花园（纯 Canvas2D 程序化绘制，零素材依赖）。
 *
 * 支持 8 个物种：
 *   leaf 叶灵 / flower 向日葵团子 / sapling 松树苗苗 / mushroom 发光蘑菇崽
 *   sprout 小豆芽 / berry 小莓果 / clover 四叶草 / cactus 仙人掌宝宝
 *
 * 视觉升级要点：
 *   - 大头圆身 + 水润双高光大眼 + 腮红 + "ω" 小猫嘴 + 小短手小短脚
 *   - 柔光渐变、高光斑、环境辉光与地面接触阴影
 *   - 小花园草地背景（离屏缓存，换肤时重建）
 *   - 每只宠物独立相位/眨眼/情绪，支持大号（精细）与迷你号（轻量）共用一套画法
 *
 * 绘制顺序：草地背景 → 每只宠物 [投影 → 柔光 → 身体 → 五官 → 装饰]
 */

import type { PetConfig } from '../../shared/types'
import type { PetId, PetProfile, ReactionKind, Stats } from './plant/core/types'

export type PetSpecies =
  | 'leaf' | 'flower' | 'sapling' | 'mushroom'
  | 'sprout' | 'berry' | 'clover' | 'cactus'

export interface PetDef {
  id: string
  name: string
  species: PetSpecies
  palette: Record<string, string>
}

/** 单只宠物一帧的绘制数据（由 pet.ts 计算） */
/** 植物系规则驱动的部件表演视图（由 src/pet/plant/session.ts 提供） */
export interface PlantDrawInfo {
  petId: PetId
  reaction: ReactionKind | null
  progress: number
  profile: PetProfile
  stats: Stats
}

export interface PetDraw {
  def: PetDef
  /** 地面接触点 x（画布逻辑坐标） */
  x: number
  /** 地面接触点 y */
  y: number
  /** 跳跃 / 被拎起时离地高度（像素） */
  lift: number
  scale: number
  /** 整体倾斜弧度（摇摆 / 拖拽） */
  tilt: number
  /** 呼吸/挤压：1 = 原始，>1 纵向拉伸，<1 压扁 */
  breath: number
  /** 眼睛开合 0..1 */
  eyeOpen: number
  /** 闭眼表情：smile = 开心弯弯眼，sleep = 睡着 */
  closedMode: 'none' | 'smile' | 'sleep'
  /** 开心/害羞 0..1：影响腮红、舌头 */
  happy: number
  /** 视线 -1..1 */
  gazeX: number
  gazeY: number
  /** 发光强度 0..1 */
  glow: number
  /** 动画相位偏移 */
  phase: number
  /** 整体透明度 */
  alpha: number
  /** 是否被鼠标悬停（被互动时 3D 待机动作暂停） */
  hovering?: boolean
  /** 是否被拖拽中（被互动时 3D 待机动作暂停） */
  dragging?: boolean
  /** 是否在睡觉（3D 待机动作切为发呆/打盹） */
  sleeping?: boolean
  /** 植物系规则引擎：当前反应 + 状态（驱动 3D 表情层与植物器官部件） */
  plant?: PlantDrawInfo
}

export interface GardenEnv {
  time: number
  skinAccent: string
}

const TAU = Math.PI * 2

export class PetRenderer {
  private ctx: CanvasRenderingContext2D
  private w: number
  private h: number
  private cfg: PetConfig
  private skinTint = '#FFFFFF'
  private skinAccent = '#F7B7C4'
  private ground: HTMLCanvasElement | null = null
  /** 画布超采样倍率（ctx 当前变换的缩放系数）：离屏草地缓存也按同样倍率绘制，保证不发糊 */
  private ss = 1

  constructor(ctx: CanvasRenderingContext2D, width: number, height: number, cfg: PetConfig) {
    this.ctx = ctx
    this.w = width
    this.h = height
    this.cfg = cfg
    const m = ctx.getTransform ? ctx.getTransform() : null
    this.ss = Math.max(1, m && m.a ? m.a : 1)
    if (cfg.skins[0]) {
      this.skinTint = cfg.skins[0].palette.tint
      this.skinAccent = cfg.skins[0].palette.accent
    }
  }

  setSkin(skinId: string): void {
    const skin = this.cfg.skins.find((s) => s.id === skinId)
    if (skin) {
      this.skinTint = skin.palette.tint
      this.skinAccent = skin.palette.accent
      this.ground = null
    }
  }

  /** 画整个花园：草地 + 全部宠物（调用方保证 pets 已按 y 从远到近排序） */
  draw(pets: PetDraw[], env: GardenEnv): void {
    const ctx = this.ctx
    ctx.clearRect(0, 0, this.w, this.h)
    ctx.drawImage(this.ensureGround(), 0, 0, this.w, this.h)
    for (const pet of pets) this.drawPet(pet, env)
  }

  /** 单宠模式：透明背景上只画一只（无草地），用于"单独拿出来用"的独立小窗 */
  drawSolo(pet: PetDraw, env: GardenEnv): void {
    const ctx = this.ctx
    ctx.clearRect(0, 0, this.w, this.h)
    this.drawPet(pet, env)
  }

  // -------------------------------------------------------------------------
  // 草地背景（离屏缓存）
  // -------------------------------------------------------------------------
  private ensureGround(): HTMLCanvasElement {
    if (this.ground) return this.ground
    const W = this.w
    const H = this.h
    const c = document.createElement('canvas')
    const ss = this.ss
    c.width = Math.round(W * ss)
    c.height = Math.round(H * ss)
    const g = c.getContext('2d')!
    g.setTransform(ss, 0, 0, ss, 0, 0)
    const accent = this.skinAccent
    const tint = this.skinTint

    // —— 远山缓坡（半透明淡绿，更清透）——
    const far = g.createLinearGradient(0, 238, 0, H)
    far.addColorStop(0, 'rgba(210, 236, 196, 0.0)')
    far.addColorStop(0.35, 'rgba(198, 231, 184, 0.24)')
    far.addColorStop(0.7, 'rgba(182, 220, 166, 0.36)')
    far.addColorStop(1, 'rgba(172, 212, 156, 0.0)')
    g.fillStyle = far
    g.beginPath()
    g.moveTo(0, 280)
    g.bezierCurveTo(W * 0.16, 246, W * 0.30, 262, W * 0.46, 252)
    g.bezierCurveTo(W * 0.62, 242, W * 0.74, 268, W * 0.88, 256)
    g.bezierCurveTo(W * 0.94, 250, W * 0.98, 258, W, 262)
    g.lineTo(W, H)
    g.lineTo(0, H)
    g.closePath()
    g.fill()

    // —— 晶莹草坪（果冻质感：青绿渐变 + 通透高光）——
    const near = g.createLinearGradient(0, 286, 0, H)
    near.addColorStop(0, 'rgba(206, 236, 188, 0.0)')
    near.addColorStop(0.16, 'rgba(190, 226, 170, 0.52)')
    near.addColorStop(0.55, 'rgba(166, 210, 145, 0.74)')
    near.addColorStop(1, 'rgba(140, 190, 124, 0.84)')
    g.fillStyle = near
    g.beginPath()
    g.moveTo(0, 312)
    g.bezierCurveTo(W * 0.12, 292, W * 0.24, 302, W * 0.38, 296)
    g.bezierCurveTo(W * 0.54, 289, W * 0.66, 306, W * 0.80, 298)
    g.bezierCurveTo(W * 0.90, 292, W * 0.97, 300, W, 303)
    g.lineTo(W, H)
    g.lineTo(0, H)
    g.closePath()
    g.fill()

    // 草坪顶部一条明亮的水润高光带（晶莹感关键）
    const sheen = g.createLinearGradient(0, 304, 0, 358)
    sheen.addColorStop(0, 'rgba(255,255,246,0.34)')
    sheen.addColorStop(0.25, 'rgba(236,255,224,0.16)')
    sheen.addColorStop(1, 'rgba(255,255,240,0)')
    g.fillStyle = sheen
    g.fillRect(0, 304, W, 54)

    // 固定种子随机
    let seed = 20261219 + (this.groundSeedShift)
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0xffffffff
    }

    // —— 小草簇（更绿更通透）——
    for (let i = 0; i < 46; i++) {
      const x = 40 + rnd() * (W - 80)
      const y = 306 + rnd() * 40
      const hgt = 6 + rnd() * 8
      g.strokeStyle = `rgba(104, 162, 90, ${0.26 + rnd() * 0.20})`
      g.lineWidth = 1.5
      g.lineCap = 'round'
      for (const d of [-2.2, 0, 2.2]) {
        g.beginPath()
        g.moveTo(x + d, y)
        g.quadraticCurveTo(x + d * 1.9, y - hgt * 0.55, x + d * 2.8, y - hgt)
        g.stroke()
      }
    }

    // —— 露珠闪光点（晶莹核心）：小亮点 + 十字星芒 ——
    const sparkleCount = 34
    for (let i = 0; i < sparkleCount; i++) {
      const x = 24 + rnd() * (W - 48)
      const y = 306 + rnd() * 50
      const r = 0.8 + rnd() * 1.6
      const a = 0.35 + rnd() * 0.5
      // 柔光点
      const dg = g.createRadialGradient(x, y, 0, x, y, r * 3)
      dg.addColorStop(0, `rgba(255,255,250,${a})`)
      dg.addColorStop(1, 'rgba(255,255,250,0)')
      g.fillStyle = dg
      g.beginPath()
      g.arc(x, y, r * 3, 0, TAU)
      g.fill()
      // 十字星芒（部分点）
      if (rnd() > 0.55) {
        g.strokeStyle = `rgba(255,255,252,${a * 0.9})`
        g.lineWidth = 0.9
        const arm = r * 2.6
        g.beginPath()
        g.moveTo(x - arm, y); g.lineTo(x + arm, y)
        g.moveTo(x, y - arm); g.lineTo(x, y + arm)
        g.stroke()
      }
    }

    // —— 小花 ——
    for (let i = 0; i < 22; i++) {
      const x = 30 + rnd() * (W - 60)
      const y = 300 + rnd() * 38
      const petalColor = i % 3 === 0 ? '#FFF9EC' : i % 3 === 1 ? accent : mix(accent, '#FFFFFF', 0.4)
      const r = 2.2 + rnd() * 1.5
      g.save()
      g.globalAlpha = 0.88
      g.fillStyle = petalColor
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * TAU + i
        g.beginPath()
        g.ellipse(x + Math.cos(a) * r * 1.35, y + Math.sin(a) * r * 1.1, r * 0.95, r * 0.72, a, 0, TAU)
        g.fill()
      }
      g.fillStyle = '#F7CF6B'
      g.beginPath()
      g.arc(x, y, r * 0.62, 0, TAU)
      g.fill()
      g.restore()
    }

    // —— 圆润小石头（带高光，晶莹）——
    for (let i = 0; i < 5; i++) {
      const x = 80 + rnd() * (W - 160)
      const y = 330 + rnd() * 16
      g.fillStyle = `rgba(214, 224, 210, ${0.55 + rnd() * 0.2})`
      g.beginPath()
      g.ellipse(x, y, 6 + rnd() * 5, 3.5 + rnd() * 2.5, 0, 0, TAU)
      g.fill()
      g.fillStyle = 'rgba(255,255,255,0.5)'
      g.beginPath()
      g.ellipse(x - 2, y - 1.5, 2.5 + rnd() * 1.5, 1.2, 0, 0, TAU)
      g.fill()
    }

    // —— 左右边缘渐隐 ——（先淡出背景，藤蔓在淡出后画，才能挂到上方）
    g.globalCompositeOperation = 'destination-in'
    const fade = g.createLinearGradient(0, 0, W, 0)
    fade.addColorStop(0, 'rgba(0,0,0,0)')
    fade.addColorStop(0.055, 'rgba(0,0,0,1)')
    fade.addColorStop(0.945, 'rgba(0,0,0,1)')
    fade.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = fade
    g.fillRect(0, 0, W, H)
    g.globalCompositeOperation = 'destination-out'
    const topFade = g.createLinearGradient(0, 196, 0, 288)
    topFade.addColorStop(0, 'rgba(0,0,0,1)')
    topFade.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = topFade
    g.fillRect(0, 0, W, 288)
    g.globalCompositeOperation = 'source-over'

    // ====================================================================
    // —— 垂挂藤蔓（精致版）：左右长藤 + 上方短藤，渐变藤条 / 心形叶脉 / 嫩芽 ——
    // ====================================================================

    // 一片精致藤叶：心形叶 + 中脉 + 侧脉 + 高光
    const vineLeaf = (x: number, y: number, ang: number, leaf: number, a: number) => {
      g.save()
      g.translate(x, y)
      g.rotate(ang)
      // 叶柄
      g.strokeStyle = `rgba(70, 122, 58, ${a * 0.9})`
      g.lineWidth = 1.6
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -leaf * 0.7); g.stroke()
      g.translate(0, -leaf * 0.7)
      // 叶身渐层（深→浅）
      const lg = g.createLinearGradient(0, 0, 0, -leaf)
      lg.addColorStop(0, `rgba(66, 126, 54, ${a})`)
      lg.addColorStop(1, `rgba(132, 186, 96, ${a})`)
      g.fillStyle = lg
      // 左半叶（心形）
      g.beginPath()
      g.moveTo(0, 0)
      g.bezierCurveTo(-leaf * 0.95, -leaf * 0.15, -leaf * 0.9, -leaf * 0.85, 0, -leaf)
      g.closePath()
      g.fill()
      // 右半叶
      g.beginPath()
      g.moveTo(0, 0)
      g.bezierCurveTo(leaf * 0.95, -leaf * 0.15, leaf * 0.9, -leaf * 0.85, 0, -leaf)
      g.closePath()
      g.fill()
      // 中脉
      g.strokeStyle = `rgba(214, 240, 184, ${a * 0.75})`
      g.lineWidth = 0.9
      g.beginPath(); g.moveTo(0, -leaf * 0.05); g.lineTo(0, -leaf * 0.92); g.stroke()
      // 侧脉
      g.lineWidth = 0.6
      for (const f of [0.32, 0.55, 0.76]) {
        const py = -leaf * f
        g.beginPath(); g.moveTo(0, py); g.quadraticCurveTo(-leaf * 0.3, py - leaf * 0.05, -leaf * 0.52, py - leaf * 0.16); g.stroke()
        g.beginPath(); g.moveTo(0, py); g.quadraticCurveTo(leaf * 0.3, py - leaf * 0.05, leaf * 0.52, py - leaf * 0.16); g.stroke()
      }
      g.restore()
    }

    // 一条垂挂藤蔓：根粗梢细、渐变、叶 + 嫩芽 + 卷须 + 偶尔小花
    const hangVine = (xTop: number, len: number, amp: number, thick: number, alpha: number, phase: number, seedOff: number) => {
      const px = (t: number) => xTop + amp * Math.sin(t / 58 + phase) + amp * 0.32 * Math.sin(t / 23 + phase * 1.7)
      // 主藤：分段画，根粗梢细 + 颜色渐变
      const seg = 5
      for (let t = 0; t < len; t += seg) {
        const r = t / len
        const w = thick * (1 - 0.58 * r)          // 根粗梢细
        // 由深到浅：根 (60,122,52) → 梢 (140,192,104)，带透明度
        const cr = Math.round(60 + (140 - 60) * r)
        const cg = Math.round(122 + (192 - 122) * r)
        const cb = Math.round(52 + (104 - 52) * r)
        g.strokeStyle = `rgba(${cr},${cg},${cb},${alpha * (1 - 0.15 * r)})`
        g.lineWidth = Math.max(1.2, w)
        g.lineCap = 'round'
        g.beginPath()
        g.moveTo(px(t), t)
        g.lineTo(px(Math.min(t + seg, len)), Math.min(t + seg, len))
        g.stroke()
      }
      // 藤条高光（一条细亮线）
      g.strokeStyle = `rgba(176, 220, 138, ${alpha * 0.55})`
      g.lineWidth = Math.max(0.8, thick * 0.2)
      g.beginPath()
      g.moveTo(px(0) - thick * 0.18, -4)
      for (let t = 0; t <= len; t += 5) g.lineTo(px(t) - thick * 0.18, t)
      g.stroke()

      // 沿藤的叶子（交替左右，越往下越小）
      let k = 0
      for (let t = 16; t < len - 12; t += 17) {
        const side = (k % 2 === 0) ? 1 : -1
        const scale = 1 - 0.35 * (t / len)
        const lx = px(t)
        vineLeaf(lx, t, side * 0.55, (8 + rnd() * 4) * scale, Math.min(1, alpha * (0.92 + rnd() * 0.12)))
        // 叶柄连到藤
        g.strokeStyle = `rgba(70,122,58,${alpha * 0.75})`
        g.lineWidth = 1.3
        g.beginPath(); g.moveTo(lx, t); g.lineTo(lx + side * 5, t - 7); g.stroke()
        k++
      }

      // 小花点缀（每藤 1~2 朵，五瓣）
      const flowerCount = len > 130 ? 2 : 1
      for (let f = 0; f < flowerCount; f++) {
        const t = len * (0.28 + 0.42 * f) + seedOff * 3
        if (t >= len - 10) continue
        const fx = px(t) + (f % 2 === 0 ? 7 : -7)
        const fy = t
        const fr = 3.4 + rnd() * 1.4
        g.fillStyle = `rgba(255, 248, 236, ${alpha * 0.95})`
        for (let p = 0; p < 5; p++) {
          const a = p / 5 * TAU
          g.beginPath()
          g.ellipse(fx + Math.cos(a) * fr * 0.85, fy + Math.sin(a) * fr * 0.85, fr * 0.62, fr * 0.5, a, 0, TAU)
          g.fill()
        }
        g.fillStyle = `rgba(${Math.round(250)}, ${Math.round(206)}, ${Math.round(110)}, ${alpha})`
        g.beginPath(); g.arc(fx, fy, fr * 0.42, 0, TAU); g.fill()
      }

      // 末端嫩芽（叶尖）+ 卷须
      const ex = px(len), ey = len
      vineLeaf(ex, ey, -0.3, 7, alpha * 0.95)
      g.strokeStyle = `rgba(84, 136, 64, ${alpha * 0.85})`
      g.lineWidth = Math.max(1, thick * 0.32)
      g.beginPath()
      const dir = rnd() > 0.5 ? 1 : -1
      for (let a = 0; a <= 11; a++) {
        const ang = a * 0.6
        const rr = 1.6 + a * 0.5
        const cx = ex + dir * Math.cos(ang) * rr
        const cy = ey + 6 + Math.sin(ang) * rr
        if (a === 0) g.moveTo(cx, cy); else g.lineTo(cx, cy)
      }
      g.stroke()
    }

    // 左右两边：长藤（缩短，不再垂到地面）
    hangVine(46, 186, 14, 12, 0.9, 0.3, 1)
    hangVine(W - 52, 172, 13, 11, 0.88, 1.4, 2)
    // 左右各一条更短的变化藤
    hangVine(104, 104, 9, 7, 0.72, 2.1, 3)
    hangVine(W - 120, 96, 8, 6.5, 0.7, 4.0, 4)

    // 上方短藤：更短，错落分布
    const shortX = [246, 428, 616, 808, 1004]
    shortX.forEach((x, i) => {
      hangVine(x, 40 + rnd() * 34, 6 + rnd() * 3, 5 + rnd() * 1.2, 0.7 + rnd() * 0.12, i * 1.1, i + 5)
    })
    void tint
    this.ground = c
    return c
  }

  private groundSeedShift = 0

  /** 换肤或换一批时刷新草地细节随机种子 */
  refreshGround(seedShift: number): void {
    this.groundSeedShift = seedShift
    this.ground = null
  }

  // -------------------------------------------------------------------------
  // 单只宠物
  // -------------------------------------------------------------------------
  private drawPet(p: PetDraw, env: GardenEnv): void {
    const ctx = this.ctx
    const t = env.time * 1.0 + p.phase
    const s = p.scale
    ctx.save()
    ctx.globalAlpha = p.alpha

    // —— 双层地面投影：外层柔和环境影 + 内层脚底接触影（随离地高度变淡变小）——
    const liftRatio = Math.min(1, p.lift / 150)
    const shScale = 1 - 0.28 * liftRatio
    const shAlpha = 1 - 0.45 * liftRatio
    ctx.save()
    ctx.translate(p.x, p.y + 3 * s)
    ctx.scale(1, 0.30)
    const shR = 46 * s * shScale
    const shGrad = ctx.createRadialGradient(0, 0, shR * 0.2, 0, 0, shR)
    shGrad.addColorStop(0, `rgba(40, 62, 36, ${0.30 * shAlpha})`)
    shGrad.addColorStop(0.65, `rgba(40, 62, 36, ${0.13 * shAlpha})`)
    shGrad.addColorStop(1, 'rgba(40, 62, 36, 0)')
    ctx.fillStyle = shGrad
    ctx.beginPath()
    ctx.arc(0, 0, shR, 0, TAU)
    ctx.fill()
    const contactR = 26 * s * (1 - 0.2 * liftRatio)
    const contactGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, contactR)
    contactGrad.addColorStop(0, `rgba(30, 48, 28, ${0.46 * shAlpha})`)
    contactGrad.addColorStop(1, 'rgba(30, 48, 28, 0)')
    ctx.fillStyle = contactGrad
    ctx.beginPath()
    ctx.arc(0, 0, contactR, 0, TAU)
    ctx.fill()
    ctx.restore()

    // 宠物本体
    ctx.save()
    ctx.translate(p.x, p.y - p.lift)
    ctx.rotate(p.tilt)
    ctx.scale(s * (1 + (1 - p.breath) * 0.45), s * p.breath)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'

    // 脚底环境遮蔽（AO）：身体底部一圈压扁的暗影，让小家伙"坐实"在草地上
    ctx.save()
    ctx.translate(0, -3)
    ctx.scale(1, 0.32)
    const aoGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 34)
    aoGrad.addColorStop(0, 'rgba(38, 58, 36, 0.24)')
    aoGrad.addColorStop(1, 'rgba(38, 58, 36, 0)')
    ctx.fillStyle = aoGrad
    ctx.beginPath()
    ctx.arc(0, 0, 34, 0, TAU)
    ctx.fill()
    ctx.restore()

    // 呼吸辉光：只在开心/被关注/听歌（glow 较高）时出现；
    // 低透明度径向渐变会在透明背景上暴露 8bit alpha 色带，这里提高整体不透明度并收紧边缘过渡
    if (p.glow > 0.12) {
      const auraR = 72 + Math.sin(t * 1.7) * 4
      const gc = p.def.palette.glow || '#FFF3C4'
      const a = 0.55 * p.glow
      const ag = ctx.createRadialGradient(0, -42, 6, 0, -42, auraR)
      ag.addColorStop(0, hexAlpha(gc, a))
      ag.addColorStop(0.5, hexAlpha(gc, a * 0.55))
      ag.addColorStop(0.78, hexAlpha(gc, a * 0.2))
      ag.addColorStop(0.93, hexAlpha(gc, a * 0.05))
      ag.addColorStop(1, hexAlpha(gc, 0))
      ctx.fillStyle = ag
      ctx.beginPath()
      ctx.arc(0, -42, auraR, 0, TAU)
      ctx.fill()
    }

    const C = p.def.palette
    const tint = this.skinTint
    const accent = this.skinAccent
    const face = {
      eyeOpen: p.eyeOpen, closed: p.closedMode, happy: p.happy,
      gx: p.gazeX, gy: p.gazeY, t
    }

    switch (p.def.species) {
      case 'leaf': this.drawLeaf(C, tint, accent, face, t); break
      case 'flower': this.drawFlower(C, tint, accent, face, t); break
      case 'sapling': this.drawSapling(C, tint, accent, face, t); break
      case 'mushroom': this.drawMushroom(C, tint, accent, face, t); break
      case 'sprout': this.drawSprout(C, tint, accent, face, t); break
      case 'berry': this.drawBerry(C, tint, accent, face, t); break
      case 'clover': this.drawClover(C, tint, accent, face, t); break
      case 'cactus': this.drawCactus(C, tint, accent, face, t); break
    }
    ctx.restore()
    ctx.restore()
  }

  // -------------------------------------------------------------------------
  // 植物拟人通用构件：二头身小可爱的身体 / 头顶嫩芽 / 叶瓣裙摆
  // -------------------------------------------------------------------------
  /**
   * 画二头身小可爱的短小躯干 + 叶瓣蓬蓬裙 + 短手短脚。
   * 头由各物种自己画（叶簇/花瓣/菌盖…），这里只画"脖子以下"。
   * @param cx 躯干中心 x（相对宠物原点）
   * @param top 裙腰高度（负值，向上）
   * @param skirtR 裙摆半径
   * @param petalCount 裙摆叶瓣数量
   * @param leaf 叶瓣颜色
   * @param leafDark 叶瓣描边/暗部
   * @param topColor 上衣颜色（奶白泡泡袖）
   * @param t 时间（摇摆）
   */
  private drawChibiBody(
    cx: number, top: number, skirtR: number, petalCount: number,
    leaf: string, leafDark: string, topColor: string, t: number
  ): void {
    const ctx = this.ctx
    // 短腿（圆头小脚，穿浅色鞋）
    ctx.fillStyle = mix(leafDark, '#8A6A3A', 0.25)
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(cx + s * skirtR * 0.34, -1.5, skirtR * 0.30, skirtR * 0.17, 0, 0, TAU)
      ctx.fill()
      ctx.fillStyle = '#FFF6EC'
      ctx.beginPath()
      ctx.ellipse(cx + s * skirtR * 0.36, -3.5, skirtR * 0.17, skirtR * 0.09, 0, 0, TAU)
      ctx.fill()
      ctx.fillStyle = mix(leafDark, '#8A6A3A', 0.25)
    }
    // 短手（圆头小手，从裙腰两侧伸出）
    const armSwing = Math.sin(t * 1.7 + cx) * 0.05
    for (const s of [-1, 1]) {
      ctx.save()
      ctx.translate(cx + s * skirtR * 0.88, top + skirtR * 0.28)
      ctx.rotate(s * (0.5 + armSwing))
      ctx.fillStyle = mix(leaf, '#FFFFFF', 0.12)
      ctx.strokeStyle = hexAlpha(leafDark, 0.28)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(s * 4, 0, skirtR * 0.34, skirtR * 0.2, 0, 0, TAU)
      ctx.fill(); ctx.stroke()
      ctx.restore()
    }
    // 叶瓣蓬蓬裙：一整圈连续的花瓣形裙摆（单一整体块，平涂 + 少量阴影），
    // 取代原先一片片分离的椭圆叶片拼贴，消除"碎块感"
    ctx.fillStyle = mix(leaf, '#FFFFFF', 0.1)
    ctx.strokeStyle = hexAlpha(leafDark, 0.55)
    ctx.lineWidth = 1.3
    ctx.beginPath()
    // 从左侧裙腰开始，绕一圈画花瓣形下摆
    const lobe = petalCount >= 6 ? 6 : petalCount
    const step = TAU / lobe
    ctx.moveTo(cx - skirtR * 0.55, top)
    for (let i = 0; i < lobe; i++) {
      const a0 = Math.PI + i * step
      const a1 = Math.PI + (i + 0.5) * step
      const a2 = Math.PI + (i + 1) * step
      const x0 = cx + Math.cos(a0) * skirtR * 0.5
      const y0 = top + Math.sin(a0) * skirtR * 0.5
      const px = cx + Math.cos(a1) * skirtR * 0.96
      const py = top + Math.sin(a1) * skirtR * 0.96
      const x2 = cx + Math.cos(a2) * skirtR * 0.5
      const y2 = top + Math.sin(a2) * skirtR * 0.5
      ctx.quadraticCurveTo(px, py, x2, y2)
    }
    ctx.closePath()
    ctx.fill(); ctx.stroke()
    // 裙摆下缘一条扁平深色阴影（同色相，非渐变）
    ctx.save()
    ctx.clip()
    ctx.fillStyle = hexAlpha(leafDark, 0.32)
    ctx.beginPath()
    ctx.ellipse(cx, top + skirtR * 0.62, skirtR * 0.72, skirtR * 0.4, 0, 0, TAU)
    ctx.fill()
    ctx.restore()
    // 奶白泡泡袖上衣（花瓣形领口，平涂）
    ctx.fillStyle = topColor
    ctx.strokeStyle = 'rgba(180, 160, 135, 0.4)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(cx - skirtR * 0.5, top + 1)
    ctx.quadraticCurveTo(cx - skirtR * 0.46, top - skirtR * 0.28, cx, top - skirtR * 0.3)
    ctx.quadraticCurveTo(cx + skirtR * 0.46, top - skirtR * 0.28, cx + skirtR * 0.5, top + 1)
    ctx.quadraticCurveTo(cx, top + skirtR * 0.12, cx - skirtR * 0.5, top + 1)
    ctx.closePath()
    ctx.fill(); ctx.stroke()
    // 胸前小花装饰（粉白花心）
    ctx.save()
    ctx.translate(cx, top - skirtR * 0.14)
    for (let p = 0; p < 5; p++) {
      ctx.rotate(TAU / 5)
      ctx.fillStyle = '#F7D2D0'
      ctx.beginPath()
      ctx.ellipse(0, -skirtR * 0.16, skirtR * 0.09, skirtR * 0.16, 0, 0, TAU)
      ctx.fill()
    }
    ctx.fillStyle = '#FFF176'
    ctx.beginPath()
    ctx.arc(0, 0, skirtR * 0.09, 0, TAU)
    ctx.fill()
    ctx.restore()
  }

  /**
   * 头部柔和立体感：在平涂脸圆上叠加"左上柔光 + 下巴柔和阴影"，
   * 让脸不显得一色到底，接近日系手绘的轻度明暗过渡（非生硬渐变）。
   */
  private shadeHead(cx: number, cy: number, r: number, dark: string, light: string): void {
    const ctx = this.ctx
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, TAU)
    ctx.clip()
    // 左上柔和主光（可感知但不生硬）
    const hl = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.48, 1, cx - r * 0.18, cy - r * 0.2, r * 1.25)
    hl.addColorStop(0, 'rgba(255,255,252,0.5)')
    hl.addColorStop(1, 'rgba(255,255,252,0)')
    ctx.fillStyle = hl
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
    // 下巴 / 右脸柔和阴影（同色相深色，柔和过渡）
    const sh = ctx.createRadialGradient(cx + r * 0.15, cy + r * 0.55, 1, cx + r * 0.1, cy + r * 0.42, r * 1.3)
    sh.addColorStop(0, hexAlpha(dark, 0.28))
    sh.addColorStop(0.6, hexAlpha(dark, 0.12))
    sh.addColorStop(1, hexAlpha(dark, 0))
    ctx.fillStyle = sh
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
    ctx.restore()
  }

  /**
   * 统一「整体发块」绘制：单一连续的蘑菇头/波波头发块 + 波浪下沿 + 连续暖褐描边。
   * 这是"精致感"的核心——用一整块连续色块取代原先的一圈小圆点/碎发拼贴。
   * @param cx/cy 头部圆心
   * @param r 头部半径
   * @param hairColor 发块主色（平涂）
   * @param hairDark 发块阴影色（同色相深色，仅作 1 块扁平阴影）
   * @param hairLight 发块高光色
   * @param shape 发块形状
   * @param t 时间
   */
  private drawHairBlock(
    cx: number, cy: number, r: number,
    hairColor: string, hairDark: string, hairLight: string,
    shape: 'mushroom' | 'bob' | 'spiky', t: number, ink = '#7A5A48'
  ): void {
    const ctx = this.ctx
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'

    if (shape === 'spiky') {
      // 上翘短刺发：顶部一圈圆润的波浪鼓包（参考"羞芽绵绵"的大波浪发块边缘），
      // 底部仍是连续发际线，整体仍是一整块连续色块
      ctx.fillStyle = hairColor
      ctx.strokeStyle = ink
      ctx.lineWidth = 1.6
      ctx.beginPath()
      const bump = 6
      const topR = r * 1.15
      ctx.moveTo(cx - r * 1.04, cy - r * 0.14)
      for (let i = 0; i < bump; i++) {
        const a0 = Math.PI + (i / bump) * Math.PI
        const a1 = Math.PI + ((i + 0.5) / bump) * Math.PI
        const a2 = Math.PI + ((i + 1) / bump) * Math.PI
        // 用二次曲线连接相邻两个低谷之间的圆润鼓包（中点顶起）
        const low1x = cx + Math.cos(a0) * r * 1.04
        const low1y = cy + Math.sin(a0) * r * 0.14
        const px = cx + Math.cos(a1) * topR
        const py = cy + Math.sin(a1) * topR
        const low2x = cx + Math.cos(a2) * r * 1.04
        const low2y = cy + Math.sin(a2) * r * 0.14
        ctx.quadraticCurveTo(px, py, low2x, low2y)
      }
      ctx.quadraticCurveTo(cx + r * 0.5, cy + r * 0.34, cx, cy + r * 0.42)
      ctx.quadraticCurveTo(cx - r * 0.5, cy + r * 0.34, cx - r * 1.04, cy - r * 0.14)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.save()
      ctx.clip()
      ctx.fillStyle = hexAlpha(hairDark, 0.5)
      ctx.beginPath()
      ctx.ellipse(cx, cy + r * 0.34, r * 1.1, r * 0.3, 0, 0, TAU)
      ctx.fill()
      ctx.restore()
      ctx.strokeStyle = hexAlpha(hairLight, 0.9)
      ctx.lineWidth = r * 0.18
      ctx.beginPath()
      ctx.arc(cx, cy, r * 0.78, Math.PI * 1.15, Math.PI * 1.45)
      ctx.stroke()
      ctx.restore()
      return
    }

    // mushroom / bob：连续发块 + 波浪刘海
    const side = shape === 'bob' ? 0.94 : 1.0
    ctx.fillStyle = hairColor
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.moveTo(cx - r * side, cy - r * 0.1)
    ctx.quadraticCurveTo(cx - r * 1.18, cy + r * 0.32, cx - r * 0.62, cy + r * 0.46)
    ctx.quadraticCurveTo(cx - r * 0.16, cy + r * 0.5, cx, cy + r * 0.42)
    ctx.quadraticCurveTo(cx + r * 0.16, cy + r * 0.5, cx + r * 0.62, cy + r * 0.46)
    ctx.quadraticCurveTo(cx + r * 1.18, cy + r * 0.32, cx + r * side, cy - r * 0.1)
    ctx.quadraticCurveTo(cx + r * 1.12, cy - r * 1.02, cx + r * 0.34, cy - r * 1.06)
    ctx.quadraticCurveTo(cx, cy - r * 1.16, cx - r * 0.34, cy - r * 1.06)
    ctx.quadraticCurveTo(cx - r * 1.12, cy - r * 1.02, cx - r * side, cy - r * 0.1)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.save()
    ctx.clip()
    ctx.fillStyle = hexAlpha(hairDark, 0.42)
    ctx.beginPath()
    ctx.ellipse(cx, cy + r * 0.38, r * 1.05, r * 0.26, 0, 0, TAU)
    ctx.fill()
    ctx.fillStyle = hexAlpha(hairLight, 0.85)
    ctx.beginPath()
    ctx.ellipse(cx - r * 0.42, cy - r * 0.5, r * 0.3, r * 0.34, -0.4, 0, TAU)
    ctx.fill()
    ctx.restore()
    ctx.restore()
  }

  /** 头顶嫩芽：一对对称小叶 + 中间芽尖（植物拟人的标志性特征） */
  private drawBud(cx: number, topY: number, leaf: string, leafDark: string, t: number, s: number): void {
    const ctx = this.ctx
    ctx.save()
    ctx.translate(cx, topY)
    ctx.rotate(Math.sin(t * 2.0) * 0.05)
    // 茎
    ctx.strokeStyle = mix(leafDark, leaf, 0.3)
    ctx.lineWidth = 2.6 * s
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(0.5, -7 * s, 0, -12 * s)
    ctx.stroke()
    // 两片小叶
    for (const side of [-1, 1]) {
      ctx.save()
      ctx.translate(side * 5 * s, -9 * s)
      ctx.rotate(side * 0.55)
      const lg = ctx.createLinearGradient(0, 0, 0, -13 * s)
      lg.addColorStop(0, mix(leaf, leafDark, 0.2))
      lg.addColorStop(1, mix(leaf, '#FFFFFF', 0.25))
      ctx.fillStyle = lg
      ctx.strokeStyle = hexAlpha(leafDark, 0.3)
      ctx.lineWidth = 1 * s
      ctx.beginPath()
      ctx.ellipse(0, -6 * s, 5.5 * s, 8.5 * s, side * 0.35, 0, TAU)
      ctx.fill(); ctx.stroke()
      ctx.restore()
    }
    ctx.restore()
  }

  // -------------------------------------------------------------------------
  // 球面光照叠加：让扁平色块呈现体积感
  // -------------------------------------------------------------------------
  /**
   * 在给定椭圆范围内叠加一层球面光照：
   *   - 左上柔和高光（主光源）
   *   - 右下渐暗（背光面）
   *   - 底部暖色反射光（草地反上来的 bounce light）
   * 调用时务必在绘制五官(face)之前，避免把眼睛"打灰"。
   */
  private sphere(
    ctx: CanvasRenderingContext2D,
    cx: number, cy: number, rx: number, ry: number,
    light: string, dark: string, strength = 1
  ): void {
    ctx.save()
    ctx.beginPath()
    ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU)
    ctx.clip()
    // —— 1. 主光（左上）：更聚拢的柔光，塑造受光面 ——
    const hl = ctx.createRadialGradient(cx - rx * 0.44, cy - ry * 0.52, 1, cx - rx * 0.24, cy - ry * 0.24, rx * 1.30)
    hl.addColorStop(0, `rgba(255,255,250,${0.62 * strength})`)
    hl.addColorStop(0.42, `rgba(255,255,255,${0.18 * strength})`)
    hl.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = hl
    ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2)
    // —— 2. 背光面（右下）：由亮到暗的层次更分明 ——
    const sh = ctx.createLinearGradient(cx - rx * 0.36, cy - ry, cx + rx * 0.62, cy + ry)
    sh.addColorStop(0, hexAlpha(dark, 0))
    sh.addColorStop(0.48, hexAlpha(dark, 0.06 * strength))
    sh.addColorStop(0.8, hexAlpha(dark, 0.38 * strength))
    sh.addColorStop(1, hexAlpha(dark, 0.66 * strength))
    ctx.fillStyle = sh
    ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2)
    // —— 3. 边缘环境遮蔽：四周向内收的暗环（底部更重），让体积"鼓"起来 ——
    const rm = Math.min(rx, ry)
    const edge = ctx.createRadialGradient(cx - rx * 0.12, cy - ry * 0.18, rm * 0.52, cx, cy, Math.max(rx, ry) * 1.02)
    edge.addColorStop(0, hexAlpha(dark, 0))
    edge.addColorStop(0.62, hexAlpha(dark, 0))
    edge.addColorStop(0.84, hexAlpha(dark, 0.16 * strength))
    edge.addColorStop(0.96, hexAlpha(dark, 0.36 * strength))
    edge.addColorStop(1, hexAlpha(dark, 0.54 * strength))
    ctx.fillStyle = edge
    ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2)
    // —— 4. 底部反射光：草地暖光自下而上 ——
    const bl = ctx.createRadialGradient(cx + rx * 0.16, cy + ry * 0.95, 1, cx + rx * 0.1, cy + ry * 0.82, rx * 0.95)
    bl.addColorStop(0, hexAlpha(light, 0.50 * strength))
    bl.addColorStop(0.55, hexAlpha(light, 0.15 * strength))
    bl.addColorStop(1, hexAlpha(light, 0))
    ctx.fillStyle = bl
    ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2)
    // —— 5. 镜面高光：左上一枚倾斜的亮斑，像陶瓷/果冻玩具的光泽 ——
    if (rm > 12) {
      const gr = rm * 0.56
      ctx.save()
      ctx.translate(cx - rx * 0.44, cy - ry * 0.50)
      ctx.rotate(-0.55)
      ctx.scale(1, 0.56)
      const spec = ctx.createRadialGradient(0, 0, 0, 0, 0, gr)
      spec.addColorStop(0, `rgba(255,255,255,${0.86 * strength})`)
      spec.addColorStop(0.28, `rgba(255,255,250,${0.46 * strength})`)
      spec.addColorStop(0.62, `rgba(255,255,250,${0.12 * strength})`)
      spec.addColorStop(1, 'rgba(255,255,250,0)')
      ctx.fillStyle = spec
      ctx.beginPath()
      ctx.arc(0, 0, gr, 0, TAU)
      ctx.fill()
      ctx.restore()
      // 右下角一点反光小弧
      const gr2 = rm * 0.22
      const rim = ctx.createRadialGradient(cx + rx * 0.52, cy + ry * 0.42, 0, cx + rx * 0.52, cy + ry * 0.42, gr2)
      rim.addColorStop(0, hexAlpha(light, 0.34 * strength))
      rim.addColorStop(1, hexAlpha(light, 0))
      ctx.fillStyle = rim
      ctx.beginPath()
      ctx.arc(cx + rx * 0.52, cy + ry * 0.42, gr2, 0, TAU)
      ctx.fill()
    }
    ctx.restore()
  }

  // -------------------------------------------------------------------------
  // 通用五官
  // -------------------------------------------------------------------------
  private face(
    C: Record<string, string>,
    f: { eyeOpen: number; closed: 'none' | 'smile' | 'sleep'; happy: number; gx: number; gy: number; t: number },
    cx: number, cy: number, spread: number, size: number
  ): void {
    const ctx = this.ctx
    // 暖褐色细描边（参考日系 Q 版的手绘质感，取代生硬的深色勾线）
    const ink = C.ink || '#7A5A48'
    const blush = Math.max(0.3, f.happy) * (f.closed === 'sleep' ? 0.75 : 1)
    const cheekColor = C.cheek || '#F3B8AE'

    // —— 斜线腮红（漫画式斜排短线条，柔和晕染）——
    for (const side of [-1, 1]) {
      const bx = cx + side * spread * 1.55
      const by = cy + size * 0.9
      // 底部一团柔雾
      const bg = ctx.createRadialGradient(bx, by, 0, bx, by, size * 1.25)
      bg.addColorStop(0, hexAlpha(cheekColor, 0.5 * blush))
      bg.addColorStop(1, hexAlpha(cheekColor, 0))
      ctx.fillStyle = bg
      ctx.beginPath()
      ctx.ellipse(bx, by, size * 1.25, size * 0.72, 0, 0, TAU)
      ctx.fill()
      // 三条斜排短线（向脸颊内侧下方倾斜）
      ctx.strokeStyle = hexAlpha(cheekColor, 0.75 * blush)
      ctx.lineCap = 'round'
      ctx.lineWidth = Math.max(1, size * 0.12)
      for (let k = 0; k < 3; k++) {
        const ox = bx + side * (k - 1) * size * 0.3
        const oy = by - size * 0.1 + k * size * 0.22
        ctx.beginPath()
        ctx.moveTo(ox - side * size * 0.16, oy - size * 0.12)
        ctx.lineTo(ox + side * size * 0.16, oy + size * 0.12)
        ctx.stroke()
      }
    }

    // —— 眼睛：下垂无辜的超大圆眼 ——
    for (const side of [-1, 1]) {
      const ex = cx + side * spread
      const ey = cy
      if (f.eyeOpen > 0.1) {
        ctx.save()
        ctx.translate(ex + f.gx * size * 0.24, ey + f.gy * size * 0.18)
        ctx.scale(1, Math.max(0.1, f.eyeOpen))
        // 暖白眼白（外圈），外眼角下垂
        ctx.fillStyle = '#FFFDF6'
        ctx.strokeStyle = ink
        ctx.lineWidth = Math.max(1.1, size * 0.16)
        ctx.beginPath()
        ctx.moveTo(-size * 0.74, -size * 0.78)
        ctx.quadraticCurveTo(0, -size * 1.02, size * 0.74, -size * 0.78)
        ctx.quadraticCurveTo(size * 0.78, -size * 0.1, size * 0.66, size * 0.42)
        ctx.quadraticCurveTo(size * 0.34, size * 0.72, 0, size * 0.7)
        ctx.quadraticCurveTo(-size * 0.34, size * 0.72, -size * 0.66, size * 0.42)
        ctx.quadraticCurveTo(-size * 0.78, -size * 0.1, -size * 0.74, -size * 0.78)
        ctx.closePath()
        ctx.fill(); ctx.stroke()
        // 虹膜：上深下亮的绿棕渐变（呼应发色/物种）
        const iris = ctx.createLinearGradient(0, -size * 0.9, 0, size * 0.7)
        iris.addColorStop(0, mix(C.eye || '#4A3B2A', '#1F1A12', 0.3))
        iris.addColorStop(0.55, C.eye || '#4A3B2A')
        iris.addColorStop(1, mix(C.eye || '#4A3B2A', C.bodyLight || '#C8E0A0', 0.55))
        ctx.fillStyle = iris
        ctx.beginPath()
        ctx.ellipse(0, size * 0.02, size * 0.62, size * 0.72, 0, 0, TAU)
        ctx.fill()
        // 瞳孔深点
        ctx.fillStyle = '#241D14'
        ctx.beginPath()
        ctx.ellipse(0, size * 0.06, size * 0.3, size * 0.42, 0, 0, TAU)
        ctx.fill()
        // 下半虹膜柔光
        ctx.fillStyle = hexAlpha(C.bodyLight || '#C8E0A0', 0.4)
        ctx.beginPath()
        ctx.ellipse(0, size * 0.34, size * 0.3, size * 0.24, 0, 0, TAU)
        ctx.fill()
        // 大高光（左上泪滴）
        ctx.fillStyle = 'rgba(255,255,255,0.98)'
        ctx.beginPath()
        ctx.ellipse(-size * 0.22, -size * 0.34, size * 0.26, size * 0.32, -0.15, 0, TAU)
        ctx.fill()
        // 小高光（右上）
        ctx.fillStyle = 'rgba(255,255,255,0.9)'
        ctx.beginPath()
        ctx.arc(size * 0.22, -size * 0.18, size * 0.11, 0, TAU)
        ctx.fill()
        // 下眼睑水润反光
        ctx.fillStyle = 'rgba(255,255,255,0.55)'
        ctx.beginPath()
        ctx.arc(-size * 0.22, size * 0.42, size * 0.07, 0, TAU)
        ctx.fill()
        ctx.restore()
      } else if (f.closed === 'smile') {
        // 开心弯弯眼 ∩
        ctx.strokeStyle = ink
        ctx.lineCap = 'round'
        ctx.lineWidth = Math.max(1.6, size * 0.26)
        ctx.beginPath()
        ctx.arc(ex, ey + size * 0.28, size * 0.62, 1.08 * Math.PI, 1.92 * Math.PI)
        ctx.stroke()
      } else {
        // 睡着 / 眨眼：向下弯闭眼 ∪
        ctx.strokeStyle = ink
        ctx.lineCap = 'round'
        ctx.lineWidth = Math.max(1.3, size * 0.2)
        ctx.beginPath()
        ctx.arc(ex, ey - size * 0.06, size * 0.6, 0.12 * Math.PI, 0.88 * Math.PI)
        ctx.stroke()
      }
    }

    // —— 嘴巴：张开的小巧笑口（内深色 + 粉舌）——
    const my = cy + size * 0.98
    const mw = size * 0.6
    if (f.closed === 'sleep') {
      ctx.fillStyle = hexAlpha(ink, 0.8)
      ctx.beginPath()
      ctx.ellipse(cx, my + size * 0.08, mw * 0.3, mw * 0.24, 0, 0, TAU)
      ctx.fill()
    } else {
      // 张开的半圆小口
      ctx.fillStyle = '#8A4A42'
      ctx.beginPath()
      ctx.ellipse(cx, my + size * 0.06, mw * 0.42, mw * 0.34, 0, 0, TAU)
      ctx.fill()
      // 粉色小舌头
      ctx.fillStyle = '#F28C93'
      ctx.beginPath()
      ctx.ellipse(cx, my + size * 0.2, mw * 0.3, mw * 0.2, 0, 0, Math.PI)
      ctx.fill()
      // 舌头高光
      ctx.fillStyle = 'rgba(255,255,255,0.55)'
      ctx.beginPath()
      ctx.ellipse(cx - mw * 0.08, my + size * 0.22, mw * 0.08, mw * 0.05, 0, 0, TAU)
      ctx.fill()
      // 上唇弧
      ctx.strokeStyle = ink
      ctx.lineCap = 'round'
      ctx.lineWidth = Math.max(1.1, size * 0.14)
      ctx.beginPath()
      ctx.arc(cx, my, mw * 0.44, 0.1 * Math.PI, 0.9 * Math.PI)
      ctx.stroke()
    }
  }

  // -------------------------------------------------------------------------
  // 物种：叶灵（植物拟人：叶簇头发小精灵）
  // -------------------------------------------------------------------------
  private drawLeaf(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#5E9660'
    const light = C.bodyLight || '#BFE0B0'
    const body = C.body || '#8FC08A'
    const ink = C.ink || '#7A5A48'
    // 短小躯干 + 叶瓣蓬蓬裙 + 短手短脚
    this.drawChibiBody(0, -22, 26, 8, body, dark, '#F1F1E3', t)
    // 大圆头（平涂，扁平赛璐璐）
    ctx.fillStyle = mix(tint, light, 0.55)
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -46, 29, 0, TAU)
    ctx.fill(); ctx.stroke()
    // 脸部柔和立体感
    this.shadeHead(0, -46, 29, dark, light)
    // 整体发块（蘑菇头绿发）
    this.drawHairBlock(0, -46, 29, mix(tint, light, 0.15), dark, light, 'mushroom', t, ink)
    // 头顶嫩芽
    this.drawBud(0, -76, body, dark, t, 1)
    this.face(C, f, 0, -44, 13.2, 9.6)
  }

  // -------------------------------------------------------------------------
  // 物种：向日葵团子（植物拟人：花瓣发箍小太阳精灵）
  // -------------------------------------------------------------------------
  private drawFlower(C: Record<string, string>, tint: string, accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#D9A23E'
    const light = C.bodyLight || '#FFE3A3'
    const body = C.body || '#F4C86A'
    const ink = C.ink || '#7A5A48'
    // 短小躯干 + 花瓣裙 + 短手短脚（裙用花瓣色）
    this.drawChibiBody(0, -20, 25, 8, mix(body, accent, 0.3), dark, '#FFF6E8', t)
    // 大圆脸（平涂，奶油暖白）
    ctx.fillStyle = '#FFF6E0'
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -44, 29, 0, TAU)
    ctx.fill(); ctx.stroke()
    this.shadeHead(0, -44, 29, dark, light)
    // 整体发块（暖黄蘑菇头，单一连续色块）
    this.drawHairBlock(0, -44, 29, mix(body, light, 0.06), dark, light, 'mushroom', t, ink)
    // 头顶一朵简洁小花发饰（5 瓣，位于发块正中央，非一圈碎块）
    ctx.save()
    ctx.translate(0, -74)
    ctx.rotate(Math.sin(t * 1.6) * 0.08)
    for (let i = 0; i < 5; i++) {
      ctx.save()
      ctx.rotate((i / 5) * TAU)
      ctx.fillStyle = i % 2 === 0 ? mix(accent, '#FFFFFF', 0.2) : accent
      ctx.strokeStyle = hexAlpha(ink, 0.6)
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.ellipse(0, -7, 5, 8, 0, 0, TAU)
      ctx.fill(); ctx.stroke()
      ctx.restore()
    }
    ctx.fillStyle = '#FFE08A'
    ctx.strokeStyle = hexAlpha(ink, 0.6)
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(0, 0, 4.2, 0, TAU)
    ctx.fill(); ctx.stroke()
    ctx.restore()
    this.face(C, f, 0, -42, 13.0, 10.2)
  }

  // -------------------------------------------------------------------------
  // 物种：松树苗苗
  // -------------------------------------------------------------------------
  private drawSapling(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#4E8557'
    const light = C.bodyLight || '#A9D6A6'
    const body = C.body || '#7FB583'
    const ink = C.ink || '#7A5A48'
    // 短小躯干 + 松针裙 + 短手短脚
    this.drawChibiBody(0, -22, 25, 7, body, dark, '#F1F1E3', t)
    // 大圆脸（平涂）
    ctx.fillStyle = mix(body, light, 0.3)
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -46, 28, 0, TAU)
    ctx.fill(); ctx.stroke()
    this.shadeHead(0, -46, 28, dark, light)
    // 整体发块（深绿蘑菇头，松针感靠颜色表达，保持单一干净轮廓）
    this.drawHairBlock(0, -46, 28, mix(body, light, 0.12), dark, light, 'mushroom', t, ink)
    // 头顶小星星
    ctx.save()
    ctx.translate(0, -80)
    ctx.rotate(Math.sin(t * 2.2) * 0.18)
    ctx.fillStyle = '#FFF6C9'
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.1
    starPath(ctx, 0, 0, 5.2, 2.3, 5)
    ctx.fill(); ctx.stroke()
    ctx.restore()
    this.face(C, f, 0, -44, 12.8, 9.6)
  }

  // -------------------------------------------------------------------------
  // 物种：发光蘑菇崽（植物拟人：菌盖帽子小蘑菇精灵）
  // -------------------------------------------------------------------------
  private drawMushroom(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#C46E6C'
    const light = C.bodyLight || '#F7C1B8'
    const body = C.body || '#E8928C'
    const glow = C.glow || '#FFE9A8'
    const ink = C.ink || '#7A5A48'
    // 短小躯干 + 奶油裙 + 短手短脚（菌柄色身体）
    this.drawChibiBody(0, -22, 25, 8, mix(body, light, 0.25), dark, '#FFF6E8', t)
    // 大圆脸（奶油平涂）
    ctx.fillStyle = '#FDF3E4'
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -46, 28, 0, TAU)
    ctx.fill(); ctx.stroke()
    this.shadeHead(0, -46, 28, dark, light)
    // 菌盖帽子：罩在头顶的大圆帽，带波浪下沿（连续描边 + 平涂 + 一块扁平阴影）
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(-34, -46)
    ctx.bezierCurveTo(-34, -72, -18, -86, 0, -86)
    ctx.bezierCurveTo(18, -86, 34, -72, 34, -46)
    ctx.quadraticCurveTo(17, -38, 0, -41)
    ctx.quadraticCurveTo(-17, -38, -34, -46)
    ctx.closePath()
    ctx.fillStyle = body
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.8
    ctx.fill(); ctx.stroke()
    // 扁平阴影块（菌盖下缘，非渐变）
    ctx.save()
    ctx.clip()
    ctx.fillStyle = hexAlpha(dark, 0.4)
    ctx.beginPath()
    ctx.ellipse(0, -44, 32, 12, 0, 0, Math.PI)
    ctx.fill()
    // 高光块（左上）
    ctx.fillStyle = hexAlpha(light, 0.85)
    ctx.beginPath()
    ctx.ellipse(-12, -64, 11, 9, -0.5, 0, TAU)
    ctx.fill()
    ctx.restore()
    // 菌盖奶油斑点（发光，平涂）
    for (const [sx, sy, r] of [[-18, -58, 6], [4, -72, 7], [20, -56, 5], [-3, -50, 3.5]] as const) {
      ctx.fillStyle = '#FFEFD8'
      ctx.strokeStyle = hexAlpha(ink, 0.4)
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(sx, sy + Math.sin(t * 1.6 + sx) * 0.5, r, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    ctx.restore()
    this.face(C, f, 0, -46, 12.6, 9.4)
  }

  // -------------------------------------------------------------------------
  // 物种：小豆芽（植物拟人：豆芽发小精灵）
  // -------------------------------------------------------------------------
  private drawSprout(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#8EAE63'
    const light = C.bodyLight || '#E4EFC4'
    const body = C.body || '#CFE2A4'
    const ink = C.ink || '#7A5A48'
    // 短小躯干 + 叶瓣裙 + 短手短脚
    this.drawChibiBody(0, -20, 24, 7, body, dark, '#F1F1E3', t)
    // 大圆脸（平涂）
    ctx.fillStyle = mix(tint, light, 0.5)
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -44, 27, 0, TAU)
    ctx.fill(); ctx.stroke()
    this.shadeHead(0, -44, 27, dark, light)
    // 整体发块（嫩绿波波头）
    this.drawHairBlock(0, -44, 27, mix(light, '#FFFFFF', 0.1), dark, light, 'bob', t, ink)
    // 头顶小豆芽
    this.drawBud(0, -70, body, dark, t, 0.92)
    this.face(C, f, 0, -42, 12.6, 9.5)
  }

  // -------------------------------------------------------------------------
  // 物种：小莓果（草莓）
  // -------------------------------------------------------------------------
  private drawBerry(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#C94F63'
    const light = C.bodyLight || '#FFB3B8'
    const body = C.body || '#F0707E'
    const ink = C.ink || '#7A5A48'
    // 短小躯干 + 粉红裙 + 短手短脚
    this.drawChibiBody(0, -20, 24, 7, mix(body, light, 0.2), dark, '#FFF6F0', t)
    // 大圆脸（奶油平涂）
    ctx.fillStyle = '#FFF3EC'
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -44, 27, 0, TAU)
    ctx.fill(); ctx.stroke()
    this.shadeHead(0, -44, 27, dark, light)
    // 整体发块（粉红波波头，单一连续色块）
    this.drawHairBlock(0, -44, 27, mix(body, light, 0.1), dark, light, 'bob', t, ink)
    // 头顶正中央一颗草莓（作为发饰，去掉碎花与鬓角发片）
    ctx.save()
    ctx.translate(0, -66)
    ctx.rotate(Math.sin(t * 1.8) * 0.04)
    ctx.fillStyle = body
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(0, -16)
    ctx.bezierCurveTo(11, -16, 17, -9, 16, -1)
    ctx.bezierCurveTo(15, 7, 8, 11, 0, 11)
    ctx.bezierCurveTo(-8, 11, -15, 7, -16, -1)
    ctx.bezierCurveTo(-17, -9, -11, -16, 0, -16)
    ctx.closePath()
    ctx.fill(); ctx.stroke()
    // 高光块
    ctx.fillStyle = hexAlpha(light, 0.9)
    ctx.beginPath()
    ctx.ellipse(-5, -4, 3.5, 6, -0.3, 0, TAU)
    ctx.fill()
    // 草莓籽
    ctx.fillStyle = 'rgba(255, 242, 214, 0.95)'
    for (const [sx, sy] of [[-7, -3], [7, -4], [-10, 2], [10, 1], [0, -9], [0, 3]] as const) {
      ctx.beginPath()
      ctx.ellipse(sx, sy, 1, 1.5, 0.2, 0, TAU)
      ctx.fill()
    }
    // 绿叶萼片（3 片，简洁）
    for (const a of [-0.7, 0, 0.7]) {
      ctx.save()
      ctx.rotate(a)
      ctx.fillStyle = '#6FAE63'
      ctx.strokeStyle = ink
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.ellipse(0, -13, 3, 6.5, 0, 0, TAU)
      ctx.fill(); ctx.stroke()
      ctx.restore()
    }
    ctx.restore()
    this.face(C, f, 0, -42, 12.6, 9.8)
  }

  // -------------------------------------------------------------------------
  // 物种：四叶草（植物拟人：四叶草发箍小精灵）
  // -------------------------------------------------------------------------
  private drawClover(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#3F7A55'
    const light = C.bodyLight || '#B7E4B0'
    const body = C.body || '#63AD7F'
    const ink = C.ink || '#7A5A48'
    // 短小躯干 + 四叶草裙 + 短手短脚
    this.drawChibiBody(0, -20, 23, 7, body, dark, '#F1F1E3', t)
    // 大圆脸（平涂）
    ctx.fillStyle = mix(tint, light, 0.5)
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -44, 26, 0, TAU)
    ctx.fill(); ctx.stroke()
    this.shadeHead(0, -44, 26, dark, light)
    // 整体发块（波波头）
    this.drawHairBlock(0, -44, 26, mix(light, '#FFFFFF', 0.1), dark, light, 'bob', t, ink)
    // 四叶草发饰：发块上缘四片心形小叶（发饰，非头发本体）
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.sin(t * 1.5 + i) * 0.04
      ctx.save()
      ctx.translate(Math.cos(a) * 23, -44 + Math.sin(a) * 23 - 13)
      ctx.rotate(a + Math.PI / 2)
      ctx.fillStyle = body
      ctx.strokeStyle = hexAlpha(ink, 0.7)
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.bezierCurveTo(6, -2, 9, -8, 6, -11)
      ctx.bezierCurveTo(4, -13, 1, -12, 0, -9)
      ctx.bezierCurveTo(-1, -12, -4, -13, -6, -11)
      ctx.bezierCurveTo(-9, -8, -6, -2, 0, 0)
      ctx.closePath()
      ctx.fill(); ctx.stroke()
      ctx.restore()
    }
    // 头顶小嫩芽
    this.drawBud(0, -69, body, dark, t, 0.9)
    this.face(C, f, 0, -42, 12.3, 9.4)
  }

  // -------------------------------------------------------------------------
  // 物种：仙人掌宝宝（植物拟人：仙人掌发小精灵）
  // -------------------------------------------------------------------------
  private drawCactus(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#3F8676'
    const light = C.bodyLight || '#B9E8D6'
    const body = C.body || '#6FB8A2'
    const ink = C.ink || '#7A5A48'
    // 短小躯干 + 仙人掌裙 + 短手短脚
    this.drawChibiBody(0, -20, 24, 7, body, dark, '#F1F1E3', t)
    // 大圆脸（平涂）
    ctx.fillStyle = mix(body, light, 0.3)
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -44, 27, 0, TAU)
    ctx.fill(); ctx.stroke()
    this.shadeHead(0, -44, 27, dark, light)
    // 整体发块（上翘短刺发）
    this.drawHairBlock(0, -44, 27, mix(body, light, 0.12), dark, light, 'spiky', t, ink)
    // 头顶一朵小花
    ctx.save()
    ctx.translate(0, -72)
    ctx.rotate(Math.sin(t * 1.9) * 0.06)
    for (let i = 0; i < 5; i++) {
      ctx.save()
      ctx.rotate((i / 5) * TAU)
      ctx.fillStyle = i % 2 === 0 ? '#FF9DB5' : '#FFD5DD'
      ctx.strokeStyle = hexAlpha(ink, 0.5)
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.ellipse(0, -7, 4.2, 6, 0, 0, TAU)
      ctx.fill(); ctx.stroke()
      ctx.restore()
    }
    ctx.fillStyle = '#FFE08A'
    ctx.strokeStyle = hexAlpha(ink, 0.5)
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(0, 0, 3.6, 0, TAU)
    ctx.fill(); ctx.stroke()
    ctx.restore()
    this.face(C, f, 0, -42, 12.5, 9.5)
  }
}

type Face = { eyeOpen: number; closed: 'none' | 'smile' | 'sleep'; happy: number; gx: number; gy: number; t: number }

// ---------------------------------------------------------------------------
// 工具函数
// ---------------------------------------------------------------------------

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function starPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, ro: number, ri: number, n: number): void {
  ctx.beginPath()
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? ro : ri
    const a = (i / (n * 2)) * TAU - Math.PI / 2
    const x = cx + Math.cos(a) * r
    const y = cy + Math.sin(a) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

export function hexAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex)
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`
}

export function mix(a: string, b: string, t: number): string {
  const ca = parseHex(a)
  const cb = parseHex(b)
  const k = Math.max(0, Math.min(1, t))
  const r = Math.round(ca[0] + (cb[0] - ca[0]) * k)
  const g = Math.round(ca[1] + (cb[1] - ca[1]) * k)
  const bl = Math.round(ca[2] + (cb[2] - ca[2]) * k)
  return `rgb(${r},${g},${bl})`
}

function parseHex(hex: string): [number, number, number] {
  let h = (hex || '#FFFFFF').trim()
  if (h.startsWith('rgb')) {
    const m = h.match(/\d+/g)
    if (m && m.length >= 3) return [Number(m[0]), Number(m[1]), Number(m[2])]
  }
  h = h.replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0]
}

/** 色相旋转（角度），用于给同一物种生成不同配色的小朋友 */
export function hueShift(hex: string, deg: number, satMul = 1.0, lightMul = 1.0): string {
  const [r, g, b] = parseHex(hex).map((v) => v / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  let h = 0
  let s = 0
  let l = (max + min) / 2
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
    else if (max === g) h = ((b - r) / d + 2) / 6
    else h = ((r - g) / d + 4) / 6
  }
  h = (h + deg / 360 + 1) % 1
  s = Math.max(0, Math.min(1, s * satMul))
  l = Math.max(0.12, Math.min(0.92, l * lightMul))
  const hue2rgb = (p: number, q: number, t: number): number => {
    let tt = t
    if (tt < 0) tt += 1
    if (tt > 1) tt -= 1
    if (tt < 1 / 6) return p + (q - p) * 6 * tt
    if (tt < 1 / 2) return q
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6
    return p
  }
  let rr: number
  let gg: number
  let bb: number
  if (s === 0) {
    rr = gg = bb = l
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s
    const p = 2 * l - q
    rr = hue2rgb(p, q, h + 1 / 3)
    gg = hue2rgb(p, q, h)
    bb = hue2rgb(p, q, h - 1 / 3)
  }
  const to = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0')
  return `#${to(rr)}${to(gg)}${to(bb)}`
}


export interface VineDef {
  xTop: number
  len: number
  amp: number
  phase: number
}
export const CLIMB_VINES: VineDef[] = [
  { xTop: 46, len: 186, amp: 14, phase: 0.3 },
  { xTop: 1188, len: 172, amp: 13, phase: 1.4 },
  { xTop: 104, len: 104, amp: 9, phase: 2.1 },
  { xTop: 1120, len: 96, amp: 8, phase: 4.0 },
  { xTop: 246, len: 52, amp: 7, phase: 0 },
  { xTop: 428, len: 46, amp: 8, phase: 1.1 },
  { xTop: 616, len: 58, amp: 6, phase: 2.2 },
  { xTop: 808, len: 44, amp: 9, phase: 3.3 },
  { xTop: 1004, len: 54, amp: 7, phase: 4.4 },
]
/** 藤蔓在参数 u(0..1) 处的坐标（u=0 顶部，u=1 末端） */
export function vinePoint(v: VineDef, u: number): { x: number; y: number } {
  const t = u * v.len
  const x = v.xTop + v.amp * Math.sin(t / 58 + v.phase) + v.amp * 0.32 * Math.sin(t / 23 + v.phase * 1.7)
  return { x, y: t }
}
