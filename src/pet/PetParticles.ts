/**
 * 粒子特效引擎 v2 —— 超越平面毛玻璃的实时粒子系统。
 *
 * 相比 v1（5 种符号、单一上飘），本版新增：
 *  - 粒子类型：爱心/花瓣/音符/星星/闪光/落叶/气泡/睡意Z/光环/拖尾/光点
 *  - 运动模式：上飘(float)/下落(fall)/爆发(burst)/环绕(orbit)/光波(ring)/悬停(hover)
 *  - 辉光渲染：每个粒子可带 shadowBlur 光晕，模拟发光孢子质感
 *  - 环境层：持续飘落的光点，营造「小生命住在光里」的氛围
 *
 * 全部基于固定对象池，零运行时分配、无 GC 抖动，稳定 60FPS。
 */

export type ParticleKind =
  | 'heart' | 'petal' | 'note' | 'star' | 'sparkle'
  | 'leaf' | 'bubble' | 'zzz' | 'ring' | 'trail' | 'glow'

export type MotionMode = 'float' | 'fall' | 'burst' | 'orbit' | 'ring' | 'hover'

interface Particle {
  active: boolean
  kind: ParticleKind
  mode: MotionMode
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  rot: number
  vrot: number
  color: string
  glow: number
  gravity: number
  /** 环绕/光波用：中心点与半径 */
  cx: number
  cy: number
  radius: number
  phase: number
}

/** 文字符号类粒子（glow/trail/ring/bubble 走几何渲染，不在此列） */
const GLYPHS: Partial<Record<ParticleKind, string>> = {
  heart: '♥', petal: '❀', note: '♪', star: '✦',
  sparkle: '✧', leaf: '🍃', zzz: 'z'
}

function defaultGravity(mode: MotionMode): number {
  switch (mode) {
    case 'fall': return 0.02
    case 'burst': return 0.06
    case 'float': return -0.008
    case 'hover': return -0.004
    default: return 0
  }
}

function defaultSize(kind: ParticleKind): number {
  switch (kind) {
    case 'note': return 16
    case 'heart': return 14
    case 'leaf': return 13
    case 'zzz': return 12
    default: return 11
  }
}

function makeParticle(): Particle {
  return {
    active: false, kind: 'heart', mode: 'float', x: 0, y: 0, vx: 0, vy: 0,
    life: 0, maxLife: 1, size: 12, rot: 0, vrot: 0, color: '#F3B8AE',
    glow: 6, gravity: 0, cx: 0, cy: 0, radius: 0, phase: 0
  }
}

export class ParticlePool {
  private pool: Particle[] = []

  constructor(max = 90) {
    for (let i = 0; i < max; i++) this.pool.push(makeParticle())
  }

  /** 取一个空闲粒子并做通用初始化 */
  private spawn(kind: ParticleKind, mode: MotionMode, color: string, size?: number): Particle | null {
    const p = this.pool.find((q) => !q.active)
    if (!p) return null
    Object.assign(p, makeParticle(), { active: true, kind, mode, color })
    p.size = size ?? defaultSize(kind)
    // 发光大幅收敛：柔光微粒而非高亮闪光，避免晃眼
    p.glow = kind === 'glow' || kind === 'trail' ? 5 : 2
    p.gravity = defaultGravity(mode)
    return p
  }

  /** 通用发射（size 可选：按宠物体型/品种缩放粒子大小，不传则用类型默认值） */
  emit(
    kind: ParticleKind,
    x: number,
    y: number,
    count = 6,
    color = '#F3B8AE',
    mode: MotionMode = 'burst',
    size?: number,
    radius?: number
  ): void {
    let spawned = 0
    for (let i = 0; i < count; i++) {
      const p = this.spawn(kind, mode, color, size)
      if (!p) break
      p.x = x + (Math.random() - 0.5) * 16
      p.y = y + (Math.random() - 0.5) * 10
      switch (mode) {
        case 'burst': {
          const angle = Math.random() * Math.PI * 2
          const speed = 1.5 + Math.random() * 3
          p.vx = Math.cos(angle) * speed
          p.vy = Math.sin(angle) * speed - 0.5
          p.maxLife = p.life = 35 + Math.random() * 30
          break
        }
        case 'float': {
          p.vx = (Math.random() - 0.5) * 1.2
          p.vy = -0.8 - Math.random() * 1.4
          p.maxLife = p.life = 45 + Math.random() * 45
          break
        }
        case 'fall': {
          p.vx = (Math.random() - 0.5) * 0.8
          p.vy = 0.3 + Math.random() * 0.5
          p.maxLife = p.life = 90 + Math.random() * 70
          p.rot = Math.random() * Math.PI * 2
          p.vrot = (Math.random() - 0.5) * 0.06
          break
        }
        case 'hover': {
          p.vx = (Math.random() - 0.5) * 0.5
          p.vy = -0.3 - Math.random() * 0.4
          p.maxLife = p.life = 60 + Math.random() * 40
          break
        }
        case 'orbit': {
          p.maxLife = p.life = 120 + Math.random() * 90
          p.rot = Math.random() * Math.PI * 2
          p.phase = 0.02 + Math.random() * 0.015
          p.radius = radius ?? (30 + Math.random() * 20)
          p.cx = x; p.cy = y
          break
        }
        case 'ring': {
          p.maxLife = p.life = 30
          p.size = 8
          p.radius = 10
          p.x = x; p.y = y
          break
        }
      }
      spawned++
    }
  }

