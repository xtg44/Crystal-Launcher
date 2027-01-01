<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  getVersions,
  getModVersions,
  searchModpacks,
  downloadModpackFile,
  type ModSearchItem,
  type ModVersion,
} from '../utils/tauri.ts'
import { resolveModQuery } from '../utils/modNames.ts'
import AppSelect from './AppSelect.vue'
import { startDownloadActivity, finishDownloadActivity, failDownloadActivity } from '../utils/downloadActivity'

const { t } = useI18n()

const emit = defineEmits<{
  (event: 'install-modpack', path: string): void
}>()

// ============ 筛选 ============
const keyword = ref('')
const loaderFilter = ref('')
const versionFilter = ref('')
const sourceFilter = ref('modrinth')

const mcVersions = ref<string[]>([])
const versionsLoading = ref(false)

async function loadMcVersions() {
  versionsLoading.value = true
  try {
    const list = await getVersions()
    mcVersions.value = list.map(v => v.id)
  } catch (err) {
    console.error('加载版本列表失败:', err)
  } finally {
    versionsLoading.value = false
  }
}

// ============ 整合包搜索 + 分页 ============
const packs = ref<ModSearchItem[]>([])
const loading = ref(false)
const searchError = ref('')
const PAGE_SIZE = 20
const page = ref(1)
const hasMore = ref(false)
const listRef = ref<HTMLElement | null>(null)

async function runSearch(resetPage = true) {
  if (loading.value) return
  if (resetPage) page.value = 1
  loading.value = true
  searchError.value = ''
  hasMore.value = false
  try {
    const list = await searchModpacks({
      query: await resolveModQuery(keyword.value.trim()),
      loader: loaderFilter.value,
      mcVersion: versionFilter.value,
      source: sourceFilter.value,
      offset: (page.value - 1) * PAGE_SIZE,
      limit: PAGE_SIZE,
    })
    packs.value = list
    hasMore.value = list.length >= PAGE_SIZE
  } catch (err) {
    searchError.value = err instanceof Error ? err.message : String(err)
    packs.value = []
  } finally {
    loading.value = false
  }
}

async function goPage(target: number) {
  if (loading.value || target < 1) return
  if (target > page.value && !hasMore.value) return
  page.value = target
  await runSearch(false)
  listRef.value?.scrollTo({ top: 0 })
}

function resetFilters() {
  keyword.value = ''
  loaderFilter.value = ''
  versionFilter.value = ''
  sourceFilter.value = 'modrinth'
  runSearch(true)
}

// 改了条件但还没点搜索时，页码回到 1
watch([keyword, loaderFilter, versionFilter, sourceFilter], () => {
  page.value = 1
})

// ============ 本地整合包 ============
async function pickModpack() {
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const selected = await open({
      multiple: false,
      filters: [{ name: t('modView.modpackFilter'), extensions: ['mrpack', 'zip'] }],
    })
    if (typeof selected === 'string' && selected) {
      emit('install-modpack', selected)
    }
  } catch (err) {
    console.error('选择整合包失败:', err)
  }
}

// ============ 在线整合包版本 ============
const showVersions = ref(false)
const versionTarget = ref<ModSearchItem | null>(null)
const versions = ref<ModVersion[]>([])
const versionsLoadingList = ref(false)
const versionError = ref('')
const installingId = ref('')

const filteredPackVersions = computed(() =>
  versions.value.filter((v) => {
    if (versionFilter.value && !v.gameVersions.includes(versionFilter.value)) return false
    if (loaderFilter.value && !v.loaders.some((l) => l.toLowerCase().startsWith(loaderFilter.value))) return false
    return true
  }),
)

async function openVersions(pack: ModSearchItem) {
  versionTarget.value = pack
  showVersions.value = true
  versions.value = []
  versionError.value = ''
  versionsLoadingList.value = true
  try {
    versions.value = await getModVersions(pack.id, pack.source)
  } catch (err) {
    versionError.value = err instanceof Error ? err.message : String(err)
  } finally {
    versionsLoadingList.value = false
  }
}

function closeVersions() {
  if (installingId.value) return
  showVersions.value = false
}

async function installVersion(v: ModVersion) {
  if (!versionTarget.value || installingId.value) return
  installingId.value = v.id
  versionError.value = ''
  showVersions.value = false
  startDownloadActivity(versionTarget.value.name || t('modpackView.downloading'))
  try {
    const path = await downloadModpackFile(
      versionTarget.value.id,
      versionTarget.value.source,
      v.id,
      v.fileName,
    )
    finishDownloadActivity()
    emit('install-modpack', path)
  } catch (err) {
    failDownloadActivity()
    const msg = err instanceof Error ? err.message : String(err)
    versionError.value = t('modpackView.downloadFailed', { msg })
    showVersions.value = true
  } finally {
    installingId.value = ''
  }
}

