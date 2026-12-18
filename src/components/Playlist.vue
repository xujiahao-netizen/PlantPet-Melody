<script setup lang="ts">
import { usePlayerStore } from '../stores/player'
import { INSTRUMENT_LABELS } from '../../shared/types'
import type { Track } from '../../shared/types'

const store = usePlayerStore()
const api = window.plantPet

function tierClass(t: Track): string {
  return t.score?.tier ?? 'backup'
}
function reasons(t: Track): string {
  return t.score?.reasons?.join('；') ?? '暂无评分说明'
}
</script>

<template>
  <div class="playlist-wrap">
    <div class="list-head">
      <span>曲目</span>
      <span>治愈度</span>
      <span>操作</span>
    </div>
    <div class="list">
      <div
        v-for="(t, idx) in store.visibleTracks"
        :key="t.id"
        class="row rise-in"
        :class="{ current: t.id === store.currentId }"
        :style="{ '--lag': Math.min(idx * 0.035, 0.5) + 's' }"
        @dblclick="store.selectTrack(t)"
      >
        <div class="row-main" @click="store.selectTrack(t)">
          <span class="row-icon">{{ t.id === store.currentId && store.playing ? '🎵' : '🌿' }}</span>
          <div class="row-text">
            <div class="row-title">{{ t.title }}</div>
            <div class="row-sub">
              {{ t.artist }} · {{ INSTRUMENT_LABELS[t.instrument] }}
              <span class="tags" v-if="t.score?.mood.length">
                {{ t.score.mood.slice(0, 3).join(' / ') }}
              </span>
            </div>
          </div>
        </div>
        <div class="row-score">
          <span class="score-pill" :class="tierClass(t)">
            {{ t.score ? t.score.total.toFixed(1) : '—' }}
          </span>
          <span class="tier-text">{{ t.score?.tier === 'featured' ? '主推荐' : '备选' }}</span>
        </div>
        <div class="row-actions">
          <button title="查看评分依据" @click.stop="api.openExternal(t.sourceUrl)" v-if="t.sourceUrl">🔗</button>
          <button title="从曲库移除" @click.stop="store.removeTrack(t.id)">🗑</button>
        </div>
        <div class="reason-tooltip">{{ reasons(t) }}</div>
      </div>

      <div v-if="!store.visibleTracks.length" class="empty">
        <div class="empty-ill">🌱</div>
        <div>曲库还是空的</div>
        <button class="import-btn" @click="store.importFolder()">导入本地音乐文件夹</button>
        <div class="empty-tip">或前往「发现音乐」搜索合规治愈曲库</div>
      </div>
    </div>

    <div class="list-footer">
      <span>共 {{ store.tracks.length }} 首 · 主推荐 {{ store.featuredCount }} 首</span>
      <button @click="store.importFolder()">＋ 导入本地文件夹</button>
    </div>
  </div>
</template>

<style scoped>
.playlist-wrap { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.list-head, .row { display: grid; grid-template-columns: 1fr 90px 76px; gap: 8px; align-items: center; }
.list-head {
  padding: 8px 12px; font-size: 11px; color: var(--text-soft);
  border-bottom: 1px solid var(--border);
}
.list-head span:last-child { text-align: center; }
.list { flex: 1; overflow-y: auto; }
.row {
  position: relative; padding: 10px 12px; border-radius: 10px;
  transition: background .15s; cursor: default;
}
.row:hover {
  background: rgba(255,255,255,0.75);
  backdrop-filter: blur(10px);
  box-shadow: 0 4px 16px rgba(92,122,94,0.08);
}
.row.current {
  background: linear-gradient(90deg, rgba(221,233,220,0.95), rgba(221,233,220,0.55));
  box-shadow: 0 3px 14px rgba(124,169,130,0.14);
}
.row-main { display: flex; align-items: center; gap: 12px; cursor: pointer; min-width: 0; }
.row-icon { font-size: 20px; }
.row-text { min-width: 0; }
.row-title { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row-sub { font-size: 11px; color: var(--text-soft); margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tags { color: var(--primary-dark); margin-left: 6px; }
.row-score { display: flex; flex-direction: column; align-items: center; gap: 2px; }
.score-pill { font-size: 13px; font-weight: 700; border-radius: 10px; padding: 2px 10px; }
.score-pill.featured { background: #DDEDDD; color: #3F7A45; }
.score-pill.backup { background: #F6E7D2; color: #9A6B32; }
.score-pill.excluded { background: #ECECEC; color: #999; }
.tier-text { font-size: 10px; color: var(--text-soft); }
.row-actions { display: flex; gap: 2px; justify-content: center; opacity: 0; transition: opacity .15s; }
.row:hover .row-actions { opacity: 1; }
.row-actions button { font-size: 13px; padding: 4px; border-radius: 6px; }
.row-actions button:hover { background: #fff; }
.reason-tooltip {
  display: none; position: absolute; left: 60px; top: 100%; z-index: 20;
  background: var(--text); color: #fff; font-size: 11px; padding: 8px 12px;
  border-radius: 8px; max-width: 400px; box-shadow: var(--shadow);
}
.row:hover .reason-tooltip { display: block; }
.empty { text-align: center; padding: 60px 20px; color: var(--text-soft); }
.empty-ill { font-size: 52px; margin-bottom: 12px; }
.import-btn {
  margin-top: 18px; background: var(--primary); color: #fff;
  padding: 10px 22px; border-radius: 20px; font-size: 13px;
}
.import-btn:hover { background: var(--primary-dark); }
.empty-tip { margin-top: 12px; font-size: 12px; }
.list-footer {
  display: flex; justify-content: space-between; align-items: center;
  padding: 10px 12px; border-top: 1px solid var(--border); font-size: 12px; color: var(--text-soft);
}
.list-footer button { color: var(--primary-dark); font-weight: 600; }
</style>
