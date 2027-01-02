<script setup lang="ts">

import { ref, computed, onMounted, onUnmounted, watch, nextTick, defineAsyncComponent } from 'vue'
import HomeView from "./components/HomeView.vue";
import VersionSelector from "./components/VersionSelector.vue";
import DownloadView from "./components/DownloadView.vue";
import DownloadConfigView from "./components/DownloadConfigView.vue";
import SettingsView from "./components/SettingsView.vue";
import DownloadDetailPanel from "./components/DownloadDetailPanel.vue";
import ModpackInstallModal from "./components/ModpackInstallModal.vue";
import TerracottaView from "./components/TerracottaView.vue";
import AiAssistantView from "./components/AiAssistantView.vue";
import MusicView from "./components/MusicView.vue";
import PluginPage from "./components/PluginPage.vue";
import PluginCenter from "./components/PluginCenter.vue";
const LabView = defineAsyncComponent(() => import("./components/LabView.vue"));
import PlayerBar from "./components/PlayerBar.vue";
import WhatsNewModal from "./components/WhatsNewModal.vue";
import UpdateModal from "./components/UpdateModal.vue";
import ToastHost from "./components/ToastHost.vue";
import ConfirmHost from "./components/ConfirmHost.vue";
import { getCurrentWindow } from '@tauri-apps/api/window'
import { convertFileSrc } from '@tauri-apps/api/core'
import { useI18n } from 'vue-i18n'
import { listenTouchBarAction, setTouchBarProgress, pluginList, getConfig, saveConfig, listenModInstallProgress } from './utils/tauri.ts'
import type { PluginInfo, ModpackRemoteRequest } from './utils/tauri.ts'
import { cleanSvg } from './utils/svg.ts'
import { downloadActivity, updateDownloadActivity } from './utils/downloadActivity.ts'
import homeIcon from './assets/icons/home.svg?raw'
import packageIcon from './assets/icons/package.svg?raw'
import downloadIcon from './assets/icons/download.svg?raw'
import internetIcon from './assets/icons/internet.svg?raw'
import musicIcon from './assets/icons/music.svg?raw'
import aiIcon from './assets/icons/ai.svg?raw'
import settingsIcon from './assets/icons/settings.svg?raw'
import pluginIcon from './assets/icons/plugin.svg?raw'
import labIcon from './assets/icons/lab.svg?raw'
import skinIcon from './assets/icons/skin.svg?raw'
import mapIcon from './assets/icons/map.svg?raw'
import litematicaIcon from './assets/icons/litematica.svg?raw'

// 侧边栏图标（?raw 内联 + cleanSvg 统一尺寸，颜色跟随 currentColor）
const navIcons: Record<string, string> = {
  home: cleanSvg(homeIcon),
  version: cleanSvg(packageIcon),
  download: cleanSvg(downloadIcon),
  terracotta: cleanSvg(internetIcon),
  music: cleanSvg(musicIcon),
  ai: cleanSvg(aiIcon),
  settings: cleanSvg(settingsIcon),
  'plugin-center': cleanSvg(pluginIcon),
  lab: cleanSvg(labIcon),
  skin: cleanSvg(skinIcon),
  map: cleanSvg(mapIcon),
  litematica: cleanSvg(litematicaIcon),
}

const { t } = useI18n()

type ViewType = 'home' | 'version' | 'download' | 'download-config' | 'settings' | 'terracotta' | 'ai' | 'music' | 'plugin' | 'plugin-center' | 'lab'

interface NavItem {
  label: string
  view?: ViewType
  icon?: string
  pluginId?: string
  expanded?: boolean
  children?: NavItem[]
}

const currentView = ref<ViewType>('home')
const currentPluginId = ref('')
/** 「实验室」顶级项的展开状态 */
const labExpanded = ref(false)
const pluginRegistry = ref<PluginInfo[]>([])
const sidebarVisible = ref<Record<string, boolean>>({})
const themeColor = ref('#FFFFFF')
/** 标题栏自定义颜色；null = 跟随主题 */
/** 标题栏默认蓝色；用户在设置里选「跟随主体」时存空串，此处不再套用默认值 */
const savedHeaderColor = localStorage.getItem('lumia-header-color')
const headerColor = ref<string | null>(savedHeaderColor === null ? '#698FC2' : savedHeaderColor)
const bgBlur = ref(Number(localStorage.getItem('lumia-bg-blur')) || 0)

// ===== 动态背景（图片 / GIF / 视频）=====
/** 视频背景是否静音：默认静音，启动器的声音只该来自音乐播放器 */
const bgMuted = ref(localStorage.getItem('lumia-bg-muted') !== '0')
/** 窗口失焦时暂停动态背景：省电、也避免后台白烧 GPU */
const bgPauseOnBlur = ref(localStorage.getItem('lumia-bg-pause-blur') !== '0')
const bgVideoRef = ref<HTMLVideoElement | null>(null)
/** 窗口是否最小化/隐藏（真正不可见）。区别于失焦：OBS 窗口采集时窗口是可见但失焦的，不应因此暂停壁纸 */
const windowMinimized = ref(false)
/** 系统「减少动态效果」偏好：尊重它，就不自动播放背景视频 */
const prefersReducedMotion = ref(false)
const prefersReducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')

/** 失焦暂停的真正依据：窗口不可见（最小化/隐藏）。失焦但可见（如被屏幕采集/窗口采集）不影响播放 */
const bgPauseDueToVisibility = computed(() => bgPauseOnBlur.value && windowMinimized.value)

function handleMotionPreferenceChange(e: MediaQueryListEvent) {
  prefersReducedMotion.value = e.matches
}

function handleWindowFocus() {
  refreshWindowMinimized()
}

function handleWindowBlur() {
  refreshWindowMinimized()
}

/** 用 Tauri 窗口真实几何状态刷新「是否最大化/隐藏」：
 *  最小化/最大化时的 onResized 会把 size 置 0，据此精确判断不可见。*/
