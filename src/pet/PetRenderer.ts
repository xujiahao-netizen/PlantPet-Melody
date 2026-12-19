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
    // 草地缓存按超采样倍率绘制，避免被主画布放大后线条发虚
    const ss = this.ss
    c.width = Math.round(W * ss)
    c.height = Math.round(H * ss)
    const g = c.getContext('2d')!
    g.setTransform(ss, 0, 0, ss, 0, 0)
    const accent = this.skinAccent
    const tint = this.skinTint

    // —— 远山缓坡（半透明淡绿）——
    const far = g.createLinearGradient(0, 238, 0, H)
    far.addColorStop(0, 'rgba(203, 230, 188, 0.0)')
    far.addColorStop(0.35, 'rgba(196, 226, 180, 0.30)')
    far.addColorStop(0.7, 'rgba(178, 214, 162, 0.42)')
    far.addColorStop(1, 'rgba(166, 204, 150, 0.0)')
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

    // —— 近处草坪 ——
    const near = g.createLinearGradient(0, 286, 0, H)
    near.addColorStop(0, 'rgba(190, 222, 172, 0.0)')
    near.addColorStop(0.16, 'rgba(182, 216, 162, 0.58)')
    near.addColorStop(0.55, 'rgba(160, 202, 139, 0.78)')
    near.addColorStop(1, 'rgba(138, 183, 120, 0.86)')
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

    // 草地高光带（让草坪有绒感）
    const sheen = g.createLinearGradient(0, 306, 0, 348)
    sheen.addColorStop(0, 'rgba(255,255,240,0.16)')
    sheen.addColorStop(1, 'rgba(255,255,240,0)')
    g.fillStyle = sheen
    g.fillRect(0, 306, W, 44)

    // 固定种子的随机（每次换肤的花朵位置略变）
    let seed = 20261219 + (this.groundSeedShift)
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0xffffffff
    }

    // —— 小草簇 ——
    for (let i = 0; i < 46; i++) {
      const x = 40 + rnd() * (W - 80)
      const y = 306 + rnd() * 40
      const hgt = 6 + rnd() * 8
      g.strokeStyle = `rgba(96, 148, 84, ${0.30 + rnd() * 0.22})`
      g.lineWidth = 1.6
      g.lineCap = 'round'
      for (const d of [-2.2, 0, 2.2]) {
        g.beginPath()
        g.moveTo(x + d, y)
        g.quadraticCurveTo(x + d * 1.9, y - hgt * 0.55, x + d * 2.8, y - hgt)
        g.stroke()
      }
    }

    // —— 小花（用皮肤强调色 + 奶油白）——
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

    // —— 几颗圆润小石头 ——
    for (let i = 0; i < 5; i++) {
      const x = 80 + rnd() * (W - 160)
      const y = 330 + rnd() * 16
      g.fillStyle = `rgba(214, 210, 196, ${0.55 + rnd() * 0.2})`
      g.beginPath()
      g.ellipse(x, y, 6 + rnd() * 5, 3.5 + rnd() * 2.5, 0, 0, TAU)
      g.fill()
      g.fillStyle = 'rgba(255,255,255,0.35)'
      g.beginPath()
      g.ellipse(x - 2, y - 1.5, 2.5 + rnd() * 1.5, 1.2, 0, 0, TAU)
      g.fill()
    }

    // —— 左右边缘渐隐，让花园像浮在桌面上 ——
    g.globalCompositeOperation = 'destination-in'
    const fade = g.createLinearGradient(0, 0, W, 0)
    fade.addColorStop(0, 'rgba(0,0,0,0)')
    fade.addColorStop(0.055, 'rgba(0,0,0,1)')
    fade.addColorStop(0.945, 'rgba(0,0,0,1)')
    fade.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = fade
    g.fillRect(0, 0, W, H)
    // —— 顶部远山轻轻淡出，避免出现横向硬边 ——
    g.globalCompositeOperation = 'destination-out'
    const topFade = g.createLinearGradient(0, 196, 0, 288)
    topFade.addColorStop(0, 'rgba(0,0,0,1)')
    topFade.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = topFade
    g.fillRect(0, 0, W, 288)
    g.globalCompositeOperation = 'source-over'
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
    // 叶瓣蓬蓬裙：一圈层层叠叠的叶片，越往外越翘
    for (let i = 0; i < petalCount; i++) {
      const a = (i / petalCount) * TAU + Math.sin(t * 1.3 + i) * 0.03
      const spread = skirtR * (0.72 + 0.28 * Math.abs(Math.sin(a + Math.PI / 2)))
      ctx.save()
      ctx.translate(cx, top)
      ctx.rotate(a)
      const pg = ctx.createLinearGradient(0, -2, 0, skirtR)
      pg.addColorStop(0, mix(leaf, '#FFFFFF', 0.28))
      pg.addColorStop(0.6, leaf)
      pg.addColorStop(1, mix(leaf, leafDark, 0.55))
      ctx.fillStyle = pg
      ctx.strokeStyle = hexAlpha(leafDark, 0.3)
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.ellipse(0, skirtR * 0.52, skirtR * 0.34, skirtR * 0.62, 0, 0, TAU)
      ctx.fill(); ctx.stroke()
      // 叶脉
      ctx.strokeStyle = hexAlpha(mix(leaf, '#FFFFFF', 0.4), 0.6)
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, skirtR * 0.1)
      ctx.lineTo(0, skirtR * 0.98)
      ctx.stroke()
      ctx.restore()
      void spread
    }
    // 奶白泡泡袖上衣（花瓣形领口）
    const bod = ctx.createLinearGradient(cx - skirtR * 0.5, top - skirtR * 0.3, cx + skirtR * 0.5, top)
    bod.addColorStop(0, mix(topColor, '#FFFFFF', 0.25))
    bod.addColorStop(1, topColor)
    ctx.fillStyle = bod
    ctx.strokeStyle = 'rgba(200, 180, 150, 0.25)'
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
    // 腮红：更大的柔和红晕 + 斜线腮红，参考日系 Q 版
    const blush = Math.max(0.25, f.happy) * (f.closed === 'sleep' ? 0.78 : 1)
    const cheekColor = C.cheek || '#F3B8AE'
    for (const side of [-1, 1]) {
      const bx = cx + side * spread * 1.62
      const by = cy + size * 0.92
      const bg = ctx.createRadialGradient(bx, by, 0, bx, by, size * 1.18)
      bg.addColorStop(0, hexAlpha(cheekColor, 0.66 * blush))
      bg.addColorStop(1, hexAlpha(cheekColor, 0))
      ctx.fillStyle = bg
      ctx.beginPath()
      ctx.ellipse(bx, by, size * 1.18, size * 0.68, 0, 0, TAU)
      ctx.fill()
      // 三点小高光让腮红更"嫩"
      ctx.fillStyle = `rgba(255,255,255,${0.5 * blush})`
      ctx.beginPath()
      ctx.ellipse(bx - size * 0.28, by - size * 0.12, size * 0.16, size * 0.1, 0, 0, TAU)
      ctx.fill()
      ctx.beginPath()
      ctx.ellipse(bx + size * 0.16, by + size * 0.1, size * 0.1, size * 0.07, 0, 0, TAU)
      ctx.fill()
      ctx.beginPath()
      ctx.ellipse(bx + size * 0.02, by - size * 0.3, size * 0.07, size * 0.05, 0, 0, TAU)
      ctx.fill()
    }

    // 眼睛：超大圆眼 + 上深下亮虹膜渐变 + 多层高光（日系水灵大眼）
    for (const side of [-1, 1]) {
      const ex = cx + side * spread
      const ey = cy
      if (f.eyeOpen > 0.1) {
        ctx.save()
        ctx.translate(ex + f.gx * size * 0.24, ey + f.gy * size * 0.18)
        ctx.scale(1, Math.max(0.1, f.eyeOpen))
        // 眼白外圈（轻淡，让眼睛从身体上浮出来）
        ctx.fillStyle = 'rgba(255,255,255,0.6)'
        ctx.beginPath()
        ctx.ellipse(0, 0, size * 0.78, size * 0.98, 0, 0, TAU)
        ctx.fill()
        // 虹膜：上深下亮的纵向渐变（柠檬黄→草绿质感）
        const eyeGrad = ctx.createLinearGradient(0, -size * 0.95, 0, size * 0.95)
        eyeGrad.addColorStop(0, C.eye || '#3B4A3A')
        eyeGrad.addColorStop(0.5, mix(C.eye || '#3B4A3A', C.bodyLight || '#BFE0B0', 0.25))
        eyeGrad.addColorStop(1, mix(C.eye || '#3B4A3A', '#F5E9B0', 0.5))
        ctx.fillStyle = eyeGrad
        ctx.beginPath()
        ctx.ellipse(0, 0, size * 0.68, size * 0.88, 0, 0, TAU)
        ctx.fill()
        // 下半虹膜暖光（让眼睛更通透）
        ctx.fillStyle = hexAlpha(C.bodyLight || '#BFE0B0', 0.5)
        ctx.beginPath()
        ctx.ellipse(0, size * 0.38, size * 0.36, size * 0.28, 0, 0, TAU)
        ctx.fill()
        // 大高光（左上主光，泪滴形）
        ctx.fillStyle = 'rgba(255,255,255,0.98)'
        ctx.beginPath()
        ctx.ellipse(-size * 0.22, -size * 0.32, size * 0.28, size * 0.34, -0.2, 0, TAU)
        ctx.fill()
        // 中高光（右上）
        ctx.fillStyle = 'rgba(255,255,255,0.9)'
        ctx.beginPath()
        ctx.arc(size * 0.24, -size * 0.12, size * 0.13, 0, TAU)
        ctx.fill()
        // 底部反光小点（下眼睑水润反光）
        ctx.fillStyle = 'rgba(255,255,255,0.6)'
        ctx.beginPath()
        ctx.arc(-size * 0.26, size * 0.4, size * 0.08, 0, TAU)
        ctx.fill()
        ctx.fillStyle = 'rgba(255,255,255,0.45)'
        ctx.beginPath()
        ctx.arc(size * 0.1, size * 0.48, size * 0.06, 0, TAU)
        ctx.fill()
        ctx.restore()
      } else if (f.closed === 'smile') {
        // 开心弯弯眼 ∩（更粗更圆润）
        ctx.strokeStyle = C.eye || '#3B4A3A'
        ctx.lineCap = 'round'
        ctx.lineWidth = Math.max(1.6, size * 0.26)
        ctx.beginPath()
        ctx.arc(ex, ey + size * 0.28, size * 0.6, 1.08 * Math.PI, 1.92 * Math.PI)
        ctx.stroke()
      } else {
        // 睡着 / 眨眼：向下弯的闭眼弧 ∪
        ctx.strokeStyle = C.eye || '#3B4A3A'
        ctx.lineCap = 'round'
        ctx.lineWidth = Math.max(1.3, size * 0.2)
        ctx.beginPath()
        ctx.arc(ex, ey - size * 0.08, size * 0.58, 0.12 * Math.PI, 0.88 * Math.PI)
        ctx.stroke()
      }
    }

    // 小猫嘴 “ω” + 开心时露小舌头
    const my = cy + size * 0.98
    const mw = size * 0.66
    const mouthColor = C.eye || '#3B4A3A'
    ctx.strokeStyle = mouthColor
    ctx.lineCap = 'round'
    ctx.lineWidth = Math.max(1.2, size * 0.17)
    if (f.closed === 'sleep') {
      ctx.fillStyle = hexAlpha(mouthColor, 0.75)
      ctx.beginPath()
      ctx.ellipse(cx, my + size * 0.08, mw * 0.34, mw * 0.26, 0, 0, TAU)
      ctx.fill()
    } else {
      ctx.beginPath()
      ctx.arc(cx - mw * 0.52, my, mw * 0.52, 0.06 * Math.PI, 0.94 * Math.PI)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(cx + mw * 0.52, my, mw * 0.52, 0.06 * Math.PI, 0.94 * Math.PI)
      ctx.stroke()
      if (f.happy > 0.5) {
        // 开心时露出粉粉的小舌头（加一点高光更嫩）
        ctx.fillStyle = '#F28C93'
        ctx.beginPath()
        ctx.ellipse(cx, my + mw * 0.27, mw * 0.36, mw * 0.28, 0, 0, Math.PI)
        ctx.fill()
        ctx.fillStyle = 'rgba(255,255,255,0.5)'
        ctx.beginPath()
        ctx.ellipse(cx - mw * 0.08, my + mw * 0.3, mw * 0.1, mw * 0.07, 0, 0, TAU)
        ctx.fill()
      }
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
    // 短小躯干 + 叶瓣蓬蓬裙 + 短手短脚
    this.drawChibiBody(0, -22, 26, 8, body, dark, '#F1F1E3', t)
    // 大圆头（脸）
    const headGrad = ctx.createRadialGradient(-8, -52, 4, 0, -46, 32)
    headGrad.addColorStop(0, mix(tint, light, 0.5))
    headGrad.addColorStop(0.68, light)
    headGrad.addColorStop(1, mix(light, dark, 0.4))
    ctx.fillStyle = headGrad
    ctx.strokeStyle = hexAlpha(dark, 0.34)
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -46, 29, 0, TAU)
    ctx.fill(); ctx.stroke()
    // 叶簇头发：头顶一圈小圆叶片，像蘑菇头绿发
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + Math.sin(t * 1.4 + i) * 0.03
      const hx = Math.cos(a) * 22
      const hy = -46 + Math.sin(a) * 22 - 14
      const lg = ctx.createLinearGradient(hx, hy, hx, hy - 13)
      lg.addColorStop(0, dark)
      lg.addColorStop(1, mix(tint, light, 0.35))
      ctx.fillStyle = lg
      ctx.strokeStyle = hexAlpha(dark, 0.3)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(hx, hy, 11, 8, a, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    // 鬓角叶状发片
    for (const s of [-1, 1]) {
      ctx.fillStyle = mix(body, light, 0.2)
      ctx.strokeStyle = hexAlpha(dark, 0.3)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(s * 27, -34, 8, 13, s * 0.5, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    // 头顶嫩芽
    this.drawBud(0, -74, body, dark, t, 1)
    this.sphere(ctx, 0, -46, 27, 27, light, dark, 1.15)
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
    // 短小躯干 + 花瓣裙 + 短手短脚（裙用花瓣色）
    this.drawChibiBody(0, -20, 25, 8, mix(body, accent, 0.3), dark, '#FFF6E8', t)
    // 大圆脸
    const headGrad = ctx.createRadialGradient(-8, -50, 4, 0, -44, 31)
    headGrad.addColorStop(0, mix(tint, light, 0.5))
    headGrad.addColorStop(0.66, mix(body, light, 0.3))
    headGrad.addColorStop(1, dark)
    ctx.fillStyle = headGrad
    ctx.strokeStyle = hexAlpha(dark, 0.4)
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -44, 29, 0, TAU)
    ctx.fill(); ctx.stroke()
    // 花瓣发箍：头顶一圈小花瓣
    const petalA = mix(light, accent, 0.35)
    const petalB = mix(light, '#FFFFFF', 0.2)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + Math.sin(t * 1.4 + i) * 0.03
      ctx.save()
      ctx.translate(Math.cos(a) * 21, -44 + Math.sin(a) * 21 - 10)
      ctx.rotate(a + Math.PI / 2)
      const pg = ctx.createLinearGradient(0, -2, 0, -12)
      pg.addColorStop(0, petalA)
      pg.addColorStop(1, petalB)
      ctx.fillStyle = pg
      ctx.strokeStyle = hexAlpha(dark, 0.22)
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.ellipse(0, -6, 5, 9, 0, 0, TAU)
      ctx.fill(); ctx.stroke()
      ctx.restore()
    }
    // 鬓角花瓣
    for (const s of [-1, 1]) {
      ctx.fillStyle = mix(body, light, 0.25)
      ctx.strokeStyle = hexAlpha(dark, 0.28)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(s * 27, -33, 7.5, 11, s * 0.4, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    // 头顶小芽（嫩黄）
    this.drawBud(0, -72, mix(body, light, 0.3), dark, t, 1)
    this.sphere(ctx, 0, -44, 27, 27, light, dark, 1.05)
    this.face(C, f, 0, -42, 13.0, 9.8)
  }

  // -------------------------------------------------------------------------
  // 物种：松树苗苗
  // -------------------------------------------------------------------------
  private drawSapling(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#4E8557'
    const light = C.bodyLight || '#A9D6A6'
    const body = C.body || '#7FB583'
    // 短小躯干 + 松针裙 + 短手短脚
    this.drawChibiBody(0, -22, 25, 7, body, dark, '#F1F1E3', t)
    // 大圆脸
    const headGrad = ctx.createRadialGradient(-8, -52, 4, 0, -46, 30)
    headGrad.addColorStop(0, mix(tint, light, 0.55))
    headGrad.addColorStop(0.66, mix(body, light, 0.3))
    headGrad.addColorStop(1, dark)
    ctx.fillStyle = headGrad
    ctx.strokeStyle = hexAlpha(dark, 0.34)
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -46, 28, 0, TAU)
    ctx.fill(); ctx.stroke()
    // 松针头发：头顶三簇三角松针
    for (const [dx, ang] of [[-13, -0.3], [0, 0], [13, 0.3]] as const) {
      ctx.save()
      ctx.translate(dx, -70 + Math.abs(dx) * 0.15)
      ctx.rotate(ang + Math.sin(t * 1.7 + dx) * 0.05)
      const lg = ctx.createLinearGradient(0, 0, 0, -16)
      lg.addColorStop(0, dark)
      lg.addColorStop(1, mix(tint, light, 0.4))
      ctx.fillStyle = lg
      ctx.strokeStyle = hexAlpha(dark, 0.3)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.quadraticCurveTo(6, -8, 5, -17)
      ctx.quadraticCurveTo(0, -12, -5, -17)
      ctx.quadraticCurveTo(-6, -8, 0, 0)
      ctx.closePath()
      ctx.fill(); ctx.stroke()
      ctx.restore()
    }
    // 鬓角松针
    for (const s of [-1, 1]) {
      ctx.fillStyle = mix(body, light, 0.2)
      ctx.strokeStyle = hexAlpha(dark, 0.3)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(s * 27, -34, 7.5, 12, s * 0.45, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    // 头顶小星星
    ctx.save()
    ctx.translate(0, -86)
    ctx.rotate(Math.sin(t * 2.2) * 0.18)
    ctx.fillStyle = '#FFF6C9'
    ctx.strokeStyle = hexAlpha(dark, 0.28)
    ctx.lineWidth = 1.1
    starPath(ctx, 0, 0, 5.2, 2.3, 5)
    ctx.fill(); ctx.stroke()
    ctx.restore()
    this.sphere(ctx, 0, -46, 26, 26, light, dark, 1.0)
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
    // 短小躯干 + 奶油裙 + 短手短脚（菌柄色身体）
    this.drawChibiBody(0, -22, 25, 8, mix(body, light, 0.25), dark, '#FFF6E8', t)
    // 大圆脸（奶油色）
    const headGrad = ctx.createRadialGradient(-8, -52, 4, 0, -46, 29)
    headGrad.addColorStop(0, '#FFFDF5')
    headGrad.addColorStop(0.7, '#FDF3E4')
    headGrad.addColorStop(1, '#F0DFC8')
    ctx.fillStyle = headGrad
    ctx.strokeStyle = 'rgba(150, 110, 82, 0.3)'
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -46, 28, 0, TAU)
    ctx.fill(); ctx.stroke()
    // 菌盖帽子：罩在头顶的大圆帽，带波浪下沿
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(-34, -46)
    ctx.bezierCurveTo(-34, -72, -18, -86, 0, -86)
    ctx.bezierCurveTo(18, -86, 34, -72, 34, -46)
    ctx.quadraticCurveTo(17, -38, 0, -41)
    ctx.quadraticCurveTo(-17, -38, -34, -46)
    ctx.closePath()
    const capGrad = ctx.createRadialGradient(-12, -66, 4, 0, -56, 40)
    capGrad.addColorStop(0, mix(tint, light, 0.45))
    capGrad.addColorStop(0.5, body)
    capGrad.addColorStop(1, dark)
    ctx.fillStyle = capGrad
    ctx.strokeStyle = hexAlpha(dark, 0.4)
    ctx.lineWidth = 1.8
    ctx.fill(); ctx.stroke()
    // 菌盖奶油斑点（发光）
    for (const [sx, sy, r] of [[-18, -58, 6], [4, -72, 7], [20, -56, 5], [-3, -50, 3.5]] as const) {
      const rg = ctx.createRadialGradient(sx - r * 0.3, sy - r * 0.3, 0, sx, sy, r)
      rg.addColorStop(0, '#FFF8EA')
      rg.addColorStop(0.7, '#FFEFD8')
      rg.addColorStop(1, hexAlpha(glow, 0.55))
      ctx.fillStyle = rg
      ctx.beginPath()
      ctx.arc(sx, sy + Math.sin(t * 1.6 + sx) * 0.5, r, 0, TAU)
      ctx.fill()
    }
    ctx.restore()
    // 鬓角发片
    for (const s of [-1, 1]) {
      ctx.fillStyle = mix(body, light, 0.2)
      ctx.strokeStyle = hexAlpha(dark, 0.3)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(s * 26, -34, 7.5, 11, s * 0.45, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    this.sphere(ctx, 0, -46, 26, 26, light, dark, 1.0)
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
    // 短小躯干 + 叶瓣裙 + 短手短脚
    this.drawChibiBody(0, -20, 24, 7, body, dark, '#F1F1E3', t)
    // 大圆脸
    const headGrad = ctx.createRadialGradient(-8, -50, 4, 0, -44, 29)
    headGrad.addColorStop(0, mix(tint, light, 0.5))
    headGrad.addColorStop(0.68, light)
    headGrad.addColorStop(1, mix(light, dark, 0.4))
    ctx.fillStyle = headGrad
    ctx.strokeStyle = hexAlpha(dark, 0.34)
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -44, 27, 0, TAU)
    ctx.fill(); ctx.stroke()
    // 豆芽头发：头顶一撮嫩绿小叶子
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + Math.sin(t * 1.5 + i) * 0.04
      const hx = Math.cos(a) * 18
      const hy = -44 + Math.sin(a) * 18 - 12
      const lg = ctx.createLinearGradient(hx, hy, hx, hy - 11)
      lg.addColorStop(0, dark)
      lg.addColorStop(1, mix(light, '#FFFFFF', 0.3))
      ctx.fillStyle = lg
      ctx.strokeStyle = hexAlpha(dark, 0.28)
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.ellipse(hx, hy, 9, 6.5, a, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    // 鬓角发片
    for (const s of [-1, 1]) {
      ctx.fillStyle = mix(body, light, 0.2)
      ctx.strokeStyle = hexAlpha(dark, 0.3)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(s * 25, -33, 7, 11, s * 0.45, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    // 头顶小豆芽
    this.drawBud(0, -70, body, dark, t, 0.92)
    this.sphere(ctx, 0, -44, 25, 25, light, dark, 1.15)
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
    // 短小躯干 + 粉红裙 + 短手短脚
    this.drawChibiBody(0, -20, 24, 7, mix(body, light, 0.2), dark, '#FFF6F0', t)
    // 大圆脸（奶油白）
    const headGrad = ctx.createRadialGradient(-8, -50, 4, 0, -44, 29)
    headGrad.addColorStop(0, '#FFFDF8')
    headGrad.addColorStop(0.72, '#FFF3EC')
    headGrad.addColorStop(1, '#F7E0D8')
    ctx.fillStyle = headGrad
    ctx.strokeStyle = hexAlpha(dark, 0.3)
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -44, 27, 0, TAU)
    ctx.fill(); ctx.stroke()
    // 草莓帽子：头顶一颗草莓 + 绿叶萼片
    ctx.save()
    ctx.translate(0, -58)
    ctx.rotate(Math.sin(t * 1.8) * 0.04)
    const berryGrad = ctx.createRadialGradient(-4, -8, 1, 0, 0, 17)
    berryGrad.addColorStop(0, mix(tint, light, 0.4))
    berryGrad.addColorStop(0.6, body)
    berryGrad.addColorStop(1, dark)
    ctx.fillStyle = berryGrad
    ctx.strokeStyle = hexAlpha(dark, 0.4)
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(0, -20)
    ctx.bezierCurveTo(13, -20, 20, -12, 19, -2)
    ctx.bezierCurveTo(18, 8, 10, 13, 0, 13)
    ctx.bezierCurveTo(-10, 13, -18, 8, -19, -2)
    ctx.bezierCurveTo(-20, -12, -13, -20, 0, -20)
    ctx.closePath()
    ctx.fill(); ctx.stroke()
    // 草莓籽
    ctx.fillStyle = 'rgba(255, 242, 214, 0.9)'
    for (const [sx, sy] of [[-8, -4], [8, -5], [-12, 2], [12, 1], [0, -12], [0, 3]] as const) {
      ctx.beginPath()
      ctx.ellipse(sx, sy, 1.1, 1.7, 0.2, 0, TAU)
      ctx.fill()
    }
    // 绿叶萼片
    for (const a of [-1.1, -0.55, 0, 0.55, 1.1]) {
      ctx.save()
      ctx.rotate(a)
      ctx.fillStyle = '#6FAE63'
      ctx.strokeStyle = 'rgba(58, 102, 52, 0.35)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.ellipse(0, -16, 3.5, 7.5, 0, 0, TAU)
      ctx.fill(); ctx.stroke()
      ctx.restore()
    }
    ctx.restore()
    // 鬓角发片
    for (const s of [-1, 1]) {
      ctx.fillStyle = mix(body, light, 0.25)
      ctx.strokeStyle = hexAlpha(dark, 0.3)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(s * 25, -33, 7, 11, s * 0.45, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    this.sphere(ctx, 0, -44, 25, 25, light, dark, 1.1)
    this.face(C, f, 0, -42, 12.6, 9.5)
  }

  // -------------------------------------------------------------------------
  // 物种：四叶草（植物拟人：四叶草发箍小精灵）
  // -------------------------------------------------------------------------
  private drawClover(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#3F7A55'
    const light = C.bodyLight || '#B7E4B0'
    const body = C.body || '#63AD7F'
    // 短小躯干 + 四叶草裙 + 短手短脚
    this.drawChibiBody(0, -20, 23, 7, body, dark, '#F1F1E3', t)
    // 大圆脸
    const headGrad = ctx.createRadialGradient(-8, -50, 4, 0, -44, 28)
    headGrad.addColorStop(0, mix(tint, light, 0.5))
    headGrad.addColorStop(0.7, light)
    headGrad.addColorStop(1, mix(light, dark, 0.4))
    ctx.fillStyle = headGrad
    ctx.strokeStyle = hexAlpha(dark, 0.34)
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -44, 26, 0, TAU)
    ctx.fill(); ctx.stroke()
    // 四叶草发箍：头顶一圈四片心形小叶
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.sin(t * 1.5 + i) * 0.04
      ctx.save()
      ctx.translate(Math.cos(a) * 20, -44 + Math.sin(a) * 20 - 11)
      ctx.rotate(a + Math.PI / 2)
      const lg = ctx.createLinearGradient(0, 0, 0, -12)
      lg.addColorStop(0, dark)
      lg.addColorStop(1, mix(tint, light, 0.4))
      ctx.fillStyle = lg
      ctx.strokeStyle = hexAlpha(dark, 0.3)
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
    // 鬓角发片
    for (const s of [-1, 1]) {
      ctx.fillStyle = mix(body, light, 0.2)
      ctx.strokeStyle = hexAlpha(dark, 0.3)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(s * 24, -33, 7, 10, s * 0.45, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    // 头顶小嫩芽
    this.drawBud(0, -69, body, dark, t, 0.9)
    this.sphere(ctx, 0, -44, 24, 24, light, dark, 1.0)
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
    // 短小躯干 + 仙人掌裙 + 短手短脚
    this.drawChibiBody(0, -20, 24, 7, body, dark, '#F1F1E3', t)
    // 大圆脸
    const headGrad = ctx.createRadialGradient(-8, -50, 4, 0, -44, 29)
    headGrad.addColorStop(0, mix(tint, light, 0.5))
    headGrad.addColorStop(0.68, mix(body, light, 0.3))
    headGrad.addColorStop(1, dark)
    ctx.fillStyle = headGrad
    ctx.strokeStyle = hexAlpha(dark, 0.34)
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.arc(0, -44, 27, 0, TAU)
    ctx.fill(); ctx.stroke()
    // 仙人掌发：头顶一簇小仙人掌（带软刺）
    for (const [dx, sy] of [[-11, 0], [11, 2]] as const) {
      ctx.save()
      ctx.translate(dx, -66 + sy)
      ctx.rotate(dx * 0.02)
      const lg = ctx.createLinearGradient(0, 0, 0, -13)
      lg.addColorStop(0, dark)
      lg.addColorStop(1, mix(tint, light, 0.4))
      ctx.fillStyle = lg
      ctx.strokeStyle = hexAlpha(dark, 0.3)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(0, -6, 6, 10, 0, 0, TAU)
      ctx.fill(); ctx.stroke()
      // 软刺
      ctx.strokeStyle = 'rgba(255, 250, 224, 0.8)'
      ctx.lineWidth = 1.2
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.moveTo(side * 5, -9)
        ctx.lineTo(side * 8, -11)
        ctx.stroke()
      }
      ctx.restore()
    }
    // 顶部小花
    ctx.save()
    ctx.translate(0, -78)
    ctx.rotate(Math.sin(t * 1.9) * 0.06)
    for (let i = 0; i < 5; i++) {
      ctx.save()
      ctx.rotate((i / 5) * TAU)
      const pg = ctx.createLinearGradient(0, -4, 0, -12)
      pg.addColorStop(0, '#FF9DB5')
      pg.addColorStop(1, '#FFD5DD')
      ctx.fillStyle = pg
      ctx.beginPath()
      ctx.ellipse(0, -7, 4.2, 6, 0, 0, TAU)
      ctx.fill()
      ctx.restore()
    }
    ctx.fillStyle = '#FFE08A'
    ctx.beginPath()
    ctx.arc(0, 0, 3.6, 0, TAU)
    ctx.fill()
    ctx.restore()
    // 鬓角发片
    for (const s of [-1, 1]) {
      ctx.fillStyle = mix(body, light, 0.2)
      ctx.strokeStyle = hexAlpha(dark, 0.3)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(s * 25, -33, 7, 11, s * 0.45, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    this.sphere(ctx, 0, -44, 25, 25, light, dark, 1.15)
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
