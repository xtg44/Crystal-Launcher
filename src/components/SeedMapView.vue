<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { seedMapGenerate, seedMapVersions } from '../utils/tauri.ts'
import type { SeedMapResult } from '../utils/tauri.ts'
import SeedMap3D from './SeedMap3D.vue'

const { t } = useI18n()

const versions = ref<string[]>(['1.21', '1.20', '1.19.4', '1.18', '1.17', '1.16.5', '1.12.2', '1.8.9'])
const seedInput = ref('')
const version = ref('1.21')
const dimension = ref(0)
/** 采样步长：4 精细（1 像素 = 4 格）、16、64 */
const step = ref(4)

const loading = ref(false)
const error = ref('')
const result = ref<SeedMapResult | null>(null)
const mode = ref<'2d' | '3d'>('2d')
/** 上一次成功生成时用的参数，三维视图只跟这份走，避免边输入边重新采样 */
const applied = ref({ seed: '', version: '1.21', dimension: 0 })

const canvasRef = ref<HTMLCanvasElement | null>(null)
const wrapRef = ref<HTMLDivElement | null>(null)
const zoom = ref(3)
const panX = ref(0)
const panY = ref(0)
const hover = ref<{ left: number; top: number; name: string; bx: number; bz: number } | null>(null)

let offscreen: HTMLCanvasElement | null = null
let resizeObserver: ResizeObserver | null = null
let dragging = false
let dragStart = { x: 0, y: 0, panX: 0, panY: 0 }

const canUse3D = computed(() => !!result.value?.supports3d)

onMounted(async () => {
  try {
    const list = await seedMapVersions()
    if (list?.length) {
      versions.value = list
      if (!list.includes(version.value)) version.value = list[0]
    }
  } catch {
    // 后端没起来时仍用内置列表，不阻塞界面
  }
  if (wrapRef.value) {
    resizeObserver = new ResizeObserver(() => draw())
    resizeObserver.observe(wrapRef.value)
  }
  await nextTick()
  await generate()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})

watch(mode, (next) => {
  if (next === '2d') nextTick(() => draw())
})

async function generate() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  hover.value = null
  try {
    const r = await seedMapGenerate({
      seed: seedInput.value,
      version: version.value,
      dimension: dimension.value,
      centerX: 0,
      centerZ: 0,
      size: 256,
      step: step.value,
    })
    result.value = r
    applied.value = {
      seed: seedInput.value,
      version: version.value,
      dimension: dimension.value,
    }
    buildOffscreen(r)
    await nextTick()
    fitToView()
  } catch (e: any) {
    error.value = typeof e === 'string' ? e : (e?.message || String(e))
    result.value = null
    offscreen = null
  } finally {
    loading.value = false
  }
}

