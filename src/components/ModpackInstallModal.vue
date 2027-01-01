<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { inspectModpack, getLocalVersions, type ModpackInfo, type ModpackRemoteRequest } from '../utils/tauri'

const { t } = useI18n()

const props = defineProps<{
  visible: boolean
  /** 本地 .mrpack 路径（拖拽进来 / 「安装已有整合包」） */
  packPath: string
  /** 商店里直接安装：只有远程信息，文件等任务里再下 */
  remote?: ModpackRemoteRequest | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'install-request', payload: { path: string; name: string; mcVersion: string; customVersionName: string; remote?: ModpackRemoteRequest | null }): void
}>()

const step = ref<'inspecting' | 'info' | 'error'>('inspecting')
const info = ref<ModpackInfo | null>(null)
const error = ref('')

/** 商店来源没有本地文件可读，直接用列表里已有的信息拼一份展示数据 */
const remoteView = computed(() => {
  const r = props.remote
  if (!r) return null
  return {
    format: r.source,
    name: r.name,
    mcVersion: r.mcVersion,
    loader: r.loader,
    loaderVersion: '',
    fileCount: null as number | null,
  }
})

/** 模板统一读 view：本地模式来自 inspectModpack，商店模式来自列表 */
const view = computed(() => (remoteView.value ? remoteView.value : info.value))

// ===== 版本名 =====
const localVersions = ref<string[]>([])
/** 自定义版本名（留空 = 使用整合包名，后端会自动处理重名） */
const customName = ref('')

// 整合包会安装到独立的版本目录（默认用整合包名），不再占用 MC 版本号目录，
// 因此这里只提示「同名已存在」，不做拦截：后端遇到同名会追加序号或复用同一个整合包目录。
const hasCollision = computed(() =>
  !!view.value && localVersions.value.includes(view.value.name)
)

async function loadLocalVersions() {
  try {
    localVersions.value = (await getLocalVersions()).map(v => v.name)
  } catch {
    localVersions.value = []
  }
}

const FORMAT_LABELS: Record<string, string> = {
  modrinth: 'Modrinth',
  curseforge: 'CurseForge',
}

const LOADER_LABELS: Record<string, string> = {
  fabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  quilt: 'Quilt',
  '': '',
}

watch(() => props.visible, (v) => {
  if (v) {
    step.value = 'inspecting'
    error.value = ''
    customName.value = ''
    if (props.remote) {
      // 商店来源：信息从列表里拿，不用等文件下载完再解析
      info.value = null
      loadLocalVersions()
      step.value = 'info'
    } else {
      inspect()
    }
  }
})

async function inspect() {
  try {
    info.value = await inspectModpack(props.packPath)
    await loadLocalVersions()
    step.value = 'info'
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
    step.value = 'error'
  }
}

function requestInstall() {
  if (!view.value) return
  emit('install-request', {
    path: props.packPath,
    name: view.value.name,
    mcVersion: view.value.mcVersion,
    customVersionName: customName.value.trim(),
    remote: props.remote || null,
  })
  emit('close')
}

function finish() {
  emit('close')
}
</script>

