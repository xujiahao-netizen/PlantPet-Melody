/**
 * 播放器全局状态（Pinia）。
 * 统一持有曲库、当前曲目、播放控制、搜索与下载进度，
 * 并把关键状态变化广播给宠物窗口（驱动宠物表情/动画）。
 */

import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import type { DownloadProgress, Instrument, SearchResult, Track, HealingScore } from '../../shared/types'
import { AudioManager, type LoopMode } from '../core/audioManager'

export const usePlayerStore = defineStore('player', () => {
  const tracks = ref<Track[]>([])
  const currentId = ref<string | null>(null)
  const playing = ref(false)
  const currentTime = ref(0)
  const duration = ref(0)
  const volume = ref(0.7)
  const loopMode = ref<LoopMode>('all')
  const shuffle = ref(false)
  const instrumentFilter = ref<Instrument | 'all'>('all')
  const showFeaturedOnly = ref(true)

  const searchResults = ref<SearchResult[]>([])
  const searching = ref(false)
  const keyword = ref('')
  const downloads = ref<Map<string, DownloadProgress>>(new Map())
  const toast = ref('')

  const manager = new AudioManager()

  // —— 派生状态 ——
  const currentTrack = computed(() => tracks.value.find((t) => t.id === currentId.value) ?? null)
  const visibleTracks = computed(() =>
    tracks.value.filter((t) =>
      (instrumentFilter.value === 'all' || t.instrument === instrumentFilter.value) &&
      (!showFeaturedOnly.value || (t.score?.tier ?? 'backup') === 'featured')
    )
  )
  const featuredCount = computed(() => tracks.value.filter((t) => t.score?.tier === 'featured').length)

  // —— 音频事件回调 ——
  manager.onTime = (cur, dur) => {
    currentTime.value = cur
    duration.value = dur
  }
  manager.onEnded = () => {
    if (loopMode.value === 'one') {
      manager.seek(0)
      void manager.resume()
      return
    }
    next()
  }

  // 状态变化广播给宠物窗口
  watch([playing, currentId], () => broadcastPet())

  function broadcastPet(): void {
    const t = currentTrack.value
    const f = t?.score?.features
    // 注意：mood 来自响应式对象，必须浅拷贝成普通数组，否则 IPC 结构化克隆会报 "could not be cloned"
    const mood = Array.isArray(t?.score?.mood) ? [...t!.score!.mood] : []
    window.plantPet?.emitPlayerState?.({
      playing: playing.value,
      title: t?.title ?? '',
      bpm: f?.bpm ?? 70,
      energy: f?.energy ?? 0.4,
      valence: f?.valence ?? 0.55,
      healingScore: t?.score?.total ?? 6,
      mood,
      tier: t?.score?.tier ?? 'backup'
    })
  }

  // —— 曲库 ——
  async function loadLibrary(): Promise<void> {
    tracks.value = (await window.plantPet.listTracks()) as Track[]
    if (!currentId.value && tracks.value.length) {
      // 默认选中第一首 featured 曲目
      const first = visibleTracks.value[0] ?? tracks.value[0]
      selectTrack(first)
    }
  }

  async function importFolder(): Promise<void> {
    const n = await window.plantPet.importFolder()
    showToast(`已导入 ${n} 首并分析入库`)
    await loadLibrary()
  }

  async function removeTrack(id: string): Promise<void> {
    await window.plantPet.removeTrack(id)
    if (currentId.value === id) {
      manager.pause()
      playing.value = false
      currentId.value = null
    }
    await loadLibrary()
  }

  // —— 播放控制 ——
  function selectTrack(t: Track): void {
    if (!t) return
    currentId.value = t.id
    manager.play(t)
    playing.value = true
    broadcastPet()
  }

  function togglePlay(): void {
    if (!currentId.value) {
      if (visibleTracks.value.length) selectTrack(visibleTracks.value[0])
      return
    }
    playing.value = manager.toggle()
    broadcastPet()
  }

  function next(): void {
    const list = visibleTracks.value.length ? visibleTracks.value : tracks.value
    if (!list.length) return
    let idx = list.findIndex((t) => t.id === currentId.value)
    if (shuffle.value) {
      idx = Math.floor(Math.random() * list.length)
    } else {
      idx = (idx + 1) % list.length
    }
    selectTrack(list[idx])
  }

  function prev(): void {
    const list = visibleTracks.value.length ? visibleTracks.value : tracks.value
    if (!list.length) return
    const idx = list.findIndex((t) => t.id === currentId.value)
    selectTrack(list[(idx - 1 + list.length) % list.length])
  }

  function setVolume(v: number): void {
    volume.value = v
    manager.setVolume(v)
  }

  function seekRatio(r: number): void {
    if (duration.value > 0) manager.seek(r * duration.value)
  }

  function cycleLoop(): void {
    const order: LoopMode[] = ['off', 'all', 'one']
    loopMode.value = order[(order.indexOf(loopMode.value) + 1) % order.length]
  }

  // —— 搜索与下载 ——
  async function doSearch(): Promise<void> {
    if (!keyword.value.trim()) return
    searching.value = true
    try {
      searchResults.value = (await window.plantPet.search(
        keyword.value.trim(),
        instrumentFilter.value
      )) as SearchResult[]
      if (!searchResults.value.length) showToast('没有找到匹配的合规曲目')
    } catch (e) {
      showToast(`搜索失败：${e instanceof Error ? e.message : '网络错误'}`)
    } finally {
      searching.value = false
    }
  }

  async function downloadTrack(r: SearchResult): Promise<void> {
    downloads.value.set(r.key, {
      key: r.key, title: r.title, percent: 0, received: 0, total: r.size,
      status: 'queued', attempt: 0
    })
    const res = await window.plantPet.download(r)
    if (res.ok) {
      showToast(`《${r.title}》已下载并完成治愈度分析，加入曲库`)
    } else {
      showToast(`下载失败：${res.message ?? '未知错误'}`)
    }
  }

  function applyDownloadProgress(p: DownloadProgress): void {
    downloads.value.set(p.key, p)
    if (p.status === 'cancelled' || p.status === 'error') {
      const d = downloads.value.get(p.key)
      if (d) setTimeout(() => downloads.value.delete(p.key), 4000)
    }
  }

  function showToast(msg: string): void {
    toast.value = msg
    window.setTimeout(() => (toast.value = ''), 2800)
  }

  // 分数徽章配色：featured 绿 / backup 橙 / excluded 灰（不进列表时隐藏）
  function tierLabel(score?: HealingScore): string {
    if (!score) return '未评分'
    return `治愈度 ${score.total.toFixed(1)}`
  }

  function init(): void {
    void loadLibrary()
    window.plantPet.onLibraryChanged(() => void loadLibrary())
    window.plantPet.onDownloadProgress((p) => applyDownloadProgress(p as DownloadProgress))
  }

  return {
    tracks, currentId, playing, currentTime, duration, volume, loopMode, shuffle,
    instrumentFilter, showFeaturedOnly, searchResults, searching, keyword, downloads, toast,
    currentTrack, visibleTracks, featuredCount,
    loadLibrary, importFolder, removeTrack, selectTrack, togglePlay, next, prev,
    setVolume, seekRatio, cycleLoop, doSearch, downloadTrack, tierLabel, init,
    shareManager: manager
  }
})
