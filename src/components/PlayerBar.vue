<script setup lang="ts">
import { computed } from 'vue'
import { usePlayerStore } from '../stores/player'
import { INSTRUMENT_LABELS } from '../../shared/types'

const store = usePlayerStore()

const loopIcon = computed(() => ({ off: '↻', all: '🔁', one: '🔂' }[store.loopMode]))
const fmt = (s: number) => {
  if (!isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60).toString().padStart(2, '0')
  return `${m}:${sec}`
}
const ratio = computed(() => (store.duration ? store.currentTime / store.duration : 0))
const onSeek = (e: Event) => {
  const v = Number((e.target as HTMLInputElement).value)
  store.seekRatio(v / 1000)
}
const onVolume = (e: Event) => store.setVolume(Number((e.target as HTMLInputElement).value) / 100)
</script>

<template>
  <footer class="player-bar">
    <div class="track-info">
      <div class="cover cover-breathe" :class="{ playing: store.playing }">🌱</div>
      <div class="meta">
        <div class="title">
          <span v-if="store.playing" class="eq-bar" :class="{ paused: !store.playing }">
            <i></i><i></i><i></i><i></i>
          </span>
          {{ store.currentTrack?.title ?? '选择一首曲子开始' }}
        </div>
        <div class="sub">
          {{ store.currentTrack?.artist ?? '植语陪你静一静' }}
          <span v-if="store.currentTrack" class="ins-tag">
            {{ INSTRUMENT_LABELS[store.currentTrack.instrument] }}
          </span>
          <span v-if="store.currentTrack?.score" class="score-tag">
            {{ store.tierLabel(store.currentTrack.score) }}
          </span>
        </div>
      </div>
    </div>

    <div class="center">
      <div class="controls">
        <button title="上一首" @click="store.prev()">⏮</button>
        <button class="play soft-btn" :class="{ playing: store.playing }" title="播放/暂停" @click="store.togglePlay()">
          {{ store.playing ? '⏸' : '▶' }}
        </button>
        <button title="下一首" @click="store.next()">⏭</button>
        <button :title="'循环模式: ' + store.loopMode" @click="store.cycleLoop()">{{ loopIcon }}</button>
      </div>
      <div class="progress">
        <span class="time">{{ fmt(store.currentTime) }}</span>
        <div class="progress-glow" style="flex:1;display:flex;border-radius:4px">
          <input type="range" min="0" max="1000" :value="ratio * 1000" @input="onSeek" style="width:100%" />
        </div>
        <span class="time">{{ fmt(store.duration) }}</span>
      </div>
    </div>

    <div class="right">
      <span class="vol-icon">🔊</span>
      <input type="range" min="0" max="100" :value="store.volume * 100" @input="onVolume" />
    </div>
  </footer>
</template>

<style scoped>
.player-bar {
  position: relative;
  height: 96px; flex: 0 0 96px; margin-top: 8px;
  background: rgba(255,255,255,0.72);
  backdrop-filter: blur(20px) saturate(130%);
  -webkit-backdrop-filter: blur(20px) saturate(130%);
  border-top: 1px solid rgba(255,255,255,0.8);
  box-shadow: 0 -6px 30px rgba(92,122,94,0.08);
  border-radius: 18px 18px 0 0;
  display: flex; align-items: center; gap: 24px; padding: 0 20px;
}
.track-info { display: flex; align-items: center; gap: 12px; width: 280px; flex: 0 0 280px; }
.cover {
  width: 54px; height: 54px; border-radius: 14px; background: var(--primary-soft);
  display: grid; place-items: center; font-size: 26px;
}
.meta { min-width: 0; }
.title { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 6px; }
.sub { font-size: 11px; color: var(--text-soft); margin-top: 4px; display: flex; gap: 6px; align-items: center; }
.ins-tag, .score-tag { background: var(--surface-2); border-radius: 6px; padding: 1px 6px; }
.score-tag { color: var(--primary-dark); }
.center { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 8px; }
.controls { display: flex; align-items: center; gap: 14px; }
.controls button { font-size: 17px; color: var(--text-soft); width: 32px; height: 32px; border-radius: 8px; }
.controls button:hover { background: var(--surface-2); }
.controls .play {
  width: 42px; height: 42px; font-size: 18px; color: #fff;
  background: linear-gradient(135deg, #8FBE94, #6A9C70);
  border-radius: 50%; display: grid; place-items: center;
  box-shadow: 0 4px 14px rgba(124,169,130,0.38), inset 0 1px 0 rgba(255,255,255,0.35);
}
.controls .play:hover { box-shadow: 0 6px 20px rgba(124,169,130,0.55); }
.controls .play.playing {
  box-shadow: 0 0 0 4px rgba(124,169,130,0.16), 0 4px 18px rgba(124,169,130,0.5);
  animation: play-pulse 2s ease-in-out infinite;
}
@keyframes play-pulse {
  0%,100% { box-shadow: 0 0 0 4px rgba(124,169,130,0.16), 0 4px 18px rgba(124,169,130,0.5); }
  50% { box-shadow: 0 0 0 7px rgba(124,169,130,0.08), 0 4px 22px rgba(124,169,130,0.6); }
}
.progress { width: 100%; max-width: 460px; display: flex; align-items: center; gap: 10px; }
.progress input, .right input { flex: 1; accent-color: var(--primary); }
.time { font-size: 11px; color: var(--text-soft); width: 36px; text-align: center; }
.right { width: 160px; flex: 0 0 160px; display: flex; align-items: center; gap: 8px; }
.vol-icon { font-size: 15px; }
</style>
