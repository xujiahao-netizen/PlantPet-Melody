/**
 * 宠物情绪状态机。
 * 状态：idle / hover / click / drag / sleep / walk / music_sync
 * 事件驱动平滑过渡：每个状态有目标参数（摇摆幅度、眨眼率、发光强度、表情），
 * 通过指数平滑逼近，避免表情/动作硬切。
 */

import type { PetMood } from '../../shared/types'

export type PetState = 'idle' | 'hover' | 'click' | 'drag' | 'sleep' | 'walk' | 'music_sync'

export interface PetVisualParams {
  /** 摇摆幅度（弧度系数） */
  swayAmp: number
  /** 呼吸缩放幅度 */
  breathAmp: number
  /** 眨眼频率（次/秒基准） */
  blinkRate: number
  /** 发光强度 0-1 */
  glow: number
  /** 竖直弹跳偏移像素 */
  bounce: number
  /** 眼睛开合目标 0-1（0 闭眼） */
  eyeOpen: number
  /** 脸红强度 0-1 */
  blush: number
  /** 视线偏移（相对鼠标，像素） */
  gazeX: number
  gazeY: number
}

type Event =
  | 'hover-in' | 'hover-out' | 'click' | 'drag-start' | 'drag-end'
  | 'idle-long' | 'music-play' | 'music-stop' | 'wake'

/** 各状态的视觉目标参数基线 */
const STATE_TARGETS: Record<PetState, PetVisualParams> = {
  idle:        { swayAmp: 1, breathAmp: 1, blinkRate: 0.22, glow: 0.35, bounce: 0, eyeOpen: 1, blush: 0.15, gazeX: 0, gazeY: 0 },
  hover:       { swayAmp: 1.3, breathAmp: 1.1, blinkRate: 0.4, glow: 0.7, bounce: 0, eyeOpen: 1, blush: 0.8, gazeX: 0, gazeY: 0 },
  click:       { swayAmp: 1.8, breathAmp: 1.4, blinkRate: 0.5, glow: 1, bounce: 1, eyeOpen: 1, blush: 0.9, gazeX: 0, gazeY: 0 },
  drag:        { swayAmp: 2.2, breathAmp: 0.6, blinkRate: 0.1, glow: 0.6, bounce: 0, eyeOpen: 1, blush: 0.4, gazeX: 0, gazeY: 0 },
  sleep:       { swayAmp: 0.4, breathAmp: 1.6, blinkRate: 0, glow: 0.15, bounce: 0, eyeOpen: 0, blush: 0.3, gazeX: 0, gazeY: 0 },
  walk:        { swayAmp: 1.4, breathAmp: 1, blinkRate: 0.25, glow: 0.4, bounce: 0.5, eyeOpen: 1, blush: 0.2, gazeX: 0, gazeY: 0 },
  music_sync:  { swayAmp: 1.6, breathAmp: 1.2, blinkRate: 0.15, glow: 0.85, bounce: 0.7, eyeOpen: 0.85, blush: 0.5, gazeX: 0, gazeY: 0 }
}

export class PetStateMachine {
  state: PetState = 'idle'
  mood: PetMood = 'idle'
  /** 当前平滑后的视觉参数 */
  params: PetVisualParams = { ...STATE_TARGETS.idle }
  /** 治愈/亲密度 0-100，随互动上升、闲置下降 */
  care = 70
  private musicPlaying = false
  private lastInteraction = Date.now()
  private stateTimer = 0

