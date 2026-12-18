/**
 * 宠物渲染器：纯 Canvas2D 程序化绘制四类植物萌宠，零素材依赖。
 *
 * 支持物种：leaf（叶片精灵）/ flower（花苞团子）/ sapling（树苗伙伴）/ mushroom（发光蘑菇崽）
 * 视觉生命感由外部驱动：
 *   - state.params 提供摇摆/呼吸/眨眼/发光等平滑参数
 *   - physics.pos 提供物理位置，physics.dizzy 提供眩晕旋转
 *   - link.output 提供音乐律动（点头相位、发光、闭眼）
 *
 * 绘制顺序：投影 → 柔光 → 身体 → 五官 → 装饰 → 眩晕星圈
 */

import type { PetConfig } from '../../shared/types'
import type { PetStateMachine } from './PetStateMachine'
import type { PetPhysics } from './PetPhysics'
import type { AudioLinker } from './AudioLinker'

interface PetDef {
  id: string
  name: string
  species: 'leaf' | 'flower' | 'sapling' | 'mushroom'
  palette: Record<string, string>
}

export class PetRenderer {
  private ctx: CanvasRenderingContext2D
  private w: number
  private h: number
  private cfg: PetConfig
  private skinTint: string
  private skinAccent: string
  private blinkPhase = 0
  private blinkTimer = 0
  private blinkDuration = 0

  constructor(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    cfg: PetConfig
  ) {
    this.ctx = ctx
    this.w = width
    this.h = height
    this.cfg = cfg
    this.skinTint = cfg.skins[0]?.palette.tint ?? '#FFFFFF'
    this.skinAccent = cfg.skins[0]?.palette.accent ?? '#F7B7C4'
  }

  setSkin(skinId: string): void {
    const skin = this.cfg.skins.find((s) => s.id === skinId)
    if (skin) {
      this.skinTint = skin.palette.tint
      this.skinAccent = skin.palette.accent
    }
  }

  /** 当前宠物定义 */
  pet(cfg: PetConfig, id: string): PetDef {
    return cfg.pets.find((p) => p.id === id) ?? cfg.pets[0]
  }

