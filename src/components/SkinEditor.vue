<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { open } from '@tauri-apps/plugin-dialog'
import ColorPicker from './ColorPicker.vue'
import SkinPreview3D from './SkinPreview3D.vue'
import defaultSkin from '../assets/default-skin.png'
import {
  getConfig,
  saveConfig,
  skinDataUrl,
  getDefaultSkin,
  saveSkinPng,
  saveOfflineSkin,
  saveCslLocalSkin,
  uploadMinecraftSkin,
} from '../utils/tauri.ts'

type Tool = 'pencil' | 'eraser' | 'picker' | 'fill' | 'face'

const { t } = useI18n()
const canvas = ref<HTMLCanvasElement | null>(null)
const guideCanvas = ref<HTMLCanvasElement | null>(null)
const tool = ref<Tool>('pencil')
const color = ref('#3B82C4')
const alpha = ref(255)
const showGrid = ref(true)
const showOuter = ref(true)
const editMode = ref<'3d' | '2d' | 'face'>('3d')
const paintLayer = ref<'inner' | 'outer'>('inner')
const faceRect = ref<{ x: number; y: number; w: number; h: number } | null>(null)
const faceName = ref('')
const faceCanvas = ref<HTMLCanvasElement | null>(null)
const variant = ref<'classic' | 'slim'>(
  localStorage.getItem('lumia-lab-skin-variant') === 'slim' ? 'slim' : 'classic',
)
const previewSrc = ref(defaultSkin)
const status = ref('')
const busy = ref(false)
const currentSrc = ref(defaultSkin)
const baseSrc = ref(defaultSkin)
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
    nextTick(redrawFace)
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
      localStorage.setItem('lumia-lab-skin-draft-v2', canvas.value.toDataURL('image/png'))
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

function drawGuides() {
  const el = guideCanvas.value
  if (!el) return
  const c = el.getContext('2d')
  if (!c) return
  c.clearRect(0, 0, 64, 64)
  if (!showOuter.value) return
  c.strokeStyle = 'rgba(11, 99, 206, 0.8)'
  c.lineWidth = 0.7
  const regions = [
    [32, 0, 32, 16],
    [16, 32, 24, 16],
    [40, 32, 16, 16],
    [0, 32, 16, 16],
    [0, 48, 16, 16],
    [48, 48, 16, 16],
  ]
  for (const [x, y, w, h] of regions) c.strokeRect(x + 0.35, y + 0.35, w - 0.7, h - 0.7)
}

function on3DPaintStart() {
  pushUndo(snapshot())
}

function on3DPaint(x: number, y: number) {
  const c = ctx()
  if (!c) return
  if (tool.value === 'picker') {
    const pixel = c.getImageData(x, y, 1, 1).data
    if (pixel[3] === 0) return
    color.value = '#' + [pixel[0], pixel[1], pixel[2]].map((v) => v.toString(16).padStart(2, '0')).join('')
    alpha.value = pixel[3]
    tool.value = 'pencil'
    return
  }
  if (tool.value === 'eraser') c.clearRect(x, y, 1, 1)
  else {
    c.fillStyle = rgba()
    c.fillRect(x, y, 1, 1)
  }
  schedulePreview()
  scheduleDraft()
}

function on3DPaintEnd() {
  scheduleDraft()
}

function onFacePicked(face: string, rect: { x: number; y: number; w: number; h: number }) {
  faceName.value = face
  faceRect.value = rect
  editMode.value = 'face'
  status.value = `${t('lab.skinFaceSelected')}: ${face}`
  tool.value = 'pencil'
  nextTick(redrawFace)
}

function redrawFace() {
  const el = faceCanvas.value
  const rect = faceRect.value
  if (!el || !rect || !canvas.value) return
  el.width = rect.w
  el.height = rect.h
  const c = el.getContext('2d')
  if (!c) return
  c.clearRect(0, 0, rect.w, rect.h)
  c.drawImage(canvas.value, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h)
}