<template>
  <Transition name="modal">
    <div v-if="visible" class="modal-overlay" @click.self="finish">
      <div class="modal-panel">
        <div class="modal-header">
          <span class="modal-title">{{ t('modpack.title') }}</span>
          <button class="close-btn" @click="finish">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div class="modal-body">
          <div v-if="step === 'inspecting'" class="center-state">
            <span class="state-text">{{ t('modpack.inspecting') }}</span>
          </div>

          <div v-else-if="step === 'error'" class="center-state">
            <span class="state-text error-text">{{ error }}</span>
            <button class="action-btn" @click="finish">{{ t('modpack.close') }}</button>
          </div>

          <div v-else-if="step === 'info' && view" class="pack-info">
            <div class="info-row">
              <span class="info-label">{{ t('modpack.rowType') }}</span>
              <span class="format-badge" :class="view.format">{{ FORMAT_LABELS[view.format] }}</span>
            </div>
            <div class="info-row">
              <span class="info-label">{{ t('modpack.rowName') }}</span>
              <input
                v-model="customName"
                type="text"
                class="collision-input"
                :placeholder="view.name"
                :title="t('modpack.collisionPlaceholder')"
              />
            </div>
            <div class="info-row">
              <span class="info-label">{{ t('modpack.rowMc') }}</span>
              <span class="info-value">{{ view.mcVersion || t('modpack.undeclared') }}</span>
            </div>
            <div class="info-row">
              <span class="info-label">{{ t('modpack.rowLoader') }}</span>
              <span class="info-value">{{ view.loader ? (LOADER_LABELS[view.loader] || view.loader) : t('modpack.loaderVanilla') }}{{ view.loaderVersion ? ' ' + view.loaderVersion : '' }}</span>
            </div>
            <div v-if="view.fileCount !== null" class="info-row">
              <span class="info-label">{{ t('modpack.rowMods') }}</span>
              <span class="info-value">{{ view.fileCount }}</span>
            </div>

            <!-- 同名提示：不拦截安装，后端会自动加序号或复用同一个整合包目录 -->
            <div v-if="hasCollision" class="collision-box">
              <div class="collision-warning">{{ t('modpack.collisionWarning', { v: view.name }) }}</div>
            </div>

            <div class="info-hint">{{ t('modpack.hint') }}</div>
          </div>
        </div>

        <div v-if="step === 'info'" class="modal-footer">
          <button class="action-btn secondary" @click="finish">{{ t('modpack.cancel') }}</button>
          <button class="action-btn primary" @click="requestInstall">{{ t('modpack.startInstall') }}</button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}
.modal-panel {
  width: 460px;
  max-width: 92vw;
  background: var(--panel-bg);
  border-radius: 16px;
  border: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  border-bottom: 1px solid var(--border-color);
}
.modal-title {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 17px;
  font-weight: 600;
  color: var(--text-color);
}
.close-btn {
  background: none;
  border: none;
  cursor: pointer;
  padding: 6px;
  border-radius: 6px;
  color: var(--text-color);
  opacity: 0.7;
}
.close-btn:hover { opacity: 1; }
.close-btn svg { width: 18px; height: 18px; }

.modal-body {
  padding: 18px 20px;
  min-height: 160px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.center-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}
.state-text {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--text-color);
  text-align: center;
}
.state-text.error-text { color: #ff3b30; }
.state-text.done-text { color: #2ecc71; }

.pack-info {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.info-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.info-label {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 13px;
  color: var(--label-color);
  width: 70px;
  flex-shrink: 0;
}
.info-value {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 13px;
  color: var(--text-color);
  font-weight: 500;
  word-break: break-all;
}
.format-badge {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 10px;
  border-radius: 6px;
}
.format-badge.modrinth { color: #1bd96a; background: rgba(27, 217, 106, 0.15); }
.format-badge.curseforge { color: #ff7849; background: rgba(241, 100, 54, 0.15); }
.info-hint {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  color: var(--label-color);
  margin-top: 4px;
}

.collision-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid rgba(255, 149, 0, 0.45);
  border-radius: 10px;
  background: rgba(255, 149, 0, 0.08);
}
.collision-warning {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 12px;
  line-height: 1.6;
  color: #ff9500;
}
.collision-input {
  padding: 9px 14px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--button-bg);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 13px;
  color: var(--text-color);
  outline: none;
}
.collision-input:focus {
  border-color: #ff9500;
}
.collision-error {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  color: #ff3b30;
}

.modal-footer {
  display: flex;
  gap: 10px;
  padding: 14px 20px;
  border-top: 1px solid var(--border-color);
  justify-content: flex-end;
}
.action-btn {
  padding: 9px 18px;
  border-radius: 8px;
  border: none;
  cursor: pointer;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 13px;
  font-weight: 500;
  transition: transform 100ms ease, opacity 150ms ease;
}
.action-btn:active { transform: scale(0.95); }
.action-btn.primary { background: var(--accent-color); color: var(--accent-text-color); }
.action-btn.secondary { background: var(--button-bg); color: var(--text-color); }

.modal-enter-active {
  transition: opacity 0.25s ease;
}
.modal-enter-active .modal-panel {
  transition: all 0.35s cubic-bezier(0.34, 1.2, 0.64, 1);
}
.modal-enter-from { opacity: 0; }
.modal-enter-from .modal-panel {
  transform: scale(0.9) translateY(20px);
  opacity: 0;
}
</style>