  /**
   * 主绘制入口。
   * @param dtMs 帧间隔
   * @param petId 当前宠物 id
   * @param state 状态机
   * @param physics 物理
   * @param link 音乐联动
   */
  draw(
    dtMs: number,
    petId: string,
    state: PetStateMachine,
    physics: PetPhysics,
    link: AudioLinker
  ): void {
    const ctx = this.ctx
    ctx.clearRect(0, 0, this.w, this.h)

    const def = this.pet(this.cfg, petId)
    const p = state.params
    const t = Date.now() / 1000

    // —— 眨眼调度（随机周期）——
    this.blinkTimer -= dtMs
    if (this.blinkTimer <= 0 && this.blinkDuration <= 0) {
      const base = 2600 / Math.max(0.05, p.blinkRate)
      this.blinkTimer = base * (0.6 + Math.random() * 0.8)
      this.blinkDuration = 130
    }
    if (this.blinkDuration > 0) {
      this.blinkDuration -= dtMs
      this.blinkPhase = 1 - Math.max(0, this.blinkDuration) / 130
    } else {
      this.blinkPhase = 0
    }
    // 实际眼睛开合：状态目标 × 音乐闭眼 × 眨眼
    let eyeOpen = p.eyeOpen
    if (link.output.eyesClosed) eyeOpen = Math.min(eyeOpen, 0.15)
    if (this.blinkPhase > 0) {
      eyeOpen *= Math.abs(Math.cos(this.blinkPhase * Math.PI)) // 0→1→0 闭合再睁开
    }

    const scale = this.cfg.scale
    const breath = 1 + Math.sin(t * 2) * 0.03 * p.breathAmp
    // 音乐点头相位：每拍一个轻微下压
    const beatNod = link.output.beatPhase > 0 && link.output.beatPhase < 0.18
      ? Math.sin((link.output.beatPhase / 0.18) * Math.PI) * link.output.bounceAmp * 2
      : 0

    ctx.save()
    ctx.translate(physics.pos.x, physics.pos.y + beatNod)
    ctx.scale(scale * breath, scale * breath)

    // 摇摆：正弦 + 弹簧感（物理眩晕时叠加旋转）
    const sway = Math.sin(t * 2.2 * link.output.swayFreq) * 0.06 * p.swayAmp
      + (physics.dizzy > 0 ? Math.sin(t * 12) * 0.25 * physics.dizzy : 0)
    ctx.rotate(sway)

    // 拖拽时轻微倾斜（跟随速度）
    ctx.rotate(Math.max(-0.25, Math.min(0.25, physics.vel.x * 0.02)))

    // 地面投影
    ctx.save()
    ctx.globalAlpha = 0.18 * (1 - Math.min(1, (this.h - 40 - physics.pos.y) / 120))
    ctx.fillStyle = '#5E6E58'
    ctx.beginPath()
    ctx.ellipse(0, 34, 34 - beatNod, 7, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // ===== 特效层：呼吸辉光 + 音乐光波 + 旋转光斑（AI Tower 的平面毛玻璃做不到）=====
    const glow = Math.max(p.glow, link.output.glow)
    if (glow > 0.02) {
      // 1) 呼吸辉光：随呼吸节奏明暗起伏的柔光晕
      const breathGlow = 0.75 + 0.25 * Math.sin(t * 2)
      const r = 46 + 8 * breathGlow
      const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, r)
      grad.addColorStop(0, hexAlpha(def.palette.glow, 0.45 * glow * breathGlow))
      grad.addColorStop(0.55, hexAlpha(def.palette.glow, 0.16 * glow))
      grad.addColorStop(1, hexAlpha(def.palette.glow, 0))
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.fill()

      // 2) 旋转光斑：两颗缓慢绕行的高光点，模拟发光孢子
      for (let i = 0; i < 2; i++) {
        const a = t * (0.6 + i * 0.35) + i * Math.PI
        const ox = Math.cos(a) * 30
        const oy = Math.sin(a) * 17
        const sg = ctx.createRadialGradient(ox, oy, 0, ox, oy, 9)
        sg.addColorStop(0, hexAlpha(def.palette.glow, 0.8 * glow))
        sg.addColorStop(1, hexAlpha(def.palette.glow, 0))
        ctx.fillStyle = sg
        ctx.beginPath()
        ctx.arc(ox, oy, 9, 0, Math.PI * 2)
        ctx.fill()
      }

      // 3) 音乐踩点光波：播放时随 BPM 节拍扩散的同心光环
      if (link.output.beatPhase > 0 && link.output.beatPhase < 0.5 && link.state?.playing) {
        const pr = 30 + link.output.beatPhase * 46
        ctx.strokeStyle = hexAlpha(def.palette.glow, 0.5 * (1 - link.output.beatPhase * 2) * glow)
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(0, 0, pr, 0, Math.PI * 2)
        ctx.stroke()
      }
    }

    switch (def.species) {
      case 'leaf': this.drawLeaf(def, p, eyeOpen, t); break
      case 'flower': this.drawFlower(def, p, eyeOpen, t); break
      case 'sapling': this.drawSapling(def, p, eyeOpen, t); break
      case 'mushroom': this.drawMushroom(def, p, eyeOpen, t); break
    }

    // 眩晕星圈
    if (physics.dizzy > 0.15) {
      ctx.save()
      ctx.globalAlpha = Math.min(1, physics.dizzy)
      ctx.fillStyle = '#F5D97A'
      ctx.font = '14px sans-serif'
      const a = t * 6
      ctx.fillText('✦', Math.cos(a) * 30, -34 + Math.sin(a) * 6)
      ctx.fillText('✦', Math.cos(a + 2.1) * 30, -34 + Math.sin(a + 2.1) * 6)
      ctx.restore()
    }

    ctx.restore()
  }

