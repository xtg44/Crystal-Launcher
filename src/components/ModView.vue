<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  getVersions,
  getLocalVersions,
  searchMods,
  installMod,
  checkModSupport,
  type ModSearchItem,
  type LocalVersionInfo,
  type ModSupportInfo,
} from '../utils/tauri.ts'
import { resolveModQuery } from '../utils/modNames.ts'
import AppSelect from './AppSelect.vue'
import { startDownloadActivity, finishDownloadActivity, failDownloadActivity } from '../utils/downloadActivity'
import ModDetailView from './ModDetailView.vue'

const { t } = useI18n()

const emit = defineEmits<{
  (event: 'install-modpack', path: string): void
}>()

// ============ 详情页状态 ============
const detailMod = ref<{ projectId: string; modName: string; source: string } | null>(null)
function openDetail(mod: ModSearchItem) {
  detailMod.value = { projectId: mod.id, modName: mod.name, source: mod.source }
}

// ============ 筛选状态（PCL 式：条件改完点「搜索」才生效） ============
const keyword = ref('')
const loaderFilter = ref('')
const versionFilter = ref('')
const sourceFilter = ref('modrinth')

// ============ 真实 MC 版本列表（来自 Mojang 清单） ============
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

// ============ 模组搜索（Modrinth / CurseForge 真实数据 + 分页） ============
const mods = ref<ModSearchItem[]>([])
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
    const list = await searchMods({
      query: await resolveModQuery(keyword.value.trim()),
      loader: loaderFilter.value,
      mcVersion: versionFilter.value,
      source: sourceFilter.value,
      offset: (page.value - 1) * PAGE_SIZE,
      limit: PAGE_SIZE,
    })
    mods.value = list
    hasMore.value = list.length >= PAGE_SIZE
  } catch (err) {
    searchError.value = err instanceof Error ? err.message : String(err)
    mods.value = []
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

// 改了条件但还没点搜索时，页码回到 1，避免翻到第 3 页再套新条件
watch([keyword, loaderFilter, versionFilter, sourceFilter], () => {
  page.value = 1
})

/** PCL 同款「安装已有整合包」：选一个本地 .mrpack/.zip，交给 App 的整合包安装弹窗 */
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

// ============ 兼容性判定 ============
function compatInfo(name: string): ModSupportInfo | null {
  return compatChecks.value[name] ?? null
}

function isCompatible(name: string): boolean {
  const info = compatInfo(name)
  return !!info && info.supported
}

function compatReason(name: string): string {
  const info = compatInfo(name)
  return info?.reason || ''
}

function depsOf(name: string): string[] {
  const info = compatInfo(name)
  return info?.dependencies || []
}

/** 第一条不支持的原因（显示在弹窗底部） */
const incompatReasonShown = computed(() => {
  const v = installedVersions.value.find((item) => !isCompatible(item.name))
  if (!v) return ''
  return compatReason(v.name)
})

// ============ 安装模组 ============
const showInstallPopup = ref(false)
const installTarget = ref<ModSearchItem | null>(null)
const installedVersions = ref<LocalVersionInfo[]>([])
const installingVersion = ref('')
const installError = ref('')
const installedIds = ref<string[]>([])
const iconFailed = ref<string[]>([])
const toastMsg = ref('')

function showToast(msg: string) {
  toastMsg.value = msg
  setTimeout(() => { toastMsg.value = '' }, 5000)
}
// 每个本地版本的兼容性检查结果（key = 版本名）；null = 检查中
const compatChecks = ref<Record<string, ModSupportInfo | null>>({})

async function openInstall(mod: ModSearchItem) {
  if (installedIds.value.includes(mod.id)) return
  installTarget.value = mod
  installError.value = ''
  installedVersions.value = []
  compatChecks.value = {}
  showInstallPopup.value = true
  try {
    installedVersions.value = await getLocalVersions()
  } catch {
    installedVersions.value = []
  }
  // 并行检查每个已装版本是否支持该模组（原版版本直接标记不支持，不发网络请求）
  const checks: Record<string, ModSupportInfo | null> = {}
  for (const v of installedVersions.value) {
    checks[v.name] = v.loader === 'vanilla' ? { supported: false, reason: '', dependencies: [] } : null
  }
  compatChecks.value = checks
  await Promise.all(
    installedVersions.value
      .filter((v) => v.loader !== 'vanilla')
      .map(async (v) => {
        try {
          checks[v.name] = await checkModSupport(mod.id, v.name, mod.source)
        } catch (err) {
          checks[v.name] = {
            supported: false,
            reason: err instanceof Error ? err.message : String(err),
            dependencies: [],
          }
        }
      }),
  )
  compatChecks.value = { ...checks }
}

async function confirmInstall(versionName: string) {
  if (!installTarget.value || installingVersion.value) return
  installingVersion.value = versionName
  installError.value = ''
  // 关闭安装弹窗，把进度让给顶部标题栏
  showInstallPopup.value = false
  startDownloadActivity(t('modView.downloading'))
  try {
    const result = await installMod(installTarget.value.id, versionName, installTarget.value.source)
    installedIds.value.push(installTarget.value.id)
    showInstallPopup.value = false
    // 提示：顺带安装的依赖
    if (result.dependencies.length > 0) {
      showToast(t('modView.depsInstalled', { deps: result.dependencies.join(', ') }))
    }
    finishDownloadActivity()
  } catch (err) {
    failDownloadActivity()
    installError.value = err instanceof Error ? err.message : String(err)
    showInstallPopup.value = true
  } finally {
    installingVersion.value = ''
  }
}

// ============ 工具函数 ============
function formatDownloads(n: number): string {
  if (n >= 1e8) return (n / 1e8).toFixed(1) + ' ' + t('modView.unitHundredMillion')
  if (n >= 1e4) return (n / 1e4).toFixed(1) + ' ' + t('modView.unitTenThousand')
  return String(n)
}

function daysAgo(iso: string): number {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return 0
  return Math.max(0, Math.floor((Date.now() - t) / 86400_000))
}

const LOADER_LABELS: Record<string, string> = {
  forge: 'Forge',
  fabric: 'Fabric',
  neoforge: 'NeoForge',
  quilt: 'Quilt',
  vanilla: '原版',
}

function loaderLabel(loader: string): string {
  if (loader === 'vanilla') return t('modView.loaderVanilla')
  return LOADER_LABELS[loader] ?? loader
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

function modInitial(name: string): string {
  return name.charAt(0).toUpperCase()
}

function markIconFailed(id: string) {
  if (!iconFailed.value.includes(id)) iconFailed.value.push(id)
}

onMounted(() => {
  loadMcVersions()
  runSearch()
})
</script>

<template>
  <!-- 详情页 -->
  <ModDetailView
    v-if="detailMod"
    :project-id="detailMod.projectId"
    :mod-name="detailMod.modName"
    :source="detailMod.source"
    @close="detailMod = null"
  />

  <div v-else class="mod-content">
    <!-- 搜索卡片：标签在左、输入在右，条件改完点「搜索」（PCL 的交互） -->
    <div class="search-card">
      <div class="search-title">{{ $t('modView.searchTitle') }}</div>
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

    <!-- 结果卡片列表：保持原来的圆角/底色/间距 -->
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
      <div v-else-if="mods.length === 0" class="empty-state">
        <span class="empty-text">{{ $t('modView.noMods') }}</span>
      </div>

      <template v-else>
        <div
          v-for="mod in mods"
          :key="mod.id"
          class="mod-card mod-card-clickable"
          role="button"
          tabindex="0"
          :title="$t('modView.detail')"
          :aria-label="mod.name"
          @click="openDetail(mod)"
          @keydown.enter.self="openDetail(mod)"
          @keydown.space.self.prevent="openDetail(mod)"
        >
          <div class="mod-icon">
            <img
              v-if="mod.iconUrl && !iconFailed.includes(mod.id)"
              :src="mod.iconUrl"
              :alt="mod.name"
              class="mod-icon-img"
              loading="lazy"
              @error="markIconFailed(mod.id)"
            />
            <span v-else class="mod-icon-letter">{{ modInitial(mod.name) }}</span>
          </div>

          <div class="mod-info">
            <div class="mod-name-row">
              <span class="mod-name" :title="mod.name">{{ mod.name }}</span>
              <div v-if="mod.loaders.length" class="mod-loaders" :title="mod.loaders.map(loaderLabel).join(' · ')">
                <span v-for="l in mod.loaders.slice(0, 3)" :key="l" class="loader-tag">{{ loaderLabel(l) }}</span>
                <span v-if="mod.loaders.length > 3" class="loader-more">+{{ mod.loaders.length - 3 }}</span>
              </div>
            </div>
            <span v-if="mod.summary" class="mod-summary" :title="mod.summary">{{ mod.summary }}</span>
            <span class="mod-meta">
              {{ SOURCE_LABELS[mod.source] }} ·
              {{ $t('modView.meta', { count: formatDownloads(mod.downloads), days: daysAgo(mod.updatedAt) }) }}
            </span>
          </div>

          <button
            class="mod-action"
            :class="{ done: installedIds.includes(mod.id) }"
            :title="installedIds.includes(mod.id) ? $t('modView.installed') : $t('modView.download')"
            :aria-label="installedIds.includes(mod.id) ? $t('modView.installed') : $t('modView.download')"
            @click.stop="openInstall(mod)"
          >
            <svg v-if="!installedIds.includes(mod.id)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 4v10" />
              <path d="m8 10 4 4 4-4" />
              <path d="M5 19h14" />
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="m5 12 4 4L19 6" />
            </svg>
          </button>
        </div>
      </template>

    </div>

    <!-- 分页：与 PCL 一样用页码切换，不再无限滚动 -->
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

    <!-- 安装弹窗：选择要装到的游戏版本 -->
    <div v-if="showInstallPopup" class="popup-overlay" @click.self="showInstallPopup = false">
      <div class="popup-card">
        <div class="popup-header">
          <span class="popup-title">{{ $t('modView.installTitle', { name: installTarget?.name }) }}</span>
          <button class="popup-close" :aria-label="$t('common.close')" @click="showInstallPopup = false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div class="popup-body">
          <div v-if="installedVersions.length === 0" class="empty-text">
            {{ $t('modView.noInstalledVersion') }}
          </div>
          <div
            v-for="v in installedVersions"
            :key="v.name"
            class="version-row"
            :class="{ disabled: !isCompatible(v.name) }"
          >
            <span class="version-name">{{ v.name }}</span>
            <span class="loader-badge" :class="v.loader">{{ loaderLabel(v.loader) }}</span>
            <span v-if="compatChecks[v.name] === null && v.loader !== 'vanilla'" class="compat-badge checking">
              {{ $t('modView.compatChecking') }}
            </span>
            <span
              v-else-if="!isCompatible(v.name)"
              class="compat-badge no"
              :title="compatReason(v.name)"
            >
              {{ $t('modView.compatNo') }}
            </span>
            <span v-else class="compat-badge yes">{{ $t('modView.compatYes') }}</span>
            <button
              v-if="v.loader !== 'vanilla'"
              class="row-install-btn"
              :disabled="installingVersion !== '' || !isCompatible(v.name)"
              @click="confirmInstall(v.name)"
            >
              <svg v-if="installingVersion === v.name" class="spinning" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/>
                <line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/>
                <line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/>
                <line x1="4.93" y1="19.07" x2="7.76" y2="16.24"/><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"/>
              </svg>
              <span v-else>{{ $t('modView.install') }}</span>
            </button>
            <span v-else class="vanilla-no-mods">{{ $t('modView.vanillaNoMods') }}</span>
            <span v-if="isCompatible(v.name) && depsOf(v.name).length > 0" class="dep-hint">
              {{ $t('modView.depsHint', { deps: depsOf(v.name).join(', ') }) }}
            </span>
          </div>
          <p v-if="incompatReasonShown" class="error-text install-error">{{ incompatReasonShown }}</p>
          <div v-if="installError" class="error-text install-error">{{ installError }}</div>
        </div>
      </div>
    </div>

    <!-- 依赖安装提示 toast -->
    <Transition name="toast">
      <div v-if="toastMsg" class="mod-toast">{{ toastMsg }}</div>
    </Transition>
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
</style>
