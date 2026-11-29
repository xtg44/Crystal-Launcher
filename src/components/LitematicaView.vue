<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { open } from '@tauri-apps/plugin-dialog'
import { getBlockModels, getBlockTextures, parseLitematic, type BlockModel, type BlockTextures, type LitematicaPreview } from '../utils/tauri.ts'
import Litematica3D from './Litematica3D.vue'

interface RecentFile {
  path: string
  name: string
  size: [number, number, number]
  blockCount: number
}

const { t } = useI18n()
const filePath = ref('')
const info = ref<LitematicaPreview | null>(null)
const loading = ref(false)
const error = ref('')
const search = ref('')
const recent = ref<RecentFile[]>([])
const textures = ref<Record<string, BlockTextures>>({})
const models = ref<Array<BlockModel | null>>([])
const noTextures = ref(false)
const textureJar = ref(localStorage.getItem('lumia-lab-texture-jar') || '')

const LAST_KEY = 'lumia-lab-litematic-last'
const RECENT_KEY = 'lumia-lab-litematic-recent'

const shortPath = computed(() => {
  if (!filePath.value) return ''
  const parts = filePath.value.split(/[\\/]/)
  return parts.slice(-2).join('/')
})

const sizeLabel = computed(() => (info.value ? info.value.size.join(' × ') : ''))

const filteredBlocks = computed(() => {
  const blocks = info.value?.blocks ?? []
  const q = search.value.trim().toLowerCase()
  if (!q) return blocks
  return blocks.filter((b) => b.name.toLowerCase().includes(q))
})

const sampled = computed(() => (info.value ? info.value.voxelStride > 1 : false))

function blockTexture(name: string): string {
  const set = textures.value[name] || textures.value[`minecraft:${name}`]
  return set?.side || set?.top || set?.bottom || ''
}

function percentage(count: number): string {
  if (!info.value || info.value.blockCount <= 0) return '0%'
  return `${((count / info.value.blockCount) * 100).toFixed(1)}%`
}

function readRecent(): RecentFile[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item) => item && typeof item.path === 'string').slice(0, 8)
  } catch {
    return []
  }
}

function remember(file: RecentFile) {
  recent.value = [file, ...recent.value.filter((item) => item.path !== file.path)].slice(0, 8)
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.value))
    localStorage.setItem(LAST_KEY, file.path)
  } catch {
    // localStorage 不可用时仍保留当前会话状态
  }
}