async function refreshWindowMinimized() {
  try {
    const win = getCurrentWindow()
    const minimized = await win.isMinimized()
    if (windowMinimized.value !== minimized) {
      windowMinimized.value = minimized
    }
  } catch (err) {
    // web 预览等无 Tauri host 的环境忽略
  }
}
let unlistenResize: (() => void) | null = null

function handleBgMutedChange(muted: boolean) {
  bgMuted.value = muted
  localStorage.setItem('lumia-bg-muted', muted ? '1' : '0')
}

function handleBgPauseOnBlurChange(pause: boolean) {
  bgPauseOnBlur.value = pause
  localStorage.setItem('lumia-bg-pause-blur', pause ? '1' : '0')
}

const showDownloadDetail = ref(false)
const overallDownloadProgress = ref(0)
const downloadDetailRef = ref<any>(null)
const versionSelectorRef = ref<any>(null)
const selectedVersionForConfig = ref('')
/** 从版本选择界面点击版本后，切到主页并选中的版本 */
const homeSelectedVersion = ref('')
const activeDownloadCount = ref(0)
/** 是否有进行中的启动任务（顶部进度条切换为「启动中」状态） */
const launchActive = ref(false)
/** 模组 / 资源包 / 光影包 / 在线整合包文件下载活动（顶部进度条复用） */
const hasTopActivity = computed(() => activeDownloadCount.value > 0 || downloadActivity.visible)
const topIndeterminate = computed(() =>
  activeDownloadCount.value > 0 ? launchActive.value : downloadActivity.indeterminate,
)
const topProgress = computed(() =>
  activeDownloadCount.value > 0 ? overallDownloadProgress.value : downloadActivity.progress,
)
const topStage = computed(() => {
  if (activeDownloadCount.value > 0) {
    return launchActive.value
      ? t('downloadDetail.launching')
      : t('app.downloading', { count: activeDownloadCount.value })
  }
  return downloadActivity.stage || downloadActivity.label
})
const whatsNewModalRef = ref<any>(null)
const updateModalRef = ref<any>(null)
const homeViewRef = ref<any>(null)
let lastTouchBarProgress = -1

// ===== 整合包拖拽安装 =====
const showModpackModal = ref(false)
const modpackPath = ref('')
/** 商店里点「安装」时只带远程信息，真正的 .mrpack 下载交给安装任务一并做 */
const modpackRemote = ref<ModpackRemoteRequest | null>(null)

/** 下载页「安装整合包」入口：商店来的带远程信息，本地文件带路径（与拖拽共用同一套状态） */
function openModpackInstaller(payload: string | ModpackRemoteRequest) {
  if (!payload) return
  if (typeof payload === 'string') {
    modpackRemote.value = null
    modpackPath.value = payload
  } else {
    modpackPath.value = ''
    modpackRemote.value = payload
  }
  showModpackModal.value = true
}

async function setupDragDrop() {
  try {
    const win = getCurrentWindow()
    await win.onDragDropEvent((event) => {
      if (event.payload.type === 'drop') {
        const file = event.payload.paths[0]
        if (!file) return
        const lower = file.toLowerCase()
        if (lower.endsWith('.mrpack') || lower.endsWith('.zip')) {
          modpackRemote.value = null
          modpackPath.value = file
          showModpackModal.value = true
        }
      }
    })
  } catch (err) {
    console.error('注册拖拽监听失败:', err)
  }
}

function handleModpackInstallRequest(payload: { path: string; name: string; mcVersion: string; customVersionName: string; remote?: ModpackRemoteRequest | null }) {
  showDownloadDetail.value = true
  nextTick(() => {
    downloadDetailRef.value?.addModpackTask({
      path: payload.path,
      displayName: payload.name,
      version: payload.mcVersion,
      customVersionName: payload.customVersionName,
      remote: payload.remote || null,
    })
  })
}

const handleProgressUpdate = (progress: number) => {
  overallDownloadProgress.value = progress
  // 同步到 macOS Touch Bar 进度条（节流：差异 ≥2 才发送，避免高频刷屏）
  if (Math.abs(progress - lastTouchBarProgress) >= 2 || progress >= 100 || progress <= 0) {
    lastTouchBarProgress = progress
    setTouchBarProgress(progress).catch(() => {})
  }
}

const handleTasksUpdate = (count: number) => {
  activeDownloadCount.value = count
  // 全部任务完成 → Touch Bar 进度归零
  if (count === 0 && lastTouchBarProgress !== 0) {
    lastTouchBarProgress = 0
    setTouchBarProgress(0).catch(() => {})
  }
}

// ===== 启动任务接入下载中心（HomeView 上报的启动状态） =====
interface LaunchStatePayload {
  phase: 'start' | 'update' | 'success' | 'fail'
  version?: string
  stage?: string
  error?: string
}

function handleLaunchState(payload: LaunchStatePayload) {
  const panel = downloadDetailRef.value
  if (!panel) return
  switch (payload.phase) {
    case 'start':
      panel.addLaunchTask(payload.version || '')
      break
    case 'update':
      panel.updateLaunchStage(payload.stage || '')
      break
    case 'success':
      panel.completeLaunchTask()
      break
    case 'fail':
      panel.failLaunchTask(payload.error)
      break
  }
}

const addToDownloadCenter = async (config: {
  version: string
  displayName: string
  loader: 'none' | 'fabric' | 'forge' | 'neoforge'
  loaderVersion: string
  installFabricApi: boolean
}) => {
  showDownloadDetail.value = true
  await nextTick()
  downloadDetailRef.value?.addDownloadTask(config)
}

const navigateToConfig = (version: string) => {
  selectedVersionForConfig.value = version
  currentView.value = 'download-config'
}

const selectVersionToHome = (version: string) => {
  homeSelectedVersion.value = version
  currentView.value = 'home'
}

const navigateBackFromConfig = () => {
  currentView.value = 'download'
}

const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && showDownloadDetail.value) {
    showDownloadDetail.value = false
  }
}

// 关闭按钮
const handleClose = async () => {
  try {
    const window = getCurrentWindow()
    await window.close()
  } catch (error) {
    console.error('关闭窗口失败:', error)
  }
}

