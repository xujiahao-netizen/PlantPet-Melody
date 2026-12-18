<script setup lang="ts">
import { computed } from 'vue'
import { usePlayerStore } from '../stores/player'
import type { SearchResult } from '../../shared/types'
import ResultCard from './ResultCard.vue'

const store = usePlayerStore()

const featured = computed(() => store.searchResults.filter((r) => r.score?.tier === 'featured'))
const backup = computed(() => store.searchResults.filter((r) => r.score?.tier !== 'featured'))

function tierClass(r: SearchResult): string {
  return r.score?.tier ?? 'backup'
}
</script>

<template>
  <div class="search-wrap">
    <div class="search-box">
      <input
        v-model="store.keyword"
        placeholder="搜索治愈纯音乐，如 rain piano / 八音盒 / lullaby…"
        @keyup.enter="store.doSearch()"
      />
      <button class="search-btn" :disabled="store.searching" @click="store.doSearch()">
        {{ store.searching ? '搜索中…' : '搜索' }}
      </button>
    </div>
    <div class="note">
      音源来自 Wikimedia Commons 与 Internet Archive 的 CC / 公有领域授权内容；
      结果按治愈度评分排序，≥8 分进入主推荐。点击 🔗 查看授权并按需署名。
    </div>

    <div class="results">
      <template v-if="store.searchResults.length">
        <h4 class="group-title">✨ 治愈推荐（≥8 分） · {{ featured.length }}</h4>
        <div v-for="(r, i) in featured" :key="r.key" class="result-card rise-in" :style="{ '--lag': Math.min(i * 0.04, 0.4) + 's' }">
          <ResultCard :result="r" :progress="store.downloads.get(r.key)" :tier-class="tierClass(r)" />
        </div>

        <h4 class="group-title muted">备选曲库 · {{ backup.length }}</h4>
        <div v-for="(r, i) in backup" :key="r.key" class="result-card rise-in" :style="{ '--lag': Math.min(i * 0.04, 0.4) + 's' }">
          <ResultCard :result="r" :progress="store.downloads.get(r.key)" :tier-class="tierClass(r)" />
        </div>
      </template>
      <div v-else class="search-empty">
        <div class="ill">🔍</div>
        <div>输入关键词，发现适合陪伴的纯音乐</div>
        <div class="tips">试试「sleep piano」「music box」「rain ambience」「古筝 静心」</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.search-wrap { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.search-box { display: flex; gap: 10px; padding: 12px 0; }
.search-box input {
  flex: 1; padding: 12px 16px; border-radius: 12px; border: 1px solid var(--border);
  background: var(--surface); font-size: 14px; outline: none;
}
.search-box input:focus { border-color: var(--primary); }
.search-btn { padding: 0 26px; border-radius: 12px; background: var(--primary); color: #fff; font-size: 14px; }
.search-btn:disabled { opacity: .6; }
.note {
  font-size: 11px; color: var(--text-soft); background: var(--surface-2);
  padding: 10px 14px; border-radius: 10px; line-height: 1.6;
}
.results { flex: 1; overflow-y: auto; margin-top: 12px; }
.group-title { font-size: 13px; color: var(--primary-dark); margin: 14px 0 8px; }
.group-title.muted { color: var(--text-soft); }
.result-card { margin-bottom: 8px; }
.search-empty { text-align: center; padding: 70px 20px; color: var(--text-soft); }
.search-empty .ill { font-size: 48px; margin-bottom: 14px; }
.search-empty .tips { margin-top: 12px; font-size: 12px; opacity: .8; }
</style>
