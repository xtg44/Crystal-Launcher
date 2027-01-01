<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { getConfig, saveConfig, getJavaPaths, getAppVersion, listAiModels, importBackgroundMedia, removeBackgroundImage, downloadFile, listenDownloadFileProgress, saveOfflineSkin, saveCslLocalSkin, uploadMinecraftSkin, clearOfflineSkin, resetMinecraftSkin, getCrystalAccount, crystalLogin, crystalLogout, setCloudSync, syncPlaytimeNow, openUrl } from '../utils/tauri.ts'
import type { CrystalAccount } from '../utils/tauri.ts'
import { useI18n } from 'vue-i18n'
import { resolveLocale, applyLocale } from '../i18n/index.ts'
import { toast } from '../utils/toast.ts'
import { triggerEasterEgg } from '../utils/dev.ts'
import { convertFileSrc } from '@tauri-apps/api/core'
import AppSelect from './AppSelect.vue'
import ColorPicker from './ColorPicker.vue'
import steveAvatar from '../assets/icons/steve.png'

const { t } = useI18n()

const emit = defineEmits<{
  (e: 'theme-change', theme: string): void
  (e: 'header-color-change', color: string | null): void
  (e: 'dark-mode-change', enabled: boolean): void
  (e: 'sidebar-change'): void
  (e: 'blur-change', blur: number): void
  (e: 'bg-muted-change', muted: boolean): void
  (e: 'bg-pause-on-blur-change', pause: boolean): void
}>()

const props = defineProps<{
  darkMode?: boolean
  /** 自定义标题栏颜色；null = 跟随主题 */
  headerColor?: string | null
  /** 标题栏跟随主题时实际用的颜色（由 App 按当前主题算好），用于色块预览实时跟随 */
  headerPreviewColor?: string
  /** 当前背景的媒体类型，用于决定要不要显示「仅视频可用」的选项 */
  bgMediaKind?: 'none' | 'image' | 'video'
  bgMuted?: boolean
  bgPauseOnBlur?: boolean
}>()

const javaPath = ref('')
const gameDir = ref('')
const autoUpdate = ref(true)
const SIDEBAR_KEYS = ['home', 'version', 'download', 'terracotta', 'music', 'ai', 'pluginCenter', 'settings'] as const
const sidebarVisible = ref<Record<string, boolean>>({})
const javaArgs = ref('')
const selectedTheme = ref('#FFFFFF')
const selectedHeaderColor = ref('#698FC2')
const headerFollowTheme = ref(false)

// ===== Minecraft 皮肤 =====
const msUuid = ref('')
const preferOffline = ref(false)
const offlineSkinPath = ref('')
const skinFilePath = ref('')
const skinVariant = ref<'classic' | 'slim'>('classic')
const skinUploading = ref(false)
const skinResetting = ref(false)
const skinError = ref('')
const writeCslSkin = ref(true)
const skinBust = ref(Date.now())
const skinIsOnline = computed(() => !!msUuid.value && !preferOffline.value)
const skinVariantOptions = computed(() => [
  { value: 'classic', label: t('settings.skinClassic') },
  { value: 'slim', label: t('settings.skinSlim') },
])
const skinPreviewUrl = computed(() => {
  if (skinFilePath.value) return convertFileSrc(skinFilePath.value)
  if (msUuid.value && !preferOffline.value) {
    return `https://visage.surgeplay.com/face/128/${msUuid.value}?t=${skinBust.value}`
  }
  if (offlineSkinPath.value) return convertFileSrc(offlineSkinPath.value)
  return steveAvatar
})
const skinFileName = computed(() => {
  if (!skinFilePath.value) return ''
  const parts = skinFilePath.value.split(/[\\/]/)
  return parts[parts.length - 1] || skinFilePath.value
})
const customBackground = ref<string | null>(null)
const customBgPreviewUrl = computed(() => {
  const bg = customBackground.value
  if (!bg || bg.startsWith('#')) return ''
  if (bg.startsWith('data:')) return bg
  return convertFileSrc(bg)
})
const bgBlur = ref(Number(localStorage.getItem('lumia-bg-blur')) || 0)
const bgPicking = ref(false)

/** 系统文件选择器的扩展名白名单（需与后端 import_background_media 的白名单一致） */
const BACKGROUND_EXTENSIONS = [
  'png', 'jpg', 'jpeg', 'webp', 'bmp', 'avif',
  'gif',
  'mp4', 'm4v', 'mov', 'webm', 'ogv', 'mkv',
]

/** 预览是不是视频（GIF 归图片，<img> 自己会动，不需要 <video>） */
const customBgIsVideo = computed(() => props.bgMediaKind === 'video')

// 工具箱 - 下载器
const dlUrl = ref('')
const dlSavePath = ref('')
const dlProgress = ref(0)
const dlStage = ref('')
const dlDownloading = ref(false)
const dlTotal = ref(0)
const dlDownloaded = ref(0)
const dlSuccess = ref(false)
const showSponsor = ref(false)
let dlUnlisten: (() => void) | null = null
const availableJavaPaths = ref<string[]>([])

function extractFilenameFromUrl(rawUrl: string): string {
  try {
    let url = rawUrl.trim()
    // 去掉 query 参数和 hash
    const qIdx = url.indexOf('?')
    const hIdx = url.indexOf('#')
    let end = url.length
    if (qIdx !== -1) end = Math.min(end, qIdx)
    if (hIdx !== -1) end = Math.min(end, hIdx)
    url = url.substring(0, end)
    // 取最后一个 / 之后的部分
    const name = url.split('/').pop() || 'download'
    // URL 解码（%20 → 空格，%E4%B8%AD → 中文）
    return decodeURIComponent(name)
  } catch {
    return 'download'
  }
}
/** 语言偏好：auto（跟随系统）/ zh-CN / en / ja */
const language = ref('auto')

