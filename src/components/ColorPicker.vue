<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps<{
  modelValue: string
  disabled?: boolean
  ariaLabel?: string
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
}>()

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const svRef = ref<HTMLElement | null>(null)
const hueRef = ref<HTMLElement | null>(null)
const hue = ref(0)
const sat = ref(0)
const val = ref(100)
const hexInput = ref('#000000')
const dragging = ref<'sv' | 'hue' | null>(null)

const currentColor = computed(() => hsvToHex(hue.value, sat.value, val.value))

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function rgbToHex(r: number, g: number, b: number) {
  return '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase()
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hh = ((h % 360) + 360) % 360
  const ss = s / 100
  const vv = v / 100
  const c = vv * ss
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1))
  const m = vv - c
  let r = 0, g = 0, b = 0
  if (hh < 60) [r, g, b] = [c, x, 0]
  else if (hh < 120) [r, g, b] = [x, c, 0]
  else if (hh < 180) [r, g, b] = [0, c, x]
  else if (hh < 240) [r, g, b] = [0, x, c]
  else if (hh < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255]
}

function hsvToHex(h: number, s: number, v: number) {
  return rgbToHex(...hsvToRgb(h, s, v))
}

function hexToHsv(hex: string) {
  const rgb = hexToRgb(hex)
  if (!rgb) return null
  const [r0, g0, b0] = rgb
  const r = r0 / 255, g = g0 / 255, b = b0 / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  const s = max === 0 ? 0 : (d / max) * 100
  return { h, s, v: max * 100 }
}

function applyHex(hex: string, emitChange = true) {
  const hsv = hexToHsv(hex)
  if (!hsv) return
  hue.value = hsv.h
  sat.value = hsv.s
  val.value = hsv.v
  hexInput.value = rgbToHex(...(hexToRgb(hex) as [number, number, number]))
  if (emitChange) emit('update:modelValue', hexInput.value)
}

function emitCurrent() {
  hexInput.value = currentColor.value
  emit('update:modelValue', currentColor.value)
}

function onHexInput() {
  const raw = hexInput.value.trim()
  if (/^#?[0-9a-f]{6}$/i.test(raw)) {
    applyHex(raw.startsWith('#') ? raw : `#${raw}`, true)
  }
}

function onHexEnter() {
  const raw = hexInput.value.trim()
  if (!/^#?[0-9a-f]{6}$/i.test(raw)) {
    hexInput.value = currentColor.value
    return
  }
  applyHex(raw.startsWith('#') ? raw : `#${raw}`, true)
}

function updateFromPointer(clientX: number, clientY: number, kind: 'sv' | 'hue') {
  if (kind === 'hue') {
    const el = hueRef.value
    if (!el) return
    const rect = el.getBoundingClientRect()
    hue.value = clamp(((clientX - rect.left) / rect.width) * 360, 0, 360)
  } else {
    const el = svRef.value
    if (!el) return
    const rect = el.getBoundingClientRect()
    sat.value = clamp(((clientX - rect.left) / rect.width) * 100, 0, 100)
    val.value = clamp((1 - (clientY - rect.top) / rect.height) * 100, 0, 100)
  }
  emitCurrent()
}

function onPointerDown(kind: 'sv' | 'hue', e: PointerEvent) {
  if (props.disabled) return
  e.preventDefault()
  dragging.value = kind
  updateFromPointer(e.clientX, e.clientY, kind)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp, { once: true })
}

function onPointerMove(e: PointerEvent) {
  if (!dragging.value) return
  updateFromPointer(e.clientX, e.clientY, dragging.value)
}

function onPointerUp() {
  dragging.value = null
  window.removeEventListener('pointermove', onPointerMove)
}

function onDocPointerDown(e: PointerEvent) {
  if (!open.value) return
  if (root.value && !root.value.contains(e.target as Node)) open.value = false
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') open.value = false
}

function toggle() {
  if (props.disabled) return
  open.value = !open.value
  if (open.value) applyHex(props.modelValue, false)
}

watch(() => props.modelValue, (v) => {
  if (!open.value && !dragging.value) applyHex(v, false)
  if (open.value && !dragging.value) applyHex(v, false)
}, { immediate: true })

watch(open, (isOpen) => {
  if (isOpen) applyHex(props.modelValue, false)
})

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown, true)
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pointermove', onPointerMove)
})
</script>