function facePixel(event: PointerEvent): { x: number; y: number } | null {
  const el = faceCanvas.value
  const rect = faceRect.value
  if (!el || !rect) return null
  const box = el.getBoundingClientRect()
  const x = Math.floor(((event.clientX - box.left) / box.width) * rect.w)
  const y = Math.floor(((event.clientY - box.top) / box.height) * rect.h)
  if (x < 0 || y < 0 || x >= rect.w || y >= rect.h) return null
  return { x, y }
}

function drawFacePixel(p: { x: number; y: number }) {
  const rect = faceRect.value
  const main = ctx()
  const face = faceCanvas.value?.getContext('2d')
  if (!rect || !main || !face) return
  const colorValue = tool.value === 'eraser' ? null : rgba()
  if (tool.value === 'eraser') {
    main.clearRect(rect.x + p.x, rect.y + p.y, 1, 1)
    face.clearRect(p.x, p.y, 1, 1)
  } else if (colorValue) {
    main.fillStyle = colorValue
    main.fillRect(rect.x + p.x, rect.y + p.y, 1, 1)
    face.fillStyle = colorValue
    face.fillRect(p.x, p.y, 1, 1)
  }
  schedulePreview()
  scheduleDraft()
}

function onFacePointerDown(event: PointerEvent) {
  const p = facePixel(event)
  if (!p) return
  if (tool.value === 'picker') {
    const pixel = ctx()?.getImageData(faceRect.value!.x + p.x, faceRect.value!.y + p.y, 1, 1).data
    if (!pixel || pixel[3] === 0) return
    color.value = '#' + [pixel[0], pixel[1], pixel[2]].map((v) => v.toString(16).padStart(2, '0')).join('')
    alpha.value = pixel[3]
    tool.value = 'pencil'
    return
  }
  if (tool.value === 'fill') {
    fillFace(p)
    return
  }
  pushUndo(snapshot())
  faceDrawing.value = true
  faceLast.value = p
  faceCanvas.value?.setPointerCapture(event.pointerId)
  drawFacePixel(p)
}

function onFacePointerMove(event: PointerEvent) {
  if (!faceDrawing.value) return
  if ((event.buttons & 1) === 0) { faceDrawing.value = false; return }
  const p = facePixel(event)
  if (!p) return
  const last = faceLast.value
  if (last) {
    let x0 = last.x, y0 = last.y
    const dx = Math.abs(p.x - x0), dy = -Math.abs(p.y - y0)
    const sx = x0 < p.x ? 1 : -1, sy = y0 < p.y ? 1 : -1
    let err = dx + dy
    while (x0 !== p.x || y0 !== p.y) {
      const e2 = 2 * err
      if (e2 >= dy) { err += dy; x0 += sx }
      if (e2 <= dx) { err += dx; y0 += sy }
      drawFacePixel({ x: x0, y: y0 })
    }
  } else {
    drawFacePixel(p)
  }
  faceLast.value = p
}

function onFacePointerUp(event: PointerEvent) {
  faceDrawing.value = false
  faceLast.value = null
  faceCanvas.value?.releasePointerCapture(event.pointerId)
}

function fillFace(p: { x: number; y: number }) {
  const rect = faceRect.value
  const main = ctx()
  if (!rect || !main) return
  const image = main.getImageData(rect.x, rect.y, rect.w, rect.h)
  const data = image.data
  const at = (x: number, y: number) => (y * rect.w + x) * 4
  const start = at(p.x, p.y)
  const target = [data[start], data[start + 1], data[start + 2], data[start + 3]]
  const fill = color.value.replace('#', '')
  const next = [parseInt(fill.slice(0, 2), 16) || 0, parseInt(fill.slice(2, 4), 16) || 0, parseInt(fill.slice(4, 6), 16) || 0, alpha.value]
  if (target.every((v, i) => v === next[i])) return
  pushUndo(snapshot())
  const stack = [p]
  while (stack.length) {
    const { x, y } = stack.pop()!
    if (x < 0 || y < 0 || x >= rect.w || y >= rect.h) continue
    const i = at(x, y)
    if (data[i] !== target[0] || data[i + 1] !== target[1] || data[i + 2] !== target[2] || data[i + 3] !== target[3]) continue
    data[i] = next[0]; data[i + 1] = next[1]; data[i + 2] = next[2]; data[i + 3] = next[3]
    stack.push({ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 })
  }
  main.putImageData(image, rect.x, rect.y)
  redrawFace()
  schedulePreview()
  scheduleDraft()
}