const languageOptions = computed(() => [
  { value: 'auto', label: t('settings.languageAuto') },
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文（台灣）' },
  { value: 'zh-HK', label: '繁體中文（香港）' },
  { value: 'lzh', label: '文言（華夏）' },
  { value: 'en', label: 'English' },
  { value: 'en-flip', label: 'ɥsᴉlƃuƎ' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
  { value: 'fr', label: 'Français' },
])
/** AI 提供商预设：baseUrl 为 OpenAI 兼容 API 地址（不含 /chat/completions 后缀），model 为默认模型 */
interface AiProviderPreset {
  value: string
  label: string
  baseUrl: string
  model: string
}

const AI_PROVIDERS: AiProviderPreset[] = [
  { value: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' },
  { value: 'siliconflow', label: '硅基流动 SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
  { value: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { value: 'anthropic', label: 'Anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5' },
  { value: 'volcano', label: '火山方舟 Volcengine Ark', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-2-1-pro-260628' },
  { value: 'zai', label: 'z.ai / 智谱 GLM', baseUrl: 'https://api.z.ai/api/paas/v4', model: 'glm-4.7' },
  { value: 'qwen', label: '通义千问 Qwen', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { value: 'moonshot', label: '月之暗面 Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
]

/** AI 助手配置 */
const aiBaseUrl = ref('')
const aiApiKey = ref('')
const aiModel = ref('')
const aiEnabled = ref(false)
const aiThinking = ref(true)
/** 当前选择的提供商标识（自定义时用户可自由编辑地址/模型） */
const aiProvider = ref('deepseek')
/** 从提供商拉取到的可用模型列表（供点击回填） */
const aiModels = ref<string[]>([])
const aiModelsLoading = ref(false)
const appVersion = ref('')
const devClickCount = ref(0)
let devClickTimer: ReturnType<typeof setTimeout> | null = null

// 浅色系 + 水晶蓝：避免大面积深色，让整体观感更轻
const themes = [
  '#FFFFFF', // 纯白
  '#D4DEE3', // 雾蓝
  '#C9E8DD', // 薄荷
  '#D8D5F0', // 淡紫
  '#F3D9C6', // 蜜桃
  '#F0D2DD', // 浅玫
  '#EFE5C8', // 沙金
  '#D9E7CF', // 鼠尾草
  '#D8E1EA', // 雾灰
]

async function loadConfig() {
  try {
    const config = await getConfig()
    javaPath.value = config.java_path || '/usr/bin/java'
    gameDir.value = config.game_dir || ''
    language.value = (config.language as string) || 'auto'
    aiBaseUrl.value = (config.ai_base_url as string) || ''
    aiApiKey.value = (config.ai_api_key as string) || ''
    aiModel.value = (config.ai_model as string) || ''
    aiProvider.value = (config.ai_provider as string) || matchAiProvider(aiBaseUrl.value)
    aiEnabled.value = config.ai_enabled === true
    aiThinking.value = config.ai_thinking !== false
    autoUpdate.value = config.auto_update !== false
    javaArgs.value = (config.java_args as string) || ''
    msUuid.value = (config.ms_uuid as string) || ''
    preferOffline.value = config.prefer_offline === true
    offlineSkinPath.value = (config.offline_skin_path as string) || ''
    sidebarVisible.value = (config.sidebar_visible as Record<string, boolean>) || {}
    // 恢复自定义背景/主题色
    const tc = (config.theme_color as string) || ''
    if (tc && !tc.startsWith('#')) {
      customBackground.value = tc
    } else if (tc && tc !== '#D4DEE3' && tc !== '#EEF7FD' && tc !== '#D6EDFA' && tc !== '#B7DBF0' && tc !== '#C9DCE7') {
      selectedTheme.value = tc
    } else if (tc) {
      selectedTheme.value = '#FFFFFF'
    }
    const hc = (config.header_color as string) || ''
    if (hc) selectedHeaderColor.value = hc
  } catch (err) {
    console.error('加载配置失败:', err)
  }
}

/** 提供商下拉选项（品牌名保持原样，自定义项走 i18n） */
const aiProviderOptions = computed(() => [
  ...AI_PROVIDERS.map((p) => ({ value: p.value, label: p.label })),
  { value: 'custom', label: t('ai.customProvider') },
])

function normalizeUrl(u: string): string {
  return u.trim().replace(/\/+$/, '')
}

/** 根据已保存的 API 地址反推提供商（无法匹配则视为自定义） */
function matchAiProvider(url: string): string {
  const norm = normalizeUrl(url)
  return AI_PROVIDERS.find((p) => normalizeUrl(p.baseUrl) === norm)?.value ?? 'custom'
}

/** 选择提供商时自动填入对应 API 地址与默认模型（自定义则保留当前内容供手工编辑） */
function selectProvider(value: string) {
  aiModels.value = []
  const preset = AI_PROVIDERS.find((p) => p.value === value)
  if (preset) {
    aiBaseUrl.value = preset.baseUrl
    aiModel.value = preset.model
  }
}

/** 询问当前提供商，拉取可用模型列表（结果以可点击芯片展示，不强制覆盖已填模型） */
async function fetchAiModels() {
  if (aiModelsLoading.value) return
  aiModelsLoading.value = true
  aiModels.value = []
  try {
    const res = await listAiModels(aiBaseUrl.value.trim(), aiApiKey.value.trim(), aiProvider.value)
    aiModels.value = res.models || []
    if (aiModels.value.length === 0) {
      toast(t('ai.modelsEmpty'), 'info')
    }
  } catch (err) {
    toast(t('ai.fetchFailed', { msg: String(err) }), 'error')
  } finally {
    aiModelsLoading.value = false
  }
}

async function loadJavaPaths() {
  try {
    availableJavaPaths.value = await getJavaPaths()
  } catch (err) {
    console.error('扫描 Java 失败:', err)
  }
}

async function saveJavaPath() {
  try {
    const config = await getConfig()
    config.java_path = javaPath.value
    await saveConfig(config)
    toast(t('settings.javaPathSaved'), 'success')
  } catch (err) {
    toast(t('settings.saveFailed', { msg: String(err) }), 'error')
  }
}

async function saveGameDir() {
  try {
    const config = await getConfig()
    config.game_dir = gameDir.value.trim() ? gameDir.value.trim() : null
    await saveConfig(config)
    gameDir.value = config.game_dir || ''
    toast(t('settings.gameDirSaved'), 'success')
  } catch (err) {
    toast(t('settings.saveFailed', { msg: String(err) }), 'error')
  }
}

/** 保存更新相关的三个开关（静默失败，不打扰用户） */
async function saveAutoUpdate() {
  try {
    const config = await getConfig()
    config.auto_update = autoUpdate.value
    await saveConfig(config)
  } catch {
    // 静默失败
  }
}

async function saveSidebarVisibility() {
  try {
    const config = await getConfig()
    config.sidebar_visible = sidebarVisible.value
    await saveConfig(config)
    emit('sidebar-change')
  } catch {
    // 静默失败
  }
}

/** 保存自定义 Java 启动参数 */
async function saveJavaArgs() {
  try {
    const config = await getConfig()
    config.java_args = javaArgs.value.trim()
    await saveConfig(config)
    toast(t('settings.javaArgsSaved'), 'success')
  } catch (err) {
    toast(t('settings.saveFailed', { msg: String(err) }), 'error')
  }
}

/** 保存语言偏好并立即生效（auto 时按系统语言解析） */
async function saveLanguage() {
  try {
    const config = await getConfig()
    config.language = language.value
    await saveConfig(config)
    const sys = navigator.language || navigator.languages?.[0] || 'en'
    applyLocale(resolveLocale(language.value, sys))
  } catch (err) {
    toast(t('settings.saveFailed', { msg: String(err) }), 'error')
  }
}

/** 只保存 AI 开关：避免用户还没填完 Key/模型时误覆盖已有配置 */
async function saveAiFlags() {
  try {
    const config = await getConfig()
    config.ai_enabled = aiEnabled.value
    config.ai_thinking = aiThinking.value
    await saveConfig(config)
  } catch {
    // 静默失败
  }
}

/** 保存 AI 助手配置 */
async function saveAiConfig() {
  try {
    const config = await getConfig()
    config.ai_base_url = aiBaseUrl.value.trim()
    config.ai_api_key = aiApiKey.value.trim()
    config.ai_model = aiModel.value.trim()
    config.ai_provider = aiProvider.value
    config.ai_enabled = aiEnabled.value
    config.ai_thinking = aiThinking.value
    await saveConfig(config)
    toast(t('ai.saved'), 'success')
  } catch (err) {
    toast(t('settings.saveFailed', { msg: String(err) }), 'error')
  }
}

const applyThemeColor = async (color: string) => {
  if (customBackground.value) {
    try {
      await removeBackgroundImage(customBackground.value)
    } catch {}
  }
  selectedTheme.value = color
  customBackground.value = null
  emit('theme-change', color)
}

const handleThemeSelect = async (color: string) => {
  await applyThemeColor(color)
}

const onBodyColorPicked = (color: string) => {
  if (customBackground.value) {
    const old = customBackground.value
    customBackground.value = null
    void removeBackgroundImage(old).catch(() => {})
  }
  selectedTheme.value = color
  emit('theme-change', color)
}

const resetThemeColor = async () => {
  await applyThemeColor('#FFFFFF')
}

const onHeaderColorPicked = (color: string) => {
  selectedHeaderColor.value = color
  headerFollowTheme.value = false
  emit('header-color-change', color)
}

const onHeaderFollowChange = () => {
  emit('header-color-change', headerFollowTheme.value ? null : selectedHeaderColor.value)
}

// ===== Minecraft 皮肤操作 =====
async function pickSkin() {
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const selected = await open({
      multiple: false,
      filters: [{ name: 'PNG', extensions: ['png'] }],
    })
    if (typeof selected === 'string' && selected) {
      skinFilePath.value = selected
      skinError.value = ''
    }
  } catch (err) {
    skinError.value = err instanceof Error ? err.message : String(err)
  }
}

async function applySkin() {
  if (!skinFilePath.value || skinUploading.value) return
  skinUploading.value = true
  skinError.value = ''
  try {
    if (skinIsOnline.value) {
      await uploadMinecraftSkin(skinFilePath.value, skinVariant.value)
      toast(t('settings.skinUploaded'), 'success')
    } else {
      const dest = await saveOfflineSkin(skinFilePath.value)
      const config = await getConfig()
      config.offline_skin_path = dest
      await saveConfig(config)
      offlineSkinPath.value = dest
      let cslCount = 0
      if (writeCslSkin.value) {
        try {
          cslCount = await saveCslLocalSkin(dest)
          if (cslCount === 0) {
            skinError.value = t('settings.skinCslNone')
          }
        } catch (err) {
          skinError.value = err instanceof Error ? err.message : String(err)
        }
      }
      toast(cslCount > 0 ? t('settings.skinSavedCsl', { count: cslCount }) : t('settings.skinSaved'), 'success')
    }
    skinBust.value = Date.now()
    window.dispatchEvent(new CustomEvent('crystal-skin-updated'))
    skinFilePath.value = ''
  } catch (err) {
    skinError.value = err instanceof Error ? err.message : String(err)
  } finally {
    skinUploading.value = false
  }
}

async function resetSkin() {
  if (skinUploading.value || skinResetting.value) return
  skinResetting.value = true
  skinError.value = ''
  try {
    if (skinIsOnline.value) {
      await resetMinecraftSkin()
    } else {
      await clearOfflineSkin()
      const config = await getConfig()
      config.offline_skin_path = null
      await saveConfig(config)
      offlineSkinPath.value = ''
    }
    skinFilePath.value = ''
    skinBust.value = Date.now()
    window.dispatchEvent(new CustomEvent('crystal-skin-updated'))
    toast(t('settings.skinResetDone'), 'success')
  } catch (err) {
    skinError.value = err instanceof Error ? err.message : String(err)
  } finally {
    skinResetting.value = false
  }
}

/**
 * 挑一个背景媒体文件（图片 / GIF / 视频）。
 *
 * 走「系统选择器拿路径 → 后端复制」而不是 <input type="file"> + FileReader：
 * 后者要把整个文件读成 base64（体积膨胀 33%）再塞进 IPC，几百 MB 的视频必然把 webview 卡死。
 */
const pickBackgroundMedia = async () => {
  if (bgPicking.value) return
  bgPicking.value = true
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const selected = await open({
      multiple: false,
      filters: [{ name: t('settings.bgMediaFilter'), extensions: BACKGROUND_EXTENSIONS }],
    })
    if (!selected || Array.isArray(selected)) return
    const savedPath = await importBackgroundMedia(selected)
    customBackground.value = savedPath
    emit('theme-change', savedPath)
  } catch (err) {
    toast(t('settings.saveFailed', { msg: String(err) }), 'error')
  } finally {
    bgPicking.value = false
  }
}

const removeCustomBackground = async () => {
  if (customBackground.value) {
    try {
      await removeBackgroundImage(customBackground.value)
    } catch {}
  }
  customBackground.value = null
  selectedTheme.value = '#ffffff'
  emit('theme-change', '#ffffff')
}

// ===== Crystal 账号与游玩数据云同步 =====
const account = ref<CrystalAccount | null>(null)
const accountEmail = ref('')
const accountPassword = ref('')
const accountBusy = ref(false)
const accountError = ref('')
const cloudSyncBusy = ref(false)
/** 断网时登录与同步都不可用 */
const netOnline = ref(navigator.onLine !== false)

function onNetChange() {
  netOnline.value = navigator.onLine !== false
  if (!netOnline.value) accountError.value = t('settings.accountOffline')
}

async function loadAccount() {
  try {
    account.value = await getCrystalAccount()
  } catch (err) {
    console.error('读取 Crystal 账号失败:', err)
  }
}

async function loginAccount() {
  if (accountBusy.value) return
  accountError.value = ''
  if (!netOnline.value) {
    accountError.value = t('settings.accountOffline')
    return
  }
  if (!accountEmail.value.trim() || !accountPassword.value) {
    accountError.value = t('settings.accountEmpty')
    return
  }
  accountBusy.value = true
  try {
    account.value = await crystalLogin(accountEmail.value.trim(), accountPassword.value)
    accountPassword.value = ''
    toast(t('settings.accountLoginDone', { name: account.value.username }), 'success')
    // 登录前就开着同步偏好的话，登录成功后立刻补推一次
    if (account.value.cloudSync) {
      try {
        await syncPlaytimeNow()
      } catch {
        /* 网络问题：开关保持开启，用户可再点「立即同步」 */
      }
    }
  } catch (err) {
    accountError.value = String(err)
  } finally {
    accountBusy.value = false
  }
}

async function logoutAccount() {
  if (accountBusy.value) return
  accountBusy.value = true
  try {
    await crystalLogout()
    account.value = null
    accountError.value = ''
    toast(t('settings.accountLoggedOut'), 'success')
  } catch (err) {
    toast(String(err), 'error')
  } finally {
    accountBusy.value = false
  }
}

async function toggleCloudSync(e: Event) {
  const el = e.target as HTMLInputElement
  const want = el.checked
  if (!account.value) return
  cloudSyncBusy.value = true
  try {
    await setCloudSync(want)
    account.value = { ...account.value, cloudSync: want }
    if (want) toast(t('settings.cloudSyncOn'), 'success')
  } catch (err) {
    // 开关本身已经写进配置了（开启时同步失败不该回滚），错误照实提示
    account.value = { ...account.value, cloudSync: want }
    toast(String(err), 'error')
  } finally {
    cloudSyncBusy.value = false
  }
}

async function syncNow() {
  if (cloudSyncBusy.value) return
  cloudSyncBusy.value = true
  try {
    const r = await syncPlaytimeNow()
    toast(t('settings.cloudSyncDone', { n: r.versions }), 'success')
  } catch (err) {
    toast(String(err), 'error')
  } finally {
    cloudSyncBusy.value = false
  }
}

function openSiteRegister() {
  openUrl('https://crystallauncher.cn/')
}

onMounted(() => {
  loadConfig()
  loadJavaPaths()
  loadVersion()
  loadAccount()
  window.addEventListener('online', onNetChange)
  window.addEventListener('offline', onNetChange)
})

onUnmounted(() => {
  window.removeEventListener('online', onNetChange)
  window.removeEventListener('offline', onNetChange)
})

// 下载器方法
async function browseSavePath() {
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const folder = await open({
      directory: true,
      title: t('settings.downloaderSavePath'),
    })
    if (folder) {
      const filename = extractFilenameFromUrl(dlUrl.value) || 'download'
      dlSavePath.value = folder + (folder.endsWith('/') || folder.endsWith('\\') ? '' : '/') + filename
    }
  } catch {}
}

async function startFileDownload() {
  if (!dlUrl.value.trim()) {
    toast(t('settings.downloaderUrl'), 'info')
    return
  }
  if (!dlSavePath.value.trim()) {
    toast(t('settings.downloaderSavePath'), 'info')
    return
  }

  // 自动清理文件名中的 query 参数（如 ?x-oss-process=...）
  const cleanPath = dlSavePath.value.replace(/\?.*$/, '')
  if (cleanPath !== dlSavePath.value) {
    dlSavePath.value = cleanPath
  }

  dlDownloading.value = true
  dlProgress.value = 0
  dlStage.value = ''
  dlTotal.value = 0
  dlDownloaded.value = 0
  dlSuccess.value = false

  dlUnlisten = await listenDownloadFileProgress((payload: any) => {
    if (payload.stage) {
      dlStage.value = payload.stage
    }
    if (payload.progress !== undefined) {
      dlProgress.value = payload.progress
    }
    if (payload.total) {
      dlTotal.value = payload.total
    }
    if (payload.downloaded) {
      dlDownloaded.value += payload.downloaded
      if (dlTotal.value > 0) {
        dlProgress.value = Math.round((dlDownloaded.value / dlTotal.value) * 100)
      }
    }
  })

  try {
    await downloadFile(dlUrl.value.trim(), dlSavePath.value.trim())
    dlProgress.value = 100
    dlStage.value = ''
    dlSuccess.value = true
    toast(t('settings.downloaderComplete', { path: dlSavePath.value }), 'success')
  } catch (err) {
    toast(t('settings.downloaderFailed'), 'error')
  } finally {
    dlDownloading.value = false
    if (dlUnlisten) {
      dlUnlisten()
      dlUnlisten = null
    }
  }
}

async function openDownloadFolder() {
  if (!dlSavePath.value) return
  try {
    const { openPath } = await import('@tauri-apps/plugin-opener')
    const { dirname } = await import('@tauri-apps/api/path')
    const folder = await dirname(dlSavePath.value)
    await openPath(folder || dlSavePath.value)
  } catch {}
}

async function loadVersion() {
  try {
    appVersion.value = formatAppVersion(await getAppVersion())
  } catch {
    appVersion.value = 'v1.0'
  }
}

/** 语义化版本号 (1.0.0-rc.1) → 展示文本 (v1.0 RC 1) */
function formatAppVersion(v: string): string {
  const m = v.match(/^(\d+)\.(\d+)\.(\d+)(?:-([a-zA-Z]+)\.?(\d+))?$/)
  if (!m) return v
  const [, major, minor, , tag, tagNum] = m
  const base = `v${major}.${minor}`
  // RC 用大写（与官网 latest 的写法保持一致），beta 保持小写
  if (tag) return `${base} ${tag.toLowerCase() === 'rc' ? 'RC' : tag} ${tagNum}`
  return base
}

function onBgBlurChange(e: Event) {
  const val = Number((e.target as HTMLInputElement).value)
  bgBlur.value = val
  localStorage.setItem('lumia-bg-blur', String(val))
  emit('blur-change', val)
}

// 彩蛋：按住 Shift 连点版本号 10 次
const DEV_CLICKS_NEEDED = 10

function handleVersionClick(e: MouseEvent) {
  if (!e.shiftKey) {
    devClickCount.value = 0
    return
  }
  devClickCount.value++
  if (devClickTimer) clearTimeout(devClickTimer)
  if (devClickCount.value >= DEV_CLICKS_NEEDED) {
    devClickCount.value = 0
    triggerEasterEgg()
    toast('Never Gonna Give You Up!')
  }
  devClickTimer = setTimeout(() => {
    devClickCount.value = 0
  }, 3000)
}
</script>

<template>
  <div class="settings-content">
    <div class="settings-section">
      <div class="section-title">{{ t('settings.theme') }}</div>

      <div class="setting-card">
        <div class="setting-label">{{ t('settings.chooseColor') }}</div>
        <div class="color-grid">
          <button
            v-for="color in themes"
            :key="color"
            :class="['color-btn', { active: selectedTheme === color && !customBackground }]"
            @click="handleThemeSelect(color)"
            :style="{ background: color }"
          ></button>
        </div>
      </div>

      <div class="setting-card">
        <div class="setting-label">{{ t('settings.customColor') }}</div>

        <div class="custom-color-block">
          <div class="custom-color-title">{{ t('settings.themeBackground') }}</div>
          <div class="color-custom-row">
            <ColorPicker
              :model-value="customBackground ? '#D4DEE3' : selectedTheme"
              :aria-label="t('settings.themeBackground')"
              @update:model-value="onBodyColorPicked"
            />
            <span class="color-code">{{ customBackground ? t('settings.customBg') : selectedTheme }}</span>
            <button class="color-reset-btn" @click="resetThemeColor">{{ t('settings.reset') }}</button>
          </div>
        </div>

        <div class="custom-divider"></div>

        <div class="custom-color-block">
          <div class="custom-color-title">{{ t('settings.titleBarColor') }}</div>
          <div class="color-custom-row">
            <ColorPicker
              :model-value="headerFollowTheme ? (headerPreviewColor || selectedHeaderColor) : selectedHeaderColor"
              :disabled="headerFollowTheme"
              :aria-label="t('settings.titleBarColor')"
              @update:model-value="onHeaderColorPicked"
            />
            <span class="color-code">{{ headerFollowTheme ? t('settings.followTheme') : selectedHeaderColor }}</span>
            <label class="follow-toggle">
              <input type="checkbox" v-model="headerFollowTheme" @change="onHeaderFollowChange" />
              <span>{{ t('settings.followTheme') }}</span>
            </label>
          </div>
        </div>
      </div>

      <div class="setting-card">
        <label class="toggle-switch full">
          <input
            type="checkbox"
            :checked="!!props.darkMode"
            @change="(e) => emit('dark-mode-change', (e.target as HTMLInputElement).checked)"
          />
          <span class="slider"></span>
          <span class="toggle-label">{{ t('settings.darkMode') }}</span>
        </label>
      </div>

      <div class="setting-card">
        <div class="setting-label">{{ t('settings.customBg') }}</div>
        <div class="custom-bg-area">
          <div v-if="customBackground" class="bg-preview">
            <video
              v-if="customBgIsVideo"
              :src="customBgPreviewUrl"
              class="bg-image"
              muted
              loop
              playsinline
              autoplay
            ></video>
            <img v-else :src="customBgPreviewUrl" :alt="t('settings.customBg')" class="bg-image" />
            <button class="remove-bg-btn" @click="removeCustomBackground">{{ t('settings.remove') }}</button>
          </div>
          <button v-else type="button" class="upload-btn" :disabled="bgPicking" @click="pickBackgroundMedia">
            <span class="upload-icon">+</span>
            <span class="upload-text">{{ bgPicking ? t('settings.bgImporting') : t('settings.uploadMedia') }}</span>
            <span class="upload-hint">{{ t('settings.uploadMediaHint') }}</span>
          </button>
        </div>
        <div v-if="customBackground" class="blur-slider-row">
          <span class="setting-label">{{ t('settings.bgBlur') }}</span>
          <input
            type="range"
            min="0"
            max="20"
            :value="bgBlur"
            @input="onBgBlurChange"
            class="blur-range"
          />
          <span class="blur-value">{{ bgBlur }}px</span>
        </div>
        <div v-if="customBackground" class="setting-hint">{{ t('settings.bgReadabilityHint') }}</div>
      </div>

      <!-- 静音/失焦暂停只对视频背景有意义，图片与 GIF 不显示 -->
      <div v-if="customBackground && customBgIsVideo" class="setting-card">
        <label class="toggle-switch full">
          <input
            type="checkbox"
            :checked="!!props.bgMuted"
            @change="(e) => emit('bg-muted-change', (e.target as HTMLInputElement).checked)"
          />
          <span class="slider"></span>
          <span class="toggle-label">{{ t('settings.bgMuted') }}</span>
        </label>
      </div>

      <div v-if="customBackground && customBgIsVideo" class="setting-card">
        <label class="toggle-switch full">
          <input
            type="checkbox"
            :checked="!!props.bgPauseOnBlur"
            @change="(e) => emit('bg-pause-on-blur-change', (e.target as HTMLInputElement).checked)"
          />
          <span class="slider"></span>
          <span class="toggle-label">{{ t('settings.bgPauseOnBlur') }}</span>
        </label>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">{{ t('settings.game') }}</div>

      <div class="setting-card">
        <div class="setting-label">{{ t('settings.javaPath') }}</div>
        <div class="setting-row">
          <input type="text" v-model="javaPath" class="setting-input" />
          <button class="browse-btn" @click="saveJavaPath">{{ t('common.save') }}</button>
        </div>
        <div v-if="availableJavaPaths.length" class="java-suggestions">
          <span class="suggestion-label">{{ t('settings.detectedJava') }}</span>
          <button
            v-for="path in availableJavaPaths"
            :key="path"
            class="suggestion-btn"
            @click="javaPath = path; saveJavaPath()"
          >
            {{ path }}
          </button>
        </div>
      </div>

      <div class="setting-card">
        <div class="setting-label">{{ t('settings.gameDir') }}</div>
        <div class="setting-row">
          <input type="text" v-model="gameDir" class="setting-input" :placeholder="t('settings.gameDirPlaceholder')" />
          <button class="browse-btn" @click="saveGameDir">{{ t('common.save') }}</button>
        </div>
        <div class="setting-hint">{{ t('settings.gameDirHint') }}</div>
      </div>

    </div>

    <div class="settings-section">
      <div class="section-title">{{ t('settings.minecraftSkin') }}</div>

      <div class="setting-card">
        <div class="skin-row">
          <img :src="skinPreviewUrl" class="skin-preview" alt="skin" />
          <div class="skin-controls">
            <div class="skin-actions">
              <button class="browse-btn" @click="pickSkin">{{ t('settings.chooseSkin') }}</button>
              <AppSelect
                v-if="skinIsOnline"
                v-model="skinVariant"
                :options="skinVariantOptions"
              />
              <button
                class="browse-btn skin-apply"
                :disabled="!skinFilePath || skinUploading"
                @click="applySkin"
              >
                {{ skinUploading ? t('settings.skinUploading') : t('settings.applySkin') }}
              </button>
              <button
                class="browse-btn"
                :disabled="skinUploading || skinResetting"
                @click="resetSkin"
              >
                {{ skinResetting ? t('settings.skinResetting') : t('settings.skinReset') }}
              </button>
            </div>
            <div v-if="!skinIsOnline" class="skin-patch">
              <label class="skin-patch-toggle">
                <input type="checkbox" v-model="writeCslSkin" />
                <span>{{ t('settings.skinPatchWrite') }}</span>
              </label>
            </div>
            <div v-if="skinFileName" class="setting-hint">{{ skinFileName }}</div>
            <div v-if="skinError" class="skin-error">{{ skinError }}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">{{ t('settings.crystalAccount') }}</div>

      <!-- 未登录：邮箱 + 密码，直接复用官网账号 -->
      <div v-if="!account" class="setting-card">
        <div class="setting-hint account-intro">{{ t('settings.accountIntro') }}</div>
        <div class="setting-row">
          <input
            class="setting-input"
            type="email"
            v-model="accountEmail"
            :placeholder="t('settings.accountEmail')"
            autocomplete="username"
            spellcheck="false"
          />
        </div>
        <div class="setting-row" style="margin-top: 8px">
          <input
            class="setting-input"
            type="password"
            v-model="accountPassword"
            :placeholder="t('settings.accountPassword')"
            autocomplete="current-password"
            @keyup.enter="loginAccount"
          />
        </div>
        <div v-if="!netOnline" class="setting-hint account-offline">{{ t('settings.accountOffline') }}</div>
        <div v-if="accountError" class="skin-error">{{ accountError }}</div>
        <div class="setting-row account-actions">
          <button class="link-btn" @click="openSiteRegister">{{ t('settings.accountRegisterHint') }}</button>
          <button class="browse-btn" :disabled="accountBusy || !netOnline" @click="loginAccount">
            {{ accountBusy ? t('settings.accountLoggingIn') : t('settings.accountLogin') }}
          </button>
        </div>
      </div>

      <!-- 已登录 -->
      <div v-else class="setting-card">
        <div class="account-row">
          <div class="account-id">
            <div class="account-name">{{ account.username }}</div>
            <div class="account-email">{{ account.email }}</div>
          </div>
          <button class="browse-btn" :disabled="accountBusy" @click="logoutAccount">
            {{ t('settings.accountLogout') }}
          </button>
        </div>
      </div>

      <!-- 云同步：未登录时不可用 -->
      <div class="setting-card">
        <label class="toggle-switch full" :class="{ locked: !account }">
          <input
            type="checkbox"
            :checked="account?.cloudSync === true"
            :disabled="!account || cloudSyncBusy"
            @change="toggleCloudSync"
          />
          <span class="slider"></span>
          <span class="toggle-label">{{ t('settings.cloudSync') }}</span>
        </label>
        <div class="setting-hint">{{ account ? t('settings.cloudSyncHint') : t('settings.cloudSyncNeedLogin') }}</div>
        <div v-if="account" class="setting-row account-actions">
          <button class="browse-btn" :disabled="cloudSyncBusy || !netOnline" @click="syncNow">
            {{ t('settings.cloudSyncNow') }}
          </button>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">{{ t('settings.other') }}</div>

      <div class="setting-card">
        <div class="setting-label">{{ t('settings.language') }}</div>
        <div class="setting-row">
          <AppSelect v-model="language" :options="languageOptions" @change="saveLanguage" />
        </div>
      </div>

      <div class="setting-card">
        <label class="toggle-switch full">
          <input type="checkbox" v-model="autoUpdate" @change="saveAutoUpdate" />
          <span class="slider"></span>
          <span class="toggle-label">{{ t('settings.autoUpdate') }}</span>
        </label>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">{{ t('settings.sidebar') }}</div>

      <div class="setting-card sidebar-toggle-grid">
        <label
          v-for="key in SIDEBAR_KEYS"
          :key="key"
          class="toggle-switch"
          :class="{ locked: key === 'settings' }"
        >
          <input
            type="checkbox"
            :disabled="key === 'settings'"
            :checked="key === 'settings' ? true : sidebarVisible[key] !== false"
            @change="sidebarVisible[key] = ($event.target as HTMLInputElement).checked; saveSidebarVisibility()"
          />
          <span class="slider"></span>
          <span class="toggle-label">{{ t(`settings.sidebarItems.${key}`) }}</span>
        </label>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">{{ t('settings.advanced') }}</div>

      <div class="setting-card">
        <div class="setting-label">{{ t('settings.javaArgs') }}</div>
        <div class="setting-row">
          <textarea v-model="javaArgs" class="setting-input java-args-input" rows="3"
            :placeholder="t('settings.javaArgsPlaceholder')"></textarea>
        </div>
        <div class="setting-hint">{{ t('settings.javaArgsHint') }}</div>
        <div class="setting-row" style="margin-top: 10px; justify-content: flex-end">
          <button class="browse-btn" @click="saveJavaArgs">{{ t('common.save') }}</button>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">{{ t('ai.settings') }}</div>

      <div class="setting-card">
        <label class="toggle-switch full">
          <input type="checkbox" v-model="aiEnabled" @change="saveAiFlags" />
          <span class="slider"></span>
          <span class="toggle-label">{{ t('ai.enabled') }}</span>
        </label>
        <label class="toggle-switch full" style="margin-top: 10px">
          <input type="checkbox" v-model="aiThinking" @change="saveAiFlags" />
          <span class="slider"></span>
          <span class="toggle-label">{{ t('ai.thinking') }}</span>
        </label>
        <div class="setting-label" style="margin-top: 12px">{{ t('ai.provider') }}</div>
        <div class="setting-row">
          <AppSelect v-model="aiProvider" :options="aiProviderOptions" @change="selectProvider" />
        </div>
        <div class="setting-label" style="margin-top: 8px">{{ t('ai.baseUrl') }}</div>
        <div class="setting-row">
          <input type="text" v-model="aiBaseUrl" class="setting-input" placeholder="https://api.deepseek.com" />
        </div>
        <div class="setting-label" style="margin-top: 8px">{{ t('ai.apiKey') }}</div>
        <div class="setting-row">
          <input type="password" v-model="aiApiKey" class="setting-input" :placeholder="t('ai.apiKey')" />
        </div>
        <div class="setting-label" style="margin-top: 8px">{{ t('ai.model') }}</div>
        <div class="setting-row">
          <input type="text" v-model="aiModel" class="setting-input" placeholder="deepseek-chat" />
          <button class="browse-btn" :disabled="aiModelsLoading" @click="fetchAiModels">
            {{ aiModelsLoading ? t('ai.fetching') : t('ai.fetchModels') }}
          </button>
        </div>
        <div v-if="aiModels.length" class="java-suggestions">
          <span class="suggestion-label">{{ t('ai.availableModels') }}</span>
          <button
            v-for="m in aiModels"
            :key="m"
            class="suggestion-btn"
            :class="{ active: aiModel === m }"
            @click="aiModel = m"
          >
            {{ m }}
          </button>
        </div>
        <div class="setting-hint">{{ t('ai.settingsHint') }}</div>
        <div class="setting-row" style="margin-top: 10px; justify-content: flex-end">
          <button class="browse-btn" @click="saveAiConfig">{{ t('common.save') }}</button>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">{{ t('settings.toolbox') }}</div>

      <div class="setting-card">
        <div class="setting-label">{{ t('settings.downloader') }}</div>
        <div class="setting-label" style="margin-top: 8px">{{ t('settings.downloaderUrl') }}</div>
        <div class="setting-row">
          <input type="text" v-model="dlUrl" class="setting-input" :placeholder="t('settings.downloaderUrlPlaceholder')" :disabled="dlDownloading" />
        </div>
        <div class="setting-label" style="margin-top: 8px">{{ t('settings.downloaderSavePath') }}</div>
        <div class="setting-row">
          <input type="text" v-model="dlSavePath" class="setting-input" :placeholder="t('settings.downloaderSavePathPlaceholder')" :disabled="dlDownloading" />
          <button class="browse-btn" @click="browseSavePath" :disabled="dlDownloading">{{ t('settings.downloaderBrowse') }}</button>
        </div>
        <div class="setting-row" style="margin-top: 10px; justify-content: space-between; align-items: center">
          <button class="browse-btn" @click="startFileDownload" :disabled="dlDownloading">
            {{ dlDownloading ? t('settings.downloaderDownloading') : t('settings.downloaderStart') }}
          </button>
          <span v-if="dlDownloading && dlStage" class="dl-status">{{ dlStage }}</span>
        </div>
        <div v-if="dlDownloading && dlTotal > 0" class="dl-progress-bar" style="margin-top: 8px">
          <div class="dl-progress-fill" :style="{ width: dlProgress + '%' }"></div>
          <span class="dl-progress-text">{{ dlProgress }}%</span>
        </div>
        <div v-if="dlSuccess" class="setting-row" style="margin-top: 8px">
          <span class="dl-success-path">{{ dlSavePath }}</span>
          <button class="browse-btn" @click="openDownloadFolder">{{ t('settings.downloaderOpenFolder') }}</button>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">{{ t('settings.about') }}</div>

      <div class="setting-card">
        <div class="about-info">
          <span class="about-label">{{ t('settings.aboutVersion') }}</span>
          <span class="about-value" @click="handleVersionClick">{{ appVersion }}</span>
        </div>
        <div class="about-info">
          <span class="about-label">{{ t('settings.aboutAuthor') }}</span>
          <span class="about-value">小甜瓜</span>
        </div>
        <div class="about-info">
          <span class="about-label">{{ t('settings.aboutLicense') }}</span>
          <span class="about-value">MIT License</span>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <div class="setting-card" style="text-align: center; padding: 16px">
        <button class="sponsor-btn" @click="showSponsor = true">{{ t('settings.sponsor') }}</button>
      </div>
    </div>

    <Transition name="modal">
      <div v-if="showSponsor" class="sponsor-overlay" @click.self="showSponsor = false">
        <div class="sponsor-modal">
          <button class="sponsor-close" @click="showSponsor = false">✕</button>
          <h3 class="sponsor-title">{{ t('settings.sponsorTitle') }}</h3>
          <div class="sponsor-images">
            <div class="sponsor-item">
              <img src="@/assets/icons/WechatPay.JPG" alt="WeChat Pay" />
              <span>微信支付</span>
            </div>
            <div class="sponsor-item">
              <img src="@/assets/icons/Alipay.JPG" alt="Alipay" />
              <span>支付宝</span>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.settings-content {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 10px 17px;
  box-sizing: border-box;
  overflow-y: auto;
}
.settings-section {
  padding: 16px 0;
}
.section-title {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--label-color);
  margin-bottom: 12px;
  padding-left: 8px;
}
.setting-card {
  background: var(--card-bg);
  border-radius: 10px;
  padding: 12px 16px;
  margin-bottom: 8px;
}
.setting-label {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--label-color);
  margin-bottom: 8px;
}
.setting-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.setting-hint {
  margin-top: 8px;
  color: var(--label-color);
  font-size: 12px;
}
.setting-input {
  flex: 1;
  padding: 8px 12px;
  border: none;
  border-radius: 8px;
  background: var(--input-bg);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--text-color);
  outline: none;
  box-sizing: border-box;
}
.java-args-input {
  min-height: 76px;
  resize: vertical;
  font-family: 'SF Mono', Menlo, Consolas, 'Courier New', monospace;
  line-height: 1.5;
  white-space: pre;
}
.browse-btn {
  padding: 8px 16px;
  border: none;
  border-radius: 8px;
  background: var(--button-bg);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--text-color);
  cursor: pointer;
  transition: background-color 0.2s, transform 100ms ease;
}
.browse-btn:active {
  transform: scale(0.97);
  background-color: var(--button-active);
}
.skin-row {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}
.skin-preview {
  width: 84px;
  height: 84px;
  border-radius: 12px;
  object-fit: cover;
  image-rendering: pixelated;
  background: var(--button-bg);
  border: 1px solid var(--border-color);
  flex-shrink: 0;
}
.skin-controls {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.skin-hint {
  font-size: 12px;
  line-height: 1.5;
  color: var(--label-color);
}
.skin-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.skin-actions :deep(.app-select) {
  min-width: 120px;
}
.skin-apply:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.skin-patch {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.skin-patch-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-color);
  cursor: pointer;
}
.skin-patch-toggle input {
  accent-color: var(--accent-color);
}
.skin-error {
  font-size: 12px;
  color: #c0392b;
}