const handleTitlebarMouseDown = async (event: MouseEvent) => {
  if (event.button !== 0) return

  const target = event.target as HTMLElement
  if (target.closest('button, input, select, textarea, a, [data-no-drag]')) return

  try {
    await getCurrentWindow().startDragging()
  } catch (error) {
    console.error('拖动窗口失败:', error)
  }
}

// Touch Bar 动作处理（macOS）
let unlistenTouchBar: (() => void) | null = null
let unlistenModProgress: (() => void) | null = null
function handleTouchBarAction(action: string) {
  switch (action) {
    case 'launch':
      // 切到主页并调用 HomeView 的启动逻辑
      currentView.value = 'home'
      nextTick(() => {
        homeViewRef.value?.handleLaunch()
      })
      break
    case 'home':
      currentView.value = 'home'
      break
    case 'versions':
      handleNavClick({ label: t('app.navVersions'), view: 'version' })
      break
    case 'download':
      currentView.value = 'download'
      break
    case 'terracotta':
      currentView.value = 'terracotta'
      break
    case 'ai':
      currentView.value = 'ai'
      break
    case 'settings':
      currentView.value = 'settings'
      break
    case 'music':
      handleNavClick({ label: t('app.navMusic'), view: 'music' })
      break
    default:
      console.log('[Touch Bar] 未知动作:', action)
  }
}

onMounted(() => {
  const savedTheme = localStorage.getItem('lumia-theme')
  // 旧的雾蓝默认值迁移到纯白主体；用户自己选的颜色保留
  const oldLightDefaults = new Set(['', '#D4DEE3', '#EEF7FD', '#D6EDFA', '#B7DBF0', '#C9DCE7'])
  if (savedTheme && !oldLightDefaults.has(savedTheme)) {
    themeColor.value = savedTheme
  } else {
    themeColor.value = '#FFFFFF'
    localStorage.setItem('lumia-theme', '#FFFFFF')
    getConfig().then((config) => {
      if (!config.theme_color || oldLightDefaults.has(config.theme_color)) {
        config.theme_color = '#FFFFFF'
        saveConfig(config).catch(() => {})
      }
    }).catch(() => {})
  }
  window.addEventListener('keydown', handleKeydown)
  // 禁用右键菜单
  window.addEventListener('contextmenu', (e) => e.preventDefault())
  // 动态背景：窗口失焦时按设置暂停（省电），减少动效偏好直接不播
  window.addEventListener('focus', handleWindowFocus)
  window.addEventListener('blur', handleWindowBlur)
  prefersReducedMotion.value = prefersReducedMotionQuery.matches
  prefersReducedMotionQuery.addEventListener('change', handleMotionPreferenceChange)
  // 用 Tauri 的 resized 事件精确判断窗口最小化/隐藏（OBS 窗口采集时窗口可见但不失帧）
  getCurrentWindow().onResized(() => refreshWindowMinimized()).then((un) => {
    unlistenResize = un
  }).catch(() => {})
  setupDragDrop()
  // 监听 Touch Bar 按钮（macOS；其他平台事件不会到达）
  listenTouchBarAction(handleTouchBarAction).then((un) => {
    unlistenTouchBar = un
  }).catch((err) => {
    console.error('监听 Touch Bar 失败:', err)
  })
  listenModInstallProgress(updateDownloadActivity).then((un) => {
    unlistenModProgress = un
  }).catch((err) => {
    console.error('监听模组下载进度失败:', err)
  })
  // 检查版本更新日志
  nextTick(() => {
    whatsNewModalRef.value?.check()
  })
  // 自动检查新版本（尊重设置里的「自动检查更新」开关，默认开）
  getConfig().then((config) => {
    sidebarVisible.value = (config.sidebar_visible as Record<string, boolean>) || {}
    if (typeof config.header_color === 'string' && config.header_color) {
      headerColor.value = config.header_color
    }
    syncTouchBar()
    const enabled = config.auto_update !== false
    if (enabled) {
      nextTick(() => {
        updateModalRef.value?.check()
      })
    }
  }).catch(() => {
    // 读配置失败也照常检查
    nextTick(() => {
      updateModalRef.value?.check()
    })
  })
  // 加载插件注册表（侧边栏合并插件入口）
  loadPluginRegistry()
})

async function loadPluginRegistry() {
  try {
    pluginRegistry.value = await pluginList()
    // 当前正看的插件页若已被删除/停用 → 退回插件管理页
    if (currentView.value === 'plugin' && currentPluginId.value &&
        !pluginRegistry.value.some((p) => p.id === currentPluginId.value)) {
      currentPluginId.value = ''
      currentView.value = 'plugin-center'
    }
  } catch (err) {
    console.error('[插件] 加载注册表失败:', err)
  }
}

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown)
  window.removeEventListener('focus', handleWindowFocus)
  window.removeEventListener('blur', handleWindowBlur)
  prefersReducedMotionQuery.removeEventListener('change', handleMotionPreferenceChange)
  if (unlistenResize) {
    unlistenResize()
  }
  if (unlistenTouchBar) {
    unlistenTouchBar()
  }
  if (unlistenModProgress) {
    unlistenModProgress()
  }
})

let themeSaveTimer: ReturnType<typeof setTimeout> | null = null
let headerSaveTimer: ReturnType<typeof setTimeout> | null = null

watch(themeColor, (newTheme) => {
  localStorage.setItem('lumia-theme', newTheme)
  if (themeSaveTimer) clearTimeout(themeSaveTimer)
  themeSaveTimer = setTimeout(() => {
    getConfig().then(config => {
      config.theme_color = newTheme
      saveConfig(config).catch(() => {})
    }).catch(() => {})
  }, 220)
})

watch(headerColor, (newColor) => {
  localStorage.setItem('lumia-header-color', newColor || '')
  if (headerSaveTimer) clearTimeout(headerSaveTimer)
  headerSaveTimer = setTimeout(() => {
    getConfig().then(config => {
      config.header_color = newColor
      saveConfig(config).catch(() => {})
    }).catch(() => {})
  }, 220)
})

