<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { open } from '@tauri-apps/plugin-dialog'
import ColorPicker from './ColorPicker.vue'
import SkinPreview3D from './SkinPreview3D.vue'
import defaultSkin from '../assets/default-skin.png'
import {
  getConfig,
  saveConfig,
  skinDataUrl,
  saveSkinPng,
  saveOfflineSkin,
  saveCslLocalSkin,
  uploadMinecraftSkin,
} from '../utils/tauri.ts'

type Tool = 'pencil' | 'eraser' | 'picker' | 'fill'

const { t } = useI18n()
const canvas = ref<HTMLCanvasElement | null>(null)
const tool = ref<Tool>('pencil')
const color = ref('#3B82C4')
const alpha = ref(255)
const showGrid = ref(true)
const variant = ref<'classic' | 'slim'>(
  localStorage.getItem('lumia-lab-skin-variant') === 'slim' ? 'slim' : 'classic',
)
const previewSrc = ref(defaultSkin)
const status = ref('')
const busy = ref(false)
const currentSrc = ref(defaultSkin)
const undoStack = ref<string[]>([])
const redoStack = ref<string[]>([])
const pointerDown = ref(false)
const lastPoint = ref<{ x: number; y: number } | null>(null)
const dirty = ref(false)
let saveTimer: ReturnType<typeof setTimeout> | null = null
let previewTimer: ReturnType<typeof setTimeout> | null = null

const canUndo = computed(() => undoStack.value.length > 0)
const canRedo = computed(() => redoStack.value.length > 0)

const palette = [
  '#FFFFFF', '#1D2B36', '#E0AC69', '#4A2E1E',
  '#3B82C4', '#2E3A59', '#2A2A2A', '#D94B4B',
  '#E9B949', '#4FAF6D', '#7D5BBE', '#C56A9E',
]

function ctx(): CanvasRenderingContext2D | null {
  return canvas.value?.getContext('2d') ?? null
}

function rgba(): string {
  const c = color.value.replace('#', '')
  const r = parseInt(c.slice(0, 2), 16) || 0
  const g = parseInt(c.slice(2, 4), 16) || 0
  const b = parseInt(c.slice(4, 6), 16) || 0
  return `rgba(${r}, ${g}, ${b}, ${(alpha.value / 255).toFixed(3)})`
}

function snapshot(): string {
  return canvas.value?.toDataURL('image/png') || ''
}

function pushUndo(before: string) {
  if (!before) return
  undoStack.value.push(before)
  if (undoStack.value.length > 40) undoStack.value.shift()
  redoStack.value = []
  dirty.value = true
  schedulePreview()
  scheduleDraft()
}

function restore(dataUrl: string) {
  if (!canvas.value) return
  const img = new Image()
  img.onload = () => {
    const c = ctx()
    if (!c) return
    c.clearRect(0, 0, 64, 64)
    c.drawImage(img, 0, 0)
    updatePreview()
    scheduleDraft()
  }
  img.src = dataUrl
}

function schedulePreview() {
  if (previewTimer) clearTimeout(previewTimer)
  previewTimer = setTimeout(updatePreview, 80)
}

function updatePreview() {
  if (!canvas.value) return
  previewSrc.value = canvas.value.toDataURL('image/png')
}

function scheduleDraft() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    if (!canvas.value) return
    try {
      localStorage.setItem('lumia-lab-skin-draft', canvas.value.toDataURL('image/png'))
    } catch {
      // 存储空间不足时忽略草稿
    }
  }, 450)
}

function pointFromEvent(event: PointerEvent): { x: number; y: number } | null {
  const el = canvas.value
  if (!el) return null
  const rect = el.getBoundingClientRect()
  const x = Math.floor(((event.clientX - rect.left) / rect.width) * 64)
  const y = Math.floor(((event.clientY - rect.top) / rect.height) * 64)
  if (x < 0 || y < 0 || x >= 64 || y >= 64) return null
  return { x, y }
}

function drawPixel(p: { x: number; y: number }) {
  const c = ctx()
  if (!c) return
  if (tool.value === 'eraser') c.clearRect(p.x, p.y, 1, 1)
  else {
    c.fillStyle = rgba()
    c.fillRect(p.x, p.y, 1, 1)
  }
}

