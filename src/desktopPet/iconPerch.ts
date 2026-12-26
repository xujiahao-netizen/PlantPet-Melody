/**
 * 桌面图标「视觉互动」几何适配层（纯逻辑，不触碰系统、不打开任何图标）。
 *
 * 设计目标：
 *  - 宠物只在图标顶部 / 表面 / 边缘摆出姿势，绝不打开、启动或触发图标的默认操作；
 *  - 所有锚点、缩放、倾角、抓握点都由真实图标矩形（位置、大小、网格排列、屏幕边界）算出；
 *  - 图标移动、放大、重排或消失后，重新调用本模块即可得到新的适配动作或降级回默认桌面行为。
 *
 * 坐标系：桌宠覆盖窗本地 CSS 像素，x 向右、y 向下；(x, y) 表示宠物的「脚底 / 接触点」，
 * 模型从接触点向上延伸约 modelH 像素（见 DesktopPet3D.render）。
 */

import type { DesktopIconInfo } from '../../shared/types'

export type PerchAction = 'stand' | 'sit' | 'hang' | 'lie' | 'climb' | 'jump' | 'travel'
export type PerchSpot = 'top' | 'surface' | 'under' | 'edge-left' | 'edge-right' | 'air'

export interface PerchPose {
  /** 相对基准 petH 的整体缩放 */
  scale: number
  /** 横向形变（趴着变宽、攀爬收窄） */
  scaleX: number
  /** 纵向形变（坐下/趴着压扁、跳跃拉伸） */
  scaleY: number
  /** 绕脚底接触点的额外 Z 旋转（弧度；π = 倒挂垂在图标下沿） */
  rotZ: number
  /** 是否画接触阴影（悬挂时不画地面阴影，改画边缘抓握） */
  shadow: boolean
  /** 接触阴影透明度 */
  shadowAlpha: number
}

export interface GripMark {
  x: number
  y: number
}

export interface PerchPlan {
  action: PerchAction
  spot: PerchSpot
  iconId: string
  x: number
  y: number
  facing: number
  pose: PerchPose
  /** 2D 叠加层绘制的小爪 / 抓握点 */
  grips: GripMark[]
  /** 2D 叠加层高亮的图标边缘线段（悬挂 / 攀爬时） */
  edge: { x1: number; y1: number; x2: number; y2: number } | null
}

export interface PerchContext {
  icons: DesktopIconInfo[]
  iconById: Map<string, DesktopIconInfo>
  iconSize: number
  cellW: number
  cellH: number
  W: number
  H: number
  petW: number
  petH: number
  /** 判断某锚点是否已被其它宠物占用 */
  occupied: (x: number, y: number, radius: number) => boolean
  rng: () => number
}

export interface IconContext {
  /** 图标顶部有足够空间容纳宠物站立 / 坐下 */
  topFree: boolean
  /** 图标顶边与上方图标底边之间的真实像素间隙 */
  topGap: number
  above: DesktopIconInfo | null
  below: DesktopIconInfo | null
  left: DesktopIconInfo | null
  right: DesktopIconInfo | null
  nearTop: boolean
  nearBottom: boolean
  nearLeft: boolean
  nearRight: boolean
  /** 与四邻间距偏紧（图标排列拥挤） */
  compact: boolean
  /** 图标实际尺寸相对标准尺寸的缩放 */
  sizeScale: number
}