const navItems = computed(() => {
  const allBase: (NavItem & { key: string })[] = [
    { key: 'home', label: t('app.navHome'), view: 'home', icon: navIcons['home'] },
    { key: 'version', label: t('app.navVersions'), view: 'version', icon: navIcons['version'] },
    { key: 'download', label: t('app.navDownload'), view: 'download', icon: navIcons['download'] },
    { key: 'terracotta', label: t('app.navMultiplayer'), view: 'terracotta', icon: navIcons['terracotta'] },
    { key: 'music', label: t('app.navMusic'), view: 'music', icon: navIcons['music'] },
    { key: 'ai', label: t('app.navAi'), view: 'ai', icon: navIcons['ai'] },
    // 实验室入口只在开发模式显示，正式构建暂时不暴露
    ...(import.meta.env.DEV
      ? [{ key: 'lab', label: t('app.navLab'), icon: navIcons['lab'], children: labChildren.value.map(c => ({ label: c.label, view: 'lab' as const, icon: c.icon })) }]
      : []),
    { key: 'settings', label: t('app.navSettings'), view: 'settings', icon: navIcons['settings'] },
  ]
  // 按 sidebar_visible 配置过滤（默认显示；settings 永远显示）
  const base = allBase.filter(item => item.key === 'settings' || sidebarVisible.value[item.key] !== false).map(({ key, ...rest }) => rest)
  // 插件注册表合并进侧边栏（启用中且有自有页面的插件；纯页面注入的不占侧边栏）
  const pluginItems: NavItem[] = pluginRegistry.value
    .filter((p) => p.enabled && p.hasControls)
    .map((p) => ({ label: p.name, view: 'plugin' as const, icon: navIcons['plugin-center'], pluginId: p.id }))
  // 插件管理入口（位于 ai 后面、settings 前面）
  // 找到 ai 和 settings 的位置，在中间插入
  const idxSettings = base.findIndex(item => item.view === 'settings')
  const head = idxSettings >= 0 ? base.slice(0, idxSettings) : base
  const tail = idxSettings >= 0 ? base.slice(idxSettings) : []
  return [
    ...head,
    ...(sidebarVisible.value['pluginCenter'] !== false ? [{ label: t('app.navPluginCenter'), view: 'plugin-center' as const, icon: navIcons['plugin-center'] }] : []),
    ...pluginItems,
    ...tail,
  ]
})

const navMenuRef = ref<HTMLElement | null>(null)
const navScrollTop = ref(0)
function onNavScroll() {
  navScrollTop.value = navMenuRef.value?.scrollTop || 0
}

const activeIndex = computed(() => {
  return navItems.value.findIndex(item => {
    // 带二级菜单的顶级项：展开项命中任一子 view 即视为激活
    if (item.children?.some(c => c.view === currentView.value)) return true
    if (item.view !== currentView.value) return false
    // 插件视图按 pluginId 精确匹配（多个插件项时避免错位）
    if (item.view === 'plugin') return item.pluginId === currentPluginId.value
    return true
  })
})

/** 当前「实验室」激活的子页 id（皮肤 / 结构 / 种子地图），用于二级菜单高亮 */
const currentLabTab = ref<'skin' | 'litematica' | 'seed' | null>(null)

/** 实验室二级菜单项（带 id 供高亮判断） */
const labChildren = computed(() => [
  { id: 'skin' as const, label: t('app.navLabSkin'), icon: navIcons['skin'] },
  { id: 'litematica' as const, label: t('app.navLabLitematica'), icon: navIcons['litematica'] },
  { id: 'seed' as const, label: t('app.navLabSeed'), icon: navIcons['map'] },
])

/** 二级侧边栏当前项索引（用于指示器定位） */
const labActiveIndex = computed(() => {
  const idx = labChildren.value.findIndex(c => c.id === currentLabTab.value)
  return idx < 0 ? 0 : idx
})

const handleNavClick = (item: NavItem) => {
  // 带二级菜单的顶级项：始终展开并进入实验室（不要收起，避免点一下就消失）
  if (item.children?.length) {
    labExpanded.value = true
    currentView.value = 'lab'
    currentLabTab.value = 'skin'
    return
  }
  let targetView = item.view
  let targetTab: 'skin' | 'litematica' | 'seed' | null = null
  // 实验室子项：按 label 匹配，命中则留在二级栏内
  const labChild = labChildren.value.find(c => c.label === item.label)
  if (labChild) {
    targetTab = labChild.id
    targetView = 'lab'
  } else {
    // 点击非实验室项时收起二级侧边栏，避免它卡在右侧
    labExpanded.value = false
  }
  if (item.view === 'plugin' && item.pluginId) {
    currentPluginId.value = item.pluginId
    currentView.value = 'plugin'
    return
  }
  if (targetTab) currentLabTab.value = targetTab
  currentView.value = targetView ?? 'home'
  if (item.view === 'version') {
    nextTick(() => {
      if (versionSelectorRef.value) {
        versionSelectorRef.value.loadVersions()
      }
    })
  }
}

function pluginNameOf(id: string): string {
  return pluginRegistry.value.find((p) => p.id === id)?.name || id
}

const handleDownloadComplete = () => {
  if (currentView.value === 'download') {
    currentView.value = 'version'
  }
  nextTick(() => {
    if (versionSelectorRef.value) {
      versionSelectorRef.value.loadVersions()
    }
  })
}

const handleThemeChange = (theme: string) => {
  themeColor.value = theme
}

const handleHeaderColorChange = (color: string | null) => {
  headerColor.value = color || null
}

// ===== 显式深色模式（持久化，独立于背景色亮度推断） =====
const darkMode = ref(localStorage.getItem('lumia-dark-mode') === '1')

function handleDarkModeChange(enabled: boolean) {
  darkMode.value = enabled
  localStorage.setItem('lumia-dark-mode', enabled ? '1' : '0')
}

function handleBlurChange(blur: number) {
  bgBlur.value = blur
}

