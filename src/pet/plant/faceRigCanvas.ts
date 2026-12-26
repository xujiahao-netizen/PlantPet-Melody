/**
 * 贴在 3D 模型人脸上的动态表情层（Canvas 2D → three.js CanvasTexture）
 *
 * 只画眉毛、眼睛、瞳孔、眼睑、嘴与少量情绪符号，不画整张脸；
 * 背景透明，因而模型的头发、脸型、轮廓与服饰仍来自真实 GLB 模型。
 * 翻白眼（eyeRoll）在这里是真实可见的：上眼睑压到一半、眼球向上滚、瞳孔侧瞥、嘴角下压。
 */
import type { PetProfile, ReactionKind } from './core/types'
import { FACE_LAYERS, IDLE_FACE, clamp01, type FaceBrowStyle, type FaceLayerSpec, type FaceMouthStyle } from './rigModel'

export const FACE_CANVAS_W = 512
export const FACE_CANVAS_H = 384

// 眼睛比原版收小约 28%，留出更多脸颊与五官空间；眉毛贴近眼睛，配合轻微视线游移显得更灵动
const EYE_L = 170
const EYE_R = 342
const EYE_Y = 158
const MOUTH_Y = 232
const BROW_Y = 90

const INK = '#3c2a27'
/** 与肤色软垫一致的覆盖肤色：眼睑 / 皮肤遮罩都用它，避免在模型脸上出现色块 */
const LID_SKIN = '#d3c9c1'