/* Crystal 账号 */
.account-intro {
  margin-top: 0;
  margin-bottom: 10px;
}
.account-offline {
  color: #c0392b;
}
.account-actions {
  margin-top: 10px;
  justify-content: space-between;
}
.account-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.account-id {
  min-width: 0;
}
.account-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-color);
}
.account-email {
  margin-top: 2px;
  font-size: 12px;
  color: var(--label-color);
  overflow-wrap: anywhere;
}
.link-btn {
  padding: 0;
  border: none;
  background: none;
  font-family: inherit;
  font-size: 12px;
  color: var(--accent-color);
  cursor: pointer;
}
.link-btn:hover {
  text-decoration: underline;
}
.color-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 8px;
}
.color-btn {
  width: 40px;
  height: 40px;
  border: 2px solid rgba(0, 0, 0, 0.1);
  border-radius: 8px;
  cursor: pointer;
  transition: transform 0.2s, border-color 0.2s;
  justify-self: center;
}
.color-btn:hover {
  transform: scale(1.1);
}
.color-btn.active {
  border-color: var(--text-color);
}
.custom-color-block {
  margin-bottom: 2px;
}
.custom-color-title {
  margin-bottom: 7px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-color);
}
.custom-divider {
  height: 1px;
  margin: 12px 0;
  background: var(--border-color);
}
.color-custom-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.color-code {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
  color: var(--label-color);
  min-width: 72px;
}
.color-reset-btn {
  margin-left: auto;
  padding: 5px 10px;
  border: 1px solid var(--border-color);
  border-radius: 7px;
  background: var(--button-bg);
  color: var(--text-color);
  font-size: 12px;
  cursor: pointer;
}
.color-reset-btn:hover {
  background: var(--button-active);
}
.follow-toggle {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--label-color);
  cursor: pointer;
  white-space: nowrap;
}
.follow-toggle input {
  accent-color: var(--accent-color);
}
.custom-bg-area {
  display: flex;
  flex-direction: column;
  align-items: center;
}
.bg-preview {
  position: relative;
  width: 100%;
  height: 100px;
  border-radius: 8px;
  overflow: hidden;
}
.bg-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.remove-bg-btn {
  position: absolute;
  top: 8px;
  right: 8px;
  padding: 4px 8px;
  border: none;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.5);
  color: #ffffff;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 0.2s;
}
.remove-bg-btn:hover {
  background: rgba(0, 0, 0, 0.7);
}
.blur-slider-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
}
.blur-slider-row .setting-label {
  flex-shrink: 0;
}
.blur-range {
  flex: 1;
  height: 4px;
  -webkit-appearance: none;
  appearance: none;
  background: var(--button-bg);
  border-radius: 2px;
  outline: none;
  cursor: pointer;
}
.blur-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--accent-color);
  cursor: pointer;
}
.blur-value {
  font-size: 12px;
  color: var(--label-color);
  min-width: 32px;
  text-align: right;
}
.upload-btn {
  width: 100%;
  height: 100px;
  border: 2px dashed var(--border-color);
  border-radius: 8px;
  /* 现在是 <button>，把浏览器默认外观清掉，保持原来 <label> 的观感 */
  background: transparent;
  font: inherit;
  color: inherit;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  transition: border-color 0.2s, background-color 0.2s;
}
.upload-btn:hover:not(:disabled) {
  border-color: var(--accent-color);
  background: rgba(0, 0, 0, 0.05);
}
.upload-btn:disabled {
  cursor: default;
  opacity: 0.6;
}
.upload-icon {
  font-size: 24px;
  color: var(--label-color);
}
.upload-text {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--label-color);
}
.upload-hint {
  font-size: 11px;
  line-height: 15px;
  color: var(--label-color);
  opacity: 0.75;
  text-align: center;
  padding: 0 12px;
}
.toggle-switch {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}
.toggle-switch.full {
  width: 100%;
}
.toggle-switch input {
  display: none;
}
.toggle-switch .slider {
  width: 48px;
  height: 24px;
  background: rgba(0, 0, 0, 0.2);
  border-radius: 12px;
  position: relative;
  transition: background-color 0.3s ease;
}
.toggle-switch input:checked + .slider {
  background: #4ade80;
}
.toggle-switch .slider::before {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 20px;
  height: 20px;
  background: #ffffff;
  border-radius: 50%;
  transition: transform 0.3s cubic-bezier(0.34, 1.2, 0.64, 1);
}
.toggle-switch input:checked + .slider::before {
  transform: translateX(24px);
}
.toggle-label {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--text-color);
}
.toggle-switch.full .toggle-label {
  flex: 1;
  text-align: left;
}
.sidebar-toggle-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px 20px;
}
.sidebar-toggle-grid .toggle-switch.locked {
  opacity: 0.5;
  cursor: not-allowed;
}
.sidebar-toggle-grid .toggle-switch.locked input {
  pointer-events: none;
}
.about-info {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
}
.about-label {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--label-color);
}
.about-value {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--text-color);
}
.java-suggestions {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.suggestion-label {
  font-size: 12px;
  color: var(--label-color);
  margin-right: 4px;
}
.suggestion-btn {
  padding: 2px 8px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: transparent;
  color: var(--text-color);
  font-size: 11px;
  cursor: pointer;
  transition: background 0.2s;
}
.suggestion-btn:hover {
  background: var(--card-bg);
}
.suggestion-btn.active {
  border-color: var(--accent-color);
  color: var(--accent-color);
}
@media (prefers-reduced-motion: reduce) {
  .color-btn:hover, .color-btn { transform: none; }
  .toggle-switch .slider { transition: background-color 0.15s linear; }
  .toggle-switch .slider::before { transition: transform 0.15s linear; }
  .browse-btn:active { transform: none; }
}

.dl-status {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 12px;
  color: var(--label-color);
}
.dl-progress-bar {
  position: relative;
  width: 100%;
  height: 18px;
  background: var(--card-bg);
  border-radius: 9px;
  overflow: hidden;
}
.dl-progress-fill {
  height: 100%;
  background: var(--accent-color);
  border-radius: 9px;
  transition: width 0.3s ease;
}
.dl-progress-text {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  color: #fff;
  text-shadow: 0 1px 2px rgba(0,0,0,0.3);
}
.dl-success-path {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 12px;
  color: var(--label-color);
  word-break: break-all;
  flex: 1;
  margin-right: 8px;
}

.sponsor-btn {
  padding: 10px 24px;
  border: none;
  border-radius: 10px;
  background: var(--button-bg);
  font-size: 15px;
  font-weight: 600;
  color: var(--text-color);
  cursor: pointer;
  transition: background-color 0.2s, transform 100ms ease;
}
.sponsor-btn:active {
  transform: scale(0.97);
  background-color: var(--button-active);
}

.sponsor-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
}
.sponsor-modal {
  background: var(--popup-bg);
  border-radius: 12px;
  padding: 28px;
  max-width: 480px;
  width: 90%;
  position: relative;
  box-shadow: var(--popup-shadow);
}
/* Transition：与 UpdateModal / WhatsNewModal 保持同一套 */
.modal-enter-active { transition: opacity 0.25s ease; }
.modal-leave-active { transition: opacity 0.2s ease; }
.modal-enter-from, .modal-leave-to { opacity: 0; }
.modal-enter-active .sponsor-modal { transition: transform 0.25s cubic-bezier(0.34, 1.2, 0.64, 1); }
.modal-leave-active .sponsor-modal { transition: transform 0.2s ease; }
.modal-enter-from .sponsor-modal { transform: scale(0.9) translateY(10px); }
.modal-leave-to .sponsor-modal { transform: scale(0.95) translateY(5px); }
.sponsor-close {
  position: absolute;
  top: 12px;
  right: 16px;
  border: none;
  background: none;
  font-size: 20px;
  cursor: pointer;
  color: var(--label-color);
}
.sponsor-title {
  text-align: center;
  font-size: 18px;
  font-weight: 600;
  margin: 0 0 20px 0;
  color: var(--text-color);
}
.sponsor-images {
  display: flex;
  gap: 20px;
  justify-content: center;
}
.sponsor-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.sponsor-item img {
  width: 180px;
  height: 180px;
  border-radius: 12px;
  object-fit: contain;
  background: #fff;
  padding: 8px;
}
.sponsor-item span {
  font-size: 13px;
  color: var(--label-color);
}

/* 必须放在赞助样式之后：与 .sponsor-btn:active 同权重，靠源码顺序取胜 */
@media (prefers-reduced-motion: reduce) {
  .sponsor-btn:active { transform: none; }
  .modal-enter-active,
  .modal-leave-active,
  .modal-enter-active .sponsor-modal,
  .modal-leave-active .sponsor-modal { transition: none; }
}
</style>