async function loadFile(path: string, rememberFile = true) {
  if (!path || loading.value) return
  error.value = ''
  filePath.value = path
  loading.value = true
  try {
    const parsed = await parseLitematic(path)
    info.value = parsed
    textures.value = {}
    noTextures.value = false
    await refreshTextures(parsed)
    if (rememberFile) {
      remember({
        path,
        name: parsed.name,
        size: parsed.size,
        blockCount: parsed.blockCount,
      })
    }
  } catch (err) {
    info.value = null
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

async function refreshTextures(parsed = info.value) {
  if (!parsed) return
  textures.value = {}
  models.value = []
  noTextures.value = false
  const names = [...new Set(parsed.palette.filter((name) => !name.split(':').pop()?.endsWith('air')))]
  try {
    textures.value = await getBlockTextures(names, textureJar.value || null)
    models.value = await getBlockModels(
      parsed.palette.map((name, i) => ({
        name,
        properties: parsed.paletteProperties[i] || {},
      })),
      textureJar.value || null,
    )
  } catch {
    // 没有可读的 jar 时继续用颜色和简化形状
  }
  noTextures.value = !Object.values(textures.value).some(
    (entry) => entry.side || entry.top || entry.bottom,
  )
}

async function pickTextureJar() {
  try {
    const picked = await open({
      multiple: false,
      directory: false,
      filters: [{ name: 'Minecraft client jar', extensions: ['jar'] }],
    })
    if (!picked || Array.isArray(picked)) return
    textureJar.value = picked
    localStorage.setItem('lumia-lab-texture-jar', picked)
    await refreshTextures()
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  }
}

async function pickFile() {
  if (loading.value) return
  try {
    const picked = await open({
      multiple: false,
      directory: false,
      filters: [{ name: 'Litematica', extensions: ['litematic'] }],
    })
    if (!picked || Array.isArray(picked)) return
    await loadFile(picked)
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  }
}

function onRecentChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (value) void loadFile(value)
  ;(event.target as HTMLSelectElement).value = ''
}

onMounted(() => {
  recent.value = readRecent()
  const last = localStorage.getItem(LAST_KEY)
  if (last) void loadFile(last, false)
})
</script>

<template>
  <div class="litematic-view">
    <div class="litematic-toolbar">
      <button class="litematic-btn" :disabled="loading" @click="pickFile">
        {{ loading ? t('lab.litematicLoading') : t('lab.openLitematic') }}
      </button>
      <button class="litematic-jar-btn" :title="textureJar || t('lab.litematicTextureJar')" @click="pickTextureJar">
        {{ t('lab.litematicTextureJar') }}
      </button>
      <select v-if="recent.length" class="litematic-recent" @change="onRecentChange">
        <option value="">{{ t('lab.litematicRecent') }}</option>
        <option v-for="item in recent" :key="item.path" :value="item.path">{{ item.name }}</option>
      </select>
      <span v-if="shortPath" class="litematic-file" :title="filePath">{{ shortPath }}</span>
    </div>

    <div v-if="error" class="litematic-state litematic-error">{{ error }}</div>

    <div v-else-if="!info" class="litematic-state">
      <p>{{ t('lab.litematicHint') }}</p>
    </div>

    <div v-else class="litematic-content">
      <header class="litematic-summary">
        <div class="litematic-title-block">
          <h2 class="litematic-name">{{ info.name }}</h2>
          <p v-if="info.author" class="litematic-author">{{ info.author }}</p>
          <p v-if="info.description" class="litematic-desc">{{ info.description }}</p>
        </div>
        <dl class="litematic-facts">
          <div><dt>{{ t('lab.litematicSize') }}</dt><dd>{{ sizeLabel }}</dd></div>
          <div><dt>{{ t('lab.litematicBlocks') }}</dt><dd>{{ info.blockCount.toLocaleString() }}</dd></div>
          <div><dt>{{ t('lab.litematicPalette') }}</dt><dd>{{ info.blocks.length }}</dd></div>
          <div><dt>{{ t('lab.litematicRegions') }}</dt><dd>{{ info.regionCount }}</dd></div>
        </dl>
      </header>

      <div class="litematic-columns">
        <aside class="litematic-blocks">
          <div class="litematic-blocks-head">
            <span>{{ t('lab.litematicBlocksTitle') }}</span>
            <input v-model="search" type="search" :placeholder="t('lab.litematicSearch')" />
          </div>
          <div class="litematic-block-list">
            <div v-if="!filteredBlocks.length" class="litematic-block-empty">{{ t('lab.litematicNoMatch') }}</div>
            <div v-for="block in filteredBlocks" :key="block.name" class="litematic-block-row">
              <span
                class="litematic-swatch"
                :class="{ 'litematic-swatch-empty': !blockTexture(block.name) }"
                :style="blockTexture(block.name) ? { backgroundImage: `url(${blockTexture(block.name)})` } : undefined"
              ></span>
              <span class="litematic-block-name" :title="block.name">{{ block.name }}</span>
              <span class="litematic-block-count">{{ block.count.toLocaleString() }}</span>
              <span class="litematic-block-percent">{{ percentage(block.count) }}</span>
            </div>
          </div>
        </aside>

        <section class="litematic-viewport">
          <Litematica3D :voxels="info.voxels" :size="info.size" :palette="info.palette" :palette-properties="info.paletteProperties" :textures="textures" :models="models" />
          <span class="litematic-hint">{{ t('lab.litematic3DHint') }}</span>
        </section>
      </div>

      <p v-if="info.blockCount === 0" class="litematic-note">{{ t('lab.litematicEmpty') }}</p>
      <p v-if="noTextures" class="litematic-note">{{ t('lab.litematicNoTextures') }}</p>
      <p v-if="sampled" class="litematic-note">
        {{ t('lab.litematicSampled', { n: info.voxelStride }) }}
      </p>
      <p v-if="info.regionCount > 1" class="litematic-note">{{ t('lab.litematicFirstRegion') }}</p>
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
  padding: 18px 24px 24px;
}

