<script setup lang="ts">
import { ref, computed } from 'vue'
import { getAppVersion, markChangelogSeen, getConfig } from '../utils/tauri'
import { useI18n } from 'vue-i18n'
import { flipText } from '../i18n/en-flip'

const { t, locale } = useI18n()

const visible = ref(false)
const currentVersion = ref('')

interface ChangelogEntry {
  lang: string
  title: string
  items: string[]
}

// 每条目按语言索引；数组第 1 项必须是 en：locale 完全匹配不上时会兜底到 changelogs[1]。
// 发布新版本时记得同步更新 title 与条目内容（与 Release 说明保持一致即可）。
const changelogs: ChangelogEntry[] = [
  {
    lang: 'zh-CN',
    title: 'Crystal v1.2.4',
    items: [
      '默认浅色主题改为低饱和雾蓝，降低大面积蓝色带来的视觉刺激',
      '标题栏、按钮、输入框和文字同步调整，界面层次更安静',
      '旧的默认蓝色会自动迁移到新配色，自定义颜色不受影响',
    ],
  },
  {
    lang: 'en',
    title: 'Crystal v1.2.4',
    items: [
      'New low-saturation mist-blue default theme, calmer across large surfaces',
      'Title bar, buttons, inputs and text tuned together for quieter hierarchy',
      'Old default blues migrate automatically; custom colors are left alone',
    ],
  },
  {
    lang: 'ja',
    title: 'Crystal v1.2.4',
    items: [
      '既定のライトテーマを低彩度のミストブルーに変更し、大きな面の刺激を軽減',
      'タイトルバー、ボタン、入力欄、文字色をまとめて調整',
      '以前の既定ブルーは自動で新配色へ移行。カスタム色はそのまま',
    ],
  },
  {
    lang: 'fr',
    title: 'Crystal v1.2.4',
    items: [
      'Nouveau thème clair bleu brume peu saturé, plus calme sur les grandes surfaces',
      'Barre de titre, boutons, champs et texte ajustés ensemble',
      'Les anciens bleus par défaut migrent automatiquement ; les couleurs personnalisées sont conservées',
    ],
  },
  {
    lang: 'ko',
    title: 'Crystal v1.2.4',
    items: [
      '기본 라이트 테마를 저채도 미스트 블루로 변경해 큰 면의 자극을 줄였습니다',
      '제목 표시줄, 버튼, 입력창, 텍스트를 함께 조정했습니다',
      '이전 기본 블루는 자동으로 새 색상으로 이동하며 사용자 지정 색은 유지됩니다',
    ],
  },
  {
    lang: 'lzh',
    title: 'Crystal v1.2.4',
    items: [
      '預設淺色之題改為低彩霧藍，減大面積藍色之刺激',
      '頂欄、按鈕、輸入框與文字並調，層次愈靜',
      '舊預設藍自遷新色，自定之色不動',
    ],
  },
]

const currentChangelog = computed(() => {
  const lang = locale.value
  // 颠倒英文没有单独的条目，直接把英文那份翻过来
  if (lang === 'en-flip') {
    const base = changelogs.find(c => c.lang === 'en')!
    return { lang, title: flipText(base.title), items: base.items.map(flipText) }
  }
  const exact = changelogs.find(c => c.lang === lang)
  if (exact) return exact
  // fallback: try parent language (e.g. "zh" for "zh-CN")
  const parentPrefix = lang.split('-')[0]
  const parent = changelogs.find(c => c.lang.startsWith(parentPrefix))
  if (parent) return parent
  // finally English
  return changelogs[1]
})

async function check() {
  try {
    const version = await getAppVersion()
    currentVersion.value = version

    const config = await getConfig()
    if (config.last_seen_version !== version) {
      visible.value = true
    }
  } catch {
    // 静默失败
  }
}

async function handleClose() {
  visible.value = false
  try {
    await markChangelogSeen(currentVersion.value)
  } catch {
    // 静默失败
  }
}

defineExpose({ check })
</script>

<template>
  <Transition name="modal">
      <div v-if="visible" class="modal-overlay" @click.self="handleClose">
        <div class="modal-card">
          <div class="modal-header">
            <span class="modal-title">{{ currentChangelog.title }}</span>
            <button class="close-btn" @click="handleClose" :aria-label="t('common.close')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
          <div class="modal-body">
            <p class="changelog-subtitle">{{ t('app.whatsNewSubtitle') }}</p>
            <ul class="changelog-list">
              <li v-for="(item, idx) in currentChangelog.items" :key="idx" class="changelog-item">{{ item }}</li>
            </ul>
          </div>
          <div class="modal-footer">
            <button class="confirm-btn" @click="handleClose">{{ t('app.whatsNewGotIt') }}</button>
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
  padding: 18px 20px 12px;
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

.close-btn:hover {
  opacity: 1;
}

.close-btn:active {
  background: var(--button-active);
}

.modal-body {
  padding: 4px 20px 16px;
}

.changelog-subtitle {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--label-color);
  margin-bottom: 12px;
}

.changelog-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.changelog-item {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  line-height: 20px;
  color: var(--text-color);
  padding-left: 16px;
  position: relative;
}

.changelog-item::before {
  content: '';
  position: absolute;
  left: 0;
  top: 8px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent-color);
}

.modal-footer {
  padding: 8px 20px 18px;
  display: flex;
  justify-content: flex-end;
}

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

.confirm-btn:active {
  transform: scale(0.96);
}

/* Transition */
.modal-enter-active {
  transition: opacity 0.25s ease;
}
.modal-leave-active {
  transition: opacity 0.2s ease;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.modal-enter-active .modal-card {
  transition: transform 0.25s cubic-bezier(0.34, 1.2, 0.64, 1);
}
.modal-leave-active .modal-card {
  transition: transform 0.2s ease;
}
.modal-enter-from .modal-card {
  transform: scale(0.9) translateY(10px);
}
.modal-leave-to .modal-card {
  transform: scale(0.95) translateY(5px);
}
</style>