async function handleSidebarChange() {
  try {
    const config = await getConfig()
    sidebarVisible.value = (config.sidebar_visible as Record<string, boolean>) || {}
    syncTouchBar()
  } catch {}
}

async function syncTouchBar() {
  const KEY_TO_ACTION: Record<string, string> = {
    home: 'home',
    version: 'versions',
    download: 'download',
    terracotta: 'terracotta',
    music: 'music',
    ai: 'ai',
    settings: 'settings',
  }
  const visible = Object.entries(KEY_TO_ACTION)
    .filter(([key]) => sidebarVisible.value[key] !== false)
    .map(([, action]) => action)
  try {
    const { touchbarUpdateActiveItems } = await import('./utils/tauri.ts')
    await touchbarUpdateActiveItems(visible)
  } catch {}
}

// ===== 主题颜色处理 =====
function hexToRgb(hex: string) {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return { r, g, b }
}

/** 让标题栏跟随主体：浅色主体压暗一点，深色主题提亮一点 */
function shadeHex(hex: string, factor: number) {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  const { r, g, b } = hexToRgb(hex)
  return `rgb(${clamp(r * factor)}, ${clamp(g * factor)}, ${clamp(b * factor)})`
}

const isImageTheme = computed(() => {
  const tc = themeColor.value
  return tc && !tc.startsWith('#')
})

// 将主题色转换为可显示的背景 URL（文件路径 → asset URL，data: URL 原样返回）
function themeImageUrl(): string {
  const tc = themeColor.value
  if (!tc || tc.startsWith('#')) return ''
  if (tc.startsWith('data:')) return tc
  return convertFileSrc(tc)
}

/** 会被当作视频播放的扩展名；其余非纯色背景一律按图片处理（含 GIF / 动态 WebP） */
const VIDEO_BG_EXT = new Set(['mp4', 'm4v', 'mov', 'webm', 'ogv', 'mkv'])

