/**
 * 宠物动作缓动与生命感工具（纯数学，不依赖任何状态机或规则）。
 *
 * 目标：让启动 / 停止 / 转向 / 姿势切换在帧率变化下都保持连续、有预备与收势，
 * 避免直接赋值带来的瞬跳、触地尖点与整齐划一的机械感。
 */

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

export function smoothstep(t: number): number {
  const c = clamp(t, 0, 1)
  return c * c * (3 - 2 * c)
}

export function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1)
  const inv = 1 - c
  return 1 - inv * inv * inv
}

/** 帧率无关的指数阻尼系数：tau 越大越柔和（单位秒） */
export function dampFactor(dt: number, tau: number): number {
  return 1 - Math.exp(-Math.max(0, dt) / Math.max(0.001, tau))
}

export function approach(cur: number, target: number, dt: number, tau: number): number {
  return cur + (target - cur) * dampFactor(dt, tau)
}

/** 双谐波呼吸：主呼吸 + 慢速情绪起伏，并让每只宠物有各自的节奏 */
export function breathWave(t: number, phase: number, liveliness = 1): number {
  const rate = 1.65 + (Math.sin(phase * 1.7) * 0.5 + 0.5) * 0.55
  const a = 0.013 * liveliness * Math.sin(t * rate + phase)
  const b = 0.005 * liveliness * Math.sin(t * rate * 0.43 + phase * 2.1)
  return 1 + a + b
}

/** 平滑抛物线：起止一阶导数为 0，避免 abs(sin) 触地尖点 */
export function bounceArc(u: number): number {
  const c = clamp(u, 0, 1)
  const s = Math.sin(Math.PI * c)
  return s * s
}

/**
 * 连续转向：把离散的 ±1 朝向追成平滑的 -1..1 值。
 * 视觉上连续经过「侧身收窄」再翻面，不出现瞬间镜像或中途符号跳变。
 */
export function turnScale(frac: number): number {
  const c = clamp(frac, -1, 1)
  return c * (0.35 + 0.65 * Math.abs(c))
}

/** 三轴一体的姿势插值（供桌面图标动作切换使用） */
export interface MotionPose {
  scale: number
  scaleX: number
  scaleY: number
  rotZ: number
  shadow: boolean
  shadowAlpha: number
}

export function blendPose(a: MotionPose, b: MotionPose, t: number): MotionPose {
  const k = clamp(t, 0, 1)
  return {
    scale: a.scale + (b.scale - a.scale) * k,
    scaleX: a.scaleX + (b.scaleX - a.scaleX) * k,
    scaleY: a.scaleY + (b.scaleY - a.scaleY) * k,
    rotZ: a.rotZ + (b.rotZ - a.rotZ) * k,
    shadow: k < 0.5 ? a.shadow : b.shadow,
    shadowAlpha: a.shadowAlpha + (b.shadowAlpha - a.shadowAlpha) * k
  }
}

export function approachPose(cur: MotionPose, target: MotionPose, dt: number, tau: number): MotionPose {
  return blendPose(cur, target, dampFactor(dt, tau))
}
