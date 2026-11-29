<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  src: string
  size?: number
}>(), {
  size: 90,
})

const canvas = ref<HTMLCanvasElement | null>(null)
let loadedSrc = ''

function drawHead(img: HTMLImageElement) {
  const el = canvas.value
  if (!el) return
  const size = props.size
  const ratio = Math.max(1, window.devicePixelRatio || 1)
  el.width = Math.round(size * ratio)
  el.height = Math.round(size * ratio)
  el.style.width = `${size}px`
  el.style.height = `${size}px`
  const ctx = el.getContext('2d')
  if (!ctx) return
  ctx.imageSmoothingEnabled = false
  ctx.clearRect(0, 0, el.width, el.height)

  // Minecraft 皮肤布局：头部正面在 (8,8)，帽子层在 (40,8)，都是 8x8。
  // 兼容 64x64、64x32 以及 2x/4x 高清皮肤。
  const unit = img.naturalWidth / 64
  ctx.drawImage(img, 8 * unit, 8 * unit, 8 * unit, 8 * unit, 0, 0, el.width, el.height)
  if (img.naturalWidth >= 64 && img.naturalHeight >= 16) {
    ctx.drawImage(img, 40 * unit, 8 * unit, 8 * unit, 8 * unit, 0, 0, el.width, el.height)
  }
}

function load(src: string) {
  if (!src || src === loadedSrc) return
  loadedSrc = src
  const img = new Image()
  img.onload = () => drawHead(img)
  img.onerror = () => {
    const el = canvas.value
    if (!el) return
    const ctx = el.getContext('2d')
    if (ctx) {
      ctx.clearRect(0, 0, el.width, el.height)
      ctx.fillStyle = '#8baec7'
      ctx.fillRect(0, 0, el.width, el.height)
    }
  }
  img.src = src
}

onMounted(() => load(props.src))
watch(() => props.src, (s) => load(s))
watch(() => props.size, () => {
  loadedSrc = ''
  load(props.src)
})
</script>

<template>
  <canvas ref="canvas" class="skin-head" :aria-label="'skin head'" role="img"></canvas>
</template>

<style scoped>
.skin-head {
  display: block;
  border-radius: 12px;
  image-rendering: pixelated;
  background: var(--button-bg);
}
</style>
