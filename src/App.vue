<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { usePlayerStore } from './stores/player'
import { INSTRUMENT_LABELS, type Instrument } from '../shared/types'
import PlayerBar from './components/PlayerBar.vue'
import Playlist from './components/Playlist.vue'
import SearchPanel from './components/SearchPanel.vue'
import BackgroundFx from './components/BackgroundFx.vue'
import PetPanel from './components/PetPanel.vue'

const store = usePlayerStore()
const activeTab = ref<'library' | 'search' | 'pets'>('library')
const instruments = Object.keys(INSTRUMENT_LABELS) as Instrument[]

const api = window.plantPet

// 宠物形态：桌面漫游（图标大小、在整块桌面上活动）⇄ 草坪花园（底部浮窗里 8 只一排）
const desktopOn = ref(true)
let offDesktopMode: (() => void) | null = null

onMounted(() => {
  void store.init()
  offDesktopMode = api.onDesktopMode?.((on) => { desktopOn.value = on }) ?? null
  void api.desktopIsOn?.().then((on) => { desktopOn.value = on }).catch(() => {})
})
onUnmounted(() => offDesktopMode?.())

/**
 * 模式胶囊（真正的双向切换）：
 *  - 桌面漫游中 → 切到草坪花园（主进程会把主窗口收进托盘，草坪完整露出）
 *  - 草坪花园中 → 切到桌面漫游（桌面图标大小互动），并把主窗口收进托盘，避免盖住桌面上的宠物
 * 只想收起主窗口而不换模式时，用标题栏的「□ 隐藏到托盘」按钮。
 */
function switchMode(): void {
  if (desktopOn.value) {
    api.desktopToggle(false)
  } else {
    api.desktopToggle(true)
    api.closeToTray()
  }
}
</script>

<template>
  <div class="app-shell">
    <BackgroundFx />
    <header class="titlebar rise-in" style="--lag:0s">
      <div class="brand">
        <span class="brand-leaf">🌿</span>
        <span class="brand-name">植语</span>
        <span class="brand-sub">桌面宠物音乐</span>
      </div>
      <div class="win-actions">
        <button class="mode-btn" :title="desktopOn ? '当前：桌面漫游（图标大小在桌面活动）→ 点击切到草坪花园' : '当前：草坪花园 → 点击切到桌面漫游（主窗口同时收进托盘，露出桌面上的宠物）'" @click="switchMode">{{ desktopOn ? '🖥 桌面漫游' : '🌿 草坪花园' }}</button>
        <button title="显示/隐藏宠物" @click="api.petToggle()">🐾</button>
        <button title="最小化" @click="api.minimize()">─</button>
        <button title="隐藏到托盘" @click="api.closeToTray()">□</button>
        <button class="close" title="退出" @click="api.quit()">✕</button>
      </div>
    </header>

    <nav class="instrument-bar rise-in" style="--lag:.08s">
      <button
        class="chip"
        :class="{ active: store.instrumentFilter === 'all' }"
        @click="store.instrumentFilter = 'all'"
      >全部</button>
      <button
        v-for="ins in instruments"
        :key="ins"
        class="chip"
        :class="{ active: store.instrumentFilter === ins }"
        @click="store.instrumentFilter = ins"
      >{{ INSTRUMENT_LABELS[ins] }}</button>
    </nav>

    <main class="content rise-in" style="--lag:.15s">
      <div class="tabs">
        <button :class="{ active: activeTab === 'library' }" @click="activeTab = 'library'">
          我的曲库 <span class="badge">{{ store.tracks.length }}</span>
        </button>
        <button :class="{ active: activeTab === 'search' }" @click="activeTab = 'search'">
          发现音乐
        </button>
        <button :class="{ active: activeTab === 'pets' }" @click="activeTab = 'pets'">
          宠物 · 性格 <span class="badge">8</span>
        </button>
        <label class="featured-toggle">
          <input type="checkbox" v-model="store.showFeaturedOnly" />
          仅显示治愈推荐（≥8分）
        </label>
      </div>

      <Playlist v-if="activeTab === 'library'" />
      <PetPanel v-else-if="activeTab === 'pets'" />
      <SearchPanel v-else @switch-to-library="activeTab = 'library'" />
    </main>

    <PlayerBar />

    <transition name="fade">
      <div v-if="store.toast" class="toast">{{ store.toast }}</div>
    </transition>
  </div>
