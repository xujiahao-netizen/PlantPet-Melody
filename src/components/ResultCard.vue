<script setup lang="ts">
import { usePlayerStore } from '../stores/player'
import { INSTRUMENT_LABELS } from '../../shared/types'
import type { DownloadProgress, SearchResult } from '../../shared/types'

const props = defineProps<{
  result: SearchResult
  progress?: DownloadProgress
  tierClass: string
}>()

const store = usePlayerStore()
const api = window.plantPet
const fmtSize = (n: number) => (n > 0 ? `${(n / 1024 / 1024).toFixed(1)} MB` : '未知大小')
const busy = () => !!props.progress &&
  (props.progress.status === 'downloading' || props.progress.status === 'retrying')
</script>

<template>
  <div class="card-inner">
    <div class="card-main">
      <div class="card-title">{{ result.title }}</div>
      <div class="card-sub">
        {{ result.artist }} · {{ INSTRUMENT_LABELS[result.instrument] }} · {{ fmtSize(result.size) }}
      </div>
      <div class="card-tags">
        <span class="tag score" :class="tierClass">{{ result.score ? result.score.total.toFixed(1) : '—' }}</span>
        <span class="tag" v-for="m in (result.score?.mood ?? [])" :key="m">{{ m }}</span>
        <span class="tag scene" v-for="s in (result.score?.scenes ?? [])" :key="s">{{ s }}</span>
        <span class="tag license">{{ result.license }}</span>
      </div>
    </div>
    <div class="card-actions">
      <button class="link-btn" title="查看来源与授权" @click="api.openExternal(result.sourceUrl)">🔗</button>
      <button class="dl-btn" :disabled="busy()" @click="store.downloadTrack(result)">
        <template v-if="busy()">{{ progress?.percent }}%</template>
        <template v-else-if="progress?.status === 'done'">已入库</template>
        <template v-else>下载</template>
      </button>
    </div>
    <div v-if="busy()" class="bar">
      <div class="bar-fill" :style="{ width: (progress?.percent ?? 0) + '%' }"></div>
    </div>
    <div v-if="progress?.status === 'error'" class="err">失败：{{ progress.message }}</div>
  </div>
</template>

<style scoped>
.card-inner {
  position: relative;
  background: rgba(255,255,255,0.68);
  backdrop-filter: blur(14px) saturate(125%);
  -webkit-backdrop-filter: blur(14px) saturate(125%);
  border: 1px solid rgba(255,255,255,0.75);
  border-radius: 12px; padding: 12px 14px; display: flex; align-items: center; gap: 12px;
  box-shadow: 0 3px 14px rgba(92,122,94,0.06);
  transition: transform .2s cubic-bezier(.22,.75,.28,1), box-shadow .2s;
}
.card-inner:hover {
  transform: translateY(-2px);
  box-shadow: 0 10px 26px rgba(92,122,94,0.14), inset 0 1px 0 rgba(255,255,255,0.8);
}
.card-main { flex: 1; min-width: 0; }
.card-title { font-size: 13px; font-weight: 600; }
.card-sub { font-size: 11px; color: var(--text-soft); margin: 4px 0 6px; }
.card-tags { display: flex; gap: 5px; flex-wrap: wrap; }
.tag { font-size: 10px; padding: 2px 8px; border-radius: 8px; background: var(--surface-2); color: var(--text-soft); }
.tag.score { font-weight: 700; background: #F6E7D2; color: #9A6B32; }
.tag.score.featured { background: #DDEDDD; color: #3F7A45; }
.tag.scene { background: #E4EDF5; color: #55708A; }
.tag.license { background: transparent; border: 1px solid var(--border); }
.card-actions { display: flex; gap: 8px; align-items: center; }
.link-btn { font-size: 15px; padding: 6px; border-radius: 6px; }
.dl-btn { padding: 8px 18px; border-radius: 18px; background: var(--primary); color: #fff; font-size: 12px; }
.dl-btn:disabled { opacity: .6; }
.bar { position: absolute; left: 14px; right: 14px; bottom: 4px; height: 3px; background: var(--surface-2); border-radius: 2px; }
.bar-fill { height: 100%; background: var(--primary); border-radius: 2px; transition: width .2s; }
.err { color: #B0523C; font-size: 11px; }
</style>
