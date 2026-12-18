<script setup lang="ts">
/** 背景氛围特效层：动态流光光斑 + 漂浮音符。纯装饰，不接收事件。 */
import { computed } from 'vue'

const glyphs = ['♪', '♫', '❀', '✦', '♩']

// 生成一批错峰、不同位置/速度/时长的漂浮音符（固定数量，避免运行时抖动）
const notes = computed(() =>
  Array.from({ length: 14 }, (_, i) => ({
    id: i,
    glyph: glyphs[i % glyphs.length],
    left: `${(i * 37 + 12) % 96}%`,
    duration: `${16 + (i % 6) * 4}s`,
    delay: `${-(i * 2.3)}s`,
    size: `${15 + (i % 4) * 5}px`
  }))
)
</script>

<template>
  <div class="fx-root" aria-hidden="true">
    <div class="aurora-bg">
      <div class="aurora-blob b1"></div>
      <div class="aurora-blob b2"></div>
      <div class="aurora-blob b3"></div>
    </div>
    <div class="drift-notes">
      <span
        v-for="n in notes"
        :key="n.id"
        class="drift-note"
        :style="{ left: n.left, fontSize: n.size, animationDuration: n.duration, animationDelay: n.delay }"
      >{{ n.glyph }}</span>
    </div>
  </div>
</template>

<style scoped>
.fx-root { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
</style>