  /** 扩散光环：音乐踩点/点击涟漪 */
  emitRing(x: number, y: number, color = '#BFE0B0'): void {
    this.emit('ring', x, y, 1, color, 'ring')
  }

  /** 环绕光点：宠物周围缓慢旋转的发光孢子（radius/size 可按宠物体型缩放） */
  emitOrbit(x: number, y: number, color = '#DFF6C8', count = 3, radius?: number, size?: number): void {
    this.emit('glow', x, y, count, color, 'orbit', size, radius)
  }

  /** 环境粒子：持续飘落的光点/落叶 */
  emitAmbient(kind: ParticleKind, x: number, y: number, color: string): void {
    const mode: MotionMode = kind === 'leaf' || kind === 'sparkle' ? 'fall' : kind === 'note' ? 'float' : 'hover'
    this.emit(kind, x, y, 1, color, mode)
  }

  /** 拖拽拖尾：沿路径留下渐隐光点 */
  emitTrail(x: number, y: number, color = '#DFF6C8'): void {
    const p = this.spawn('trail', 'hover', color, 10 + Math.random() * 6)
    if (!p) return
    p.x = x; p.y = y
    p.maxLife = p.life = 22
    p.gravity = 0
  }

  /** 更新 */
  update(dtMs: number): void {
    const dt = Math.min(dtMs, 34) / 16.67
    for (const p of this.pool) {
      if (!p.active) continue
      switch (p.mode) {
        case 'orbit': {
          p.rot += p.phase * dt
          p.x = p.cx + Math.cos(p.rot) * p.radius
          p.y = p.cy + Math.sin(p.rot) * p.radius * 0.55
          break
        }
        case 'ring': {
          p.radius += 2.6 * dt
          break
        }
        default: {
          p.x += p.vx * dt
          p.y += p.vy * dt
          p.vy += p.gravity * dt
          p.rot += p.vrot * dt
        }
      }
      p.life -= dt
      if (p.life <= 0) p.active = false
    }
  }

  /** 绘制：几何类与符号类分别渲染 */
  draw(ctx: CanvasRenderingContext2D): void {
    for (const p of this.pool) {
      if (!p.active) continue
      const ratio = p.life / p.maxLife
      // 淡入淡出更柔和：整体透明度降低，粒子像细小的微尘
      const alpha = Math.min(0.72, ratio * 1.8) * (ratio < 0.15 ? ratio / 0.15 : 1)
      ctx.save()
      ctx.globalAlpha = alpha

      if (p.kind === 'ring') {
        ctx.strokeStyle = p.color
        ctx.lineWidth = 1.6 * ratio
        ctx.shadowColor = p.color
        ctx.shadowBlur = p.glow
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2)
        ctx.stroke()
      } else if (p.kind === 'glow' || p.kind === 'trail' || p.kind === 'bubble') {
        const r = p.size * (p.kind === 'trail' ? ratio : 1)
        // 柔光：中心透明度压低，用更宽的渐隐，营造柔雾而非亮点
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r)
        g.addColorStop(0, hexAlphaSoft(p.color, 0.5))
        g.addColorStop(0.55, hexAlphaSoft(p.color, 0.16))
        g.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
        ctx.fill()
      } else {
        ctx.translate(p.x, p.y)
        ctx.rotate(p.rot)
        ctx.font = `${p.size}px sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = p.color
        ctx.shadowColor = p.color
        ctx.shadowBlur = p.glow
        ctx.fillText(GLYPHS[p.kind] ?? '✦', 0, 0)
      }
      ctx.restore()
    }
  }

  get activeCount(): number {
    return this.pool.filter((p) => p.active).length
  }
}

/** 把 #RRGGBB 转成 rgba 并套用透明度（供柔光粒子使用，避免引入额外依赖） */
function hexAlphaSoft(hex: string, alpha: number): string {
  const h = (hex || '#FFFFFF').replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const r = parseInt(full.slice(0, 2), 16) || 0
  const g = parseInt(full.slice(2, 4), 16) || 0
  const b = parseInt(full.slice(4, 6), 16) || 0
  const a = Math.max(0, Math.min(1, alpha))
  return `rgba(${r},${g},${b},${a})`
}