function extensionOf(path: string): string {
  const clean = path.split(/[?#]/)[0]
  const dot = clean.lastIndexOf('.')
  return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : ''
}

/** 当前背景的媒体类型：纯色 / 图片(含动图) / 视频 */
const bgMediaKind = computed<'none' | 'image' | 'video'>(() => {
  if (!isImageTheme.value) return 'none'
  return VIDEO_BG_EXT.has(extensionOf(themeColor.value)) ? 'video' : 'image'
})

const bgMediaUrl = computed(() => themeImageUrl())

/** 背景视频当前是否应该处于播放状态 */
const bgShouldPlay = computed(() => {
  if (bgMediaKind.value !== 'video') return false
  if (prefersReducedMotion.value) return false
  if (bgPauseDueToVisibility.value) return false
  return true
})

/** 播放/暂停交给 watcher 统一驱动，避免 autoplay 属性在部分 webview 上被策略拦截 */
function syncBgVideo() {
  const el = bgVideoRef.value
  if (!el) return
  el.muted = bgMuted.value
  if (bgShouldPlay.value) {
    el.play().catch(() => {})
  } else {
    el.pause()
  }
}

watch([bgShouldPlay, bgMuted, bgVideoRef], syncBgVideo, { flush: 'post' })

const isDarkTheme = computed(() => {
  // 显式深色模式优先；否则按背景色亮度自动推断
  if (darkMode.value) return true
  if (isImageTheme.value) return false
  const { r, g, b } = hexToRgb(themeColor.value)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5
})

/** 主体色过于接近纯白（如用户手选 #FFFFFF）：此时白色卡片/输入框会和背景融成一片，
 *  界面看起来像白屏，需要换成极淡的水晶蓝色底来维持层次 */
const isPaleBody = computed(() => {
  if (isImageTheme.value) return false
  const { r, g, b } = hexToRgb(themeColor.value)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 >= 0.94
})

const textColor = computed(() => isDarkTheme.value ? '#ffffff' : '#1D2B36')
const borderColor = computed(() => isDarkTheme.value ? 'rgba(255, 255, 255, 0.18)' : 'rgba(30, 62, 76, 0.18)')
/** 标题栏「跟随主体」时的明暗系数：深色模式提亮、浅色模式压暗 */
const headerShadeFactor = computed(() => (isDarkTheme.value ? 1.18 : 0.95))
const headerBg = computed(() => {
  if (headerColor.value) return headerColor.value
  if (isImageTheme.value) {
    return isDarkTheme.value ? 'rgba(10, 18, 26, 0.86)' : 'rgba(255, 255, 255, 0.78)'
  }
  // 跟随主体：由主体色推导标题栏，而不是写死一个相近的蓝色
  return shadeHex(themeColor.value, headerShadeFactor.value)
})
/**
 * 标题栏「跟随主体」时的实际颜色（十六进制）。
 * 设置页的色块预览必须用它，否则预览会一直停在用户以前选过的颜色上，
 * 看起来就像"勾了跟随主体但颜色不跟着主体变"。
 */
const headerPreviewHex = computed(() => {
  if (headerColor.value) return headerColor.value
  if (isImageTheme.value) return isDarkTheme.value ? '#0A121A' : '#FFFFFF'
  const { r, g, b } = hexToRgb(themeColor.value)
  const f = headerShadeFactor.value
  const hex = [r, g, b]
    .map(v => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, '0'))
    .join('')
  return `#${hex}`.toUpperCase()
})
const headerTextColor = computed(() => {
  if (!headerColor.value) return textColor.value
  const { r, g, b } = hexToRgb(headerColor.value)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55 ? '#1e2a35' : '#ffffff'
})
const cardBg = computed(() => {
  if (isDarkTheme.value) return 'rgba(255, 255, 255, 0.08)'
  // 纯白主体下白色卡片不可见，改用淡色底（仍保持扁平、无渐变）
  if (isPaleBody.value) return 'rgba(58, 111, 130, 0.06)'
  return 'rgba(255, 255, 255, 0.58)'
})
const indicatorBg = computed(() => {
  return isDarkTheme.value ? 'rgba(255, 255, 255, 0.18)' : 'rgba(58, 111, 130, 0.12)'
})

const panelBg = computed(() => {
  if (isImageTheme.value) {
    return isDarkTheme.value ? 'rgb(22, 30, 38)' : 'rgba(255, 255, 255, 0.94)'
  }
  const { r, g, b } = hexToRgb(themeColor.value)
  if (isDarkTheme.value) {
    return `rgb(${Math.round(r * 0.2 + 51)}, ${Math.round(g * 0.2 + 51)}, ${Math.round(b * 0.2 + 51)})`
  }
  // 浅色面板用「主题色向白色提亮」，避免比背景还深
  return `rgb(${Math.round(r * 0.35 + 255 * 0.65)}, ${Math.round(g * 0.35 + 255 * 0.65)}, ${Math.round(b * 0.35 + 255 * 0.65)})`
})

// 深色模式的整窗背景：把所选主题色压暗，保证白字可读（不用亮色背景）
const darkThemeBg = computed(() => {
  const { r, g, b } = hexToRgb(themeColor.value)
  return `rgb(${Math.round(r * 0.12 + 40)}, ${Math.round(g * 0.12 + 40)}, ${Math.round(b * 0.12 + 40)})`
})

// 强调色
/** 水晶蓝：取自 logo 的蓝灰色调，并提高饱和度用于按钮/进度条 */
const CRYSTAL_BLUE = '#3A6F82'
const accentColor = computed(() => isDarkTheme.value ? '#7CC4F5' : CRYSTAL_BLUE)

const accentTextColor = computed(() => {
  const { r, g, b } = hexToRgb(accentColor.value)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55 ? '#000000' : '#ffffff'
})

const themeStyle = computed(() => {
  return {
    '--theme-color': themeColor.value,
    '--text-color': textColor.value,
    '--border-color': borderColor.value,
    '--header-bg': headerBg.value,
    '--header-text': headerTextColor.value,
    '--card-bg': cardBg.value,
    // 行/卡片悬停色：必须跟随主题，不能落下深色兜底（浅色主题下会变成深底黑字）
    '--row-hover': isDarkTheme.value ? 'rgba(255, 255, 255, 0.09)' : 'rgba(58, 111, 130, 0.08)',
    '--card-hover': isDarkTheme.value ? 'rgba(255, 255, 255, 0.09)' : 'rgba(42, 106, 135, 0.09)',
    // 低对比强调底：用于选中项、用户消息气泡等，文字仍用 --text-color 保证可读
    '--accent-soft': (() => {
      const { r, g, b } = hexToRgb(accentColor.value)
      return `rgba(${r}, ${g}, ${b}, ${isDarkTheme.value ? 0.26 : 0.16})`
    })(),
    '--indicator-bg': indicatorBg.value,
    '--sidebar-border': isDarkTheme.value ? 'rgba(255, 255, 255, 0.2)' : 'rgba(30, 62, 76, 0.20)',
    '--progress-fill': accentColor.value,
    '--input-bg': isDarkTheme.value
      ? 'rgba(255, 255, 255, 0.1)'
      : (isPaleBody.value ? 'rgba(58, 111, 130, 0.10)' : '#F7FAFB'),
    '--button-bg': isDarkTheme.value ? 'rgba(255, 255, 255, 0.1)' : '#C9D6DD',
    '--button-active': isDarkTheme.value ? 'rgba(255, 255, 255, 0.2)' : 'rgba(58, 111, 130, 0.18)',
    '--label-color': isDarkTheme.value ? 'rgba(255, 255, 255, 0.6)' : '#526873',
    '--panel-bg': panelBg.value,
    '--popup-bg': isDarkTheme.value ? panelBg.value : '#ffffff',
    '--popup-shadow': isDarkTheme.value ? '0 16px 50px rgba(0, 0, 0, 0.5)' : '0 12px 40px rgba(0, 0, 0, 0.18)',
    '--accent-color': accentColor.value,
    '--accent-text-color': accentTextColor.value,
    // 危险/删除色：深浅主题各一套，避免各组件里硬编码红色导致换主题后不协调
    '--danger-color': isDarkTheme.value ? '#FF7B72' : '#E5484D',
    '--danger-text-color': '#ffffff',
    // 背景媒体交给 .bg-layer 承载（视频没法用 background-image），
    // 容器本身只留一层不透明的兜底色，避免媒体加载前露出透明窗口
    background: bgMediaKind.value === 'none'
      ? (isDarkTheme.value ? darkThemeBg.value : themeColor.value)
      : (isDarkTheme.value ? '#0b0b0d' : '#f5f5f7'),
    color: textColor.value
  }
})

/** 模糊与放大只作用于媒体本身，不作用于遮罩，否则边缘会透出虚边 */
const bgMediaStyle = computed(() => ({
  filter: bgBlur.value > 0 ? `blur(${bgBlur.value}px)` : 'none',
  transform: bgBlur.value > 0 ? 'scale(1.08)' : 'none'
}))

/** 深色主题下压一层黑纱，保证浅色文字在任何背景上都读得清 */
const bgScrim = computed(() => (isDarkTheme.value ? 'rgba(0, 0, 0, 0.55)' : 'transparent'))

</script>

<template>
  <div class="app-container" :style="themeStyle">
    <!-- 动态背景：图片 / GIF / 视频统一走媒体层，视频靠 muted+playsinline 才能自动播放 -->
    <div v-if="bgMediaKind !== 'none'" class="bg-layer">
      <video
        v-if="bgMediaKind === 'video'"
        ref="bgVideoRef"
        class="bg-media"
        :style="bgMediaStyle"
        :src="bgMediaUrl"
        muted
        loop
        playsinline
        preload="auto"
        @loadeddata="syncBgVideo"
      ></video>
      <img v-else class="bg-media" :style="bgMediaStyle" :src="bgMediaUrl" alt="" />
      <div class="bg-scrim" :style="{ background: bgScrim }"></div>
    </div>
    <header class="header" @mousedown.capture="handleTitlebarMouseDown">
      <div class="logo-wrapper">
        <img src="./assets/icons/Crystal.png" alt="Crystal" class="logo-image" />
        <span class="logo-text">Crystal</span>
      </div>
      <div class="download-header" :class="{ 'has-tasks': hasTopActivity }">
        <span class="download-status">{{ topStage }}</span>
        <div class="progress-bar">
          <div class="progress-fill" :class="{ 'indeterminate': topIndeterminate }" :style="topIndeterminate ? undefined : { width: topProgress + '%' }"></div>
        </div>
        <button v-if="activeDownloadCount > 0" class="info-btn" @click="showDownloadDetail = true" :aria-label="t('app.ariaDownloadDetail')">
          ⓘ
        </button>
      </div>
      <button class="close-btn" @click.stop="handleClose" :aria-label="t('app.ariaCloseWindow')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="18" y1="6" x2="6" y2="18"/>
          <line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>
    </header>

    <div class="main-content">
      <aside class="sidebar">
        <div class="nav-indicator" :style="{ transform: `translateY(${activeIndex * 60 + 8 - navScrollTop}px)` }"></div>
        <nav class="nav-menu" ref="navMenuRef" @scroll="onNavScroll">
          <!-- 顶级项 -->
          <div
            v-for="item in navItems"
            :key="item.label"
            class="nav-item-wrapper"
          >
            <button
              class="nav-item"
              :class="{ 'nav-item-active': item.children ? item.children.some(c => c.view === currentView) : item.view === currentView }"
              @click="handleNavClick(item)"
            >
              <span v-if="item.icon" class="nav-icon" v-html="item.icon"></span>
              <span class="nav-label" :class="{ 'nav-label-small': item.view === 'version' }">{{ item.label }}</span>
            </button>
          </div>
        </nav>
        </aside>

      <section class="content-area" :class="{ 'has-secondary': labExpanded }">
        <!-- 二级侧边栏（实验室展开时并排显示） -->
        <div v-if="labExpanded" class="secondary-sidebar">
          <div class="secondary-indicator" :style="{ transform: `translateY(${labActiveIndex * 62 + 8}px)` }"></div>
          <button
            v-for="child in labChildren"
            :key="child.id"
            class="secondary-item"
            :class="{ active: currentLabTab === child.id }"
            @click="handleNavClick(child)"
          >
            <span class="secondary-icon" v-html="child.icon"></span>
            <span class="secondary-label">{{ child.label }}</span>
          </button>
        </div>
        <div class="secondary-content">
        <HomeView v-if="currentView === 'home'" ref="homeViewRef" :initial-version="homeSelectedVersion" @launch-state="handleLaunchState" />
        <VersionSelector v-else-if="currentView === 'version'" ref="versionSelectorRef" @select="selectVersionToHome" />
        <DownloadView
          v-else-if="currentView === 'download'"
          @download-request="navigateToConfig"
          @install-modpack="openModpackInstaller"
        />
        <DownloadConfigView 
          v-else-if="currentView === 'download-config'" 
          :version="selectedVersionForConfig"
          @back="navigateBackFromConfig"
          @confirm="addToDownloadCenter"
        />
        <SettingsView v-else-if="currentView === 'settings'" :dark-mode="darkMode" :bg-media-kind="bgMediaKind" :bg-muted="bgMuted" :bg-pause-on-blur="bgPauseOnBlur" :header-color="headerColor" :header-preview-color="headerPreviewHex" @theme-change="handleThemeChange" @header-color-change="handleHeaderColorChange" @dark-mode-change="handleDarkModeChange" @sidebar-change="handleSidebarChange" @blur-change="handleBlurChange" @bg-muted-change="handleBgMutedChange" @bg-pause-on-blur-change="handleBgPauseOnBlurChange" />
        <TerracottaView v-else-if="currentView === 'terracotta'" />
        <MusicView v-else-if="currentView === 'music'" />
        <AiAssistantView v-else-if="currentView === 'ai'" />
        <PluginCenter v-else-if="currentView === 'plugin-center'" @changed="loadPluginRegistry" />
        <PluginPage
          v-else-if="currentView === 'plugin'"
          :plugin-id="currentPluginId"
          :plugin-name="pluginNameOf(currentPluginId)"
        />
        <LabView v-else-if="currentView === 'lab'" :tab="currentLabTab" />
      </div>
      </section>
    </div>

    <!-- 全局常驻播放条：切换页面不断播，游戏时也能听音乐 -->
    <PlayerBar />

    <DownloadDetailPanel 
      ref="downloadDetailRef"
      :visible="showDownloadDetail" 
      @close="showDownloadDetail = false"
      @download-complete="handleDownloadComplete"
      @progress-update="handleProgressUpdate"
      @tasks-update="handleTasksUpdate"
      @launch-active="launchActive = $event"
    />

    <ModpackInstallModal
      :visible="showModpackModal"
      :pack-path="modpackPath"
      :remote="modpackRemote"
      @close="showModpackModal = false"
      @install-request="handleModpackInstallRequest"
    />

    <WhatsNewModal ref="whatsNewModalRef" />
    <UpdateModal ref="updateModalRef" />

    <ToastHost />
    <ConfirmHost />
  </div>
</template>

<style scoped>
* {
  user-select: none;
  -webkit-user-select: none;
  -moz-user-select: none;
  -ms-user-select: none;
}

.app-container {
  width: 100%;
  height: 100%;
  border-radius: 20px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
  isolation: isolate;
  clip-path: inset(0 round 20px);
}

/* 背景媒体层：z-index:-1 让它落在容器兜底色之上、所有正文（header/main-content/player-bar）之下。
   容器已有 isolation:isolate，负层级不会被漏到窗口外面去。 */
.bg-layer {
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  overflow: hidden;
}

.bg-media {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: filter 0.25s ease, transform 0.25s ease;
}

.bg-scrim {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

/* 尊重系统「减少动态效果」：不放大，也不给背景任何过渡 */
@media (prefers-reduced-motion: reduce) {
  .bg-media {
    transition: none;
  }
}

/* 注意：header、sidebar 等仍然需要背景色，否则内容不可见 */
.header {
  display: flex;
  color: var(--header-text);
  justify-content: space-between;
  align-items: center;
  padding: 4px 30px 3px 30px;
  background: var(--header-bg);
  border-bottom: 1px solid var(--border-color);
  cursor: grab;
}

.header:active {
  cursor: grabbing;
}
.download-header {
  display: none;
  align-items: center;
  gap: 12px;
  flex: 1;
  justify-content: center;
}

.download-header.has-tasks {
  display: flex;
}

.download-status {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--header-text);
  white-space: nowrap;
}

.progress-bar {
  width: 200px;
  height: 6px;
  background: var(--button-bg);
  border-radius: 3px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: var(--progress-fill);
  border-radius: 3px;
  transition: width 0.3s ease;
}

.progress-fill.indeterminate {
  width: 40%;
  animation: progress-indeterminate 1.1s ease-in-out infinite;
}

@keyframes progress-indeterminate {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(250%); }
}