const DEFAULT_POSE: PerchPose = {
  scale: 1, scaleX: 1, scaleY: 1, rotZ: 0, shadow: true, shadowAlpha: 1
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function centerX(ic: DesktopIconInfo): number {
  return ic.x + ic.w * 0.5
}

function centerY(ic: DesktopIconInfo): number {
  return ic.y + ic.h * 0.5
}

/** 从真实图标集合中找出网格四邻（按图标中心距离和网格单元判定，兼容注册表/网格两种布局） */
export function analyzeIcon(ic: DesktopIconInfo, ctx: PerchContext): IconContext {
  const cw = Math.max(40, ctx.cellW || ctx.iconSize * 1.6)
  const ch = Math.max(40, ctx.cellH || ctx.iconSize * 2.0)
  let above: DesktopIconInfo | null = null
  let below: DesktopIconInfo | null = null
  let left: DesktopIconInfo | null = null
  let right: DesktopIconInfo | null = null
  let bestUp = Infinity
  let bestDown = Infinity
  let bestLeft = Infinity
  let bestRight = Infinity

  for (const o of ctx.icons) {
    if (o.id === ic.id) continue
    const dx = centerX(o) - centerX(ic)
    const dy = centerY(o) - centerY(ic)
    if (Math.abs(dy) < ch * 0.48 && Math.abs(dx) >= cw * 0.55 && Math.abs(dx) <= cw * 1.7) {
      if (dx < 0 && Math.abs(dx) < bestLeft) { left = o; bestLeft = Math.abs(dx) }
      if (dx > 0 && Math.abs(dx) < bestRight) { right = o; bestRight = Math.abs(dx) }
    }
    if (Math.abs(dx) < cw * 0.48 && Math.abs(dy) >= ch * 0.55 && Math.abs(dy) <= ch * 1.7) {
      if (dy < 0 && Math.abs(dy) < bestUp) { above = o; bestUp = Math.abs(dy) }
      if (dy > 0 && Math.abs(dy) < bestDown) { below = o; bestDown = Math.abs(dy) }
    }
  }

  const petH = ctx.petH
  const nearTop = ic.y < petH * 0.95
  const nearBottom = ic.y + ic.h > ctx.H - petH * 0.65
  const nearLeft = ic.x < ctx.petW * 0.9
  const nearRight = ic.x + ic.w > ctx.W - ctx.petW * 0.9
  // 按真实像素间隙判断上方能否站人（同列上方虽有图标，但间距足够时依然可以站立/坐下）
  const topGap = above ? ic.y - (above.y + above.h) : ic.y
  const topFree = !nearTop && topGap >= petH * 0.92
  const compact = (bestLeft > 0 && bestLeft < cw * 1.05) ||
    (bestRight > 0 && bestRight < cw * 1.05) ||
    (bestUp > 0 && bestUp < ch * 1.05)
  const sizeScale = clamp(ic.w / Math.max(24, ctx.iconSize), 0.55, 1.9)

  return { topFree, topGap, above, below, left, right, nearTop, nearBottom, nearLeft, nearRight, compact, sizeScale }
}

/** 该图标在当前排列下适合执行的静态姿势（不含移动类动作 jump / travel） */
export function availablePerchActions(ic: DesktopIconInfo, ctx: PerchContext): PerchAction[] {
  const info = analyzeIcon(ic, ctx)
  const out: PerchAction[] = []
  if (info.topFree) out.push('stand', 'sit')
  // 表面趴着：任何图标都适配，小图标自动缩小
  out.push('lie')
  // 悬挂：顶部被挡 / 贴屏幕边缘 / 排列拥挤时优先挂边缘
  if (!info.topFree || info.compact || info.nearLeft || info.nearRight) out.push('hang')
  // 攀爬：左右至少一侧有空位即可沿边缘上下爬
  if ((!info.left && !info.nearLeft) || (!info.right && !info.nearRight)) out.push('climb')
  return out.length ? out : ['lie']
}

/** 按当前几何与排列挑一个动作；尽量不与上一次重复 */
export function choosePerchAction(ic: DesktopIconInfo, ctx: PerchContext, prev?: PerchAction | null): PerchAction {
  const pool = availablePerchActions(ic, ctx)
  const fresh = pool.filter((a) => a !== prev)
  const list = fresh.length ? fresh : pool
  // 顶部拥挤时偏好悬挂/趴着，开阔时四类姿势均衡轮转
  const info = analyzeIcon(ic, ctx)
  const weighted: PerchAction[] = []
  for (const a of list) {
    const w = !info.topFree
      ? (a === 'hang' ? 4 : a === 'lie' ? 3 : a === 'climb' ? 2 : 1)
      : (a === 'stand' || a === 'sit' ? 3 : 2)
    for (let i = 0; i < w; i++) weighted.push(a)
  }
  return weighted[Math.floor(ctx.rng() * weighted.length)] ?? list[0]
}

/** 计算某个静态姿势在图标上的精确落脚点、形变与抓握点 */
export function planPerch(ic: DesktopIconInfo, action: PerchAction, ctx: PerchContext): PerchPlan {
  const info = analyzeIcon(ic, ctx)
  const size = clamp(info.sizeScale, 0.62, 1.18)
  const cx = centerX(ic)
  const base = (spot: PerchSpot, x: number, y: number, facing: number, pose: Partial<PerchPose>, grips: GripMark[] = [], edge: PerchPlan['edge'] = null): PerchPlan => ({
    action, spot, iconId: ic.id, x, y, facing,
    pose: { ...DEFAULT_POSE, scale: size, ...pose },
    grips, edge
  })

  // 顶部空间够时优先落在图标顶边；否则自动换到表面或边缘
  if (action === 'stand') {
    if (info.topFree) {
      return base('top', cx, ic.y + 2, 1, { scaleY: 1, scaleX: 1 }, [], { x1: ic.x + 6, y1: ic.y + 1, x2: ic.x + ic.w - 6, y2: ic.y + 1 })
    }
    return planPerch(ic, info.topFree ? 'sit' : 'lie', ctx)
  }

  if (action === 'sit') {
    if (info.topFree) {
      const y = ic.y + 2
      return base('top', cx, y, 1, { scaleY: 0.78, scaleX: 1.1 }, [], { x1: ic.x + ic.w * 0.25, y1: ic.y + 1, x2: ic.x + ic.w * 0.75, y2: ic.y + 1 })
    }
    return planPerch(ic, 'lie', ctx)
  }

  if (action === 'lie') {
    const y = clamp(ic.y + ic.h * 0.72, 18, ctx.H - 10)
    return base('surface', cx, y, 1, { scale: size * 0.86, scaleY: 0.56, scaleX: 1.32, rotZ: -0.08, shadowAlpha: 0.45 },
      [], { x1: ic.x + ic.w * 0.2, y1: ic.y + ic.h * 0.72, x2: ic.x + ic.w * 0.8, y2: ic.y + ic.h * 0.72 })
  }

  if (action === 'hang') {
    // 顶部被挡 / 贴顶边 / 竖向间隙偏紧：脚勾住图标下沿，身体倒垂向下（rotZ=π）
    if (!info.topFree || info.nearTop || info.topGap < ctx.petH * 1.15) {
      const y = ic.y + ic.h - 2
      const x = cx + (info.right ? -ic.w * 0.12 : ic.w * 0.12)
      return base('under', x, y, 1, { scaleY: 0.92, scaleX: 0.94, rotZ: Math.PI, shadow: false },
        [{ x: x - ic.w * 0.18, y: y + 1 }, { x: x + ic.w * 0.18, y: y + 1 }],
        { x1: ic.x + 5, y1: ic.y + ic.h - 1, x2: ic.x + ic.w - 5, y2: ic.y + ic.h - 1 })
    }
    // 顶部开阔但侧边拥挤：挂在左右侧边缘，身体向侧下方垂下
    const useRight = !info.right && !info.nearRight && (!!info.left || info.nearLeft)
    const edgeX = useRight ? ic.x + ic.w - 2 : ic.x + 2
    const y = ic.y + ic.h * 0.42
    const rotZ = useRight ? -2.18 : 2.18
    return base(useRight ? 'edge-right' : 'edge-left', edgeX, y, useRight ? 1 : -1,
      { scaleY: 0.88, scaleX: 0.92, rotZ, shadow: false },
      [{ x: edgeX, y: y - 5 }, { x: edgeX, y: y + 5 }],
      { x1: edgeX, y1: ic.y + ic.h * 0.18, x2: edgeX, y2: ic.y + ic.h * 0.72 })
  }

  // climb：默认从图标右下边缘起爬，沿边缘向上；攀爬过程由状态机推进 y
  const useRight = !info.right && !info.nearRight
  const edgeX = useRight ? ic.x + ic.w + 2 : ic.x - 2
  const startY = clamp(ic.y + ic.h * 0.92, 24, ctx.H - 8)
  return base(useRight ? 'edge-right' : 'edge-left', edgeX, startY, useRight ? -1 : 1,
    { scaleY: 1.04, scaleX: 0.88, rotZ: useRight ? 0.2 : -0.2, shadow: false },
    [{ x: edgeX, y: startY - 6 }, { x: edgeX, y: startY + 2 }],
    { x1: edgeX, y1: ic.y + 4, x2: edgeX, y2: ic.y + ic.h - 4 })
}

/** 更新攀爬过程中的锚点（t: 0→1 表示从下往上爬） */
export function climbAt(ic: DesktopIconInfo, plan: PerchPlan, t: number, ctx: PerchContext): { x: number; y: number; lift: number; grips: GripMark[] } {
  const p = clamp(t, 0, 1)
  const edgeX = plan.spot === 'edge-left' ? ic.x - 2 : ic.x + ic.w + 2
  const y = (ic.y + ic.h * 0.95) * (1 - p) + (ic.y + ic.h * 0.12) * p
  const lift = Math.abs(Math.sin(p * Math.PI * 5)) * Math.min(5, ctx.iconSize * 0.1)
  return {
    x: edgeX,
    y: clamp(y, 20, ctx.H - 8),
    lift,
    grips: [{ x: edgeX, y: y - 6 }, { x: edgeX, y: y + 2 }]
  }
}

export interface IconHop {
  ic: DesktopIconInfo
  /** jump：一跃到相邻图标；travel：沿图标序列 / 桌面跨图标移动 */
  mode: 'jump' | 'travel'
  /** travel 时经过的中间图标（可为空） */
  via: DesktopIconInfo[]
}

/** 从一个图标挑下一个目标图标，优先相邻图标（形成「从一个图标移动到另一个图标」） */
export function chooseNextIcon(from: DesktopIconInfo, ctx: PerchContext, excludeIds: Set<string>): IconHop | null {
  const cw = Math.max(40, ctx.cellW || ctx.iconSize * 1.6)
  const ch = Math.max(40, ctx.cellH || ctx.iconSize * 2.0)
  const cands = ctx.icons.filter((o) => o.id !== from.id && !excludeIds.has(o.id))
  if (!cands.length) return null

  const scored = cands.map((o) => {
    const dx = centerX(o) - centerX(from)
    const dy = centerY(o) - centerY(from)
    const dist = Math.hypot(dx, dy)
    const gridAdj = (Math.abs(dx) <= cw * 1.7 && Math.abs(dy) <= ch * 0.5) ||
      (Math.abs(dy) <= ch * 1.7 && Math.abs(dx) <= cw * 0.5)
    const a = planPerch(o, 'stand', ctx)
    const blocked = ctx.occupied(a.x, a.y, ctx.petW * 0.55)
    return { o, dist, gridAdj, blocked }
  }).filter((s) => !s.blocked)

  const pool = scored.length ? scored : scored.concat([])
  if (!pool.length) return null
  // 优先相邻、距离近的图标；偶尔跳远一点制造跨图标移动
  const near = pool.filter((s) => s.gridAdj && s.dist <= cw * 2.0)
  const chosen = near.length
    ? near[Math.floor(ctx.rng() * near.length)]
    : pool.slice().sort((a, b) => a.dist - b.dist)[Math.floor(ctx.rng() * Math.min(3, pool.length))]

  // 生成中间路径（若跨越多列/多行，经过网格上邻近的图标）
  const via: DesktopIconInfo[] = []
  if (!chosen.gridAdj || chosen.dist > cw * 2.0) {
    let cur = from
    for (let step = 0; step < 5 && cur.id !== chosen.o.id; step++) {
      const next = ctx.icons
        .filter((o) => o.id !== cur.id && o.id !== chosen.o.id && !via.some((v) => v.id === o.id))
        .map((o) => ({ o, d: Math.hypot(centerX(o) - centerX(cur), centerY(o) - centerY(cur)) }))
        .sort((a, b) => a.d - b.d)[0]
      if (!next || next.d > chosen.dist * 0.9) break
      via.push(next.o)
      cur = next.o
    }
  }
  return { ic: chosen.o, mode: chosen.dist <= cw * 1.85 && chosen.gridAdj ? 'jump' : 'travel', via }
}

/** 空中移动姿态（跳跃 / 跨图标移动途中） */
export function airPose(mode: 'jump' | 'travel', size = 1): PerchPose {
  return mode === 'jump'
    ? { ...DEFAULT_POSE, scale: size, scaleY: 1.1, scaleX: 0.92, shadow: false }
    : { ...DEFAULT_POSE, scale: size, scaleY: 1.04, scaleX: 0.96, shadow: false }
}

/** 让宠物安全落地：按图标几何生成一个不会越界的地面落脚点 */
export function groundFallback(ic: DesktopIconInfo, ctx: PerchContext): { x: number; y: number } {
  const rightX = ic.x + ic.w + 10 + ctx.petW * 0.5
  const leftX = ic.x - 10 - ctx.petW * 0.5
  const y = clamp(ic.y + ic.h + 8, 50, ctx.H - 12)
  const x = rightX <= ctx.W - 18 ? rightX : leftX >= 18 ? leftX : clamp(centerX(ic), 18, ctx.W - 18)
  return { x: clamp(x, 18, ctx.W - 18), y }
}