function smooth(t: number): number {
  const x = clamp01(t)
  return x * x * (3 - 2 * x)
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function eyePath(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number): void {
  ctx.beginPath()
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
}

function drawBrow(ctx: CanvasRenderingContext2D, cx: number, style: FaceBrowStyle, side: -1 | 1, color: string): void {
  // xOuter 是靠近太阳穴的一端，xInner 是靠近鼻梁的一端；y 向下为正。
  // 生气：内端压低（+）、外端抬高（-）；担忧：内端抬高（-）、外端下垂（+）。
  const xOuter = side === -1 ? cx - 40 : cx + 40
  const xInner = side === -1 ? cx + 40 : cx - 40
  let outerD = 0
  let innerD = 0
  let arch = 0
  let width = 8
  switch (style) {
    case 'angry':
      outerD = -8
      innerD = 12
      arch = 2
      break
    case 'worried':
      outerD = 8
      innerD = -10
      arch = -2
      break
    case 'raised':
      outerD = -6
      innerD = -6
      arch = -22
      break
    case 'sly':
      outerD = -6
      innerD = 8
      arch = -4
      break
    case 'soft':
      outerD = 2
      innerD = 2
      arch = -9
      width = 7
      break
    default:
      outerD = 0
      innerD = 0
      arch = 0
      width = 7
      break
  }
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(xOuter, BROW_Y + outerD)
  ctx.quadraticCurveTo(cx, BROW_Y + arch, xInner, BROW_Y + innerD)
  ctx.stroke()
  ctx.restore()
}

interface EyeDrawOpts {
  style: FaceLayerSpec['eye']
  cx: number
  cy: number
  rx: number
  ry: number
  eyeColor: string
  lashColor: string
  skin: string
  accent: string
  p: number
  blink: boolean
  side: -1 | 1
  wink: boolean
  roll: boolean
  time: number
}

function drawEye(ctx: CanvasRenderingContext2D, o: EyeDrawOpts): void {
  const { cx, cy, rx, ry, eyeColor, lashColor, skin, accent, p, side } = o
  const closed = o.blink || (o.style === 'wink' && o.wink && side === -1) || o.style === 'happy' || o.style === 'tired'

  if (closed) {
    // 闭眼：happy 是向上弯的笑眼，其余是柔和下垂的闭眼弧线
    ctx.save()
    ctx.strokeStyle = lashColor
    ctx.lineWidth = 8.5
    ctx.lineCap = 'round'
    ctx.beginPath()
    if (o.style === 'happy' || (o.style === 'wink' && o.wink && side === -1)) {
      ctx.moveTo(cx - rx, cy + 6)
      ctx.quadraticCurveTo(cx, cy - ry * 0.72, cx + rx, cy + 6)
    } else if (o.style === 'tired') {
      ctx.moveTo(cx - rx, cy - 3)
      ctx.quadraticCurveTo(cx, cy + ry * 0.3, cx + rx, cy - 3)
      ctx.lineWidth = 7
    } else {
      ctx.moveTo(cx - rx, cy - 2)
      ctx.quadraticCurveTo(cx, cy + ry * 0.66, cx + rx, cy - 2)
    }
    ctx.stroke()
    // 下睫毛小勾
    ctx.lineWidth = 3
    ctx.globalAlpha = 0.55
    ctx.beginPath()
    ctx.moveTo(cx + side * rx * 0.62, cy + 12)
    ctx.lineTo(cx + side * rx * 0.88, cy + 19)
    ctx.stroke()
    ctx.restore()
    return
  }

  // 各表情下的眼型与视线
  let rxNow = rx
  let ryNow = ry
  let irisR = 26
  // 待机时眼球极轻微地左右游移 + 上下微动，让眼神有「活人感」，不做大幅乱转
  const gazeX = Math.sin(o.time * 0.85 + side * 0.4) * 2.2
  const gazeY = Math.cos(o.time * 0.62) * 1.3
  let irisX = cx + gazeX
  let irisY = cy + 3 + gazeY
  let lidY = cy - ry - 16
  let lidSlant = 0
  let lowerLid = false

  switch (o.style) {
    case 'angry':
      ryNow = ry * 0.84
      lidY = cy - ry * 0.28
      lidSlant = 0.34
      irisY = cy + 2
      break
    case 'half':
      ryNow = ry * 0.9
      lidY = cy - ry * 0.05
      lowerLid = true
      irisY = cy + 6
      break
    case 'roll': {
      // 翻白眼三段：快速上翻 → 侧瞥定格 → 回落（在 0..1 的表演进度内）
      // 上眼睑只压到眼睛上部，足够多的眼白露在下方；虹膜整体滚到上眼睑底下，
      // 只露出虹膜下缘与高光，瞳孔被上眼睑遮住 —— 读起来就是「眼球往上翻」。
      const up = p < 0.24 ? smooth(p / 0.24) : p > 0.82 ? 1 - smooth((p - 0.82) / 0.18) : 1
      const glance = smooth((p - 0.2) / 0.26) * (1 - smooth((p - 0.84) / 0.16))
      ryNow = ry * 0.92
      lidY = cy - ry * 0.26
      lowerLid = false
      irisR = 25
      irisY = lerp(cy + 7, cy - 19, up)
      irisX = cx + 10 * glance
      break
    }
    case 'wide':
      rxNow = rx * 1.06
      ryNow = ry * 1.08
      irisR = 21
      irisX = cx - 3
      irisY = cy + 1
      break
    case 'sparkle':
      ryNow = ry * 1.02
      irisR = 28
      irisX = cx + side * 2
      irisY = cy + 2
      break
    case 'droop':
      ryNow = ry * 0.86
      lidY = cy + 2
      lidSlant = -0.12 * side
      irisY = cy + 11
      irisR = 25
      break
    case 'sly':
      ryNow = ry * 0.88
      lidY = cy - ry * 0.12
      lowerLid = true
      irisX = cx + 11
      irisY = cy + 4
      irisR = 25
      break
    case 'wink':
      irisR = 28
      irisX = cx + 4
      break
    default:
      break
  }

  // 眼白
  ctx.save()
  eyePath(ctx, cx, cy, rxNow, ryNow)
  ctx.fillStyle = '#fffdf8'
  ctx.fill()
  ctx.clip()

  // 虹膜：上深下浅的竖向渐变
  const grad = ctx.createLinearGradient(cx, irisY - irisR, cx, irisY + irisR)
  grad.addColorStop(0, lashColor)
  grad.addColorStop(0.34, eyeColor)
  // 虹膜下缘只留一点浅色反光：翻白眼时露出的正是虹膜下半部，保证「上翻的眼球」仍有饱和的瞳色
  grad.addColorStop(0.82, eyeColor)
  grad.addColorStop(1, accent)
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.ellipse(irisX, irisY, irisR * 0.86, irisR, 0, 0, Math.PI * 2)
  ctx.fill()
  // 虹膜外圈深色描边：小眼睛也能一眼看清瞳孔方向
  ctx.strokeStyle = lashColor
  ctx.globalAlpha = 0.42
  ctx.lineWidth = 2.6
  ctx.stroke()
  ctx.globalAlpha = 1

  // 瞳孔
  ctx.fillStyle = 'rgba(30, 20, 18, 0.86)'
  ctx.beginPath()
  ctx.ellipse(irisX, irisY + 1, irisR * 0.32, irisR * 0.44, 0, 0, Math.PI * 2)
  ctx.fill()

  // 下部反光（虹膜下缘的一点通透感）
  ctx.fillStyle = 'rgba(255,255,255,0.34)'
  ctx.beginPath()
  ctx.ellipse(irisX, irisY + irisR * 0.46, irisR * 0.42, irisR * 0.2, 0, 0, Math.PI * 2)
  ctx.fill()

  // 主高光 + 小副高光：让小眼睛有晶莹的灵动感（翻白眼时高光仍跟着眼球上翻）
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(irisX - irisR * 0.34, irisY - irisR * 0.38, irisR * 0.28, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(irisX + irisR * 0.36, irisY + irisR * 0.24, irisR * 0.11, 0, Math.PI * 2)
  ctx.fill()
  if (o.style === 'sparkle') {
    ctx.beginPath()
    ctx.arc(irisX + irisR * 0.26, irisY - irisR * 0.44, irisR * 0.14, 0, Math.PI * 2)
    ctx.fill()
  }
  if (o.style === 'roll') {
    // 眼球上翻时主高光被上眼睑遮住，在露出的虹膜下缘补一点反光，让「翻上去的眼球」仍可辨认
    ctx.beginPath()
    ctx.arc(irisX + irisR * 0.24, irisY + irisR * 0.8, irisR * 0.2, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  // 上眼睑覆盖（盖住虹膜顶部 → 半眯眼 / 翻白眼的上眼睑）
  if (lidY > cy - ryNow - 2) {
    ctx.save()
    ctx.fillStyle = skin
    ctx.beginPath()
    const left = cx - rxNow - 10
    const right = cx + rxNow + 10
    const slant = lidSlant * rxNow
    ctx.moveTo(left, cy - ryNow - 6)
    ctx.lineTo(right, cy - ryNow - 6)
    ctx.lineTo(right, lidY + slant)
    ctx.quadraticCurveTo(cx, lidY + ryNow * 0.1, left, lidY - slant)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  // 上睫毛 / 眼线（沿眼型上缘画粗弧线）
  ctx.save()
  ctx.strokeStyle = lashColor
  ctx.fillStyle = lashColor
  ctx.lineWidth = 8
  ctx.lineCap = 'round'
  ctx.beginPath()
  // 有眼睑下压时，睫毛线沿着眼睑边缘画（半眯 / 翻白眼 / 斜眼）；否则沿眼眶上缘
  const topY = lidY > cy - ryNow + 1 ? lidY : cy - ryNow + 2
  ctx.moveTo(cx - rxNow - 3, topY + 8 - lidSlant * rxNow)
  ctx.quadraticCurveTo(cx, topY - 10, cx + rxNow + 3, topY + 8 + lidSlant * rxNow)
  ctx.stroke()
  // 外眼角上挑的小睫毛
  ctx.beginPath()
  const ox = cx + side * rxNow
  ctx.moveTo(ox, topY + 7 + lidSlant * rxNow * side)
  ctx.lineTo(ox + side * 13, topY - 2 + lidSlant * rxNow * side)
  ctx.lineWidth = 5.5
  ctx.stroke()

  // 下眼睑淡线
  ctx.globalAlpha = 0.42
  ctx.lineWidth = lowerLid ? 5 : 3
  ctx.beginPath()
  ctx.moveTo(cx - rxNow * 0.72, cy + ryNow * 0.78)
  ctx.quadraticCurveTo(cx, cy + ryNow + (lowerLid ? 2 : 6), cx + rxNow * 0.72, cy + ryNow * 0.78)
  ctx.stroke()
  ctx.restore()
}

function drawMouth(ctx: CanvasRenderingContext2D, style: FaceMouthStyle, lip: string, p: number): void {
  const y = MOUTH_Y
  ctx.save()
  ctx.strokeStyle = lip
  ctx.fillStyle = lip
  ctx.lineWidth = 11
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  switch (style) {
    case 'smile':
      ctx.beginPath()
      ctx.moveTo(226, y - 6)
      ctx.quadraticCurveTo(256, y + 22, 286, y - 6)
      ctx.stroke()
      break
    case 'bigSmile':
      ctx.beginPath()
      ctx.moveTo(212, y - 10)
      ctx.quadraticCurveTo(256, y + 44, 300, y - 10)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = 'rgba(255,244,240,0.92)'
      ctx.beginPath()
      ctx.ellipse(256, y + 2, 30, 8, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#f48f96'
      ctx.beginPath()
      ctx.ellipse(256, y + 18, 22, 11, 0, 0, Math.PI * 2)
      ctx.fill()
      break
    case 'flat':
      ctx.beginPath()
      ctx.moveTo(230, y)
      ctx.lineTo(282, y)
      ctx.stroke()
      break
    case 'frown':
      ctx.beginPath()
      ctx.moveTo(224, y + 16)
      ctx.quadraticCurveTo(256, y - 16, 288, y + 16)
      ctx.stroke()
      break
    case 'pout':
      ctx.beginPath()
      ctx.moveTo(236, y + 10)
      ctx.quadraticCurveTo(256, y - 12, 276, y + 10)
      ctx.stroke()
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.moveTo(246, y + 20)
      ctx.quadraticCurveTo(256, y + 26, 266, y + 20)
      ctx.stroke()
      break
    case 'wobble':
      ctx.beginPath()
      ctx.moveTo(222, y + 8)
      ctx.quadraticCurveTo(239, y - 10, 256, y + 8)
      ctx.quadraticCurveTo(273, y + 24, 290, y + 2)
      ctx.stroke()
      break
    case 'open': {
      const open = 0.7 + 0.3 * Math.sin(Math.PI * clamp01(p))
      ctx.beginPath()
      ctx.ellipse(256, y + 8, 26, 24 * open, 0, 0, Math.PI * 2)
      ctx.fillStyle = '#a8414b'
      ctx.fill()
      ctx.fillStyle = '#f48f96'
      ctx.beginPath()
      ctx.ellipse(256, y + 18, 16, 10 * open, 0, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case 'yawn':
      ctx.beginPath()
      ctx.ellipse(256, y + 10, 22, 30, 0, 0, Math.PI * 2)
      ctx.fillStyle = '#a8414b'
      ctx.fill()
      ctx.fillStyle = '#f48f96'
      ctx.beginPath()
      ctx.ellipse(256, y + 24, 13, 11, 0, 0, Math.PI * 2)
      ctx.fill()
      break
    case 'smirk':
      ctx.beginPath()
      ctx.moveTo(224, y + 10)
      ctx.quadraticCurveTo(274, y + 16, 294, y - 14)
      ctx.stroke()
      ctx.fillStyle = '#f48f96'
      ctx.beginPath()
      ctx.ellipse(280, y + 8, 12, 8, -0.4, 0, Math.PI * 2)
      ctx.fill()
      break
    case 'smallO':
      ctx.beginPath()
      ctx.ellipse(256, y + 4, 14, 17, 0, 0, Math.PI * 2)
      ctx.fillStyle = '#a8414b'
      ctx.fill()
      break
    case 'laugh':
      ctx.beginPath()
      ctx.moveTo(214, y - 10)
      ctx.quadraticCurveTo(256, y + 54, 298, y - 10)
      ctx.closePath()
      ctx.fillStyle = '#a8414b'
      ctx.fill()
      ctx.fillStyle = 'rgba(255,246,242,0.95)'
      ctx.beginPath()
      ctx.ellipse(256, y - 1, 34, 8, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#f48f96'
      ctx.beginPath()
      ctx.ellipse(256, y + 24, 19, 12, 0, 0, Math.PI * 2)
      ctx.fill()
      break
  }
  ctx.restore()
}

function drawExtras(ctx: CanvasRenderingContext2D, spec: FaceLayerSpec, profile: PetProfile, p: number, sideShake: number): void {
  const accent = profile.look.ribbon
  for (const ex of spec.extras) {
    switch (ex) {
      case 'blush': {
        ctx.save()
        for (const cx of [116, 396]) {
          const g = ctx.createRadialGradient(cx, 204, 2, cx, 204, 46)
          g.addColorStop(0, `${accent}99`)
          g.addColorStop(1, `${accent}00`)
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.ellipse(cx, 204, 46, 26, 0, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
        break
      }
      case 'anger': {
        ctx.save()
        ctx.translate(426, 86)
        ctx.strokeStyle = '#e0524a'
        ctx.lineWidth = 9
        ctx.lineCap = 'round'
        for (let i = 0; i < 4; i++) {
          ctx.rotate(Math.PI / 2)
          ctx.beginPath()
          ctx.moveTo(6, 0)
          ctx.lineTo(18, 0)
          ctx.stroke()
        }
        ctx.restore()
        break
      }
      case 'glance': {
        ctx.save()
        ctx.strokeStyle = INK
        ctx.lineWidth = 6
        ctx.lineCap = 'round'
        ctx.globalAlpha = 0.55
        for (let i = 0; i < 3; i++) {
          ctx.beginPath()
          ctx.moveTo(442, 160 + i * 14)
          ctx.lineTo(474, 152 + i * 14)
          ctx.stroke()
        }
        ctx.restore()
        break
      }
      case 'sweat': {
        ctx.save()
        ctx.translate(432, 118)
        ctx.fillStyle = '#8fd0ef'
        ctx.strokeStyle = '#4d9ec4'
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.moveTo(0, -26)
        ctx.quadraticCurveTo(18, 6, 0, 14)
        ctx.quadraticCurveTo(-18, 6, 0, -26)
        ctx.fill()
        ctx.stroke()
        ctx.restore()
        break
      }
      case 'tear': {
        ctx.save()
        ctx.fillStyle = '#9dd8f2'
        ctx.strokeStyle = '#5aa6c8'
        ctx.lineWidth = 3
        for (const [tx, ty, s] of [
          [128, 224, 1],
          [384, 228, 0.85]
        ]) {
          ctx.beginPath()
          ctx.moveTo(tx, ty)
          ctx.quadraticCurveTo(tx + 10 * s, ty + 18 * s, tx, ty + 24 * s)
          ctx.quadraticCurveTo(tx - 10 * s, ty + 18 * s, tx, ty)
          ctx.fill()
          ctx.stroke()
        }
        ctx.restore()
        break
      }
      case 'spark': {
        ctx.save()
        ctx.fillStyle = '#ffd15c'
        for (const [sx, sy, s] of [
          [80, 92, 1],
          [440, 70, 0.8],
          [456, 250, 0.65]
        ]) {
          ctx.save()
          ctx.translate(sx, sy)
          ctx.scale(s, s)
          ctx.beginPath()
          for (let i = 0; i < 8; i++) {
            const r = i % 2 === 0 ? 22 : 8
            const a = (i / 8) * Math.PI * 2
            ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
          }
          ctx.closePath()
          ctx.fill()
          ctx.restore()
        }
        ctx.restore()
        break
      }
      case 'heart': {
        ctx.save()
        ctx.translate(432, 92 + sideShake * 2)
        ctx.fillStyle = '#f48ca4'
        ctx.beginPath()
        ctx.moveTo(0, 18)
        ctx.bezierCurveTo(-30, -6, -16, -28, 0, -12)
        ctx.bezierCurveTo(16, -28, 30, -6, 0, 18)
        ctx.fill()
        ctx.restore()
        break
      }
      case 'zzz': {
        ctx.save()
        ctx.fillStyle = '#6f86b5'
        ctx.font = '800 34px system-ui, sans-serif'
        ctx.globalAlpha = 0.75
        const bob = Math.sin(Math.PI * p) * 8
        ctx.fillText('z', 438, 112 - bob)
        ctx.font = '800 24px system-ui, sans-serif'
        ctx.fillText('z', 468, 78 - bob * 0.6)
        ctx.restore()
        break
      }
    }
  }
}

/**
 * 在 512×384 的画布上绘制表情层（透明背景）。
 * kind=null 为待机中性表情；blink 由时间驱动，自动眨眼。
 */
export function drawFaceRig(
  ctx: CanvasRenderingContext2D,
  kind: ReactionKind | null,
  p: number,
  time: number,
  profile: PetProfile
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, FACE_CANVAS_W, FACE_CANVAS_H)
  ctx.setTransform(FACE_CANVAS_W / 512, 0, 0, FACE_CANVAS_H / 384, 0, 0)

  const spec = kind ? FACE_LAYERS[kind] : IDLE_FACE
  const { palette, look } = profile
  const lip = look.dressShade
  const lash = palette.ink
  const accent = look.ribbon

  // 1) 肤色软垫：盖住模型原本的眼睛/眉毛/嘴。颜色取模型脸部在 ACES 色调映射后的实际肤色
  //    （约 #d6cbc2），而不是高饱和的贴图原色；边缘渐隐，让新表情与原脸自然融合。
  //    半径略收小、边缘更柔和，避免小眼睛周围出现一大块平涂肤色。
  const pad = LID_SKIN
  ctx.save()
  for (const cx of [EYE_L, EYE_R]) {
    const g = ctx.createRadialGradient(cx, EYE_Y - 4, 14, cx, EYE_Y - 4, 86)
    g.addColorStop(0, `${pad}f6`)
    g.addColorStop(0.52, `${pad}e8`)
    g.addColorStop(0.82, `${pad}78`)
    g.addColorStop(1, `${pad}00`)
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(cx, EYE_Y - 4, 86, 82, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  {
    const g = ctx.createRadialGradient(256, MOUTH_Y, 8, 256, MOUTH_Y, 72)
    g.addColorStop(0, `${pad}f6`)
    g.addColorStop(0.5, `${pad}e4`)
    g.addColorStop(0.82, `${pad}68`)
    g.addColorStop(1, `${pad}00`)
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(256, MOUTH_Y, 78, 54, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  // 2) 自动眨眼（仅待机或非翻白眼时；翻白眼时由眼睑表演控制）
  const phase = (time % 4.4 + 4.4) % 4.4
  const blink = kind !== 'eyeRoll' && phase > 4.18 && phase < 4.34

  // 3) 表情表演：前 40% 到位，之后保持，再回落由 3D 舞台层完成
  const show = kind ? smooth(p / 0.22) : 1

  // 4) 眉毛
  ctx.save()
  ctx.globalAlpha = 0.9 * show + 0.1
  drawBrow(ctx, EYE_L, spec.brow, -1, lash)
  drawBrow(ctx, EYE_R, spec.brow, 1, lash)
  ctx.restore()

  // 5) 眼睛
  drawEye(ctx, {
    style: spec.eye,
    cx: EYE_L,
    cy: EYE_Y,
    rx: 42,
    ry: 46,
    eyeColor: palette.eye,
    lashColor: lash,
    skin: LID_SKIN,
    accent: palette.bodyLight,
    p,
    blink,
    side: -1,
    wink: !!spec.wink,
    roll: !!spec.roll,
    time
  })
  drawEye(ctx, {
    style: spec.eye,
    cx: EYE_R,
    cy: EYE_Y,
    rx: 42,
    ry: 46,
    eyeColor: palette.eye,
    lashColor: lash,
    skin: LID_SKIN,
    accent: palette.bodyLight,
    p,
    blink,
    side: 1,
    wink: !!spec.wink,
    roll: !!spec.roll,
    time
  })

  // 6) 嘴
  ctx.save()
  ctx.globalAlpha = show
  drawMouth(ctx, spec.mouth, lip, p)
  ctx.restore()

  // 7) 情绪符号
  ctx.save()
  ctx.globalAlpha = show
  drawExtras(ctx, spec, profile, p, Math.sin(p * Math.PI * 4))
  ctx.restore()

  // 8) 待机时保留一点腮红，避免过于空白
  if (!kind) {
    ctx.save()
    for (const cx of [116, 396]) {
      const g = ctx.createRadialGradient(cx, 204, 2, cx, 204, 36)
      g.addColorStop(0, `${accent}55`)
      g.addColorStop(1, `${accent}00`)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.ellipse(cx, 204, 40, 24, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }
}
