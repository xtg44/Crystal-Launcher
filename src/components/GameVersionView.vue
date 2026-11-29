<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { getVersions, getLocalVersions, getIconUrl } from '../utils/tauri.ts'
import AppSelect from './AppSelect.vue'

const { t, locale } = useI18n()

const emit = defineEmits<{
  (event: 'download-request', version: string): void
}>()

type VersionType = 'release' | 'snapshot' | 'april_fool' | 'ancient' | 'unknown'

interface VersionItem {
  id: string
  version: string
  type: VersionType
  releaseTime: string
  requiredJava: number
  isInstalled: boolean
  iconUrl: string
}

const versions = ref<VersionItem[]>([])
const loading = ref(false)
const loadError = ref('')

// 输入条件与实际生效条件分开：点「搜索」才把输入应用到列表（PCL 式）
const searchQuery = ref('')
const typeFilter = ref('')
const appliedQuery = ref('')
const appliedType = ref('')

const PAGE_SIZE = 20
const page = ref(1)
const listRef = ref<HTMLElement | null>(null)

const filterOptions = computed(() => [
  { value: '', label: t('download.filterAll') },
  { value: 'release', label: t('download.typeRelease') },
  { value: 'snapshot', label: t('download.typeSnapshot') },
  { value: 'april_fool', label: t('download.typeAprilFool') },
  { value: 'ancient', label: t('download.typeAncient') },
])

function typeLabel(type: VersionType): string {
  switch (type) {
    case 'release': return t('download.typeRelease')
    case 'snapshot': return t('download.typeSnapshot')
    case 'april_fool': return t('download.typeAprilFool')
    case 'ancient': return t('download.typeAncient')
    default: return t('download.typeUnknown')
  }
}

function mapCategoryToType(category: string): VersionType {
  switch (category) {
    case 'release': return 'release'
    case 'snapshot': return 'snapshot'
    case 'april_fool': return 'april_fool'
    case 'ancient': return 'ancient'
    default: return 'unknown'
  }
}

const JAVA_VERSION_MAP: [RegExp, number][] = [
  [/^1\.(14|15|16)\./, 8],
  [/^1\.17/, 16],
  [/^1\.(18|19|20)\./, 17],
  [/^1\.(21|22)/, 21],
  [/^26/, 25],
]

const getRequiredJavaVersion = (version: string): number =>
  JAVA_VERSION_MAP.find(([re]) => re.test(version))?.[1] ?? 17

function formatReleaseTime(releaseTime: string): string {
  if (!releaseTime) return '--'
  const date = new Date(releaseTime)
  if (Number.isNaN(date.getTime())) return '--'
  const dateLocale = locale.value === 'zh-CN' ? 'zh-CN' : locale.value === 'ja' ? 'ja-JP' : locale.value === 'fr' ? 'fr-FR' : 'en-US'
  return date.toLocaleString(dateLocale, {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  })
}

async function loadVersions() {
  loading.value = true
  loadError.value = ''
  try {
    const list = await getVersions()
    const localList = await getLocalVersions()
    const localNames = localList.map(v => v.name)
    const iconPromises = list.map(async (manifestItem) => {
      const type = mapCategoryToType(manifestItem.category)
      const iconName = type === 'ancient' ? 'Ancient' : type === 'april_fool' ? 'jokes' : type
      const iconUrl = await getIconUrl(`${iconName}.png`)
      return {
        id: manifestItem.id,
        version: manifestItem.id,
        type,
        releaseTime: formatReleaseTime(manifestItem.releaseTime),
        requiredJava: getRequiredJavaVersion(manifestItem.id),
        isInstalled: localNames.includes(manifestItem.id),
        iconUrl,
      }
    })
    versions.value = await Promise.all(iconPromises)
  } catch (err) {
    console.error('加载版本失败:', err)
    loadError.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

const filteredVersions = computed(() => {
  let result = versions.value
  if (appliedType.value !== '') result = result.filter(v => v.type === appliedType.value)
  if (appliedQuery.value.trim()) {
    const q = appliedQuery.value.trim().toLowerCase()
    result = result.filter(v =>
      v.version.toLowerCase().includes(q) ||
      typeLabel(v.type).toLowerCase().includes(q),
    )
  }
  return result
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredVersions.value.length / PAGE_SIZE)))
const pagedVersions = computed(() =>
  filteredVersions.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE),
)