  /** 通用五官：眼睛、腮红、嘴 */
  private drawFace(
    def: PetDef,
    p: { blush: number; gazeX: number; gazeY: number },
    eyeOpen: number,
    cx: number,
    cy: number,
    spread: number,
    eyeSize: number
  ): void {
    const ctx = this.ctx
    const blush = Math.max(p.blush, this.skinAccent ? 0.4 : 0)
    // 腮红
    if (blush > 0.1) {
      ctx.save()
      ctx.globalAlpha = blush * 0.55
      ctx.fillStyle = def.palette.cheek
      for (const s of [-1, 1]) {
        ctx.beginPath()
        ctx.ellipse(cx + s * spread * 1.5, cy + eyeSize * 0.9, eyeSize * 0.7, eyeSize * 0.42, 0, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
    // 眼睛（开合 > 0.05 才画睁开的眼）
    for (const s of [-1, 1]) {
      const ex = cx + s * spread
      const gx = p.gazeX * 0.25
      const gy = p.gazeY * 0.25
      ctx.fillStyle = def.palette.eye
      if (eyeOpen > 0.08) {
        ctx.save()
        ctx.translate(ex, cy)
        ctx.scale(1, eyeOpen)
        ctx.beginPath()
        ctx.ellipse(gx, gy, eyeSize * 0.55, eyeSize * 0.72, 0, 0, Math.PI * 2)
        ctx.fill()
        // 高光：主光斑 + 副光斑，形成水润有神的大眼
        ctx.fillStyle = '#FFFFFF'
        ctx.beginPath()
        ctx.arc(gx - eyeSize * 0.15, gy - eyeSize * 0.22, eyeSize * 0.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalAlpha = 0.7
        ctx.beginPath()
        ctx.arc(gx + eyeSize * 0.18, gy + eyeSize * 0.25, eyeSize * 0.09, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalAlpha = 1
        ctx.restore()
      } else {
        // 闭眼弯弯
        ctx.strokeStyle = def.palette.eye
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(ex, cy, eyeSize * 0.6, 0.15 * Math.PI, 0.85 * Math.PI)
        ctx.stroke()
      }
    }
    // 嘴
    ctx.strokeStyle = def.palette.eye
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.arc(cx + p.gazeX * 0.1, cy + eyeSize * 0.7, eyeSize * 0.35, 0.1 * Math.PI, 0.9 * Math.PI)
    ctx.stroke()
  }

  /** 叶片精灵 */
  private drawLeaf(def: PetDef, p: PetStateMachine['params'], eyeOpen: number, t: number): void {
    const ctx = this.ctx
    const C = def.palette
    // 叶柄与小手
    ctx.strokeStyle = C.bodyDark
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(0, 18); ctx.lineTo(0, 30)
    ctx.stroke()
    // 叶片身体（水滴形）
    const grad = ctx.createLinearGradient(-30, -34, 26, 26)
    grad.addColorStop(0, mix(this.skinTint, C.bodyLight, 0.6))
    grad.addColorStop(1, C.bodyDark)
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.moveTo(0, -40)
    ctx.bezierCurveTo(34, -26, 30, 22, 0, 30)
    ctx.bezierCurveTo(-30, 22, -34, -26, 0, -40)
    ctx.fill()
    // 叶脉微光
    ctx.strokeStyle = hexAlpha(C.bodyLight, 0.7)
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(0, -34); ctx.lineTo(0, 24)
    ctx.moveTo(0, -6); ctx.lineTo(16, -14)
    ctx.moveTo(0, 6); ctx.lineTo(-16, -2)
    ctx.stroke()
    // 嫩芽
    ctx.fillStyle = C.bodyLight
    ctx.beginPath()
    ctx.ellipse(0, -42, 5, 9, Math.sin(t * 3) * 0.2, 0, Math.PI * 2)
    ctx.fill()
    this.drawFace(def, p, eyeOpen, 0, -6, 11, 8)
  }

  /** 花苞团子 */
  private drawFlower(def: PetDef, p: PetStateMachine['params'], eyeOpen: number, t: number): void {
    const ctx = this.ctx
    const C = def.palette
    // 花瓣（一圈椭圆）
    ctx.fillStyle = mix(this.skinAccent, C.bodyLight, 0.3)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.sin(t * 1.5) * 0.02
      ctx.save()
      ctx.rotate(a)
      ctx.beginPath()
      ctx.ellipse(0, -30, 11, 18, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
    // 花心脸
    const grad = ctx.createRadialGradient(-6, -8, 3, 0, 0, 26)
    grad.addColorStop(0, mix(this.skinTint, C.bodyLight, 0.5))
    grad.addColorStop(1, C.bodyDark)
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(0, 0, 26, 0, Math.PI * 2)
    ctx.fill()
    this.drawFace(def, p, eyeOpen, 0, 0, 9, 7)
  }

  /** 树苗伙伴 */
  private drawSapling(def: PetDef, p: PetStateMachine['params'], eyeOpen: number, t: number): void {
    const ctx = this.ctx
    const C = def.palette
    // 花盆
    ctx.fillStyle = '#C89B7B'
    ctx.beginPath()
    ctx.moveTo(-20, 16); ctx.lineTo(20, 16); ctx.lineTo(15, 34); ctx.lineTo(-15, 34)
    ctx.closePath(); ctx.fill()
    // 树干
    ctx.strokeStyle = '#9A6E4F'
    ctx.lineWidth = 7
    ctx.beginPath()
    ctx.moveTo(0, 18); ctx.lineTo(0, -12)
    ctx.stroke()
    // 树冠（三团圆润）
    const grad = ctx.createLinearGradient(-26, -30, 22, 14)
    grad.addColorStop(0, mix(this.skinTint, C.bodyLight, 0.6))
    grad.addColorStop(1, C.bodyDark)
    ctx.fillStyle = grad
    for (const [x, y, r] of [[-16, -12, 16], [16, -12, 16], [0, -26, 20]]) {
      ctx.beginPath()
      ctx.arc(x, y + Math.sin(t * 2 + x) * 1.2, r, 0, Math.PI * 2)
      ctx.fill()
    }
    this.drawFace(def, p, eyeOpen, 0, -12, 9, 7)
  }

  /** 发光蘑菇崽 */
  private drawMushroom(def: PetDef, p: PetStateMachine['params'], eyeOpen: number, t: number): void {
    const ctx = this.ctx
    const C = def.palette
    // 菌柄身体
    const bg = ctx.createLinearGradient(-18, 0, 18, 30)
    bg.addColorStop(0, '#F5E8D6')
    bg.addColorStop(1, '#D9C5AE')
    ctx.fillStyle = bg
    ctx.beginPath()
    ctx.moveTo(-16, 30)
    ctx.quadraticCurveTo(-20, 2, -14, -2)
    ctx.lineTo(14, -2)
    ctx.quadraticCurveTo(20, 2, 16, 30)
    ctx.closePath(); ctx.fill()
    // 伞盖
    ctx.fillStyle = C.body
    ctx.beginPath()
    ctx.arc(0, -2, 32, Math.PI, 0)
    ctx.quadraticCurveTo(0, 8, -32, -2)
    ctx.fill()
    // 伞盖斑点（发光孢子）
    ctx.fillStyle = hexAlpha(C.glow, 0.9)
    for (const [x, y, r] of [[-14, -14, 4], [10, -20, 5], [20, -8, 3], [-2, -26, 3]]) {
      ctx.beginPath()
      ctx.arc(x, y + Math.sin(t * 2 + x) * 1, r, 0, Math.PI * 2)
      ctx.fill()
    }
    this.drawFace(def, p, eyeOpen, 0, 14, 8, 6)
  }
}

/** 十六进制颜色转 rgba */
function hexAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const r = parseInt(full.slice(0, 2), 16)
  const g = parseInt(full.slice(2, 4), 16)
  const b = parseInt(full.slice(4, 6), 16)
  return `rgba(${r},${g},${b},${alpha})`
}

/** 线性混合两个十六进制颜色 */
function mix(a: string, b: string, t: number): string {
  const parse = (hex: string) => {
    const h = hex.replace('#', '')
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)]
  }
  const ca = parse(a), cb = parse(b)
  const r = Math.round(ca[0] * (1 - t) + cb[0] * t)
  const g = Math.round(ca[1] * (1 - t) + cb[1] * t)
  const bl = Math.round(ca[2] * (1 - t) + cb[2] * t)
  return `rgb(${r},${g},${bl})`
}