<template>
  <div ref="root" class="cp-root">
    <button
      type="button"
      class="cp-swatch"
      :class="{ disabled }"
      :disabled="disabled"
      :aria-label="ariaLabel || 'Color'"
      :style="{ background: modelValue }"
      @click="toggle"
    >
      <span class="cp-swatch-ring"></span>
    </button>

    <Transition name="cp-pop">
      <div v-if="open" class="cp-panel" @pointerdown.stop>
        <div
          ref="svRef"
          class="cp-sv"
          :style="{ '--cp-hue': `${hue}deg` }"
          @pointerdown="onPointerDown('sv', $event)"
        >
          <span class="cp-sv-thumb" :style="{ left: `${sat}%`, top: `${100 - val}%`, background: currentColor }"></span>
        </div>

        <div ref="hueRef" class="cp-hue" @pointerdown="onPointerDown('hue', $event)">
          <span class="cp-hue-thumb" :style="{ left: `${(hue / 360) * 100}%` }"></span>
        </div>

        <div class="cp-bottom">
          <span class="cp-preview" :style="{ background: currentColor }"></span>
          <input
            v-model="hexInput"
            class="cp-hex"
            maxlength="7"
            spellcheck="false"
            @input="onHexInput"
            @keydown.enter="onHexEnter"
            @blur="onHexEnter"
          />
          <span class="cp-hint">HEX</span>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.cp-root {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
}
.cp-swatch {
  width: 42px;
  height: 42px;
  padding: 0;
  border: 2px solid var(--border-color);
  border-radius: 9px;
  cursor: pointer;
  position: relative;
  overflow: hidden;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.cp-swatch:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(30, 70, 100, 0.18);
}
.cp-swatch.disabled {
  opacity: 0.45;
  cursor: not-allowed;
  transform: none;
  box-shadow: none;
}
.cp-swatch-ring {
  position: absolute;
  inset: 3px;
  border: 1px solid rgba(255, 255, 255, 0.55);
  border-radius: 5px;
  pointer-events: none;
}
.cp-panel {
  position: absolute;
  top: calc(100% + 9px);
  left: 0;
  width: 248px;
  padding: 10px;
  background: var(--popup-bg, #fff);
  border: 1px solid var(--border-color);
  border-radius: 12px;
  box-shadow: 0 16px 40px rgba(20, 50, 75, 0.22);
  z-index: 300;
  user-select: none;
}
.cp-sv {
  position: relative;
  height: 132px;
  border-radius: 8px;
  cursor: crosshair;
  overflow: hidden;
  background:
    linear-gradient(to top, #000, rgba(0, 0, 0, 0)),
    linear-gradient(to right, #fff, hsl(var(--cp-hue), 100%, 50%));
}
.cp-sv-thumb {
  position: absolute;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border: 2px solid #fff;
  border-radius: 50%;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35), 0 2px 5px rgba(0, 0, 0, 0.25);
  pointer-events: none;
}
.cp-hue {
  position: relative;
  height: 12px;
  margin: 12px 2px 10px;
  border-radius: 6px;
  cursor: pointer;
  background: linear-gradient(to right,
    #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%,
    #00f 67%, #f0f 83%, #f00 100%);
}
.cp-hue-thumb {
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  margin: -7px 0 0 -7px;
  border: 2px solid #fff;
  border-radius: 50%;
  background: var(--text-color);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.3), 0 2px 5px rgba(0, 0, 0, 0.2);
  pointer-events: none;
}
.cp-bottom {
  display: flex;
  align-items: center;
  gap: 7px;
}
.cp-preview {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: 1px solid var(--border-color);
  flex-shrink: 0;
}
.cp-hex {
  width: 0;
  flex: 1;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--border-color);
  border-radius: 7px;
  background: var(--input-bg);
  color: var(--text-color);
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
  outline: none;
}
.cp-hex:focus {
  border-color: var(--accent-color);
}
.cp-hint {
  font-size: 9px;
  letter-spacing: 0.08em;
  color: var(--label-color);
}
.cp-pop-enter-active,
.cp-pop-leave-active {
  transition: opacity 0.12s ease, transform 0.12s ease;
  transform-origin: top left;
}
.cp-pop-enter-from,
.cp-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}
</style>