const faceDrawing = ref(false)
const faceLast = ref<{ x: number; y: number } | null>(null)

function selectTool(next: Tool) {
  if (next === 'fill' && !faceRect.value) {
    status.value = t('lab.skinFillHint')
  }
  tool.value = next
}

function setMode(mode: '3d' | '2d') {
  editMode.value = mode
  if (mode === '2d') {
    faceRect.value = null
    faceName.value = ''
  }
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
      drawGuides()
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
      baseSrc.value = src
      await loadImage(src)
      return
    }
  } catch {
    // fall through to Steve
  }
  try {
    const steve = await getDefaultSkin()
    if (steve) {
      baseSrc.value = steve
      await loadImage(steve)
      return
    }
  } catch {
    // fall through to bundled fallback
  }
  baseSrc.value = defaultSkin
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
    localStorage.removeItem('lumia-lab-skin-draft-v2')
    await loadImage(baseSrc.value)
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
    localStorage.setItem('lumia-lab-skin-draft-v2', dataUrl)
    localStorage.setItem('lumia-lab-skin-variant', variant.value)
    dirty.value = false
    window.dispatchEvent(new CustomEvent('crystal-skin-updated'))
  } catch (err) {
    status.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

watch(showOuter, drawGuides)

onMounted(async () => {
  await loadInitial()
  const draft = localStorage.getItem('lumia-lab-skin-draft-v2')
  if (draft) {
    try {
      await loadImage(draft)
    } catch {
      localStorage.removeItem('lumia-lab-skin-draft-v2')
    }
  }
})

onBeforeUnmount(() => {
  if (saveTimer) clearTimeout(saveTimer)
  if (previewTimer) clearTimeout(previewTimer)
  if (canvas.value) {
    try {
      localStorage.setItem('lumia-lab-skin-draft-v2', canvas.value.toDataURL('image/png'))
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
        <button :class="{ active: editMode === '3d' }" @click="setMode('3d')">{{ t('lab.skin3D') }}</button>
        <button :class="{ active: editMode === '2d' }" @click="setMode('2d')">{{ t('lab.skinFlat') }}</button>
        <span v-if="editMode === 'face'" class="skin-face-active">{{ t('lab.skinFaceMode') }}</span>
        <span class="skin-tool-sep"></span>
        <button :class="{ active: tool === 'pencil' }" @click="selectTool('pencil')">{{ t('lab.skinBrush') }}</button>
        <button :class="{ active: tool === 'eraser' }" @click="selectTool('eraser')">{{ t('lab.skinEraser') }}</button>
        <button :class="{ active: tool === 'picker' }" @click="selectTool('picker')">{{ t('lab.skinPicker') }}</button>
        <button :class="{ active: tool === 'fill' }" @click="selectTool('fill')">{{ t('lab.skinFill') }}</button>
        <button :class="{ active: tool === 'face' }" @click="selectTool('face')">{{ t('lab.skinFace') }}</button>
      </div>
      <div class="skin-toolbar-actions">
        <button :disabled="!canUndo" @click="undo">{{ t('lab.skinUndo') }}</button>
        <button :disabled="!canRedo" @click="redo">{{ t('lab.skinRedo') }}</button>
        <label v-if="editMode === '2d'" class="skin-grid-toggle"><input v-model="showGrid" type="checkbox" />{{ t('lab.skinGrid') }}</label>
        <button @click="importSkin">{{ t('lab.skinImport') }}</button>
        <button @click="resetSkin">{{ t('lab.skinReset') }}</button>
      </div>
    </div>

    <div class="skin-content">
      <aside class="skin-side">
        <div class="skin-color-label">{{ t('lab.skinColor') }}</div>
        <div class="skin-layer-toggle">
          <button :class="{ active: paintLayer === 'inner' }" @click="paintLayer = 'inner'">{{ t('lab.skinLayerInner') }}</button>
          <button :class="{ active: paintLayer === 'outer' }" @click="paintLayer = 'outer'">{{ t('lab.skinLayerOuter') }}</button>
        </div>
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

      <section class="skin-main">
        <div v-show="editMode === '3d'" class="skin-3d-box">
          <SkinPreview3D
            :src="previewSrc"
            :show-outer="showOuter"
            :paint-mode="tool !== 'face' && tool !== 'fill'"
            :face-mode="tool === 'face'"
            :layer="paintLayer"
            :paint-color="color"
            :paint-alpha="alpha"
            :paint-erase="tool === 'eraser'"
            @paint-start="on3DPaintStart"
            @paint="on3DPaint"
            @paint-end="on3DPaintEnd"
            @picked="onFacePicked"
          />
        </div>
        <div v-show="editMode === '2d'" class="skin-canvas-box">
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
          <canvas ref="guideCanvas" width="64" height="64" class="skin-guides"></canvas>
          <div v-if="showGrid" class="skin-grid"></div>
        </div>
        <div v-show="editMode === 'face'" class="skin-face-box">
          <div class="skin-face-frame">
            <canvas
              ref="faceCanvas"
              class="skin-face-canvas"
              @pointerdown="onFacePointerDown"
              @pointermove="onFacePointerMove"
              @pointerup="onFacePointerUp"
              @pointercancel="onFacePointerUp"
            ></canvas>
          </div>
          <p class="skin-meta">{{ faceName }} · {{ faceRect?.w }} × {{ faceRect?.h }}</p>
        </div>
        <p class="skin-hint">{{ editMode === '3d' ? t('lab.skin3DHint') : editMode === 'face' ? t('lab.skinFaceHint') : t('lab.skin2DHint') }}</p>
        <p v-if="status" class="skin-status">{{ status }}</p>
      </section>

      <aside class="skin-preview-panel">
        <div class="skin-texture-box">
          <img :src="previewSrc" alt="" />
        </div>
        <label class="skin-grid-toggle"><input v-model="showOuter" type="checkbox" />{{ t('lab.skinOuter') }}</label>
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
.skin-layer-toggle { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
.skin-layer-toggle button {
  min-height: 26px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--input-bg);
  color: var(--label-color);
  font: inherit;
  font-size: 10px;
  cursor: pointer;
}
.skin-layer-toggle button.active { background: var(--accent-color); border-color: var(--accent-color); color: var(--accent-text-color); }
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

.skin-main {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  min-width: 0;
}

.skin-3d-box {
  height: min(52vh, 440px);
  min-height: 320px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--input-bg);
  overflow: hidden;
}

.skin-tool-sep {
  width: 1px;
  height: 18px;
  margin: 0 4px;
  background: var(--border-color);
}

.skin-face-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.skin-face-frame {
  width: min(100%, 420px);
  aspect-ratio: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--input-bg);
  overflow: hidden;
}

.skin-face-canvas {
  max-width: 100%;
  max-height: 100%;
  image-rendering: pixelated;
  cursor: crosshair;
  touch-action: none;
}

.skin-face-active {
  display: inline-flex;
  align-items: center;
  padding: 0 8px;
  height: 28px;
  border-radius: 6px;
  background: var(--accent-color);
  color: var(--accent-text-color);
  font-size: 10px;
}

.skin-canvas-box {
  position: relative;
  width: min(100%, 420px);
  margin: 0 auto;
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

.skin-guides {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  image-rendering: pixelated;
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

.skin-hint {
  margin: 0;
  color: var(--label-color);
  font-family: ui-monospace, monospace;
  font-size: 10px;
  text-align: center;
}

.skin-status {
  margin: 0;
  min-height: 18px;
  color: var(--label-color);
  font-size: 11px;
  text-align: center;
}

.skin-preview-panel { align-items: stretch; }
.skin-texture-box {
  width: 100%;
  aspect-ratio: 1;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--input-bg);
  overflow: hidden;
}

.skin-texture-box img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  image-rendering: pixelated;
}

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
  .skin-preview-box { height: 300px; }
}
</style>