// ============ 工具 ============
function formatDownloads(n: number): string {
  if (n >= 1e8) return (n / 1e8).toFixed(1) + ' ' + t('modView.unitHundredMillion')
  if (n >= 1e4) return (n / 1e4).toFixed(1) + ' ' + t('modView.unitTenThousand')
  return String(n)
}

function daysAgo(iso: string): number {
  const time = new Date(iso).getTime()
  if (Number.isNaN(time)) return 0
  return Math.max(0, Math.floor((Date.now() - time) / 86400_000))
}

const LOADER_LABELS: Record<string, string> = {
  forge: 'Forge',
  fabric: 'Fabric',
  neoforge: 'NeoForge',
  quilt: 'Quilt',
  vanilla: '原版',
}

function loaderLabel(loader: string): string {
  const key = loader.toLowerCase().split('-')[0]
  if (key === 'vanilla') return t('modView.loaderVanilla')
  return LOADER_LABELS[key] ?? loader
}

const LOADER_OPTIONS = ['', 'forge', 'fabric', 'neoforge', 'quilt']
const SOURCE_OPTIONS: Array<'modrinth' | 'curseforge'> = ['modrinth', 'curseforge']
const SOURCE_LABELS: Record<string, string> = {
  modrinth: 'Modrinth',
  curseforge: 'CurseForge',
}

const loaderOptions = computed(() => [
  { value: '', label: t('modView.allLoaders') },
  ...LOADER_OPTIONS.slice(1).map(l => ({ value: l, label: loaderLabel(l) })),
])
const versionOptions = computed(() => [
  { value: '', label: t('modView.allVersions') },
  ...mcVersions.value.map(v => ({ value: v, label: v })),
])
const sourceOptions = computed(() =>
  SOURCE_OPTIONS.map(s => ({ value: s, label: SOURCE_LABELS[s] })),
)

const iconFailed = ref<string[]>([])
function markIconFailed(id: string) {
  if (!iconFailed.value.includes(id)) iconFailed.value.push(id)
}
function packInitial(name: string): string {
  return name.charAt(0).toUpperCase()
}

onMounted(() => {
  loadMcVersions()
  runSearch()
})
</script>