.litematic-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 16px;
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

.litematic-jar-btn {
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--input-bg);
  color: var(--label-color);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.litematic-jar-btn:hover { color: var(--text-color); border-color: var(--accent-color); }

.litematic-recent {
  height: 32px;
  max-width: 180px;
  padding: 0 8px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--input-bg);
  color: var(--text-color);
  font: inherit;
  font-size: 12px;
}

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
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
}

.litematic-summary {
  display: flex;
  justify-content: space-between;
  gap: 28px;
  padding: 16px 18px;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background: var(--card-bg);
}

.litematic-title-block { min-width: 0; }
.litematic-name {
  margin: 0;
  color: var(--text-color);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}

.litematic-author {
  margin: 4px 0 0;
  color: var(--label-color);
  font-size: 11px;
}

.litematic-desc {
  margin: 8px 0 0;
  max-width: 46ch;
  color: var(--label-color);
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
}

.litematic-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  margin: 0;
  align-content: flex-start;
}

.litematic-facts div { min-width: 64px; }
.litematic-facts dt {
  color: var(--label-color);
  font-size: 10px;
}
.litematic-facts dd {
  margin: 3px 0 0;
  color: var(--text-color);
  font-family: ui-monospace, 'SFMono-Regular', monospace;
  font-size: 12px;
  white-space: nowrap;
}

.litematic-columns {
  display: grid;
  grid-template-columns: minmax(220px, 280px) minmax(0, 1fr);
  gap: 14px;
  min-height: 360px;
  height: min(520px, calc(100vh - 320px));
}

.litematic-blocks {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background: var(--card-bg);
  overflow: hidden;
}

.litematic-blocks-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-color);
  color: var(--label-color);
  font-size: 11px;
  white-space: nowrap;
}

.litematic-blocks-head input {
  width: 100%;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  outline: none;
  background: var(--input-bg);
  color: var(--text-color);
  font: inherit;
  font-size: 11px;
}

.litematic-blocks-head input:focus { border-color: var(--accent-color); }

.litematic-block-list {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.litematic-block-row {
  display: grid;
  grid-template-columns: 10px minmax(0, 1fr) auto 42px;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border-bottom: 1px solid var(--border-color);
  font-size: 11px;
}

.litematic-block-row:last-child { border-bottom: 0; }
.litematic-swatch {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background-size: cover;
  image-rendering: pixelated;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12);
}

.litematic-swatch-empty { background: transparent; box-shadow: none; }

.litematic-block-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-color);
  font-family: ui-monospace, 'SFMono-Regular', monospace;
  font-size: 10.5px;
}

.litematic-block-count {
  color: var(--text-color);
  font-family: ui-monospace, 'SFMono-Regular', monospace;
  font-size: 10.5px;
  text-align: right;
}

.litematic-block-percent {
  color: var(--label-color);
  font-family: ui-monospace, 'SFMono-Regular', monospace;
  font-size: 10px;
  text-align: right;
}

.litematic-block-empty {
  padding: 24px 12px;
  color: var(--label-color);
  font-size: 11px;
  text-align: center;
}

.litematic-viewport {
  position: relative;
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background: var(--button-bg);
  overflow: hidden;
}

.litematic-hint {
  position: absolute;
  right: 10px;
  bottom: 8px;
  color: var(--label-color);
  font-family: ui-monospace, 'SFMono-Regular', monospace;
  font-size: 9.5px;
  pointer-events: none;
}

.litematic-note {
  margin: -4px 0 0;
  color: var(--label-color);
  font-size: 10.5px;
  line-height: 1.5;
}

@media (max-width: 760px) {
  .litematic-view { padding: 14px 16px 20px; }
  .litematic-summary { flex-direction: column; gap: 12px; }
  .litematic-columns {
    grid-template-columns: 1fr;
    height: auto;
  }
  .litematic-blocks { max-height: 240px; }
  .litematic-viewport { height: 360px; }
}
</style>