.info-btn {
  color: var(--header-text);
  background: none;
  border: none;
  cursor: pointer;
  padding: 6px;
  border-radius: 6px;
  transition: background-color 150ms ease;
  cursor: pointer;
}

.info-btn:active {
  transform: scale(0.92);
  background-color: var(--button-active);
}

.logo-wrapper {
  display: flex;
  align-items: center;
  gap: 8px;
}

.logo-image {
  width: 36px;
  height: 36px;
  object-fit: contain;
  border-radius: 8px;
}

.logo-text {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 32px;
  color: var(--header-text);
  letter-spacing: 0;
}

.close-btn {
  background: none;
  border: none;
  cursor: pointer;
  padding: 8px;
  border-radius: 8px;
  transition: background-color 150ms ease;
  cursor: pointer;
}

.close-btn:active {
  transform: scale(0.92);
  background-color: var(--button-active);
}

.close-btn svg {
  width: 24px;
  height: 24px;
  color: var(--header-text);
}

.main-content {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.sidebar {
  width: 60px;
  display: flex;
  flex-direction: column;
  padding: 0;
  border-right: 1px solid var(--sidebar-border);
  flex-shrink: 0;
  position: relative;
}

.nav-indicator {
  position: absolute;
  top: 0;
  left: 5px;
  width: 50px;
  height: 50px;
  border-radius: 10px;
  background: var(--indicator-bg);
  transition: transform 0.4s cubic-bezier(0.34, 1.2, 0.64, 1);
  pointer-events: none;
}

.nav-menu {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 2px 0 0;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none; /* Firefox：隐藏滚动条 */
}
.nav-menu::-webkit-scrollbar {
  display: none; /* Chrome/Safari：隐藏滚动条 */
}
.nav-menu::before,
.nav-menu::after {
  content: '';
  display: block;
  flex-shrink: 0;
}
.nav-menu::before {
  height: 6px; /* 顶部留白，避免 indicator 顶格 */
}
.nav-menu::after {
  height: 14px; /* 底部缓冲 */
}

.nav-item-wrapper {
  position: relative;
  flex-shrink: 0;
}

.nav-item-active .nav-icon {
  opacity: 1;
}

/* 二级侧边栏（实验室）—— 与主栏同源顶部留白，indicator 起点与主栏对齐 */
.secondary-sidebar {
  width: 60px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 2px 0 0;
  border-right: 1px solid var(--border-color, rgba(255, 255, 255, 0.08));
  box-sizing: border-box;
  position: relative;
}
.secondary-sidebar::before {
  content: '';
  display: block;
  flex-shrink: 0;
  height: 6px; /* 与主栏 nav-menu::before 相同的顶部留白 */
}

.secondary-indicator {
  position: absolute;
  top: 0;
  left: 5px;
  width: 50px;
  height: 50px;
  border-radius: 10px;
  background: var(--indicator-bg);
  transition: transform 0.4s cubic-bezier(0.34, 1.2, 0.64, 1);
  pointer-events: none;
}

.secondary-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 50px;
  height: 58px;
  margin-bottom: 4px;
  padding: 0;
  border: none;
  border-radius: 10px;
  background: none;
  cursor: pointer;
  position: relative;
  z-index: 1;
  transition: transform 100ms ease;
}

