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
    title: 'Crystal v1.2.1',
    items: [
      '下载页五个分类统一为卡片布局，新增整合包在线搜索与安装',
      '下载按版本隔离连接池，整合包 16 路并发，加载器下载提速',
      'AI 助手支持深度思考、自动重试，切换页面不丢会话',
      '修复应用内更新误报「卡住」和版本号显示错误',
      '整合包图标更新',
    ],
  },
  {
    lang: 'en',
    title: 'Crystal v1.2.1',
    items: [
      'Unified card layout across the five download categories, with online modpack search and install',
      'Per-version download pools, 16-way modpack concurrency and faster loader downloads',
      'AI deep thinking, automatic retry, and chat preserved across pages',
      'Fixed the false "update stalled" error and the incorrect version label',
      'Updated modpack icon',
    ],
  },
  {
    lang: 'ja',
    title: 'Crystal v1.2.1',
    items: [
      '5 つのダウンロード分類をカード型レイアウトに統一し、Modpack のオンライン検索・インストールを追加',
      'バージョンごとの接続プール、Modpack 16 並列ダウンロード、ローダーの高速化',
      'AI の深い思考・自動再試行、ページ切替後も会話を保持',
      'アプリ内更新の「停止」誤表示とバージョン表記の不具合を修正',
      'Modpack アイコンを更新',
    ],
  },
  {
    lang: 'fr',
    title: 'Crystal v1.2.1',
    items: [
      'Interface unifiée en cartes pour les cinq catégories de téléchargement, avec recherche et installation de modpacks en ligne',
      'Pools de téléchargement par version, 16 téléchargements de modpacks en parallèle et loaders plus rapides',
      'Réflexion approfondie de l’IA, nouvelle tentative automatique et conversation conservée entre les pages',
      'Correction du faux message « mise à jour bloquée » et du mauvais numéro de version',
      'Nouvelle icône de modpack',
    ],
  },
  {
    lang: 'ko',
    title: 'Crystal v1.2.1',
    items: [
      '다운로드 5개 분류를 카드 레이아웃으로 통일하고 모드팩 온라인 검색·설치 추가',
      '버전별 다운로드 풀, 모드팩 16개 동시 다운로드, 로더 다운로드 속도 개선',
      'AI 깊은 사고·자동 재시도, 페이지 전환 후에도 대화 유지',
      '앱 내 업데이트의 잘못된 "중단됨" 표시와 버전 표기 오류 수정',
      '모드팩 아이콘 업데이트',
    ],
  },
  {
    lang: 'lzh',
    title: 'Crystal v1.2.1',
    items: [
      '下載五類皆易以卡式，增整合包線上搜求與安裝',
      '下載按版本別立連接之池，整合包十六路並行，加載器提速',
      'AI 助手中深慮、自動重試，易頁而不失其會',
      '修應用內更新誤報「卡住」及版本號之誤',
      '更新整合包之圖標',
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