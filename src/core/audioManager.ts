/**
 * 音频管理器（渲染进程）。
 * 基于 HTMLAudioElement + Web Audio API：
 *  - 支持 mp3/flac/wav/ogg（Chromium 内核原生解码）
 *  - GainNode 实现平滑淡入淡出
 *  - 循环模式（关/列表/单曲）、随机播放、音量与进度
 *  - 通过 plantmusic:// 协议读取桌面180下的本地文件
 */

export type LoopMode = 'off' | 'all' | 'one'

export interface AudioTrackLike {
  id: string
  title: string
  artist: string
}

export class AudioManager {
  private audio: HTMLAudioElement
  private ctx: AudioContext | null = null
  private gain: GainNode | null = null
  private source: MediaElementAudioSourceNode | null = null
  private fadeTimer: number | null = null

  onEnded: () => void = () => {}
  onTime: (current: number, duration: number) => void = () => {}

  constructor() {
    this.audio = new Audio()
    this.audio.preload = 'metadata'
    this.audio.addEventListener('ended', () => this.onEnded())
    this.audio.addEventListener('timeupdate', () => {
      this.onTime(this.audio.currentTime, this.audio.duration || 0)
    })
  }

  /** 首次用户交互时调用，初始化 Web Audio 图（浏览器自动播放策略要求） */
  private ensureContext(): void {
    if (this.ctx) return
    const Ctx = window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    this.ctx = new Ctx()
    this.gain = this.ctx.createGain()
    this.gain.gain.value = 1
    this.source = this.ctx.createMediaElementSource(this.audio)
    this.source.connect(this.gain)
    this.gain.connect(this.ctx.destination)
  }

  /** 播放指定曲目；淡出当前，再淡入新曲 */
  play(track: AudioTrackLike): void {
    this.ensureContext()
    if (this.ctx?.state === 'suspended') void this.ctx.resume()

    const switchSrc = () => {
      // 标准协议下 plantmusic://track/<id> 会把 id 解析为 pathname（plantmusic:///<id> 会被规范化成 host，取不到 id）
      this.audio.src = `plantmusic://track/${encodeURIComponent(track.id)}`
      void this.audio.play().catch((e) => console.warn('播放失败', e))
      this.fadeIn(900)
    }

    if (!this.audio.paused && this.audio.src) {
      this.fadeOut(260, switchSrc)
    } else {
      switchSrc()
    }
  }

  pause(): void {
    this.fadeOut(240, () => this.audio.pause())
  }

  resume(): void {
    this.ensureContext()
    if (this.ctx?.state === 'suspended') void this.ctx.resume()
    void this.audio.play().catch(() => {})
    this.fadeIn(400)
  }

  toggle(): boolean {
    if (this.audio.paused) {
      this.resume()
      return true
    }
    this.pause()
    return false
  }

  get isPlaying(): boolean {
    return !this.audio.paused
  }

  get currentTime(): number {
    return this.audio.currentTime || 0
  }

  get duration(): number {
    return this.audio.duration || 0
  }

  seek(sec: number): void {
    if (Number.isFinite(sec)) this.audio.currentTime = sec
  }

  setVolume(v: number): void {
    const vol = Math.max(0, Math.min(1, v))
    if (this.gain) this.gain.gain.value = vol
    else this.audio.volume = vol
  }

  /** 淡入：gain 从 0 线性升到 1（实际音量由 setVolume 控制基准） */
  private fadeIn(ms: number): void {
    if (!this.gain || !this.ctx) return
    this.clearFade()
    const now = this.ctx.currentTime
    this.gain.gain.cancelScheduledValues(now)
    this.gain.gain.setValueAtTime(0.001, now)
    this.gain.gain.linearRampToValueAtTime(this.audio.volume || 1, now + ms / 1000)
  }

  /** 淡出：gain 降到 0 后执行回调 */
  private fadeOut(ms: number, done: () => void): void {
    if (!this.gain || !this.ctx) {
      done()
      return
    }
    this.clearFade()
    const now = this.ctx.currentTime
    const base = this.gain.gain.value
    this.gain.gain.cancelScheduledValues(now)
    this.gain.gain.setValueAtTime(base, now)
    this.gain.gain.linearRampToValueAtTime(0.0001, now + ms / 1000)
    this.fadeTimer = window.setTimeout(() => {
      done()
      this.fadeTimer = null
    }, ms)
  }

  private clearFade(): void {
    if (this.fadeTimer !== null) {
      clearTimeout(this.fadeTimer)
      this.fadeTimer = null
    }
  }

  destroy(): void {
    this.clearFade()
    this.audio.pause()
    void this.ctx?.close()
  }
}