</template>

<style scoped>
.app-shell {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: linear-gradient(135deg, #F7F8F1 0%, #F3F6EE 45%, #F6F1EA 100%);
  isolation: isolate;
}
/* 所有前景层压在特效层之上 */
.app-shell > :not(.fx-root) { position: relative; z-index: 2; }
.titlebar {
  height: 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 20px;
  background: rgba(255,255,255,0.66);
  backdrop-filter: blur(16px) saturate(130%);
  -webkit-backdrop-filter: blur(16px) saturate(130%);
  border-bottom: 1px solid rgba(255,255,255,0.7);
  box-shadow: 0 1px 0 rgba(92,122,94,0.05);
  -webkit-app-region: drag;
  user-select: none;
}
.brand { display: flex; align-items: baseline; gap: 8px; }
.brand-leaf { font-size: 22px; }
.brand-name { font-size: 18px; font-weight: 700; color: var(--primary-dark); letter-spacing: 1px; text-shadow: 0 0 14px rgba(124,169,130,0.35); }
.brand-sub { font-size: 12px; color: var(--text-soft); }
.win-actions { display: flex; gap: 4px; align-items: center; -webkit-app-region: no-drag; }
.win-actions .mode-btn {
  width: auto; padding: 0 10px; font-size: 12px; font-weight: 600;
  display: inline-flex; align-items: center; gap: 4px;
  background: var(--surface-2); color: var(--primary-dark); border-radius: 999px; height: 30px;
}
.win-actions .mode-btn:hover { background: var(--primary-soft); }
.win-actions button {
  width: 34px; height: 34px; border-radius: 8px; font-size: 15px;
  color: var(--text-soft); transition: background .15s;
}
.win-actions button:hover { background: var(--surface-2); }
.win-actions .close:hover { background: #F6D9D0; color: #B0523C; }
.instrument-bar {
  display: flex; gap: 8px; padding: 12px 20px;
  overflow-x: auto; border-bottom: 1px solid var(--border);
}
.chip {
  flex: 0 0 auto; padding: 7px 16px; border-radius: 20px;
  background: rgba(255,255,255,0.6); color: var(--text-soft); font-size: 13px;
  border: 1px solid rgba(255,255,255,0.8);
  box-shadow: 0 2px 8px rgba(92,122,94,0.06);
  transition: all .2s cubic-bezier(.22,.75,.28,1);
}
.chip:hover {
  border-color: var(--primary); color: var(--primary-dark);
  transform: translateY(-2px);
  box-shadow: 0 6px 16px rgba(124,169,130,0.22);
}
.chip.active {
  background: var(--primary); color: #fff; border-color: var(--primary);
  box-shadow: 0 4px 14px rgba(124,169,130,0.4), 0 0 0 3px rgba(124,169,130,0.12);
}
.content { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 0 20px; }
.tabs {
  display: flex; align-items: center; gap: 20px;
  padding: 14px 0 10px; border-bottom: 2px solid var(--border);
}
.tabs > button {
  font-size: 15px; padding: 6px 2px; color: var(--text-soft);
  border-bottom: 2px solid transparent; margin-bottom: -2px;
}
.tabs > button.active { color: var(--primary-dark); font-weight: 600; border-color: var(--primary); }
.badge {
  display: inline-block; background: var(--primary-soft); color: var(--primary-dark);
  border-radius: 10px; padding: 1px 7px; font-size: 11px; margin-left: 4px;
}
.featured-toggle {
  margin-left: auto; font-size: 12px; color: var(--text-soft);
  display: flex; align-items: center; gap: 6px; cursor: pointer;
}
.featured-toggle input { accent-color: var(--primary); }
.toast {
  position: absolute; bottom: 100px; left: 50%; transform: translateX(-50%);
  background: var(--text); color: #fff; padding: 10px 22px; border-radius: 22px;
  font-size: 13px; box-shadow: var(--shadow); z-index: 50;
}
</style>