function drawLine(a: { x: number; y: number }, b: { x: number; y: number }) {
  let x0 = a.x
  let y0 = a.y
  const x1 = b.x
  const y1 = b.y
  const dx = Math.abs(x1 - x0)
  const dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  while (true) {
    drawPixel({ x: x0, y: y0 })
    if (x0 === x1 && y0 === y1) break
    const e2 = 2 * err
    if (e2 >= dy) { err += dy; x0 += sx }
    if (e2 <= dx) { err += dx; y0 += sy }
  }
}

function floodFill(p: { x: number; y: number }) {
  const c = ctx()
  if (!c) return
  const image = c.getImageData(0, 0, 64, 64)
  const data = image.data
  const idx = (p.y * 64 + p.x) * 4
  const target = [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]]
  const fill = color.value.replace('#', '')
  const next = [
    parseInt(fill.slice(0, 2), 16) || 0,
    parseInt(fill.slice(2, 4), 16) || 0,
    parseInt(fill.slice(4, 6), 16) || 0,
    alpha.value,
  ]
  if (target.every((v, i) => v === next[i])) return
  const stack = [p]
  while (stack.length) {
    const { x, y } = stack.pop()!
    if (x < 0 || y < 0 || x >= 64 || y >= 64) continue
    const i = (y * 64 + x) * 4
    if (data[i] !== target[0] || data[i + 1] !== target[1] || data[i + 2] !== target[2] || data[i + 3] !== target[3]) continue
    data[i] = next[0]
    data[i + 1] = next[1]
    data[i + 2] = next[2]
    data[i + 3] = next[3]
    stack.push({ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 })
  }
  c.putImageData(image, 0, 0)
}

function onPointerDown(event: PointerEvent) {
  const p = pointFromEvent(event)
  if (!p) return
  if (tool.value === 'picker') {
    const c = ctx()
    if (!c) return
    const pixel = c.getImageData(p.x, p.y, 1, 1).data
    if (pixel[3] === 0) return
    color.value = '#' + [pixel[0], pixel[1], pixel[2]].map((v) => v.toString(16).padStart(2, '0')).join('')
    alpha.value = pixel[3]
    tool.value = 'pencil'
    return
  }
  const before = snapshot()
  pointerDown.value = true
  lastPoint.value = p
  canvas.value?.setPointerCapture(event.pointerId)
  if (tool.value === 'fill') {
    floodFill(p)
    pushUndo(before)
    return
  }
  pushUndo(before)
  drawPixel(p)
}

function onPointerMove(event: PointerEvent) {
  if (!pointerDown.value || tool.value === 'fill' || tool.value === 'picker') return
  const p = pointFromEvent(event)
  if (!p) return
  if (lastPoint.value) drawLine(lastPoint.value, p)
  else drawPixel(p)
  lastPoint.value = p
  schedulePreview()
}

function onPointerUp(event: PointerEvent) {
  if (!pointerDown.value) return
  pointerDown.value = false
  lastPoint.value = null
  canvas.value?.releasePointerCapture(event.pointerId)
}

function undo() {
  const prev = undoStack.value.pop()
  if (!prev) return
  const now = snapshot()
  if (now) redoStack.value.push(now)
  restore(prev)
}

function redo() {
  const next = redoStack.value.pop()
  if (!next) return
  const now = snapshot()
  if (now) undoStack.value.push(now)
  restore(next)
}


async function loadImage(src: string) {
  await new Promise<void>((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      if (!canvas.value) return reject(new Error('canvas unavailable'))
      if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) {
        reject(new Error(t('lab.skinSizeError')))
        return
      }
      const c = ctx()
      if (!c) return reject(new Error('canvas unavailable'))
      c.clearRect(0, 0, 64, 64)
      c.drawImage(img, 0, 0)
      currentSrc.value = src
      updatePreview()
      undoStack.value = []
      redoStack.value = []
      resolve()
    }
    img.onerror = () => reject(new Error(t('lab.skinLoadFailed')))
    img.src = src
  })
}

async function loadInitial() {
  try {
    const config = await getConfig()
    if (config.offline_skin_path) {
      const src = await skinDataUrl(config.offline_skin_path)
      await loadImage(src)
      return
    }
  } catch {
    // fall through to default
  }
  await loadImage(defaultSkin)
}

