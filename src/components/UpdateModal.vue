<script setup lang="ts">
import { ref, computed } from 'vue'
import { checkForUpdates, openUrl, type UpdateCheckInfo } from '../utils/tauri'
import { useI18n } from 'vue-i18n'

const { t, locale } = useI18n()

/** 接口没给下载地址时的兜底：官网首页 */
const SITE_URL = 'https://crystallauncher.cn/'

const visible = ref(false)
const info = ref<UpdateCheckInfo | null>(null)

/**
 * 本次更新说明。官网接口的 `notes` 有两种形态：
 *   - `{ "zh-CN": "...", "en": "..." }`：按界面语言挑一条，挑不到退回 zh-CN / en
 *   - 一整段字符串：所有语言共用
 */
const changelog = computed(() => {
  const notes = info.value?.notes
  if (!notes) return ''
  if (typeof notes === 'string') return notes.trim()
  const lang = String(locale.value)
  const pick =
    notes[lang] ??
    notes[lang.split('-')[0]] ??
    (lang.startsWith('zh') ? notes['zh-CN'] ?? notes['zh'] : notes.en) ??
    notes.en ??
    notes['zh-CN'] ??
    Object.values(notes)[0]
  return typeof pick === 'string' ? pick.trim() : ''
})

/** 启动时调用：有新版才弹窗 */
async function check() {
  try {
    const result = await checkForUpdates()
    if (!result.hasUpdate) return
    info.value = result
    visible.value = true
  } catch {
    // 网络失败静默，不打扰启动
  }
}

function handleClose() {
  visible.value = false
}

/** 更新动作：打开官网，由用户自行下载安装 */
async function handleGoToSite() {
  const target = info.value?.downloadUrl || SITE_URL
  visible.value = false
  try {
    await openUrl(target)
  } catch {
    // 打不开就静默
  }
}

defineExpose({ check })
</script>

<template>
  <Transition name="modal">
    <div v-if="visible" class="modal-overlay" @click.self="handleClose">
      <div class="modal-card" role="dialog" aria-modal="true">
        <div class="modal-header">
          <span class="modal-title">{{ t('app.update.newVersion', { version: info?.latest }) }}</span>
          <button class="close-btn" @click="handleClose" :aria-label="t('common.close')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
        <div class="modal-body">
          <p class="update-line">{{ t('app.update.latest') }} <strong>{{ info?.latest }}</strong></p>

          <!-- 本次更新内容（来自官网接口的 notes） -->
          <div v-if="changelog" class="update-notes">
            <p class="update-notes-title">{{ t('app.update.whatsNew') }}</p>
            <pre class="update-notes-body">{{ changelog }}</pre>
          </div>
        </div>
        <div class="modal-footer">
          <button class="ghost-btn" @click="handleClose">{{ t('app.update.later') }}</button>
          <button class="confirm-btn" @click="handleGoToSite">{{ t('app.update.goToWebsite') }}</button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
}

.modal-card {
  background: var(--popup-bg, #ffffff);
  border: 1px solid var(--border-color);
  border-radius: 16px;
  width: 460px;
  max-width: 90vw;
  box-shadow: var(--popup-shadow);
  overflow: hidden;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 20px 8px;
}

.modal-title {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 20px;
  font-weight: 600;
  color: var(--text-color);
}

.close-btn {
  background: none;
  border: none;
  cursor: pointer;
  padding: 4px;
  border-radius: 6px;
  color: var(--text-color);
  opacity: 0.6;
  transition: opacity 0.15s, background-color 0.15s;
}

.close-btn:hover { opacity: 1; }
.close-btn:active { background: var(--button-active); }

.modal-body {
  padding: 10px 20px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.update-line {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--label-color);
}

.update-line strong {
  font-weight: 600;
  color: var(--accent-color);
}

.modal-footer {
  padding: 8px 20px 18px;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.ghost-btn {
  padding: 8px 20px;
  border-radius: 20px;
  border: 1px solid var(--border-color);
  background: none;
  color: var(--text-color);
  cursor: pointer;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  transition: background-color 0.15s;
}

.ghost-btn:hover { background: var(--button-bg); }

.confirm-btn {
  padding: 8px 24px;
  border-radius: 20px;
  border: none;
  background: var(--accent-color);
  color: var(--accent-text-color);
  cursor: pointer;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  font-weight: 500;
  transition: opacity 0.15s, transform 100ms ease;
}

.confirm-btn:hover { opacity: 0.9; }
.confirm-btn:active { transform: scale(0.96); }

/* Transition */
.modal-enter-active { transition: opacity 0.25s ease; }
.modal-leave-active { transition: opacity 0.2s ease; }
.modal-enter-from, .modal-leave-to { opacity: 0; }
.modal-enter-active .modal-card { transition: transform 0.25s cubic-bezier(0.34, 1.2, 0.64, 1); }
.modal-leave-active .modal-card { transition: transform 0.2s ease; }
.modal-enter-from .modal-card { transform: scale(0.9) translateY(10px); }
.modal-leave-to .modal-card { transform: scale(0.95) translateY(5px); }

/* 减弱动效：收口放在样式表末尾（同权重后写者胜） */
@media (prefers-reduced-motion: reduce) {
  .confirm-btn,
  .confirm-btn:active,
  .modal-enter-active .modal-card,
  .modal-leave-active .modal-card { transition: none; transform: none; }
}

.update-notes {
  margin: 4px 0 0;
  padding: 10px 12px;
  max-height: 220px;
  overflow-y: auto;
  border-radius: 8px;
  background: rgba(127, 127, 127, 0.08);
  border: 1px solid var(--border-color);
}

.update-notes-title {
  margin: 0 0 6px;
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--text-color);
  opacity: 0.75;
}

.update-notes-body {
  margin: 0;
  font-family: inherit;
  font-size: 0.84rem;
  line-height: 1.6;
  color: var(--text-color);
  white-space: pre-wrap;
  word-break: break-word;
  opacity: 0.9;
}
</style>
