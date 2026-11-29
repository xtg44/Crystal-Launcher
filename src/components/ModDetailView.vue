<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import AppSelect from './AppSelect.vue'
import { startDownloadActivity, finishDownloadActivity, failDownloadActivity } from '../utils/downloadActivity'
import {
  getModDetail,
  getModVersions,
  getLocalVersions,
  installMod,
  checkModSupport,
  type ModDetail,
  type ModVersion,
  type LocalVersionInfo,
  type ModSupportInfo,
} from '../utils/tauri.ts'

const props = defineProps<{
  projectId: string
  modName: string
  source: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const { t } = useI18n()

const detail = ref<ModDetail | null>(null)
const versions = ref<ModVersion[]>([])
const loading = ref(true)
const error = ref('')
const iconFailed = ref<string[]>([])
const failedImgs = ref<number[]>([])

// ============ 版本筛选（参考 PCL 交互：按游戏版本 + 加载器筛选） ============
const selectedMc = ref('')
const selectedLoader = ref('')

// 全部可用 MC 版本（去重、按版本号降序，最新的在最上）
const mcOptions = computed(() => {
  const set = new Set<string>()
  for (const v of versions.value) for (const gv of v.gameVersions) if (gv) set.add(gv)
  const list = [...set].filter((m) => mcSort(m) > 0)
  const other = [...set].filter((m) => mcSort(m) === 0)
  list.sort((a, b) => mcSort(b) - mcSort(a))
  return [...list, ...other]
})

// 全部可用加载器（去重）
const loaderOptions = computed(() => {
  const set = new Set<string>()
  for (const v of versions.value) for (const l of v.loaders) set.add(l)
  return [...set]
})

// 供 AppSelect 使用的选项
const mcSelectOptions = computed(() =>
  mcOptions.value.map((mc) => ({ value: mc, label: mc })),
)
const loaderSelectOptions = computed(() => [
  { value: '', label: t('modView.allLoaders') },
  ...loaderOptions.value.map((lv) => ({ value: lv, label: loaderBadge(lv).label })),
])

// 筛选后的版本文件
const filteredVersions = computed(() =>
  versions.value.filter(
    (v) =>
      (!selectedMc.value || v.gameVersions.includes(selectedMc.value)) &&
      (!selectedLoader.value || v.loaders.includes(selectedLoader.value)),
  ),
)

// MC 版本号排序（仅数字有意义；升序用于分组）
function mcSort(mc: string): number {
  const parts = mc.split('.').map((p) => parseInt(p, 10))
  if (parts.some((p) => Number.isNaN(p))) return 0
  return parts[0] * 1000 + (parts[1] || 0) * 100 + (parts[2] || 0)
}

function markIconFailed(url: string) {
  if (!iconFailed.value.includes(url)) iconFailed.value.push(url)
}

function markImgFailed(i: number) {
  if (!failedImgs.value.includes(i)) failedImgs.value.push(i)
}

// ============ 安装弹窗（与下载页一致，含兼容性检查） ============
const showInstallPopup = ref(false)
const installTarget = ref<ModVersion | null>(null)
const installedVersions = ref<LocalVersionInfo[]>([])
const installingVersion = ref('')
const installError = ref('')
const toastMsg = ref('')
// key = 本地版本名；null = 检查中
const compatChecks = ref<Record<string, ModSupportInfo | null>>({})

function showToast(msg: string) {
  toastMsg.value = msg
  setTimeout(() => { toastMsg.value = '' }, 5000)
}

async function openInstall(v: ModVersion) {
  installTarget.value = v
  installError.value = ''
  installedVersions.value = []
  compatChecks.value = {}
  showInstallPopup.value = true
  try {
    installedVersions.value = await getLocalVersions()
  } catch {
    installedVersions.value = []
  }
  // 原版版本直接标记不支持，不发请求
  const checks: Record<string, ModSupportInfo | null> = {}
  for (const lv of installedVersions.value) {
    checks[lv.name] = lv.loader === 'vanilla' ? { supported: false, reason: '', dependencies: [] } : null
  }
  compatChecks.value = checks
  await Promise.all(
    installedVersions.value
      .filter((lv) => lv.loader !== 'vanilla')
      .map(async (lv) => {
        try {
          checks[lv.name] = await checkModSupport(props.projectId, lv.name, props.source)
        } catch (err) {
          checks[lv.name] = {
            supported: false,
            reason: err instanceof Error ? err.message : String(err),
            dependencies: [],
          }
        }
      }),
  )
  compatChecks.value = { ...checks }
}

function isCompatible(name: string): boolean {
  const info = compatChecks.value[name]
  return !!info && info.supported
}

function compatReason(name: string): string {
  return compatChecks.value[name]?.reason || ''
}

async function confirmInstall(versionName: string) {
  if (!installTarget.value || installingVersion.value) return
  installingVersion.value = versionName
  installError.value = ''
  showInstallPopup.value = false
  startDownloadActivity(t('modView.downloading'))
  try {
    const result = await installMod(props.projectId, versionName, props.source)
    showInstallPopup.value = false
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
  const ts = new Date(iso).getTime()
  if (Number.isNaN(ts)) return 0
  return Math.max(0, Math.floor((Date.now() - ts) / 86400_000))
}

const LOADER_BADGES: Record<string, { label: string; cls: string }> = {
  forge: { label: 'Forge', cls: 'forge' },
  fabric: { label: 'Fabric', cls: 'fabric' },
  neoforge: { label: 'NeoForge', cls: 'neoforge' },
  quilt: { label: 'Quilt', cls: 'quilt' },
}
function loaderBadge(loader: string) {
  return LOADER_BADGES[loader] ?? { label: loader, cls: '' }
}

const MOD_COLORS: string[] = [
  '#3b82f6', '#f59e0b', '#ef4444', '#a78bfa', '#22c55e', '#06b6d4',
  '#f97316', '#eab308', '#8b5cf6', '#ec4899', '#14b8a6', '#6366f1',
]
function modColor(name: string): string {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0
  return MOD_COLORS[Math.abs(hash) % MOD_COLORS.length]
}

onMounted(async () => {
  loading.value = true
  error.value = ''
  try {
    const [d, v] = await Promise.all([
      getModDetail(props.projectId, props.source),
      getModVersions(props.projectId, props.source),
    ])
    detail.value = d
    versions.value = v.sort(
      (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
    )
    // 默认选中最新 MC 版本
    if (mcOptions.value.length) selectedMc.value = mcOptions.value[0]
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="mod-content">
    <!-- 顶栏：返回 -->
    <div class="detail-topbar">
      <button class="back-btn" @click="emit('close')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="15 18 9 12 15 6" />
        </svg>
        <span>{{ t('modView.back') }}</span>
      </button>
    </div>

    <div class="mod-list">
      <!-- 详情主体 -->
      <template v-if="detail">
        <!-- 头部信息 -->
        <div class="detail-header">
          <div class="mod-icon" :style="{ background: `linear-gradient(135deg, ${modColor(detail.name)}, ${modColor(detail.name)}cc)` }">
            <img
              v-if="detail.iconUrl && !iconFailed.includes(detail.iconUrl)"
              :src="detail.iconUrl"
              :alt="detail.name"
              class="mod-icon-img"
              @error="markIconFailed(detail.iconUrl)"
            />
            <span v-else class="mod-icon-letter">{{ detail.name.charAt(0).toUpperCase() }}</span>
          </div>
          <div class="mod-info">
            <span class="mod-name">{{ detail.name }}</span>
            <span class="mod-meta">
              <template v-if="detail.author">{{ detail.author }} · </template>
              {{ formatDownloads(detail.downloads) }} {{ t('modView.downloads') }}
              · {{ daysAgo(detail.updatedAt) }} {{ t('modView.daysAgo') }}
            </span>
            <span v-if="detail.summary" class="detail-summary">{{ detail.summary }}</span>
          </div>
          <span class="source-badge" :class="detail.source">
            {{ detail.source === 'modrinth' ? 'Modrinth' : 'CurseForge' }}
          </span>
        </div>

        <!-- 简介 -->
        <div v-if="detail.description" class="detail-description">{{ detail.description }}</div>

        <!-- 图片库 -->
        <div v-if="detail.gallery && detail.gallery.length" class="detail-gallery">
          <span class="gallery-title">{{ t('modView.gallery') }}</span>
          <div class="gallery-grid">
            <div
              v-for="(img, i) in detail.gallery"
              :key="i"
              class="gallery-item"
            >
              <img
                :src="img.url"
                :alt="img.title || detail.name"
                class="gallery-img"
                loading="lazy"
                @error="markImgFailed(i)"
              />
              <div v-if="failedImgs.includes(i)" class="gallery-placeholder">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                  <rect x="3" y="3" width="18" height="18" rx="2"/>
                  <circle cx="8.5" cy="8.5" r="1.5"/>
                  <polyline points="21 15 16 10 5 21"/>
                </svg>
              </div>
            </div>
          </div>
        </div>

        <!-- 版本文件（参考 PCL：筛选游戏版本 + 加载器） -->
        <div v-if="versions.length" class="version-section">
          <span class="version-section-title">{{ t('modView.supportedVersions') }}</span>

          <div class="version-filter">
            <label class="filter-field">
              <span class="filter-label">{{ t('modView.mcVersion') }}</span>
              <AppSelect
                :model-value="selectedMc"
                :options="mcSelectOptions"
                @update:model-value="selectedMc = $event"
              />
            </label>
            <label class="filter-field">
              <span class="filter-label">{{ t('modView.loader') }}</span>
              <AppSelect
                :model-value="selectedLoader"
                :options="loaderSelectOptions"
                @update:model-value="selectedLoader = $event"
              />
            </label>
          </div>

          <div v-for="v in filteredVersions" :key="v.id" class="version-file-row">
            <div class="vf-info">
              <span class="vf-name">{{ v.versionNumber }}</span>
              <span class="vf-sub">{{ v.fileName }}</span>
            </div>
            <span class="vf-tag" :class="loaderBadge(v.loaders[0] || '').cls">
              {{ v.loaders.map((l) => loaderBadge(l).label).join(' / ') || '—' }}
            </span>
            <span class="vf-date">{{ daysAgo(v.publishedAt) }} {{ t('modView.daysAgo') }}</span>
            <button
              class="vf-download-btn"
              :title="t('modView.download')"
              @click="openInstall(v)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </button>
          </div>

          <div v-if="filteredVersions.length === 0" class="empty-text version-empty">
            {{ t('modView.noVersionMatch') }}
          </div>
        </div>
      </template>

      <!-- 加载 / 错误 / 空 -->
      <div v-else-if="loading" class="empty-state">
        <span class="empty-text">{{ t('modView.searching') }}</span>
      </div>
      <div v-else-if="error" class="empty-state">
        <span class="empty-text error-text">{{ t('modView.searchFailed', { msg: error }) }}</span>
      </div>
      <div v-else class="empty-state">
        <span class="empty-text">{{ t('modView.noMods') }}</span>
      </div>
    </div>
  </div>

  <!-- 安装弹窗（选择要装到的本地版本，含兼容性检查） -->
  <div v-if="showInstallPopup" class="popup-overlay" @click.self="showInstallPopup = false">
    <div class="popup-card">
      <div class="popup-header">
        <span class="popup-title">{{ t('modView.installTitle', { name: installTarget?.versionNumber }) }}</span>
        <button class="popup-close" @click="showInstallPopup = false">✕</button>
      </div>
      <div class="popup-body">
        <div v-if="installedVersions.length === 0" class="empty-text">
          {{ t('modView.noInstalledVersion') }}
        </div>
        <div
          v-for="lv in installedVersions"
          :key="lv.name"
          class="version-row"
          :class="{ disabled: !isCompatible(lv.name) }"
        >
          <span class="version-name">{{ lv.name }}</span>
          <span class="loader-badge" :class="lv.loader">{{ loaderBadge(lv.loader).label }}</span>
          <span v-if="compatChecks[lv.name] === null && lv.loader !== 'vanilla'" class="compat-badge checking">
            {{ t('modView.compatChecking') }}
          </span>
          <span
            v-else-if="!isCompatible(lv.name)"
            class="compat-badge no"
            :title="compatReason(lv.name)"
          >
            {{ t('modView.compatNo') }}
          </span>
          <span v-else class="compat-badge yes">{{ t('modView.compatYes') }}</span>
          <button
            v-if="lv.loader !== 'vanilla'"
            class="row-install-btn"
            :disabled="installingVersion !== '' || !isCompatible(lv.name)"
            @click="confirmInstall(lv.name)"
          >
            <svg v-if="installingVersion === lv.name" class="spinning" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/>
              <line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/>
              <line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/>
              <line x1="4.93" y1="19.07" x2="7.76" y2="16.24"/><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"/>
            </svg>
            <span v-else>{{ t('modView.install') }}</span>
          </button>
          <span v-else class="vanilla-no-mods">{{ t('modView.vanillaNoMods') }}</span>
        </div>
        <p v-if="installError" class="error-text install-error">{{ installError }}</p>
      </div>
    </div>
  </div>

  <!-- 依赖提示 toast -->
  <Transition name="toast">
    <div v-if="toastMsg" class="mod-toast">{{ toastMsg }}</div>
  </Transition>
</template>

<style scoped>
/* 顶部返回栏（独立放出来，不套在卡片里） */
.detail-topbar {
  display: flex;
  align-items: center;
  flex-shrink: 0;
}
.back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--card-bg);
  border: none;
  color: var(--text-color);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  padding: 7px 14px;
  border-radius: 8px;
  transition: background 120ms ease;
}
.back-btn:hover {
  background: var(--button-bg);
}
.back-btn svg {
  width: 16px;
  height: 16px;
}

.mod-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.mod-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* 头部信息 */
.detail-header {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px;
  background: var(--card-bg);
  border-radius: 10px;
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
}
.mod-icon-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.mod-icon-letter {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 20px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.92);
}
.mod-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.mod-name {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-color);
  display: block;
  width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mod-meta {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  color: var(--label-color);
  opacity: 0.75;
  display: block;
  width: 100%;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.detail-summary {
  font-size: 12px;
  color: var(--text-color);
  opacity: 0.8;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.source-badge {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  font-weight: 500;
  padding: 3px 10px;
  border-radius: 6px;
  flex-shrink: 0;
}
.source-badge.curseforge {
  color: #ff7849;
  background: rgba(241, 100, 54, 0.14);
}
.source-badge.modrinth {
  color: #1bd96a;
  background: rgba(27, 217, 106, 0.14);
}

/* 图片库 */
.detail-gallery {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.gallery-title {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-color);
  margin: 8px 0 2px;
}
.gallery-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 8px;
}
.gallery-item {
  position: relative;
  border-radius: 10px;
  overflow: hidden;
  background: var(--button-bg);
}
.gallery-img {
  width: 100%;
  height: 120px;
  object-fit: cover;
  display: block;
  transition: transform 150ms ease;
}
.gallery-item:hover .gallery-img {
  transform: scale(1.02);
}
.gallery-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--button-bg);
  color: var(--label-color);
}
.gallery-placeholder svg {
  width: 32px;
  height: 32px;
}

/* 简介 */
.detail-description {
  font-size: 13px;
  color: var(--text-color);
  line-height: 1.7;
  white-space: pre-wrap;
  margin: 4px 0;
}

/* 版本列表 */
.version-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.version-section-title {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-color);
  margin: 8px 0 2px;
}
.version-filter {
  display: flex;
  gap: 12px;
  margin: 6px 0 10px;
}
.filter-field {
  display: flex;
  align-items: center;
  gap: 8px;
}
.filter-label {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 12px;
  font-weight: 600;
  color: var(--label-color);
  white-space: nowrap;
}
.version-file-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  background: var(--card-bg);
  border-radius: 10px;
}
.version-file-row + .version-file-row {
  margin-top: 6px;
}
.vf-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.vf-name {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-color);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vf-sub {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  color: var(--label-color);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vf-tag {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  flex-shrink: 0;
}
.vf-date {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  color: var(--label-color);
  white-space: nowrap;
  flex-shrink: 0;
}
.vf-download-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 8px;
  background: var(--accent-color);
  color: var(--accent-text-color);
  cursor: pointer;
  flex-shrink: 0;
  padding: 0;
  transition: transform 100ms ease;
}
.vf-download-btn svg {
  width: 14px;
  height: 14px;
}
.vf-download-btn:active {
  transform: scale(0.94);
}
.version-empty {
  padding: 14px 0;
  text-align: center;
}
.mod-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  background: var(--card-bg);
  border-radius: 10px;
}
.loader {
  font-weight: 500;
}
.loader.forge { color: #f39c12; background: rgba(243, 156, 18, 0.15); }
.loader.fabric { color: #7d8aa5; background: rgba(125, 138, 165, 0.18); }
.loader.neoforge { color: #e94560; background: rgba(233, 69, 96, 0.15); }
.loader.quilt { color: #9b59b6; background: rgba(155, 89, 182, 0.16); }
.vf-tag.forge { color: #f39c12; background: rgba(243, 156, 18, 0.15); }
.vf-tag.fabric { color: #7d8aa5; background: rgba(125, 138, 165, 0.18); }
.vf-tag.neoforge { color: #e94560; background: rgba(233, 69, 96, 0.15); }
.vf-tag.quilt { color: #9b59b6; background: rgba(155, 89, 182, 0.16); }

.mod-download-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border: none;
  border-radius: 8px;
  background: var(--accent-color);
  color: var(--accent-text-color);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  flex-shrink: 0;
  transition: transform 100ms ease, opacity 150ms ease;
}
.mod-download-btn svg {
  width: 15px;
  height: 15px;
}
.mod-download-btn:active {
  transform: scale(0.94);
}

.empty-state {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}
.empty-text {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--text-color);
  opacity: 0.5;
}
.error-text {
  color: #ff3b30;
}
.error-text.empty-text {
  opacity: 1;
}

.mod-list::-webkit-scrollbar, .popup-body::-webkit-scrollbar {
  width: 4px;
}
.mod-list::-webkit-scrollbar-track, .popup-body::-webkit-scrollbar-track {
  background: transparent;
}
.mod-list::-webkit-scrollbar-thumb, .popup-body::-webkit-scrollbar-thumb {
  background: var(--button-bg);
  border-radius: 2px;
}

/* ===== 弹窗（与下载页一致） ===== */
.popup-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
}
.popup-card {
  width: 420px;
  max-width: calc(100vw - 60px);
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  background: var(--panel-bg);
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35);
}
.popup-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--border-color);
}
.popup-title {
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
.popup-close {
  background: none;
  border: none;
  cursor: pointer;
  color: var(--text-color);
  opacity: 0.6;
  font-size: 14px;
  padding: 4px 8px;
}
.popup-close:hover {
  opacity: 1;
}
.popup-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.version-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background: var(--card-bg);
  border-radius: 10px;
}
.version-row.disabled {
  opacity: 0.5;
}
.version-name {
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
.loader-badge {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  padding: 2px 10px;
  border-radius: 6px;
  flex-shrink: 0;
  color: var(--text-color);
  background: var(--button-bg);
  opacity: 0.8;
}
.loader-badge.forge { color: #f39c12; background: rgba(243, 156, 18, 0.15); opacity: 1; }
.loader-badge.fabric { color: #7d8aa5; background: rgba(125, 138, 165, 0.18); opacity: 1; }
.loader-badge.neoforge { color: #e94560; background: rgba(233, 69, 96, 0.15); opacity: 1; }
.compat-badge {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 10px;
  font-weight: 500;
  padding: 2px 7px;
  border-radius: 6px;
  flex-shrink: 0;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.compat-badge.checking {
  color: var(--label-color);
  background: var(--button-bg);
  opacity: 0.8;
}
.compat-badge.yes {
  color: #1bd96a;
  background: rgba(27, 217, 106, 0.14);
}
.compat-badge.no {
  color: #ff3b30;
  background: rgba(255, 59, 48, 0.14);
}
.row-install-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 64px;
  padding: 6px 14px;
  border: none;
  border-radius: 8px;
  background: var(--accent-color);
  color: var(--accent-text-color);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 13px;
  cursor: pointer;
  flex-shrink: 0;
}
.row-install-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.row-install-btn svg {
  width: 14px;
  height: 14px;
}
.vanilla-no-mods {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 12px;
  color: var(--label-color);
  opacity: 0.8;
  flex-shrink: 0;
  padding: 0 4px;
}
.spinning {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.install-error {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  word-break: break-all;
}

/* ===== toast（与下载页一致） ===== */
.mod-toast {
  position: fixed;
  left: 50%;
  bottom: 74px;
  transform: translateX(-50%);
  max-width: 70vw;
  padding: 10px 18px;
  border-radius: 10px;
  background: var(--panel-bg);
  border: 1px solid var(--border-color);
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.3);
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
.toast-enter-from, .toast-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(8px);
}
</style>