.secondary-item:active {
  transform: scale(0.95);
}

.secondary-icon {
  width: 26px;
  height: 26px;
  display: block;
  color: var(--text-color);
  margin-bottom: 4px;
}

.secondary-icon svg,
.secondary-icon :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}

/* 二级侧边栏图标统一跟随主题色 */
.secondary-icon svg path,
.secondary-icon :deep(svg path) {
  fill: currentColor;
}

.secondary-label {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  line-height: 12px;
  color: var(--text-color);
  white-space: nowrap;
}

.secondary-content {
  flex: 1;
  min-width: 0;
  display: flex;
}

.nav-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 50px;
  height: 56px;
  padding: 0;
  background: none;
  border: none;
  cursor: pointer;
  border-radius: 10px;
  margin-bottom: 4px;
  position: relative;
  z-index: 1;
  transition: transform 100ms ease;
}

.nav-item:active {
  transform: scale(0.95);
}

.nav-icon {
  width: 22px;
  height: 22px;
  display: block;
  color: var(--text-color);
  margin-bottom: 3px;
  flex-shrink: 0;
}

.nav-icon :deep(svg),
.nav-icon svg {
  width: 100%;
  height: 100%;
  display: block;
}

.nav-icon :deep(svg path),
.nav-icon svg path {
  fill: currentColor;
}

.nav-label {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 11px;
  color: var(--text-color);
  line-height: 13px;
  max-width: 50px;
  text-align: center;
  overflow-wrap: anywhere;
}

.nav-label-small {
  font-size: 10px;
  line-height: 13px;
  max-width: 50px;
  text-align: center;
  overflow-wrap: anywhere;
}

.content-area {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
  display: flex;
}

@media (prefers-reduced-motion: reduce) {
  .nav-indicator {
    transition: transform 0.15s linear;
  }
  .nav-item:active,
  .close-btn:active {
    transform: none;
  }
}
</style>
