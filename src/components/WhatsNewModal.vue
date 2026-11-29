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
    title: 'Crystal v1.2.2',
    items: [
      '全新水晶蓝浅色主题，预设改为多种浅色系',
      '标题栏跟随主体，自定义主体/标题栏颜色，自绘取色器',
      '模组、光影包、整合包下载进度显示在顶部',
      '下载中心抽屉的进度条改为蓝色',
      '修复应用内更新误报「卡住」和版本号显示错误',
    ],
  },
  {
    lang: 'en',
    title: 'Crystal v1.2.2',
    items: [
      'New light crystal-blue theme with varied light color presets',
      'Title bar follows the main color; custom main/title-bar colors with a custom picker',
      'Mod, shader pack and modpack downloads show progress in the title bar',
      'The download drawer progress bar is now blue',
      'Fixed the false "update stalled" error and the incorrect version label',
    ],
  },
  {
    lang: 'ja',
    title: 'Crystal v1.2.2',
    items: [
      'クリスタルブルーの明るいテーマと、多彩なライトカラープリセット',
      'タイトルバーがメインカラーに追従。メイン/タイトルバー色を自作ピッカーで変更可能',
      'Mod・シェーダー・Modpack のダウンロード進捗を上部に表示',
      'ダウンロードセンターの進捗バーを青に変更',
      'アプリ内更新の「停止」誤表示とバージョン表記の不具合を修正',
    ],
  },
  {
    lang: 'fr',
    title: 'Crystal v1.2.2',
    items: [
      'Nouveau thème clair bleu cristal avec des préréglages variés',
      'La barre de titre suit la couleur principale ; couleurs principales/barre de titre personnalisables avec un sélecteur maison',
      'La progression des mods, shaders et modpacks s’affiche dans la barre de titre',
      'La barre de progression du panneau de téléchargement est désormais bleue',
      'Correction du faux message « mise à jour bloquée » et du mauvais numéro de version',
    ],
  },
  {
    lang: 'ko',
    title: 'Crystal v1.2.2',
    items: [
      '새로운 크리스탈 블루 라이트 테마와 다양한 라이트 색상 프리셋',
      '제목 표시줄이 메인 색상을 따르며, 메인/제목 표시줄 색상을 직접 만든 색상 선택기로 변경',
      '모드·셰이더·모드팩 다운로드 진행률을 상단에 표시',
      '다운로드 센터 진행 막대를 파란색으로 변경',
      '앱 내 업데이트의 잘못된 "중단됨" 표시와 버전 표기 오류 수정',
    ],
  },
  {
    lang: 'lzh',
    title: 'Crystal v1.2.2',
    items: [
      '新水晶藍淺色之題，預設易以眾色',
      '頂欄隨主色，主色與頂欄之色皆可自定，取色之器亦自繪',
      '下載模組、光影、整合包時，進度見於頂欄',
      '下載中心之進度條改為藍色',
      '修應用內更新誤報「卡住」及版本號之誤',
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