function buildOffscreen(r: SeedMapResult) {
  const c = document.createElement('canvas')
  c.width = r.width
  c.height = r.height
  const ctx = c.getContext('2d')
  if (!ctx) return
  const img = ctx.createImageData(r.width, r.height)
  for (let i = 0; i < r.biomes.length; i++) {
    const id = r.biomes[i]
    const rgb = id >= 0 ? r.palette[id] : null
    const o = i * 4
    img.data[o] = rgb?.[0] ?? 0
    img.data[o + 1] = rgb?.[1] ?? 0
    img.data[o + 2] = rgb?.[2] ?? 0
    img.data[o + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  offscreen = c
}

/** 让整张图刚好铺满可见区域 */
function fitToView() {
  const canvas = canvasRef.value
  if (!canvas || !offscreen) return
  const w = canvas.clientWidth || 1
  const h = canvas.clientHeight || 1
  const z = Math.max(0.5, Math.min(w / offscreen.width, h / offscreen.height))
  zoom.value = z
  panX.value = (w - offscreen.width * z) / 2
  panY.value = (h - offscreen.height * z) / 2
  draw()
}

function draw() {
  const canvas = canvasRef.value
  if (!canvas) return
  const w = canvas.clientWidth || 1
  const h = canvas.clientHeight || 1
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = '#0f1115'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  if (!offscreen) return
  ctx.imageSmoothingEnabled = false
  ctx.setTransform(
    dpr * zoom.value,
    0,
    0,
    dpr * zoom.value,
    dpr * panX.value,
    dpr * panY.value,
  )
  ctx.drawImage(offscreen, 0, 0)
}

function onWheel(e: WheelEvent) {
  e.preventDefault()
  const canvas = canvasRef.value
  if (!canvas || !offscreen) return
  const rect = canvas.getBoundingClientRect()
  const mx = e.clientX - rect.left
  const my = e.clientY - rect.top
  const prev = zoom.value
  const next = Math.min(60, Math.max(0.4, prev * (e.deltaY < 0 ? 1.18 : 1 / 1.18)))
  panX.value = mx - (mx - panX.value) * (next / prev)
  panY.value = my - (my - panY.value) * (next / prev)
  zoom.value = next
  draw()
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  dragging = true
  dragStart = { x: e.clientX, y: e.clientY, panX: panX.value, panY: panY.value }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}

function onPointerMove(e: PointerEvent) {
  if (dragging) {
    const dx = e.clientX - dragStart.x
    const dy = e.clientY - dragStart.y
    panX.value = dragStart.panX + dx
    panY.value = dragStart.panY + dy
    draw()
    hover.value = null
    return
  }
  updateHover(e)
}

function onPointerUp(e: PointerEvent) {
  dragging = false
  try {
    ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
  } catch {
    // 指针已释放，忽略
  }
}

function updateHover(e: PointerEvent) {
  const canvas = canvasRef.value
  const r = result.value
  if (!canvas || !r || !offscreen) return
  const rect = canvas.getBoundingClientRect()
  const sx = (e.clientX - rect.left - panX.value) / zoom.value
  const sy = (e.clientY - rect.top - panY.value) / zoom.value
  const ix = Math.floor(sx)
  const iz = Math.floor(sy)
  if (ix < 0 || iz < 0 || ix >= r.width || iz >= r.height) {
    hover.value = null
    return
  }
  const id = r.biomes[iz * r.width + ix]
  hover.value = {
    left: e.clientX - rect.left + 14,
    top: e.clientY - rect.top + 14,
    name: r.names[String(id)] || `#${id}`,
    bx: r.originX + ix * r.step,
    bz: r.originZ + iz * r.step,
  }
}

function onPointerLeave() {
  if (!dragging) hover.value = null
}
</script>

<template>
  <div class="seed-map">
    <div class="seed-toolbar">
      <label class="field">
        <span class="field-label">{{ t('app.seedMap.seed') }}</span>
        <input
          v-model="seedInput"
          class="input seed-input"
          :placeholder="t('app.seedMap.seedPlaceholder')"
          spellcheck="false"
          @keydown.enter="generate"
        />
      </label>

      <label class="field">
        <span class="field-label">{{ t('app.seedMap.version') }}</span>
        <select v-model="version" class="input">
          <option v-for="v in versions" :key="v" :value="v">{{ v }}</option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">{{ t('app.seedMap.dimension') }}</span>
        <select v-model.number="dimension" class="input">
          <option :value="0">{{ t('app.seedMap.overworld') }}</option>
          <option :value="-1">{{ t('app.seedMap.nether') }}</option>
          <option :value="1">{{ t('app.seedMap.theEnd') }}</option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">{{ t('app.seedMap.scale') }}</span>
        <select v-model.number="step" class="input">
          <option :value="4">{{ t('app.seedMap.scaleNear') }}</option>
          <option :value="16">{{ t('app.seedMap.scaleMid') }}</option>
          <option :value="64">{{ t('app.seedMap.scaleFar') }}</option>
        </select>
      </label>

      <button class="primary" :disabled="loading" @click="generate">
        {{ loading ? t('app.seedMap.generating') : t('app.seedMap.generate') }}
      </button>

      <div class="mode-switch">
        <button :class="{ active: mode === '2d' }" @click="mode = '2d'">
          {{ t('app.seedMap.view2d') }}
        </button>
        <button
          :class="{ active: mode === '3d' }"
          :disabled="!canUse3D"
          :title="canUse3D ? '' : t('app.seedMap.need118')"
          @click="mode = '3d'"
        >
          {{ t('app.seedMap.view3d') }}
        </button>
      </div>
    </div>

    <p v-if="error" class="seed-error">{{ error }}</p>

    <div ref="wrapRef" class="seed-stage">
      <template v-if="mode === '2d'">
        <canvas
          ref="canvasRef"
          class="seed-canvas"
          @wheel="onWheel"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerUp"
          @pointerleave="onPointerLeave"
        />
        <div
          v-if="hover"
          class="seed-tooltip"
          :style="{ left: hover.left + 'px', top: hover.top + 'px' }"
        >
          <strong>{{ hover.name }}</strong>
          <span>X {{ hover.bx }} / Z {{ hover.bz }}</span>
        </div>
        <div v-if="result" class="seed-hint">
          {{ result.width }}×{{ result.height }} · 1px = {{ result.step }} {{ t('app.seedMap.block') }} ·
          {{ t('app.seedMap.seedValue') }} {{ result.seedValue }}
        </div>
      </template>
      <SeedMap3D
        v-else
        :seed="applied.seed"
        :version="applied.version"
        :dimension="applied.dimension"
      />
    </div>
  </div>
</template>

<style scoped>
.seed-map {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 12px 16px 16px;
  gap: 10px;
}

.seed-toolbar {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  flex-wrap: wrap;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field-label {
  font-size: 11px;
  color: var(--label-color, #8b8b93);
}

.input {
  height: 32px;
  min-width: 96px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--border-color, #2d2d44);
  background: var(--input-bg, #171821);
  color: var(--text-color, #fff);
  font-size: 13px;
  outline: none;
}

.input:focus {
  border-color: var(--accent-color, #7c9bb5);
}

.seed-input {
  width: 200px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.primary {
  height: 32px;
  padding: 0 16px;
  border-radius: 8px;
  border: none;
  background: var(--accent-color, #7c9bb5);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.primary:disabled {
  opacity: 0.6;
  cursor: default;
}

.mode-switch {
  margin-left: auto;
  display: flex;
  border: 1px solid var(--border-color, #2d2d44);
  border-radius: 8px;
  overflow: hidden;
}

.mode-switch button {
  height: 30px;
  padding: 0 14px;
  border: none;
  background: transparent;
  color: var(--label-color, #8b8b93);
  font-size: 12px;
  cursor: pointer;
}

.mode-switch button.active {
  background: var(--accent-color, #7c9bb5);
  color: #fff;
}

.mode-switch button:disabled {
  opacity: 0.45;
  cursor: default;
}

.seed-error {
  margin: 0;
  font-size: 12px;
  color: #e0736a;
}

.seed-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  border-radius: 10px;
  overflow: hidden;
  background: #0f1115;
  border: 1px solid var(--border-color, #2d2d44);
}

.seed-canvas {
  width: 100%;
  height: 100%;
  display: block;
  cursor: grab;
  touch-action: none;
}

.seed-canvas:active {
  cursor: grabbing;
}

.seed-tooltip {
  position: absolute;
  padding: 5px 8px;
  border-radius: 6px;
  background: rgba(12, 14, 18, 0.92);
  border: 1px solid var(--border-color, #2d2d44);
  color: #fff;
  font-size: 11px;
  line-height: 1.5;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  white-space: nowrap;
}

.seed-tooltip span {
  color: var(--label-color, #9a9aa2);
}

.seed-hint {
  position: absolute;
  left: 10px;
  bottom: 8px;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.55);
  pointer-events: none;
}
</style>
