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
    title: 'Crystal v1.2.3',
    items: [
      '新增 Minecraft 皮肤设置：正版上传/重置，离线头像与 CSL 本地皮肤文件',
      '记住离线/正版选择，切换页面后保持，并按当前模式启动',
      '中文模组名搜索：内置 MC百科中文名索引，秒搜小众模组',
      '模组/光影/整合包下载进度显示在顶部，可点开下载中心查看详情',
      '水晶蓝浅色主题、自绘取色器、主体与标题栏颜色自定义',
    ],
  },
  {
    lang: 'en',
    title: 'Crystal v1.2.3',
    items: [
      'New Minecraft skin settings: Microsoft upload/reset, offline avatar and local CSL skin files',
      'Offline/online mode is remembered across pages and used when launching',
      'Chinese mod-name search powered by a bundled MC百科 index',
      'Mod/shader/modpack download progress in the title bar, with openable download details',
      'Crystal-blue light theme, custom color picker, main/title-bar colors',
    ],
  },
  {
    lang: 'ja',
    title: 'Crystal v1.2.3',
    items: [
      'Minecraft スキン設定を追加：正版アップロード/リセット、オフライン头像と CSL ローカルスキン',
      'オフライン/正版の選択を記憶し、ページ切替後も維持、起動時に反映',
      '中国語 Mod 名検索：MC百科の中国語名索引を内蔵',
      'Mod・シェーダー・Modpack の進捗を上部に表示し、詳細も開ける',
      'クリスタルブルーのライトテーマ、自作カラーピッカー、メイン/タイトルバー色のカスタマイズ',
    ],
  },
  {
    lang: 'fr',
    title: 'Crystal v1.2.3',
    items: [
      'Réglages de skin Minecraft : envoi/réinitialisation Microsoft, avatar hors ligne et fichiers CSL locaux',
      'Le mode hors ligne/en ligne est mémorisé entre les pages et utilisé au lancement',
      'Recherche de mods en chinois avec un index MC百科 intégré',
      'Progression des mods/shaders/modpacks dans la barre de titre, avec détails',
      'Thème clair bleu cristal, sélecteur de couleur maison et couleurs personnalisables',
    ],
  },
  {
    lang: 'ko',
    title: 'Crystal v1.2.3',
    items: [
      'Minecraft 스킨 설정 추가: 정품 업로드/초기화, 오프라인 아바타 및 CSL 로컬 스킨 파일',
      '오프라인/정품 선택을 기억해 페이지 전환 후에도 유지하고 실행 시 반영',
      '중국어 모드 이름 검색: MC百科 중국어 이름 색인 내장',
      '모드·셰이더·모드팩 다운로드 진행률을 상단에 표시하고 상세 보기 가능',
      '크리스탈 블루 라이트 테마, 직접 만든 색상 선택기, 메인/제목 표시줄 색상 설정',
    ],
  },
  {
    lang: 'lzh',
    title: 'Crystal v1.2.3',
    items: [
      '新增 Minecraft 皮膚之設：正版上傳/復原、離線頭像與 CSL 本地皮膚',
      '記離線/正版之擇，易頁而不失，啟動依其所擇',
      '中文模組名之搜：內置 MC百科 中文名索引',
      '下載模組、光影、整合包之進度見於頂欄，可開詳情',
      '水晶藍淺色之題、自繪取色器、主體與頂欄之色皆可自定',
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