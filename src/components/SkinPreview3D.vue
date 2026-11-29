<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { SkinViewer } from 'skinview3d'

const props = withDefaults(defineProps<{ src: string; width?: number; height?: number }>(), {
  width: 240,
  height: 320,
})

const canvas = ref<HTMLCanvasElement | null>(null)
let viewer: SkinViewer | null = null
let frame = 0
let seq = 0
let observer: ResizeObserver | null = null

function loadSkin(src: string) {
  if (!viewer || !src) return
  const current = ++seq
  const img = new Image()
  img.onload = () => {
    if (!viewer || current !== seq) return
    viewer.loadSkin(img)
    viewer.render()
  }
  img.src = src
}

function create() {
  if (!canvas.value) return
  viewer = new SkinViewer({
    canvas: canvas.value,
    width: props.width,
    height: props.height,
    enableControls: true,
    zoom: 0.88,
  })
  viewer.background = null
  viewer.autoRotate = false
  loadSkin(props.src)
  const tick = () => {
    frame = requestAnimationFrame(tick)
    if (viewer) {
      viewer.controls.update()
      viewer.render()
    }
  }
  tick()

  const host = canvas.value.parentElement
  if (host) {
    observer = new ResizeObserver(() => {
      if (!viewer || !host) return
      const w = Math.max(120, host.clientWidth)
      const h = Math.max(180, host.clientHeight)
      viewer.width = w
      viewer.height = h
      viewer.render()
    })
    observer.observe(host)
  }
}

watch(() => props.src, loadSkin)
onMounted(create)
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer?.disconnect()
  viewer?.dispose()
  viewer = null
})
</script>

<template>
  <canvas ref="canvas" class="skin-preview-3d" aria-label="3D skin preview"></canvas>
</template>

<style scoped>
.skin-preview-3d {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 220px;
  cursor: grab;
}
.skin-preview-3d:active { cursor: grabbing; }
</style>
