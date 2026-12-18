/**
 * AudioLinker：音乐律动联动。
 * 订阅播放器广播的 AudioLinkState，把音频特征映射为动画参数：
 *   - BPM        → 摇摆/点头频率
 *   - energy     → 跳动幅度
 *   - valence    → 表情与发光强度
 *   - healingScore → 高治愈分时闭眼微笑 + 飘音符粒子
 *
 * 本类只负责"映射"，实际绘制由 PetRenderer 读取 linkage 输出的数值。
 */

import type { AudioLinkState } from '../../shared/types'

/** 映射后的动画参数 */
export interface Linkage {
  /** 点头/摇摆角速度系数（基于 BPM，50-90 → 0.8-1.5） */
  swayFreq: number
  /** 弹跳幅度系数 */
  bounceAmp: number
  /** 发光强度 0-1 */
  glow: number
  /** 是否闭眼微笑 */
  eyesClosed: boolean
  /** 是否飘音符粒子 */
  emitNotes: boolean
  /** 低频节拍相位（0-1），渲染层据此做"踩点"点头 */
  beatPhase: number
}

const DEFAULT: Linkage = {
  swayFreq: 1, bounceAmp: 0.3, glow: 0.35,
  eyesClosed: false, emitNotes: false, beatPhase: 0
}

export class AudioLinker {
  state: AudioLinkState | null = null
  output: Linkage = { ...DEFAULT }
  private elapsed = 0

  /** 收到播放器状态 */
  onPlayerState(state: AudioLinkState): void {
    this.state = state
    this.remap()
  }

  /** 每帧推进节拍相位（与 BPM 同步） */
  tick(dtMs: number): void {
    if (!this.state?.playing) {
      this.output.beatPhase = 0
      return
    }
    const bpm = this.state.bpm > 0 ? this.state.bpm : 70
    // 每拍 = 60000/bpm 毫秒；相位 = 累计时间 / 每拍时长 的小数部分
    this.elapsed += dtMs
    const beatMs = 60000 / bpm
    this.output.beatPhase = (this.elapsed % beatMs) / beatMs
  }

  /** 把音频特征重映射到动画参数 */
  private remap(): void {
    const s = this.state
    if (!s || !s.playing) {
      this.output = { ...DEFAULT }
      return
    }
    const bpm = s.bpm > 0 ? s.bpm : 70
    // BPM 50-90 映射到频率系数 0.8-1.5，超出范围夹住
    const swayFreq = clamp(0.8 + ((bpm - 50) / 40) * 0.7, 0.7, 1.7)
    const bounceAmp = clamp(s.energy * 1.2, 0.1, 1.2)
    const glow = clamp(0.3 + s.valence * 0.6 + (s.healingScore / 10) * 0.2, 0, 1)
    const eyesClosed = s.healingScore >= 8 && s.valence >= 0.6
    const emitNotes = s.healingScore >= 8
    this.output = { ...this.output, swayFreq, bounceAmp, glow, eyesClosed, emitNotes }
  }
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}
