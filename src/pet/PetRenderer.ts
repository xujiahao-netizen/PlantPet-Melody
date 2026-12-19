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

  constructor(ctx: CanvasRenderingContext2D, width: number, height: number, cfg: PetConfig) {
    this.ctx = ctx
    this.w = width
    this.h = height
    this.cfg = cfg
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
    ctx.drawImage(this.ensureGround(), 0, 0)
    for (const pet of pets) this.drawPet(pet, env)
  }

  // -------------------------------------------------------------------------
  // 草地背景（离屏缓存）
  // -------------------------------------------------------------------------
  private ensureGround(): HTMLCanvasElement {
    if (this.ground) return this.ground
    const W = this.w
    const H = this.h
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    const g = c.getContext('2d')!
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
    shGrad.addColorStop(0, `rgba(48, 70, 44, ${0.22 * shAlpha})`)
    shGrad.addColorStop(0.65, `rgba(48, 70, 44, ${0.09 * shAlpha})`)
    shGrad.addColorStop(1, 'rgba(48, 70, 44, 0)')
    ctx.fillStyle = shGrad
    ctx.beginPath()
    ctx.arc(0, 0, shR, 0, TAU)
    ctx.fill()
    const contactR = 26 * s * (1 - 0.2 * liftRatio)
    const contactGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, contactR)
    contactGrad.addColorStop(0, `rgba(36, 54, 34, ${0.34 * shAlpha})`)
    contactGrad.addColorStop(1, 'rgba(36, 54, 34, 0)')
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
    // 主光：左上柔光
    const hl = ctx.createRadialGradient(cx - rx * 0.42, cy - ry * 0.48, 1, cx - rx * 0.22, cy - ry * 0.22, rx * 1.35)
    hl.addColorStop(0, `rgba(255,255,255,${0.34 * strength})`)
    hl.addColorStop(0.45, `rgba(255,255,255,${0.10 * strength})`)
    hl.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = hl
    ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2)
    // 背光面：右下渐暗
    const sh = ctx.createLinearGradient(cx - rx * 0.3, cy - ry, cx + rx * 0.55, cy + ry)
    sh.addColorStop(0, hexAlpha(dark, 0))
    sh.addColorStop(0.6, hexAlpha(dark, 0.10 * strength))
    sh.addColorStop(1, hexAlpha(dark, 0.38 * strength))
    ctx.fillStyle = sh
    ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2)
    // 底部反射光：草地暖光自下而上
    const bl = ctx.createRadialGradient(cx + rx * 0.16, cy + ry * 0.95, 1, cx + rx * 0.1, cy + ry * 0.82, rx * 0.95)
    bl.addColorStop(0, hexAlpha(light, 0.32 * strength))
    bl.addColorStop(1, hexAlpha(light, 0))
    ctx.fillStyle = bl
    ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2)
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
    // 腮红
    const blush = Math.max(0.22, f.happy) * (f.closed === 'sleep' ? 0.8 : 1)
    const cheekColor = C.cheek || '#F3B8AE'
    for (const side of [-1, 1]) {
      const bx = cx + side * spread * 1.58
      const by = cy + size * 0.95
      const bg = ctx.createRadialGradient(bx, by, 0, bx, by, size * 1.05)
      bg.addColorStop(0, hexAlpha(cheekColor, 0.72 * blush))
      bg.addColorStop(1, hexAlpha(cheekColor, 0))
      ctx.fillStyle = bg
      ctx.beginPath()
      ctx.ellipse(bx, by, size * 1.05, size * 0.62, 0, 0, TAU)
      ctx.fill()
      // 腮红上的两点小高光
      ctx.fillStyle = `rgba(255,255,255,${0.5 * blush})`
      ctx.beginPath()
      ctx.ellipse(bx - size * 0.25, by - size * 0.12, size * 0.14, size * 0.09, 0, 0, TAU)
      ctx.fill()
      ctx.beginPath()
      ctx.ellipse(bx + size * 0.15, by + size * 0.1, size * 0.09, size * 0.06, 0, 0, TAU)
      ctx.fill()
    }

    // 眼睛
    for (const side of [-1, 1]) {
      const ex = cx + side * spread
      const ey = cy
      if (f.eyeOpen > 0.1) {
        ctx.save()
        ctx.translate(ex + f.gx * size * 0.22, ey + f.gy * size * 0.16)
        ctx.scale(1, Math.max(0.1, f.eyeOpen))
        // 眼白外圈（极轻，让眼睛从深色身体上浮出来）
        ctx.fillStyle = 'rgba(255,255,255,0.55)'
        ctx.beginPath()
        ctx.ellipse(0, 0, size * 0.72, size * 0.92, 0, 0, TAU)
        ctx.fill()
        // 深色瞳仁
        const eyeGrad = ctx.createLinearGradient(0, -size * 0.85, 0, size * 0.85)
        eyeGrad.addColorStop(0, C.eye || '#3B4A3A')
        eyeGrad.addColorStop(1, mix(C.eye || '#3B4A3A', '#6B5A4A', 0.35))
        ctx.fillStyle = eyeGrad
        ctx.beginPath()
        ctx.ellipse(0, 0, size * 0.62, size * 0.82, 0, 0, TAU)
        ctx.fill()
        // 下半虹膜柔光
        ctx.fillStyle = hexAlpha(C.bodyLight || '#BFE0B0', 0.42)
        ctx.beginPath()
        ctx.ellipse(0, size * 0.36, size * 0.32, size * 0.26, 0, 0, TAU)
        ctx.fill()
        // 大高光
        ctx.fillStyle = 'rgba(255,255,255,0.96)'
        ctx.beginPath()
        ctx.arc(-size * 0.2, -size * 0.3, size * 0.27, 0, TAU)
        ctx.fill()
        // 小高光
        ctx.fillStyle = 'rgba(255,255,255,0.82)'
        ctx.beginPath()
        ctx.arc(size * 0.22, size * 0.16, size * 0.12, 0, TAU)
        ctx.fill()
        // 底部星点
        ctx.fillStyle = 'rgba(255,255,255,0.5)'
        ctx.beginPath()
        ctx.arc(-size * 0.24, size * 0.36, size * 0.07, 0, TAU)
        ctx.fill()
        ctx.restore()
      } else if (f.closed === 'smile') {
        // 开心弯弯眼 ∩
        ctx.strokeStyle = C.eye || '#3B4A3A'
        ctx.lineWidth = Math.max(1.4, size * 0.22)
        ctx.beginPath()
        ctx.arc(ex, ey + size * 0.28, size * 0.58, 1.1 * Math.PI, 1.9 * Math.PI)
        ctx.stroke()
      } else {
        // 睡着 / 眨眼：向下弯的闭眼弧 ∪
        ctx.strokeStyle = C.eye || '#3B4A3A'
        ctx.lineWidth = Math.max(1.2, size * 0.18)
        ctx.beginPath()
        ctx.arc(ex, ey - size * 0.08, size * 0.56, 0.12 * Math.PI, 0.88 * Math.PI)
        ctx.stroke()
      }
    }

    // 小猫嘴 “ω”
    const my = cy + size * 0.98
    const mw = size * 0.62
    const mouthColor = C.eye || '#3B4A3A'
    ctx.strokeStyle = mouthColor
    ctx.lineWidth = Math.max(1.2, size * 0.16)
    if (f.closed === 'sleep') {
      // 睡着时小嘴微张
      ctx.fillStyle = hexAlpha(mouthColor, 0.75)
      ctx.beginPath()
      ctx.ellipse(cx, my + size * 0.08, mw * 0.32, mw * 0.24, 0, 0, TAU)
      ctx.fill()
    } else {
      ctx.beginPath()
      ctx.arc(cx - mw * 0.52, my, mw * 0.52, 0.06 * Math.PI, 0.94 * Math.PI)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(cx + mw * 0.52, my, mw * 0.52, 0.06 * Math.PI, 0.94 * Math.PI)
      ctx.stroke()
      if (f.happy > 0.55) {
        // 开心时露出粉粉的小舌头
        ctx.fillStyle = '#F28C93'
        ctx.beginPath()
        ctx.ellipse(cx, my + mw * 0.26, mw * 0.34, mw * 0.26, 0, 0, Math.PI)
        ctx.fill()
      }
    }
  }

  // -------------------------------------------------------------------------
  // 物种：叶灵
  // -------------------------------------------------------------------------
  private drawLeaf(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#5E9660'
    const light = C.bodyLight || '#BFE0B0'
    // 小鱼鳍手（叶子小手）在身体两侧
    ctx.fillStyle = mix(light, '#FFFFFF', 0.12)
    ctx.strokeStyle = hexAlpha(dark, 0.3)
    ctx.lineWidth = 1.4
    for (const s of [-1, 1]) {
      ctx.save()
      ctx.translate(s * 37, -34)
      ctx.rotate(s * (0.55 + Math.sin(t * 1.6) * 0.06))
      ctx.beginPath()
      ctx.ellipse(s * 5, 0, 11, 6.5, 0, 0, TAU)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
    // 脚丫
    ctx.fillStyle = dark
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 15, -4, 10, 6.2, s * 0.12, 0, TAU)
      ctx.fill()
      ctx.fillStyle = hexAlpha(light, 0.4)
      ctx.beginPath()
      ctx.ellipse(s * 15 + 1.5, -5.5, 4, 1.5, 0, 0, TAU)
      ctx.fill()
      ctx.fillStyle = dark
    }
    // 胖嘟嘟叶形身体
    const grad = ctx.createLinearGradient(-30, -78, 24, -4)
    grad.addColorStop(0, mix(tint, light, 0.58))
    grad.addColorStop(0.5, C.body || '#8FC08A')
    grad.addColorStop(1, dark)
    ctx.fillStyle = grad
    ctx.strokeStyle = hexAlpha(dark, 0.34)
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.moveTo(0, -82)
    ctx.bezierCurveTo(28, -78, 40, -54, 37, -34)
    ctx.bezierCurveTo(34, -14, 17, -3, 0, -3)
    ctx.bezierCurveTo(-17, -3, -34, -14, -37, -34)
    ctx.bezierCurveTo(-40, -54, -28, -78, 0, -82)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    // 顶部嫩芽（轻轻摇晃）
    ctx.save()
    ctx.translate(0, -80)
    ctx.rotate(Math.sin(t * 2.1) * 0.07)
    ctx.strokeStyle = dark
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(1, -8, 0, -13)
    ctx.stroke()
    ctx.fillStyle = mix(light, '#FFFFFF', 0.15)
    ctx.strokeStyle = hexAlpha(dark, 0.28)
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.ellipse(-9, -16, 11, 6, -0.55, 0, TAU)
    ctx.fill(); ctx.stroke()
    ctx.fillStyle = light
    ctx.beginPath()
    ctx.ellipse(10, -18, 12, 6.5, 0.48, 0, TAU)
    ctx.fill(); ctx.stroke()
    ctx.restore()
    // 叶脉微光
    ctx.strokeStyle = hexAlpha(light, 0.45)
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(0, -70)
    ctx.quadraticCurveTo(3, -56, 0, -46)
    ctx.moveTo(0, -60)
    ctx.quadraticCurveTo(9, -62, 13, -57)
    ctx.moveTo(0, -56)
    ctx.quadraticCurveTo(-8, -58, -12, -53)
    ctx.stroke()
    // 高光
    ctx.fillStyle = 'rgba(255,255,255,0.20)'
    ctx.beginPath()
    ctx.ellipse(-17, -62, 9, 15, -0.5, 0, TAU)
    ctx.fill()
    this.sphere(ctx, 0, -42, 30, 34, light, dark, 0.9)
    this.face(C, f, 0, -40, 13.5, 9.6)
  }

  // -------------------------------------------------------------------------
  // 物种：向日葵团子
  // -------------------------------------------------------------------------
  private drawFlower(C: Record<string, string>, tint: string, accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#D9A23E'
    const light = C.bodyLight || '#FFE3A3'
    // 脚丫
    ctx.fillStyle = mix(dark, '#8A5A2E', 0.35)
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 13, -4, 9.5, 6, 0, 0, TAU)
      ctx.fill()
    }
    // 花瓣一圈（圆润，微微摆动）
    const petalA = mix(light, accent, 0.35)
    const petalB = mix(light, '#FFFFFF', 0.18)
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + 0.2 + Math.sin(t * 1.4 + i) * 0.025
      ctx.save()
      ctx.translate(0, -42)
      ctx.rotate(a)
      const pg = ctx.createLinearGradient(0, -32, 0, -58)
      pg.addColorStop(0, petalA)
      pg.addColorStop(1, petalB)
      ctx.fillStyle = pg
      ctx.strokeStyle = hexAlpha(dark, 0.22)
      ctx.lineWidth = 1.3
      ctx.beginPath()
      ctx.ellipse(0, -42, 11.5, 16.5, 0, 0, TAU)
      ctx.fill()
      ctx.stroke()
      // 花瓣内小高光
      ctx.fillStyle = 'rgba(255,255,255,0.28)'
      ctx.beginPath()
      ctx.ellipse(-3, -48, 3.5, 7, 0.2, 0, TAU)
      ctx.fill()
      ctx.restore()
    }
    // 圆滚滚的花盘脸
    const isAccent = mix(accent, light, 0.4)
    const discGrad = ctx.createRadialGradient(-10, -54, 4, 0, -42, 34)
    discGrad.addColorStop(0, mix(tint, light, 0.5))
    discGrad.addColorStop(0.62, C.body || '#F4C86A')
    discGrad.addColorStop(1, dark)
    ctx.fillStyle = discGrad
    ctx.strokeStyle = hexAlpha(dark, 0.4)
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.arc(0, -42, 30.5, 0, TAU)
    ctx.fill()
    ctx.stroke()
    // 花盘边缘的小瓜子纹
    ctx.fillStyle = hexAlpha(mix(dark, '#7A4A22', 0.25), 0.32)
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU + 0.15
      ctx.beginPath()
      ctx.arc(Math.cos(a) * 25.5, -42 + Math.sin(a) * 25.5, 1.7, 0, TAU)
      ctx.fill()
    }
    // 脸部高光
    ctx.fillStyle = 'rgba(255,255,255,0.22)'
    ctx.beginPath()
    ctx.ellipse(-15, -60, 10, 6, -0.45, 0, TAU)
    ctx.fill()
    this.sphere(ctx, 0, -42, 26, 26, light, dark, 0.75)
    void isAccent
    this.face(C, f, 0, -42, 12.8, 9.2)
    // 小叶子手
    ctx.fillStyle = mix(C.body || '#F4C86A', light, 0.3)
    ctx.strokeStyle = hexAlpha(dark, 0.28)
    ctx.lineWidth = 1.2
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 40, -34, 8.5, 5.2, s * 0.55, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
  }

  // -------------------------------------------------------------------------
  // 物种：松树苗苗
  // -------------------------------------------------------------------------
  private drawSapling(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#4E8557'
    const light = C.bodyLight || '#A9D6A6'
    const body = C.body || '#7FB583'
    // 小棕脚
    ctx.fillStyle = '#A87852'
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 12, -3, 8.5, 5.2, s * 0.1, 0, TAU)
      ctx.fill()
    }
    // 树干
    ctx.fillStyle = '#B3835B'
    ctx.strokeStyle = 'rgba(94,63,40,0.35)'
    ctx.lineWidth = 1.3
    roundRectPath(ctx, -6.5, -30, 13, 28, 6)
    ctx.fill(); ctx.stroke()
    // 三层云朵状树冠
    const sway = Math.sin(t * 1.7) * 0.035
    const layers: Array<[number, number, number, number, number]> = [
      [0, -30, 38, 21, 0.0],
      [0, -49, 31, 18.5, -sway * 8],
      [0, -66, 23, 16.5, sway * 14]
    ]
    for (const [cx, cy, rx, ry, swayX] of layers) {
      const lg = ctx.createLinearGradient(-rx, cy - ry, rx, cy + ry)
      lg.addColorStop(0, mix(tint, light, 0.55))
      lg.addColorStop(0.55, body)
      lg.addColorStop(1, dark)
      ctx.fillStyle = lg
      ctx.strokeStyle = hexAlpha(dark, 0.34)
      ctx.lineWidth = 1.7
      ctx.beginPath()
      ctx.ellipse(cx + swayX, cy, rx, ry, 0, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    // 树冠上的小绒毛（云朵感小圆）
    for (const [x, y, r] of [[-24, -34, 12], [23, -36, 13], [-17, -52, 10], [15, -54, 10]] as const) {
      ctx.fillStyle = mix(body, light, 0.25)
      ctx.beginPath()
      ctx.ellipse(x, y, r, r * 0.82, 0, 0, TAU)
      ctx.fill()
    }
    // 顶部小星星
    ctx.save()
    ctx.translate(0, -85)
    ctx.rotate(Math.sin(t * 2.2) * 0.18)
    ctx.fillStyle = '#FFF6C9'
    ctx.strokeStyle = hexAlpha(dark, 0.28)
    ctx.lineWidth = 1.1
    starPath(ctx, 0, 0, 5.2, 2.3, 5)
    ctx.fill(); ctx.stroke()
    ctx.restore()
    // 高光
    ctx.fillStyle = 'rgba(255,255,255,0.18)'
    ctx.beginPath()
    ctx.ellipse(-19, -64, 8, 10, -0.5, 0, TAU)
    ctx.fill()
    // 松针小手臂
    ctx.fillStyle = body
    ctx.strokeStyle = hexAlpha(dark, 0.3)
    ctx.lineWidth = 1.2
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 36, -38, 8, 5, s * 0.5, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    this.sphere(ctx, 0, -48, 28, 21, light, dark, 0.6)
    this.face(C, f, 0, -37, 11.6, 8.8)
  }

  // -------------------------------------------------------------------------
  // 物种：发光蘑菇崽
  // -------------------------------------------------------------------------
  private drawMushroom(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#C46E6C'
    const light = C.bodyLight || '#F7C1B8'
    const glow = C.glow || '#FFE9A8'
    // 小粉鞋脚
    ctx.fillStyle = '#E7A7A0'
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 13, -3, 9, 5.6, 0, 0, TAU)
      ctx.fill()
    }
    // 软乎乎的菌柄身体
    const stemGrad = ctx.createLinearGradient(-18, -46, 18, -4)
    stemGrad.addColorStop(0, '#FDF3E4')
    stemGrad.addColorStop(0.6, '#F4E3CE')
    stemGrad.addColorStop(1, '#DFC7AE')
    ctx.fillStyle = stemGrad
    ctx.strokeStyle = 'rgba(120, 86, 66, 0.28)'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(-17, -6)
    ctx.bezierCurveTo(-21, -26, -22, -42, -15, -50)
    ctx.lineTo(15, -50)
    ctx.bezierCurveTo(22, -42, 21, -26, 17, -6)
    ctx.quadraticCurveTo(0, 1, -17, -6)
    ctx.closePath()
    ctx.fill(); ctx.stroke()
    // 小短手
    ctx.fillStyle = '#F7EADB'
    ctx.strokeStyle = 'rgba(120, 86, 66, 0.22)'
    ctx.lineWidth = 1.2
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 24, -29, 7, 5.2, s * 0.5, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    // 伞盖（带波浪下沿）
    const capGrad = ctx.createRadialGradient(-14, -68, 5, 0, -50, 58)
    capGrad.addColorStop(0, mix(tint, light, 0.45))
    capGrad.addColorStop(0.5, C.body || '#E8928C')
    capGrad.addColorStop(1, dark)
    ctx.fillStyle = capGrad
    ctx.strokeStyle = hexAlpha(dark, 0.4)
    ctx.lineWidth = 1.9
    ctx.beginPath()
    ctx.moveTo(-44, -40)
    ctx.bezierCurveTo(-44, -74, -22, -89, 0, -89)
    ctx.bezierCurveTo(22, -89, 44, -74, 44, -40)
    ctx.quadraticCurveTo(22, -31, 0, -35)
    ctx.quadraticCurveTo(-22, -31, -44, -40)
    ctx.closePath()
    ctx.fill(); ctx.stroke()
    // 伞盖上的奶油色斑点（微微发光）
    const spots: Array<[number, number, number]> = [[-24, -57, 6.6], [6, -73, 8], [26, -55, 5.6], [-4, -50, 4], [38, -46, 3]]
    for (const [sx, sy, r] of spots) {
      const rg = ctx.createRadialGradient(sx - r * 0.3, sy - r * 0.3, 0, sx, sy, r)
      rg.addColorStop(0, '#FFF8EA')
      rg.addColorStop(0.7, '#FFEFD8')
      rg.addColorStop(1, hexAlpha(glow, 0.55))
      ctx.fillStyle = rg
      ctx.beginPath()
      ctx.arc(sx, sy + Math.sin(t * 1.6 + sx) * 0.5, r, 0, TAU)
      ctx.fill()
    }
    // 伞盖高光
    ctx.fillStyle = 'rgba(255,255,255,0.24)'
    ctx.beginPath()
    ctx.ellipse(-22, -70, 12, 6.5, -0.5, 0, TAU)
    ctx.fill()
    this.sphere(ctx, 0, -62, 37, 22, light, dark, 0.7)
    this.face(C, f, 0, -25, 9.6, 8.2)
  }

  // -------------------------------------------------------------------------
  // 物种：小豆芽
  // -------------------------------------------------------------------------
  private drawSprout(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#8EAE63'
    const light = C.bodyLight || '#E4EFC4'
    // 小脚
    ctx.fillStyle = dark
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 11, -3, 7.5, 4.6, 0, 0, TAU)
      ctx.fill()
    }
    // 小短手
    ctx.fillStyle = light
    ctx.strokeStyle = hexAlpha(dark, 0.3)
    ctx.lineWidth = 1.2
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 27, -31, 7, 5, s * 0.55, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    // 豆芽身体（梨形）
    const grad = ctx.createLinearGradient(-24, -66, 22, -2)
    grad.addColorStop(0, mix(tint, light, 0.45))
    grad.addColorStop(0.55, C.body || '#CFE2A4')
    grad.addColorStop(1, dark)
    ctx.fillStyle = grad
    ctx.strokeStyle = hexAlpha(dark, 0.34)
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.moveTo(0, -68)
    ctx.bezierCurveTo(15, -66, 27, -51, 27, -34)
    ctx.bezierCurveTo(27, -14, 15, -2, 0, -2)
    ctx.bezierCurveTo(-15, -2, -27, -14, -27, -34)
    ctx.bezierCurveTo(-27, -51, -15, -66, 0, -68)
    ctx.closePath()
    ctx.fill(); ctx.stroke()
    // 头顶小芽
    ctx.save()
    ctx.translate(0, -66)
    ctx.rotate(Math.sin(t * 2.3) * 0.08)
    ctx.strokeStyle = dark
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(-1, -8, 0, -15)
    ctx.stroke()
    ctx.fillStyle = mix(light, '#FFFFFF', 0.2)
    ctx.strokeStyle = hexAlpha(dark, 0.3)
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.ellipse(-10, -19, 11, 6, -0.6, 0, TAU)
    ctx.fill(); ctx.stroke()
    ctx.fillStyle = light
    ctx.beginPath()
    ctx.ellipse(11, -21, 12, 6.5, 0.48, 0, TAU)
    ctx.fill(); ctx.stroke()
    ctx.restore()
    // 肚子高光 & 顶部反光
    ctx.fillStyle = 'rgba(255,255,255,0.28)'
    ctx.beginPath()
    ctx.ellipse(-9, -38, 8, 15, -0.25, 0, TAU)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.42)'
    ctx.beginPath()
    ctx.ellipse(5, -58, 5, 3.5, -0.3, 0, TAU)
    ctx.fill()
    this.sphere(ctx, 0, -33, 23, 29, light, dark, 0.85)
    this.face(C, f, 0, -36, 11.2, 8.9)
  }

  // -------------------------------------------------------------------------
  // 物种：小莓果（草莓）
  // -------------------------------------------------------------------------
  private drawBerry(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#C94F63'
    const light = C.bodyLight || '#FFB3B8'
    // 小脚
    ctx.fillStyle = dark
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 11, -3, 7.5, 4.6, 0, 0, TAU)
      ctx.fill()
    }
    // 小短手
    ctx.fillStyle = mix(C.body || '#F0707E', light, 0.25)
    ctx.strokeStyle = hexAlpha(dark, 0.3)
    ctx.lineWidth = 1.2
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 30, -32, 7, 5, s * 0.55, 0, TAU)
      ctx.fill(); ctx.stroke()
    }
    // 草莓身体
    const grad = ctx.createRadialGradient(-12, -50, 4, 0, -32, 42)
    grad.addColorStop(0, mix(tint, light, 0.4))
    grad.addColorStop(0.55, C.body || '#F0707E')
    grad.addColorStop(1, dark)
    ctx.fillStyle = grad
    ctx.strokeStyle = hexAlpha(dark, 0.4)
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.moveTo(0, -65)
    ctx.bezierCurveTo(20, -65, 32, -52, 31, -35)
    ctx.bezierCurveTo(30, -17, 16, -2, 0, -2)
    ctx.bezierCurveTo(-16, -2, -30, -17, -31, -35)
    ctx.bezierCurveTo(-32, -52, -20, -65, 0, -65)
    ctx.closePath()
    ctx.fill(); ctx.stroke()
    // 草莓籽
    ctx.fillStyle = 'rgba(255, 242, 214, 0.85)'
    const seeds: Array<[number, number, number]> = [
      [-20, -38, 0.3], [20, -40, -0.3], [-14, -50, 0.4], [14, -51, -0.4], [-24, -28, 0.1],
      [24, -29, -0.1], [-8, -22, 0.2], [9, -22, -0.2], [0, -55, 0], [-18, -18, 0.5], [16, -17, -0.5]
    ]
    for (const [sx, sy, rot] of seeds) {
      ctx.beginPath()
      ctx.ellipse(sx, sy, 1.5, 2.3, rot, 0, TAU)
      ctx.fill()
    }
    // 顶部绿叶萼片
    ctx.save()
    ctx.translate(0, -62)
    ctx.rotate(Math.sin(t * 1.8) * 0.04)
    for (const a of [-1.15, -0.55, 0, 0.55, 1.15]) {
      ctx.save()
      ctx.rotate(a)
      const lg = ctx.createLinearGradient(0, -4, 0, -18)
      lg.addColorStop(0, '#6FAE63')
      lg.addColorStop(1, '#9CD187')
      ctx.fillStyle = lg
      ctx.strokeStyle = 'rgba(58, 102, 52, 0.35)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.ellipse(0, -9, 4.5, 9.5, 0, 0, TAU)
      ctx.fill(); ctx.stroke()
      ctx.restore()
    }
    ctx.strokeStyle = '#6FAE63'
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(2, -6, 0, -11)
    ctx.stroke()
    ctx.restore()
    // 高光
    ctx.fillStyle = 'rgba(255,255,255,0.26)'
    ctx.beginPath()
    ctx.ellipse(-15, -47, 8, 12, -0.45, 0, TAU)
    ctx.fill()
    this.sphere(ctx, 0, -33, 26, 28, light, dark, 0.8)
    this.face(C, f, 0, -34, 11.2, 8.9)
  }

  // -------------------------------------------------------------------------
  // 物种：四叶草
  // -------------------------------------------------------------------------
  private drawClover(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#3F7A55'
    const light = C.bodyLight || '#B7E4B0'
    // 小脚与茎
    ctx.fillStyle = dark
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 9, -3, 7, 4.2, 0, 0, TAU)
      ctx.fill()
    }
    ctx.strokeStyle = '#5E9B6B'
    ctx.lineWidth = 3.4
    ctx.beginPath()
    ctx.moveTo(0, -22)
    ctx.quadraticCurveTo(1.5, -12, 0, -4)
    ctx.stroke()
    // 四片叶子（心形叶片）
    const leafGradBase = (rot: number) => {
      ctx.save()
      ctx.translate(0, -44)
      ctx.rotate(rot + Math.sin(t * 1.5 + rot) * 0.035)
      const lg = ctx.createLinearGradient(0, 0, 0, -34)
      lg.addColorStop(0, dark)
      lg.addColorStop(0.55, C.body || '#63AD7F')
      lg.addColorStop(1, mix(tint, light, 0.5))
      ctx.fillStyle = lg
      ctx.strokeStyle = hexAlpha(dark, 0.36)
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(0, -2)
      ctx.bezierCurveTo(13, -6, 23, -20, 16, -30)
      ctx.bezierCurveTo(11, -37, 2, -34, 0, -28)
      ctx.bezierCurveTo(-2, -34, -11, -37, -16, -30)
      ctx.bezierCurveTo(-23, -20, -13, -6, 0, -2)
      ctx.closePath()
      ctx.fill(); ctx.stroke()
      // 叶脉
      ctx.strokeStyle = hexAlpha(light, 0.55)
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(0, -5)
      ctx.quadraticCurveTo(0, -18, 0, -28)
      ctx.stroke()
      ctx.restore()
    }
    for (const a of [0.5, Math.PI - 0.5, Math.PI + 0.5, -0.5]) leafGradBase(a)
    // 中央小脸圆盘
    const discGrad = ctx.createRadialGradient(-6, -50, 2, 0, -44, 24)
    discGrad.addColorStop(0, mix(tint, light, 0.45))
    discGrad.addColorStop(0.7, light)
    discGrad.addColorStop(1, mix(light, dark, 0.45))
    ctx.fillStyle = discGrad
    ctx.strokeStyle = hexAlpha(dark, 0.35)
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.arc(0, -44, 21.5, 0, TAU)
    ctx.fill(); ctx.stroke()
    ctx.fillStyle = 'rgba(255,255,255,0.28)'
    ctx.beginPath()
    ctx.ellipse(-7, -55, 6, 4, -0.4, 0, TAU)
    ctx.fill()
    this.sphere(ctx, 0, -44, 19, 19, light, dark, 0.7)
    this.face(C, f, 0, -43, 9.6, 8.1)
  }

  // -------------------------------------------------------------------------
  // 物种：仙人掌宝宝
  // -------------------------------------------------------------------------
  private drawCactus(C: Record<string, string>, tint: string, _accent: string, f: Face, t: number): void {
    const ctx = this.ctx
    const dark = C.bodyDark || '#3F8676'
    const light = C.bodyLight || '#B9E8D6'
    // 小脚
    ctx.fillStyle = '#D9A88F'
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(s * 12, -3, 8.5, 5.2, 0, 0, TAU)
      ctx.fill()
    }
    // 圆滚滚的手臂（上下轻轻晃动）
    const armSwing = Math.sin(t * 1.7) * 0.06
    const armGrad = ctx.createLinearGradient(-40, -52, -22, -28)
    armGrad.addColorStop(0, mix(tint, light, 0.35))
    armGrad.addColorStop(1, dark)
    for (const s of [-1, 1]) {
      ctx.save()
      ctx.translate(s * 25, -40)
      ctx.rotate(s * (0.25 + armSwing))
      ctx.fillStyle = armGrad
      ctx.strokeStyle = hexAlpha(dark, 0.36)
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.ellipse(s * 8, -1, 8.5, 14, 0, 0, TAU)
      ctx.fill(); ctx.stroke()
      ctx.restore()
    }
    // 柱状身体
    const grad = ctx.createLinearGradient(-26, -82, 24, -4)
    grad.addColorStop(0, mix(tint, light, 0.42))
    grad.addColorStop(0.5, C.body || '#6FB8A2')
    grad.addColorStop(1, dark)
    ctx.fillStyle = grad
    ctx.strokeStyle = hexAlpha(dark, 0.4)
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.moveTo(-24, -8)
    ctx.bezierCurveTo(-26, -74, -17, -85, 0, -85)
    ctx.bezierCurveTo(17, -85, 26, -74, 24, -8)
    ctx.bezierCurveTo(24, -1, -24, -1, -24, -8)
    ctx.closePath()
    ctx.fill(); ctx.stroke()
    // 棱纹
    ctx.strokeStyle = hexAlpha(light, 0.4)
    ctx.lineWidth = 2
    for (const rx of [-11, 0, 11]) {
      ctx.beginPath()
      ctx.moveTo(rx, -79)
      ctx.quadraticCurveTo(rx * 0.75, -42, rx * 0.92, -8)
      ctx.stroke()
    }
    // 小软刺
    ctx.strokeStyle = 'rgba(255, 250, 224, 0.8)'
    ctx.lineWidth = 1.6
    for (const side of [-1, 1]) {
      for (const sy of [-62, -48, -34, -20]) {
        const sx = side * (22 - Math.abs(sy + 84) * 0.06)
        ctx.beginPath()
        ctx.moveTo(side * 21, sy)
        ctx.lineTo(side * (21 + 5.5), sy - 2)
        ctx.stroke()
      }
    }
    // 顶部小花
    ctx.save()
    ctx.translate(0, -86)
    ctx.rotate(Math.sin(t * 1.9) * 0.06)
    for (let i = 0; i < 5; i++) {
      ctx.save()
      ctx.rotate((i / 5) * TAU)
      const pg = ctx.createLinearGradient(0, -4, 0, -14)
      pg.addColorStop(0, '#FF9DB5')
      pg.addColorStop(1, '#FFD5DD')
      ctx.fillStyle = pg
      ctx.beginPath()
      ctx.ellipse(0, -8, 5.2, 7.4, 0, 0, TAU)
      ctx.fill()
      ctx.restore()
    }
    ctx.fillStyle = '#FFE08A'
    ctx.beginPath()
    ctx.arc(0, 0, 4.4, 0, TAU)
    ctx.fill()
    ctx.restore()
    // 高光
    ctx.fillStyle = 'rgba(255,255,255,0.22)'
    ctx.beginPath()
    ctx.ellipse(-15, -64, 6, 13, -0.18, 0, TAU)
    ctx.fill()
    this.sphere(ctx, 0, -42, 21, 34, light, dark, 0.85)
    this.face(C, f, 0, -37, 11.2, 8.9)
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