  /** 输入事件，返回是否发生状态切换 */
  dispatch(event: Event): boolean {
    this.lastInteraction = Date.now()
    const before = this.state
    switch (event) {
      case 'hover-in':
        if (this.state !== 'sleep') this.state = 'hover'
        break
      case 'hover-out':
        if (this.state === 'hover') this.state = this.musicPlaying ? 'music_sync' : 'idle'
        break
      case 'click':
        this.state = 'click'
        this.care = Math.min(100, this.care + 3)
        this.stateTimer = 0
        break
      case 'drag-start':
        this.state = 'drag'
        this.stateTimer = 0
        break
      case 'drag-end':
        this.state = this.musicPlaying ? 'music_sync' : 'idle'
        this.stateTimer = 0
        break
      case 'music-play':
        this.musicPlaying = true
        this.state = 'music_sync'
        break
      case 'music-stop':
        this.musicPlaying = false
        if (this.state === 'music_sync') this.state = 'idle'
        break
      case 'wake':
        this.state = this.musicPlaying ? 'music_sync' : 'idle'
        break
      case 'idle-long':
        if (!this.musicPlaying && this.state === 'idle') this.state = 'sleep'
        break
    }
    this.updateMood()
    // 状态切换后立即刷新目标参数，避免参数滞后一帧
    if (before !== this.state) {
      this.target = { ...STATE_TARGETS[this.state] }
    }
    return before !== this.state
  }

  /** 根据 Music/AudioLink 数据实时调整 music_sync 状态的目标参数 */
  applyAudioLink(energy: number, valence: number, bpm: number): void {
    if (this.state !== 'music_sync') return
    const t = STATE_TARGETS.music_sync
    // energy 映射摇摆/弹跳幅度；valence 映射表情与发光；bpm 映射点头频率（由渲染层读取 bpm）
    this.target.swayAmp = t.swayAmp * (0.6 + energy)
    this.target.bounce = t.bounce * (0.4 + energy)
    this.target.glow = Math.min(1, t.glow * (0.6 + valence * 0.6))
    this.target.eyeOpen = valence > 0.6 ? 0.7 : 1 // 高效价（愉悦）时眯眼微笑
    this.audioBpm = bpm
  }

  audioBpm = 70

  /** 设置视线偏移（由鼠标位置驱动） */
  setGaze(x: number, y: number): void {
    this.target.gazeX = x
    this.target.gazeY = y
  }

  /** 当前状态的目标参数（可能被 AudioLink 动态改写） */
  private target: PetVisualParams = { ...STATE_TARGETS.idle }

  /** 每帧推进：平滑逼近目标参数、维护护理值、自动进入睡眠 */
  tick(dtMs: number, careCfg: { decayPerMin: number; musicGainPerMin: number }): void {
    // 护理值：音乐播放时上升，否则缓慢下降
    const minutes = dtMs / 60000
    this.care = Math.max(0, Math.min(100,
      this.care + (this.musicPlaying ? careCfg.musicGainPerMin : -careCfg.decayPerMin) * minutes
    ))

    // 长时间无操作（>45s）进入睡眠
    if (Date.now() - this.lastInteraction > 45_000 && this.state === 'idle') {
      this.dispatch('idle-long')
    }

    // click 状态持续 600ms 后回落到 idle/music_sync
    this.stateTimer += dtMs
    if (this.state === 'click' && this.stateTimer > 600) {
      this.state = this.musicPlaying ? 'music_sync' : 'idle'
      this.target = { ...STATE_TARGETS[this.state] }
    }

    // 指数平滑逼近目标（帧率无关）
    const k = 1 - Math.pow(0.001, dtMs / 1000)
    const keys: Array<keyof PetVisualParams> = [
      'swayAmp', 'breathAmp', 'blinkRate', 'glow', 'bounce', 'eyeOpen', 'blush', 'gazeX', 'gazeY'
    ]
    for (const key of keys) {
      this.params[key] += (this.target[key] - this.params[key]) * k
    }
  }

  /** 状态切换后同步目标参数（在 dispatch 结尾调用） */
  private updateMood(): void {
    this.target = { ...STATE_TARGETS[this.state] }
    const moodMap: Record<PetState, PetMood> = {
      idle: 'idle', hover: 'curious', click: 'happy', drag: 'curious',
      sleep: 'sleepy', walk: 'curious', music_sync: 'focused'
    }
    this.mood = moodMap[this.state]
  }
}