function runSearch() {
  appliedQuery.value = searchQuery.value
  appliedType.value = typeFilter.value
  page.value = 1
  listRef.value?.scrollTo({ top: 0 })
}

function resetFilters() {
  searchQuery.value = ''
  typeFilter.value = ''
  runSearch()
}

function goPage(target: number) {
  if (target < 1 || target > totalPages.value) return
  page.value = target
  listRef.value?.scrollTo({ top: 0 })
}

function handleDownload(item: VersionItem) {
  emit('download-request', item.version)
}

onMounted(loadVersions)
</script>

<template>
  <div class="mod-content">
    <!-- 搜索卡片 -->
    <div class="search-card">
      <div class="search-title">{{ t('download.searchTitle') }}</div>
      <div class="search-grid">
        <label class="field">
          <span class="field-label">{{ t('modView.namePlaceholder') }}</span>
          <input
            type="text"
            v-model="searchQuery"
            :placeholder="t('download.searchPlaceholder')"
            class="field-input"
            @keyup.enter="runSearch()"
          />
        </label>
        <label class="field">
          <span class="field-label">{{ t('download.colType') }}</span>
          <AppSelect v-model="typeFilter" :options="filterOptions" class="field-select" style="flex: 1; min-width: 0" />
        </label>
      </div>
      <div class="search-actions">
        <button class="search-btn primary" :disabled="loading" @click="runSearch">
          {{ t('download.searchAction') }}
        </button>
        <button class="search-btn" :disabled="loading" @click="resetFilters">
          {{ t('download.resetFilters') }}
        </button>
      </div>
    </div>

    <!-- 版本列表 -->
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

      <div v-else-if="pagedVersions.length === 0" class="empty-state">
        <span class="empty-text">{{ loadError || t('download.noMatch') }}</span>
      </div>

      <div
        v-for="item in pagedVersions"
        :key="item.id"
        class="mod-card"
        :class="{ installed: item.isInstalled }"
      >
        <img :src="item.iconUrl" :alt="typeLabel(item.type)" class="version-icon" />

        <div class="mod-info">
          <div class="mod-name-row">
            <span class="mod-name" :title="item.version">{{ item.version }}</span>
          </div>
          <span class="mod-meta">
            <span class="version-type-tag">
              <i class="type-dot" :class="item.type"></i>{{ typeLabel(item.type) }}
            </span>
            · Java {{ item.requiredJava }} ·
            <i class="state-dot" :class="{ on: item.isInstalled }"></i>
            {{ item.isInstalled ? t('common.installed') : t('common.notInstalled') }} ·
            {{ item.releaseTime }}
          </span>
        </div>

        <button
          class="mod-action"
          :title="item.isInstalled ? t('download.reDownload') : t('download.download')"
          :aria-label="item.isInstalled ? t('download.reDownload') : t('download.download')"
          @click="handleDownload(item)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 4v10" />
            <path d="m8 10 4 4 4-4" />
            <path d="M5 19h14" />
          </svg>
        </button>
      </div>
    </div>

    <!-- 分页 -->
    <div class="page-bar">
      <button
        class="page-btn"
        :disabled="page <= 1 || loading"
        :aria-label="t('modView.prevPage')"
        :title="t('modView.prevPage')"
        @click="goPage(page - 1)"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="m15 18-6-6 6-6" />
        </svg>
      </button>
      <span class="page-label">{{ t('modView.page', { page }) }}</span>
      <button
        class="page-btn"
        :disabled="page >= totalPages || loading"
        :aria-label="t('modView.nextPage')"
        :title="t('modView.nextPage')"
        @click="goPage(page + 1)"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>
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

/* ===== 游戏版本卡片 ===== */
.version-icon {
  width: 40px;
  height: 40px;
  object-fit: contain;
  image-rendering: pixelated;
  flex-shrink: 0;
}
.version-type-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 10.5px;
  color: var(--label-color);
  white-space: nowrap;
}
.type-dot,
.state-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.45;
  flex-shrink: 0;
}
.type-dot.release {
  background: var(--accent-color);
  opacity: 1;
}
.type-dot.snapshot {
  opacity: 0.4;
}
.type-dot.april_fool {
  background: #d97706;
  opacity: 0.9;
}
.type-dot.ancient {
  background: #8b7bb8;
  opacity: 0.8;
}
.state-dot {
  display: inline-block;
  vertical-align: middle;
  margin-right: 4px;
}
.state-dot.on {
  background: #34c759;
  opacity: 1;
}
</style>