async function importSkin() {
  try {
    const picked = await open({
      multiple: false,
      directory: false,
      filters: [{ name: 'Minecraft skin', extensions: ['png'] }],
    })
    if (!picked || Array.isArray(picked)) return
    const src = await skinDataUrl(picked)
    await loadImage(src)
    status.value = t('lab.skinImported')
  } catch (err) {
    status.value = err instanceof Error ? err.message : String(err)
  }
}

async function resetSkin() {
  try {
    await loadImage(currentSrc.value)
    status.value = t('lab.skinResetDone')
  } catch (err) {
    status.value = err instanceof Error ? err.message : String(err)
  }
}

async function applySkin() {
  if (busy.value || !canvas.value) return
  busy.value = true
  status.value = ''
  try {
    const dataUrl = canvas.value.toDataURL('image/png')
    const savedPath = await saveSkinPng(dataUrl)
    const config = await getConfig()
    const onlineNow = !!config.ms_uuid && config.prefer_offline !== true
    if (onlineNow) {
      await uploadMinecraftSkin(savedPath, variant.value)
      status.value = t('lab.skinAppliedOnline')
    } else {
      const dest = await saveOfflineSkin(savedPath)
      config.offline_skin_path = dest
      await saveConfig(config)
      let count = 0
      try {
        count = await saveCslLocalSkin(dest)
      } catch {
        count = 0
      }
      status.value = count > 0 ? t('lab.skinAppliedCsl', { count }) : t('lab.skinAppliedOffline')
    }
    localStorage.setItem('lumia-lab-skin-draft', dataUrl)
    localStorage.setItem('lumia-lab-skin-variant', variant.value)
    dirty.value = false
    window.dispatchEvent(new CustomEvent('crystal-skin-updated'))
  } catch (err) {
    status.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  const draft = localStorage.getItem('lumia-lab-skin-draft')
  try {
    if (draft) await loadImage(draft)
    else await loadInitial()
  } catch {
    await loadInitial()
  }
})

onBeforeUnmount(() => {
  if (saveTimer) clearTimeout(saveTimer)
  if (previewTimer) clearTimeout(previewTimer)
  if (canvas.value) {
    try {
      localStorage.setItem('lumia-lab-skin-draft', canvas.value.toDataURL('image/png'))
    } catch {
      // ignore storage failures
    }
  }
})
</script>

<template>
  <div class="skin-editor">
    <div class="skin-toolbar">
      <div class="skin-tools">
        <button :class="{ active: tool === 'pencil' }" @click="tool = 'pencil'">{{ t('lab.skinBrush') }}</button>
        <button :class="{ active: tool === 'eraser' }" @click="tool = 'eraser'">{{ t('lab.skinEraser') }}</button>
        <button :class="{ active: tool === 'picker' }" @click="tool = 'picker'">{{ t('lab.skinPicker') }}</button>
        <button :class="{ active: tool === 'fill' }" @click="tool = 'fill'">{{ t('lab.skinFill') }}</button>
      </div>
      <div class="skin-toolbar-actions">
        <button :disabled="!canUndo" @click="undo">{{ t('lab.skinUndo') }}</button>
        <button :disabled="!canRedo" @click="redo">{{ t('lab.skinRedo') }}</button>
        <label class="skin-grid-toggle"><input v-model="showGrid" type="checkbox" />{{ t('lab.skinGrid') }}</label>
        <button @click="importSkin">{{ t('lab.skinImport') }}</button>
        <button @click="resetSkin">{{ t('lab.skinReset') }}</button>
      </div>
    </div>

    <div class="skin-content">
      <aside class="skin-side">
        <div class="skin-color-label">{{ t('lab.skinColor') }}</div>
        <ColorPicker v-model="color" />
        <label class="skin-alpha">
          <span>{{ t('lab.skinAlpha') }}</span>
          <input v-model.number="alpha" type="range" min="0" max="255" />
        </label>
        <div class="skin-palette">
          <button
            v-for="c in palette"
            :key="c"
            :style="{ background: c }"
            :aria-label="c"
            @click="color = c; alpha = 255"
          ></button>
        </div>
        <div class="skin-current" :style="{ backgroundImage: `url(${currentSrc})` }"></div>
        <p class="skin-meta">{{ t('lab.skinSize') }} 64 × 64</p>
      </aside>

      <section class="skin-canvas-wrap">
        <div class="skin-canvas-box">
          <canvas
            ref="canvas"
            width="64"
            height="64"
            class="skin-canvas"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
          ></canvas>
          <div v-if="showGrid" class="skin-grid"></div>
        </div>
        <p v-if="status" class="skin-status">{{ status }}</p>
      </section>

      <aside class="skin-preview-panel">
        <div class="skin-preview-box">
          <SkinPreview3D :src="previewSrc" />
        </div>
        <label class="skin-variant">
          <span>{{ t('lab.skinVariant') }}</span>
          <select v-model="variant">
            <option value="classic">{{ t('lab.skinClassic') }}</option>
            <option value="slim">{{ t('lab.skinSlim') }}</option>
          </select>
        </label>
        <button class="skin-apply" :disabled="busy" @click="applySkin">
          {{ busy ? t('lab.skinApplying') : t('lab.skinApply') }}
        </button>
        <p v-if="dirty" class="skin-draft">{{ t('lab.skinDraft') }}</p>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.skin-editor {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
  padding: 14px 20px 20px;
}

