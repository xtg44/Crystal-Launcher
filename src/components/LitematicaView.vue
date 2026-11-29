<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { open } from '@tauri-apps/plugin-dialog'
import { parseLitematic, type LitematicaPreview } from '../utils/tauri.ts'

const { t } = useI18n()
const canvas = ref<HTMLCanvasElement | null>(null)
const filePath = ref('')
const info = ref<LitematicaPreview | null>(null)
const loading = ref(false)
const error = ref('')

const shortPath = computed(() => {
  if (!filePath.value) return ''
  const parts = filePath.value.split(/[\\/]/)
  return parts.slice(-2).join('/')
})

const previewStyle = computed(() => {
  if (!info.value) return {}
  const width = Math.max(200, Math.min(560, info.value.width * 14))
  return { width: `${width}px` }
})

const sizeLabel = computed(() => {
  if (!info.value) return ''
  return info.value.size.join(' × ')
})

async function drawPreview() {
  await nextTick()
  const el = canvas.value
  const data = info.value
  if (!el || !data) return
  el.width = data.width
  el.height = data.height
  const ctx = el.getContext('2d')
  if (!ctx) return
  const image = ctx.createImageData(data.width, data.height)
  for (let i = 0; i < data.pixels.length; i++) {
    const v = data.pixels[i] >>> 0
    const o = i * 4
    image.data[o] = (v >>> 16) & 255
    image.data[o + 1] = (v >>> 8) & 255
    image.data[o + 2] = v & 255
    image.data[o + 3] = (v >>> 24) & 255
  }
  ctx.putImageData(image, 0, 0)
}

async function pickFile() {
  if (loading.value) return
  error.value = ''
  try {
    const picked = await open({
      multiple: false,
      directory: false,
      filters: [{ name: 'Litematica', extensions: ['litematic'] }],
    })
    if (!picked || Array.isArray(picked)) return
    filePath.value = picked
    loading.value = true
    info.value = await parseLitematic(picked)
    await drawPreview()
  } catch (err) {
    info.value = null
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="litematic-view">
    <div class="litematic-toolbar">
      <button class="litematic-btn" :disabled="loading" @click="pickFile">
        {{ loading ? t('lab.litematicLoading') : t('lab.openLitematic') }}
      </button>
      <span v-if="shortPath" class="litematic-file" :title="filePath">{{ shortPath }}</span>
    </div>

    <div v-if="error" class="litematic-state litematic-error">{{ error }}</div>

    <div v-else-if="!info" class="litematic-state">
      <p>{{ t('lab.litematicHint') }}</p>
    </div>

    <div v-else class="litematic-content">
      <aside class="litematic-meta">
        <div class="litematic-name">{{ info.name }}</div>
        <div v-if="info.author" class="litematic-author">{{ info.author }}</div>
        <p v-if="info.description" class="litematic-desc">{{ info.description }}</p>
        <dl class="litematic-stats">
          <div><dt>{{ t('lab.litematicSize') }}</dt><dd>{{ sizeLabel }}</dd></div>
          <div><dt>{{ t('lab.litematicBlocks') }}</dt><dd>{{ info.blockCount.toLocaleString() }}</dd></div>
          <div><dt>{{ t('lab.litematicPalette') }}</dt><dd>{{ info.paletteSize }}</dd></div>
          <div><dt>{{ t('lab.litematicRegions') }}</dt><dd>{{ info.regionCount }}</dd></div>
        </dl>
        <p v-if="info.regionCount > 1" class="litematic-note">{{ t('lab.litematicFirstRegion') }}</p>
      </aside>

      <section class="litematic-preview">
        <div class="litematic-preview-head">
          <span>{{ t('lab.litematicPreview') }}</span>
          <span>{{ info.width }} × {{ info.height }}</span>
        </div>
        <div class="litematic-canvas-wrap">
          <canvas ref="canvas" class="litematic-canvas" :style="previewStyle"></canvas>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.litematic-view {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
  padding: 18px 24px 28px;
}

.litematic-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 18px;
}

.litematic-btn {
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--accent-color);
  border-radius: 8px;
  background: var(--accent-color);
  color: var(--accent-text-color);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.litematic-btn:disabled { opacity: 0.55; cursor: default; }
.litematic-btn:active { transform: scale(0.98); }

.litematic-file {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--label-color);
  font-family: ui-monospace, 'SFMono-Regular', monospace;
  font-size: 11px;
}

.litematic-state {
  flex: 1;
  display: grid;
  place-items: center;
  min-height: 220px;
  color: var(--label-color);
  font-size: 13px;
  text-align: center;
}

.litematic-error { color: #b42318; }

.litematic-content {
  display: grid;
  grid-template-columns: minmax(180px, 240px) minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}

.litematic-meta {
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background: var(--card-bg);
}

.litematic-name {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-color);
  overflow-wrap: anywhere;
}

.litematic-author {
  margin-top: 4px;
  color: var(--label-color);
  font-size: 11px;
}

.litematic-desc {
  margin: 12px 0 0;
  color: var(--label-color);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
}

.litematic-stats {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 18px 0 0;
}

.litematic-stats > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  border-top: 1px solid var(--border-color);
  padding-top: 8px;
}

.litematic-stats dt {
  color: var(--label-color);
  font-size: 11px;
}

.litematic-stats dd {
  margin: 0;
  color: var(--text-color);
  font-family: ui-monospace, 'SFMono-Regular', monospace;
  font-size: 11px;
  text-align: right;
}

.litematic-note {
  margin: 12px 0 0;
  color: var(--label-color);
  font-size: 10.5px;
  line-height: 1.5;
}

.litematic-preview {
  min-width: 0;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background: var(--card-bg);
  overflow: hidden;
}

.litematic-preview-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-color);
  color: var(--label-color);
  font-family: ui-monospace, 'SFMono-Regular', monospace;
  font-size: 10.5px;
}

.litematic-canvas-wrap {
  display: grid;
  place-items: center;
  min-height: 260px;
  max-height: calc(100vh - 280px);
  overflow: auto;
  padding: 18px;
  background: var(--button-bg);
}

.litematic-canvas {
  display: block;
  max-width: 100%;
  height: auto;
  image-rendering: pixelated;
  background: var(--input-bg);
  box-shadow: 0 8px 24px rgba(17, 24, 39, 0.08);
}

@media (max-width: 760px) {
  .litematic-view { padding: 14px 16px 22px; }
  .litematic-content { grid-template-columns: 1fr; }
  .litematic-canvas-wrap { max-height: none; }
}
</style>