<template>
  <div class="mod-content">
    <!-- 搜索卡片 -->
    <div class="search-card">
      <div class="search-title">{{ t('modpackView.searchTitle') }}</div>
      <div class="search-grid">
        <label class="field">
          <span class="field-label">{{ $t('modView.namePlaceholder') }}</span>
          <input
            type="text"
            v-model="keyword"
            class="field-input"
            @keyup.enter="runSearch()"
          />
        </label>
        <label class="field">
          <span class="field-label">{{ $t('modView.fieldSource') }}</span>
          <AppSelect v-model="sourceFilter" :options="sourceOptions" class="field-select" style="flex: 1; min-width: 0" />
        </label>
        <label class="field">
          <span class="field-label">{{ $t('download.colVersion') }}</span>
          <AppSelect v-model="versionFilter" :options="versionOptions" class="field-select" style="flex: 1; min-width: 0" />
        </label>
        <label class="field">
          <span class="field-label">{{ $t('modView.loader') }}</span>
          <AppSelect v-model="loaderFilter" :options="loaderOptions" class="field-select" style="flex: 1; min-width: 0" />
        </label>
      </div>
      <div class="search-actions">
        <button class="search-btn primary" :disabled="loading" @click="runSearch()">
          {{ $t('modView.searchAction') }}
        </button>
        <button class="search-btn" :disabled="loading" @click="resetFilters">
          {{ $t('modView.resetFilters') }}
        </button>
        <button class="search-btn" @click="pickModpack">
          {{ $t('modView.installModpack') }}
        </button>
      </div>
    </div>

    <!-- 整合包列表 -->
    <div class="mod-list" ref="listRef">
      <div v-if="loading" class="skeleton-list" aria-hidden="true">
        <div v-for="i in 8" :key="i" class="mod-card skeleton-card">
          <span class="sk sk-icon"></span>
          <div class="sk-lines">
            <span class="sk sk-name"></span>
            <span class="sk sk-summary"></span>
            <span class="sk sk-meta"></span>
          </div>
          <span class="sk sk-action"></span>
        </div>
      </div>

      <div v-else-if="searchError" class="empty-state">
        <span class="empty-text error-text">{{ $t('modView.searchFailed', { msg: searchError }) }}</span>
      </div>
      <div v-else-if="packs.length === 0" class="empty-state">
        <span class="empty-text">{{ $t('modpackView.noPacks') }}</span>
      </div>

      <template v-else>
        <div
          v-for="pack in packs"
          :key="pack.id"
          class="mod-card mod-card-clickable"
          role="button"
          tabindex="0"
          :title="$t('modpackView.viewVersions')"
          :aria-label="pack.name"
          @click="openVersions(pack)"
          @keydown.enter.self="openVersions(pack)"
          @keydown.space.self.prevent="openVersions(pack)"
        >
          <div class="mod-icon">
            <img
              v-if="pack.iconUrl && !iconFailed.includes(pack.id)"
              :src="pack.iconUrl"
              :alt="pack.name"
              class="mod-icon-img"
              loading="lazy"
              @error="markIconFailed(pack.id)"
            />
            <span v-else class="mod-icon-letter">{{ packInitial(pack.name) }}</span>
          </div>

          <div class="mod-info">
            <div class="mod-name-row">
              <span class="mod-name" :title="pack.name">{{ pack.name }}</span>
              <div v-if="pack.loaders.length" class="mod-loaders" :title="pack.loaders.map(loaderLabel).join(' · ')">
                <span v-for="l in pack.loaders.slice(0, 3)" :key="l" class="loader-tag">{{ loaderLabel(l) }}</span>
                <span v-if="pack.loaders.length > 3" class="loader-more">+{{ pack.loaders.length - 3 }}</span>
              </div>
            </div>
            <span v-if="pack.summary" class="mod-summary" :title="pack.summary">{{ pack.summary }}</span>
            <span class="mod-meta">
              {{ SOURCE_LABELS[pack.source] }} ·
              {{ $t('modView.meta', { count: formatDownloads(pack.downloads), days: daysAgo(pack.updatedAt) }) }}
            </span>
          </div>

          <button
            class="mod-action"
            :title="$t('modpackView.viewVersions')"
            :aria-label="$t('modpackView.viewVersions')"
            @click.stop="openVersions(pack)"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 4v10" />
              <path d="m8 10 4 4 4-4" />
              <path d="M5 19h14" />
            </svg>
          </button>
        </div>
      </template>
    </div>

    <!-- 分页 -->
    <div class="page-bar">
      <button
        class="page-btn"
        :disabled="page <= 1 || loading"
        :aria-label="$t('modView.prevPage')"
        :title="$t('modView.prevPage')"
        @click="goPage(page - 1)"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="m15 18-6-6 6-6" />
        </svg>
      </button>
      <span class="page-label">{{ $t('modView.page', { page }) }}</span>
      <button
        class="page-btn"
        :disabled="!hasMore || loading"
        :aria-label="$t('modView.nextPage')"
        :title="$t('modView.nextPage')"
        @click="goPage(page + 1)"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>
    </div>

    <!-- 在线整合包版本选择 -->
    <div v-if="showVersions" class="popup-overlay" @click.self="closeVersions">
      <div class="popup-card version-modal">
        <div class="popup-header">
          <span class="popup-title">{{ $t('modView.installTitle', { name: versionTarget?.name }) }}</span>
          <button class="popup-close" :aria-label="$t('common.close')" @click="closeVersions">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div class="popup-body">
          <div v-if="versionsLoadingList" class="empty-text">{{ $t('modpackView.loadingVersions') }}</div>
          <div v-else-if="versionError" class="empty-text error-text">{{ versionError }}</div>
          <div v-else-if="filteredPackVersions.length === 0" class="empty-text">{{ $t('modpackView.noVersions') }}</div>

          <div v-for="v in filteredPackVersions" :key="v.id" class="pack-version">
            <div class="pack-version-main">
              <span class="pack-version-name">{{ v.versionNumber || v.fileName }}</span>
              <span class="pack-version-meta">
                {{ v.gameVersions.slice(0, 4).join(' · ') }}
                <template v-if="v.loaders.length"> · {{ v.loaders.slice(0, 3).map(loaderLabel).join(' · ') }}</template>
              </span>
              <span class="pack-version-file">{{ v.fileName }}</span>
            </div>
            <button
              class="pack-install-btn"
              :disabled="!!installingId"
              @click="installVersion(v)"
            >
              <svg v-if="installingId === v.id" class="spinning" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/>
                <line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/>
                <line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/>
                <line x1="4.93" y1="19.07" x2="7.76" y2="16.24"/><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"/>
              </svg>
              <span>{{ installingId === v.id ? $t('modpackView.downloading') : $t('modpackView.downloadInstall') }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>


<style scoped>
.mod-content {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* ===== 搜索卡片：PCL 的字段布局，沿用原来的圆角灰底 ===== */
.search-card {
  width: 100%;
  min-width: 0;
  padding: 10px 12px 12px;
  background: var(--card-bg);
  border-radius: 10px;
  flex-shrink: 0;
  box-sizing: border-box;
}
.search-title {
  margin-bottom: 8px;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-color);
}
.search-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 8px 10px;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.field-label {
  width: 40px;
  flex-shrink: 0;
  white-space: nowrap;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  color: var(--label-color);
}
.field-input {
  flex: 1;
  min-width: 0;
  height: 35px;
  padding: 0 12px;
  border: none;
  border-radius: 8px;
  background: var(--button-bg);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 13px;
  color: var(--text-color);
  outline: none;
  box-sizing: border-box;
}
.field-input::placeholder {
  color: var(--label-color);
}
.field-input:focus {
  box-shadow: inset 0 0 0 1px var(--accent-color);
}
.search-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}
.search-btn {
  height: 30px;
  padding: 0 14px;
  border: none;
  border-radius: 7px;
  background: var(--button-bg);
  color: var(--text-color);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 12.5px;
  cursor: pointer;
  transition: background-color 140ms ease, opacity 140ms ease;
}
.search-btn:hover:not(:disabled) {
  background: var(--button-active);
}
.search-btn.primary {
  background: var(--accent-color);
  color: var(--accent-text-color);
}
.search-btn.primary:hover:not(:disabled) {
  opacity: 0.88;
}
.search-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ===== 卡片列表：与下载页版本卡片同一套圆角/底色/间距 ===== */
.mod-list {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.mod-card {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  flex-shrink: 0;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 12px;
  background: var(--card-bg);
  border-radius: 10px;
  box-sizing: border-box;
  transition: background-color 150ms ease;
}
.mod-card:hover {
  background: var(--button-bg);
}
.mod-card-clickable {
  cursor: pointer;
}
.mod-card:focus-visible {
  outline: 2px solid var(--accent-color);
  outline-offset: -2px;
}
.mod-icon {
  width: 44px;
  height: 44px;
  border-radius: 10px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: var(--button-bg);
}
.mod-icon-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.mod-icon-letter {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 16px;
  font-weight: 600;
  color: var(--label-color);
}
.mod-info {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mod-name-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.mod-name {
  flex: 1;
  min-width: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-color);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mod-loaders {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  max-width: 190px;
  overflow: hidden;
}
.loader-tag {
  flex-shrink: 0;
  padding: 1px 5px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 9.5px;
  line-height: 14px;
  color: var(--label-color);
  white-space: nowrap;
}
.loader-more {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 9.5px;
  color: var(--label-color);
  opacity: 0.75;
  white-space: nowrap;
}
.mod-summary {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11.5px;
  line-height: 15px;
  color: var(--label-color);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mod-meta {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 10.5px;
  line-height: 14px;
  color: var(--label-color);
  opacity: 0.8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mod-action {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: var(--accent-color);
  color: var(--accent-text-color);
  cursor: pointer;
  transition: transform 100ms ease, opacity 150ms ease;
}
.mod-action:hover {
  opacity: 0.88;
}
.mod-action:active {
  transform: scale(0.94);
}
.mod-action svg {
  width: 15px;
  height: 15px;
}
.mod-action.done {
  background: var(--button-bg);
  color: var(--text-color);
  opacity: 0.6;
  cursor: default;
}

/* ===== 加载骨架 ===== */
.skeleton-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.skeleton-card {
  pointer-events: none;
}
.sk {
  display: block;
  background: var(--button-bg);
  border-radius: 4px;
  animation: skeleton-pulse 1.6s ease-in-out infinite;
}
.sk-icon {
  width: 44px;
  height: 44px;
  border-radius: 10px;
  flex-shrink: 0;
}
.sk-lines {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.sk-name {
  width: 32%;
  height: 12px;
}
.sk-summary {
  width: 58%;
  height: 9px;
}
.sk-meta {
  width: 24%;
  height: 8px;
}
.sk-action {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  flex-shrink: 0;
}
@keyframes skeleton-pulse {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 0.3; }
}
.empty-state {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}
.empty-text {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 12px;
  color: var(--label-color);
  text-align: center;
  line-height: 1.6;
}
.error-text {
  color: #ff3b30;
}
.page-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  height: 36px;
  flex-shrink: 0;
}
.page-btn {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: 7px;
  background: var(--button-bg);
  color: var(--text-color);
  cursor: pointer;
  transition: background-color 140ms ease, opacity 140ms ease;
}
.page-btn:hover:not(:disabled) {
  background: var(--button-active);
}
.page-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.page-btn svg {
  width: 14px;
  height: 14px;
}
.page-label {
  min-width: 52px;
  text-align: center;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  color: var(--label-color);
  font-variant-numeric: tabular-nums;
}
.spinning {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

/* ===== 安装弹窗 ===== */
.popup-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
}
.popup-card {
  width: 420px;
  max-width: calc(100vw - 60px);
  max-height: 72vh;
  display: flex;
  flex-direction: column;
  background: var(--popup-bg);
  border: 1px solid var(--border-color);
  border-radius: 14px;
  overflow: hidden;
  box-shadow: var(--popup-shadow);
}
.popup-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-color);
}
.popup-title {
  flex: 1;
  min-width: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  font-weight: 500;
  color: var(--text-color);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.popup-close {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-color);
  opacity: 0.55;
  cursor: pointer;
  transition: opacity 140ms ease, background-color 140ms ease;
}
.popup-close:hover {
  opacity: 1;
  background: var(--row-hover);
}
.popup-close svg {
  width: 15px;
  height: 15px;
}
.popup-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.version-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: var(--card-bg);
  border-radius: 8px;
  flex-wrap: wrap;
}
.version-row.disabled {
  opacity: 0.55;
}
.version-name {
  flex: 1;
  min-width: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-color);
}
.loader-badge {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 10px;
  padding: 2px 7px;
  border-radius: 4px;
  flex-shrink: 0;
  color: var(--label-color);
  background: var(--button-bg);
}
.loader-badge.forge { color: #b45309; background: rgba(243, 156, 18, 0.14); }
.loader-badge.fabric { color: #5b6478; background: rgba(125, 138, 165, 0.16); }
.loader-badge.neoforge { color: #c2410c; background: rgba(233, 69, 96, 0.12); }
.row-install-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 58px;
  padding: 5px 12px;
  border: none;
  border-radius: 7px;
  background: var(--accent-color);
  color: var(--accent-text-color);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 12px;
  cursor: pointer;
  flex-shrink: 0;
}
.row-install-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.row-install-btn svg {
  width: 13px;
  height: 13px;
}
.vanilla-no-mods {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  color: var(--label-color);
  flex-shrink: 0;
}
.compat-badge {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 10px;
  font-weight: 500;
  padding: 2px 6px;
  border-radius: 4px;
  flex-shrink: 1;
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.compat-badge.checking {
  color: var(--label-color);
  background: var(--button-bg);
}
.compat-badge.yes {
  color: #15803d;
  background: rgba(27, 217, 106, 0.14);
}
.compat-badge.no {
  color: #b91c1c;
  background: rgba(255, 59, 48, 0.12);
}
.dep-hint {
  flex-basis: 100%;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 10px;
  color: var(--label-color);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.install-error {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  word-break: break-all;
}

/* ===== 依赖安装提示 toast ===== */
.mod-toast {
  position: fixed;
  left: 50%;
  bottom: 74px;
  transform: translateX(-50%);
  max-width: 70vw;
  padding: 10px 18px;
  border-radius: 10px;
  background: var(--popup-bg);
  border: 1px solid var(--border-color);
  box-shadow: var(--popup-shadow);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 13px;
  color: var(--text-color);
  z-index: 200;
  word-break: break-word;
}
.toast-enter-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}
.toast-leave-active {
  transition: opacity 0.2s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(8px);
}

@media (max-width: 820px) {
  .mod-loaders {
    max-width: 120px;
  }
  .mod-summary {
    max-width: 100%;
  }
}
@media (prefers-reduced-motion: reduce) {
  .mod-card,
  .mod-action,
  .sk {
    animation: none;
    transition: none;
  }
  .mod-action:active {
    transform: none;
  }
}

/* ===== 在线整合包版本弹窗 ===== */
.version-modal {
  width: 620px;
}
.pack-version {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  background: var(--card-bg);
  border-radius: 8px;
}
.pack-version-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pack-version-name {
  min-width: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-color);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pack-version-meta,
.pack-version-file {
  min-width: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 10.5px;
  color: var(--label-color);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pack-version-file {
  font-family: 'SF Mono', 'Menlo', 'Consolas', monospace;
  opacity: 0.72;
}
.pack-install-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: none;
  border-radius: 7px;
  background: var(--accent-color);
  color: var(--accent-text-color);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 12px;
  cursor: pointer;
  transition: opacity 140ms ease;
}
.pack-install-btn:hover:not(:disabled) {
  opacity: 0.88;
}
.pack-install-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.pack-install-btn svg {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
}
</style>