.skin-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.skin-tools,
.skin-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.skin-tools button,
.skin-toolbar-actions button {
  min-height: 30px;
  padding: 0 9px;
  border: 1px solid var(--border-color);
  border-radius: 7px;
  background: var(--input-bg);
  color: var(--label-color);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.skin-tools button:hover,
.skin-toolbar-actions button:hover:not(:disabled) { color: var(--text-color); border-color: var(--accent-color); }
.skin-tools button.active { color: var(--accent-text-color); border-color: var(--accent-color); background: var(--accent-color); }
.skin-toolbar-actions button:disabled { opacity: 0.4; cursor: default; }

.skin-grid-toggle {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--label-color);
  font-size: 11px;
}

.skin-content {
  display: grid;
  grid-template-columns: 170px minmax(300px, 1fr) 230px;
  gap: 16px;
  align-items: start;
  min-height: 0;
}

.skin-side,
.skin-preview-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background: var(--card-bg);
}

.skin-color-label { color: var(--label-color); font-size: 11px; }
.skin-alpha { display: flex; flex-direction: column; gap: 5px; color: var(--label-color); font-size: 11px; }
.skin-alpha input { width: 100%; accent-color: var(--accent-color); }

.skin-palette {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
}

.skin-palette button {
  width: 100%;
  aspect-ratio: 1;
  border: 1px solid var(--border-color);
  border-radius: 3px;
  cursor: pointer;
}

.skin-palette button:hover { border-color: var(--accent-color); }

.skin-current {
  width: 100%;
  aspect-ratio: 1;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background-size: 64px 64px;
  image-rendering: pixelated;
  opacity: 0.9;
}

.skin-meta { margin: 0; color: var(--label-color); font-family: ui-monospace, monospace; font-size: 10px; }

.skin-canvas-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.skin-canvas-box {
  position: relative;
  width: min(100%, 420px);
  aspect-ratio: 1;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  overflow: hidden;
  background: var(--input-bg);
}

.skin-canvas {
  display: block;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
  cursor: crosshair;
  touch-action: none;
}

.skin-grid {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    linear-gradient(to right, rgba(17, 24, 39, 0.12) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(17, 24, 39, 0.12) 1px, transparent 1px);
  background-size: calc(100% / 64) calc(100% / 64);
}

.skin-status {
  margin: 0;
  min-height: 18px;
  color: var(--label-color);
  font-size: 11px;
  text-align: center;
}

.skin-preview-panel { align-items: stretch; }
.skin-preview-box {
  height: 260px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--input-bg);
  overflow: hidden;
}

.skin-variant { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--label-color); font-size: 11px; }
.skin-variant select {
  height: 28px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--input-bg);
  color: var(--text-color);
  font: inherit;
  font-size: 11px;
}

.skin-apply {
  min-height: 38px;
  border: 0;
  border-radius: 8px;
  background: var(--accent-color);
  color: var(--accent-text-color);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.skin-apply:disabled { opacity: 0.55; cursor: default; }
.skin-draft { margin: 0; color: var(--label-color); font-size: 10px; text-align: center; }

@media (max-width: 820px) {
  .skin-content { grid-template-columns: 1fr; }
  .skin-canvas-wrap { order: -1; }
  .skin-preview-box { height: 300px; }
}
</style>
