/**
 * 模型亮度调试：所有 3D 宠物渲染器（桌面漫游 / 草坪花园 / 单宠小窗）共用同一套取值。
 * 0.55（很暗）~ 1.90（很亮），1.00 = 默认亮度；曝光 = 基础曝光 × 亮度系数。
 * 持久化在 localStorage；通过主进程广播在所有窗口间实时同步。
 */

export const MODEL_BRIGHTNESS_KEY = 'plantpet:modelBrightness'
export const MODEL_BRIGHTNESS_MIN = 0.55
export const MODEL_BRIGHTNESS_MAX = 1.9
export const MODEL_BRIGHTNESS_DEFAULT = 1
export const MODEL_BRIGHTNESS_STEP = 0.05

export function clampModelBrightness(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : MODEL_BRIGHTNESS_DEFAULT
  const c = Math.min(MODEL_BRIGHTNESS_MAX, Math.max(MODEL_BRIGHTNESS_MIN, n))
  return Math.round(c * 100) / 100
}

export function loadModelBrightness(): number {
  try {
    const raw = localStorage.getItem(MODEL_BRIGHTNESS_KEY)
    if (raw != null) return clampModelBrightness(parseFloat(raw))
  } catch {
    /* 忽略：localStorage 不可用时回退默认值 */
  }
  return MODEL_BRIGHTNESS_DEFAULT
}

export function saveModelBrightness(v: number): number {
  const c = clampModelBrightness(v)
  try {
    localStorage.setItem(MODEL_BRIGHTNESS_KEY, String(c))
  } catch {
    /* 忽略 */
  }
  return c
}

/** 0..1 滑块位置 ↔ 亮度值 */
export function brightnessToFrac(v: number): number {
  return (clampModelBrightness(v) - MODEL_BRIGHTNESS_MIN) / (MODEL_BRIGHTNESS_MAX - MODEL_BRIGHTNESS_MIN)
}

export function fracToBrightness(f: number): number {
  const t = Math.min(1, Math.max(0, f))
  return clampModelBrightness(MODEL_BRIGHTNESS_MIN + t * (MODEL_BRIGHTNESS_MAX - MODEL_BRIGHTNESS_MIN))
}
