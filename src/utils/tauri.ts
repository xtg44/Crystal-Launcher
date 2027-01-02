import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'

export async function cancelDownload(): Promise<void> {
  await invoke('cancel_download')
}

export async function getIconUrl(filename: string): Promise<string> {
  return `${import.meta.env.BASE_URL}icons/${filename}`
}

export interface VersionManifestItem {
  id: string
  releaseTime: string
  category: string
}

export async function getVersions(): Promise<VersionManifestItem[]> {
  return await invoke('get_versions')
}

export interface LocalVersionInfo {
  name: string
  loader: 'vanilla' | 'fabric' | 'forge' | 'neoforge' | 'quilt'
}

export async function getLocalVersions(): Promise<LocalVersionInfo[]> {
  return await invoke('get_local_versions')
}

export async function getRequiredJava(version: string): Promise<number> {
  return await invoke('get_required_java', { version })
}

export interface DownloadProgressPayload {
  stage: string
  progress: number
  downloaded?: number
  total?: number
  /** 整合包安装时的阶段标记：pack = 正在下载/解压整合包文件（游戏本体阶段不带此字段） */
  phase?: string
}

export async function downloadGame(config: {
  version: string
  displayName: string
  loader: 'none' | 'fabric' | 'forge' | 'neoforge'
  loaderVersion: string
  installFabricApi: boolean
}, onProgress?: (payload: DownloadProgressPayload) => void): Promise<void> {
  // 组件层负责统一监听 download-progress（见 DownloadDetailPanel），这里只负责发起下载。
  // 兼容旧调用：若外部传入 onProgress，则临时注册一个监听器。
  let unlisten: (() => void) | undefined
  if (onProgress) {
    unlisten = await listen('download-progress', (event) => {
      const payload = event.payload as DownloadProgressPayload
      if (payload && typeof (payload as any).name === 'string' && (payload as any).name !== config.displayName) return
      onProgress(payload)
    })
  }
  try {
    await invoke('download_game', { config })
    console.log('[downloadGame] invoke 返回成功', config.displayName)
  } finally {
    unlisten?.()
  }
}

export async function listenDownloadProgress(callback: (data: any) => void): Promise<() => void> {
  return await listen('download-progress', (event) => {
    callback(event.payload)
  })
}

export async function launchGame(params: {
  version: string
  username: string
  java_path?: string
  max_memory?: number
  /** 界面语言（zh-CN / lzh / en-flip …），后端据此设置游戏内语言 */
  locale?: string
  /** 显式离线模式：即使已登录正版也使用离线 UUID */
  offline?: boolean
}): Promise<void> {
  return await invoke('launch_game', params)
}

// ========== Microsoft 认证 ==========

export interface AuthResult {
  success: boolean
  uuid?: string
  username?: string
  access_token?: string
  error?: string
  user_code?: string
  verification_uri?: string
  message?: string
}

export async function startDeviceAuth(): Promise<AuthResult> {
  return await invoke('start_device_auth')
}

export async function pollDeviceAuth(): Promise<AuthResult> {
  return await invoke('poll_device_auth')
}

export async function checkAuthStatus(): Promise<AuthResult> {
  return await invoke('check_auth_status')
}

export async function logout(): Promise<void> {
  return await invoke('logout')
}

export async function listenLaunchStatus(callback: (data: any) => void): Promise<() => void> {
  return await listen('launch-status', (event) => {
    callback(event.payload)
  })
}

export async function openFolder(): Promise<void> {
  return await invoke('open_folder')
}

export async function openCrashLogFile(): Promise<void> {
  return await invoke('open_crash_log_file')
}

export interface CrashInfo {
  description: string
  entity_type: string | null
  entity_name: string | null
  entity_location: string | null
  block_type: string | null
  block_location: string | null
  error_type: string
  stack_summary: string
  raw_section: string | null
}

export async function parseCrashReport(): Promise<CrashInfo> {
  return await invoke('parse_crash_report')
}

export async function getFabricVersions(version: string): Promise<string[]> {
  return await invoke('get_fabric_versions', { version })
}

export async function getForgeVersions(version: string): Promise<string[]> {
  return await invoke('get_forge_versions', { version })
}

export async function getNeoForgeVersions(version: string): Promise<string[]> {
  return await invoke('get_neoforge_versions', { version })
}


export async function getConfig(): Promise<any> {
  return await invoke('get_config')
}

export async function saveConfig(config: any): Promise<void> {
  return await invoke('save_config', { config })
}

export async function saveBackgroundImage(base64Data: string, fileName: string): Promise<string> {
  return await invoke('save_background_image', { base64Data, fileName })
}

/** 导入背景媒体（图片 / GIF / 视频）：传本机路径，后端复制进应用数据目录并返回新路径 */
export async function importBackgroundMedia(sourcePath: string): Promise<string> {
  return await invoke('import_background_media', { sourcePath })
}

export async function removeBackgroundImage(path: string): Promise<void> {
  return await invoke('remove_background_image', { path })
}

/** 离线模式：保存启动器头像皮肤，返回新的文件路径 */
export async function saveOfflineSkin(sourcePath: string): Promise<string> {
  return await invoke('save_offline_skin', { sourcePath })
}

export interface LitematicaPreview {
  name: string
  author: string
  description: string
  size: [number, number, number]
  regionCount: number
  paletteSize: number
  blockCount: number
  width: number
  height: number
  /** 0xAARRGGBB */
  pixels: number[]
  blocks: Array<{ name: string; count: number; color: number }>
  palette: string[]
  paletteProperties: Array<Record<string, string>>
  voxels: Array<{ x: number; y: number; z: number; color: number; block: number }>
  voxelStride: number
}

export interface BlockTextures {
  top: string
  side: string
  bottom: string
}

export interface BlockModelFace {
  texture: string
}

export interface BlockModelElement {
  from: [number, number, number]
  to: [number, number, number]
  faces: Record<string, BlockModelFace>
}

export interface BlockModel {
  elements: BlockModelElement[]
}

/** 实验室：读取 blockstates / models，得到每个方块状态的元素模型 */
export async function getBlockModels(
  states: Array<{ name: string; properties: Record<string, string> }>,
  jarPath?: string | null,
): Promise<Array<BlockModel | null>> {
  return await invoke('get_block_models', { states, jarPath: jarPath || null })
}

/** 实验室：从用户自己的客户端 jar 读取方块贴图 */
export async function getBlockTextures(
  names: string[],
  jarPath?: string | null,
): Promise<Record<string, BlockTextures>> {
  return await invoke('get_block_textures', { names, jarPath: jarPath || null })
}

/** 实验室：解析 .litematic 顶层结构和俯视预览 */
export async function parseLitematic(path: string): Promise<LitematicaPreview> {
  return await invoke('parse_litematic', { path })
}

/** 离线模式：清除自定义头像和 CSL 本地皮肤文件 */
export async function clearOfflineSkin(): Promise<void> {
  await invoke('clear_offline_skin')
}

/** 正版账号：重置 Minecraft 皮肤 */
export async function resetMinecraftSkin(): Promise<void> {
  await invoke('reset_minecraft_skin')
}

/** 实验室：读取 Crystal 客户端 jar 里的默认 Steve 皮肤 */
export async function getDefaultSkin(): Promise<string> {
  return await invoke('get_default_skin')
}

/** 实验室：保存编辑后的 PNG data URL 为皮肤文件 */
export async function saveSkinPng(dataUrl: string): Promise<string> {
  return await invoke('save_skin_png', { dataUrl })
}

/** 把本地皮肤读成 data URL，供 canvas/WebGL 使用 */
export async function skinDataUrl(path: string): Promise<string> {
  return await invoke('skin_data_url', { path })
}

/** 离线模式：把皮肤写入所有版本的 CustomSkinLoader 本地皮肤目录（不安装模组） */
export async function saveCslLocalSkin(sourcePath: string): Promise<number> {
  return await invoke('save_csl_local_skin', { sourcePath })
}

/** 正版账号：上传 Minecraft 皮肤（variant: classic / slim） */
export async function uploadMinecraftSkin(sourcePath: string, variant: string): Promise<void> {
  await invoke('upload_minecraft_skin', { sourcePath, variant })
}

export async function downloadFile(url: string, savePath: string): Promise<string> {
  return await invoke('download_file', { url, savePath })
}

export async function listenDownloadFileProgress(callback: (payload: any) => void): Promise<() => void> {
  return await listen('download-file-progress', (event) => {
    callback(event.payload)
  })
}

/** 模组 / 资源包 / 光影包 / 在线整合包文件的下载进度 */
export async function listenModInstallProgress(callback: (payload: any) => void): Promise<() => void> {
  return await listen('mod-install-progress', (event) => {
    callback(event.payload)
  })
}

export async function getJavaPaths(): Promise<string[]> {
  return await invoke('get_java_paths')
}

// ============ 模组 ============
export interface ModSearchItem {
  id: string
  name: string
  summary: string
  iconUrl: string
  source: 'modrinth' | 'curseforge'
  loaders: string[]
  gameVersions: string[]
  downloads: number
  updatedAt: string
}

export async function searchMods(params: {
  query: string
  loader: string
  mcVersion: string
  source: string
  offset: number
  limit: number
}): Promise<ModSearchItem[]> {
  return await invoke('search_mods', {
    query: params.query,
    loader: params.loader,
    mcVersion: params.mcVersion,
    source: params.source,
    offset: params.offset,
    limit: params.limit,
  })
}

export async function searchModpacks(params: {
  query: string
  loader: string
  mcVersion: string
  source: string
  offset: number
  limit: number
}): Promise<ModSearchItem[]> {
  return await invoke('search_modpacks', {
    query: params.query,
    loader: params.loader,
    mcVersion: params.mcVersion,
    source: params.source,
    offset: params.offset,
    limit: params.limit,
  })
}

/** 下载在线整合包到本地临时文件，返回本地路径（随后交给整合包安装弹窗） */
export async function downloadModpackFile(
  projectId: string,
  source: string,
  versionId: string,
  fileName: string,
): Promise<string> {
  return await invoke('download_modpack_file', { projectId, source, versionId, fileName })
}

export interface ModSupportInfo {
  supported: boolean
  reason?: string | null
  dependencies: string[]
}

export async function checkModSupport(projectId: string, versionName: string, source: string): Promise<ModSupportInfo> {
  return await invoke('check_mod_support', { projectId, versionName, source })
}

export interface ModInstallResult {
  fileName: string
  dependencies: string[]
}

export async function installMod(projectId: string, versionName: string, source: string): Promise<ModInstallResult> {
  return await invoke('install_mod', { projectId, versionName, source })
}

// ============ 模组详情 / 版本列表 ============
export interface ModGalleryImage {
  url: string
  title: string
}

export interface ModDetail {
  id: string
  name: string
  summary: string
  description: string
  iconUrl: string
  author: string
  source: string
  downloads: number
  updatedAt: string
  gallery: ModGalleryImage[]
}

export interface ModVersion {
  id: string
  versionNumber: string
  gameVersions: string[]
  loaders: string[]
  publishedAt: string
  fileName: string
}

/**
 * 商店里直接安装整合包所需的远程信息。
 * 传这个而不是本地路径，是为了让「下载 .mrpack」和「安装」跑在同一个任务里，
 * 不再出现「一个几秒就结束的空任务 + 一个安装任务」。
 */
export interface ModpackRemoteRequest {
  projectId: string
  source: 'modrinth' | 'curseforge'
  versionId: string
  fileName: string
  name: string
  mcVersion: string
  loader: string
}

export async function getModDetail(projectId: string, source: string): Promise<ModDetail> {
  return await invoke('get_mod_detail', { projectId, source })
}

export async function getModVersions(projectId: string, source: string): Promise<ModVersion[]> {
  return await invoke('get_mod_versions', { projectId, source })
}

export async function searchResourcePacks(params: {
  query: string
  mcVersion: string
  offset: number
  limit: number
}): Promise<ModSearchItem[]> {
  return await invoke('search_resource_packs', {
    query: params.query,
    mcVersion: params.mcVersion,
    offset: params.offset,
    limit: params.limit,
  })
}

export async function installResourcePack(projectId: string, versionName: string): Promise<ModInstallResult> {
  return await invoke('install_resource_pack', { projectId, versionName })
}

export async function searchShaderPacks(params: {
  query: string
  mcVersion: string
  offset: number
  limit: number
}): Promise<ModSearchItem[]> {
  return await invoke('search_shader_packs', {
    query: params.query,
    mcVersion: params.mcVersion,
    offset: params.offset,
    limit: params.limit,
  })
}

export async function installShaderPack(projectId: string, versionName: string): Promise<ModInstallResult> {
  return await invoke('install_shader_pack', { projectId, versionName })
}

// ============ 地图（CurseForge Worlds） ============
export async function searchWorlds(params: {
  query: string
  mcVersion: string
  offset: number
  limit: number
}): Promise<ModSearchItem[]> {
  return await invoke('search_worlds', {
    query: params.query,
    mcVersion: params.mcVersion,
    offset: params.offset,
    limit: params.limit,
  })
}

/** 下载地图并解压到指定版本的 saves 目录；fileName 为实际创建的世界文件夹名 */
export async function installWorld(projectId: string, versionName: string, worldName: string): Promise<ModInstallResult> {
  return await invoke('install_world', { projectId, versionName, worldName })
}

export async function openUrl(url: string): Promise<void> {
  await invoke('open_url', { url })
}

// ============ 版本管理 ============
export interface ModFileInfo {
  fileName: string
  displayName: string
  enabled: boolean
  size: number
}

export async function renameVersion(oldName: string, newName: string): Promise<void> {
  await invoke('rename_version', { oldName, newName })
}

export async function deleteVersion(name: string): Promise<void> {
  await invoke('delete_version', { name })
}

export async function listMods(version: string): Promise<ModFileInfo[]> {
  return await invoke('list_mods', { version })
}

export async function toggleMod(version: string, fileName: string, enabled: boolean): Promise<void> {
  await invoke('toggle_mod', { version, fileName, enabled })
}

export async function deleteMod(version: string, fileName: string): Promise<void> {
  await invoke('delete_mod', { version, fileName })
}

export async function openModsFolder(version: string): Promise<void> {
  await invoke('open_mods_folder', { version })
}

export interface ScreenshotFileInfo {
  fileName: string
  size: number
  modified: number
}

export async function listScreenshots(version: string): Promise<ScreenshotFileInfo[]> {
  return await invoke('list_screenshots', { version })
}

export async function readScreenshot(version: string, fileName: string): Promise<string> {
  return await invoke('read_screenshot', { version, fileName })
}

export async function openScreenshotsFolder(version: string): Promise<void> {
  await invoke('open_screenshots_folder', { version })
}

export async function openVersionFolder(version: string): Promise<void> {
  await invoke('open_version_folder', { version })
}

export async function openVersionLogs(version: string): Promise<void> {
  await invoke('open_version_logs', { version })
}

export async function getOfflineUuid(username: string): Promise<{ uuid: string; skinIndex: number; skinName: string; slim: boolean }> {
  return await invoke('get_offline_uuid', { username })
}

// ============ 整合包 ============
export interface ModpackInfo {
  format: 'modrinth' | 'curseforge'
  name: string
  mcVersion: string
  loader: string
  loaderVersion: string
  fileCount: number
}

export async function inspectModpack(path: string): Promise<ModpackInfo> {
  return await invoke('inspect_modpack', { path })
}

export async function installModpack(path: string, customVersionName: string): Promise<string> {
  return await invoke('install_modpack', { path, customVersionName })
}

export interface ModpackExportResult {
  path: string
  fileCount: number
  size: number
  minecraft: string
  loader: string
  loaderVersion: string
}

export interface ModpackExportProgress {
  stage: 'collect' | 'pack' | 'done'
  current: number
  total: number
  percent: number
}

export async function exportModpack(params: {
  version: string
  name: string
  outputPath: string
}): Promise<ModpackExportResult> {
  return await invoke('export_modpack', params)
}

export async function listenModpackExportProgress(
  callback: (data: ModpackExportProgress) => void,
): Promise<() => void> {
  return await listen('modpack-export-progress', (event) => {
    callback(event.payload as ModpackExportProgress)
  })
}

// ============ 陶瓦联机（Terracotta） ============
export async function terracottaStart(): Promise<number> {
  return await invoke('terracotta_start')
}

export async function terracottaStatus(port: number): Promise<any> {
  return await invoke('terracotta_status', { port })
}

export async function terracottaHost(port: number, playerName: string, customNodes?: string[]): Promise<any> {
  return await invoke('terracotta_host', { port, playerName, customNodes })
}

export async function terracottaJoin(port: number, room: string, playerName: string, customNodes?: string[]): Promise<any> {
  return await invoke('terracotta_join', { port, room, playerName, customNodes })
}

export interface TerracottaNodeStatus {
  url: string
  target: string
  /** true=可达 false=明确不可达 null=未知（网关 GET 失败等，不算挂） */
  ok: boolean | null
}

/** 明确不可达（不是未知） */
export function nodeDefinitelyDown(n: TerracottaNodeStatus): boolean {
  return n.ok === false
}

/** 公共节点可达性检查（默认节点 + 传入的自定义节点） */
export async function terracottaNodesStatus(customNodes?: string[]): Promise<TerracottaNodeStatus[]> {
  return await invoke('terracotta_nodes_status', { customNodes })
}

export async function terracottaStop(): Promise<void> {
  await invoke('terracotta_stop')
}

/** 游戏是否在运行（用于陶瓦联机开房前提示） */
export async function isGameRunning(): Promise<boolean> {
  return await invoke('is_game_running')
}

/** 停止扫描/退出房间，回到等待状态 */
export async function terracottaBack(port: number): Promise<any> {
  return await invoke('terracotta_back', { port })
}

/** 离线模式是否允许（仅中国大陆 IP 允许，Mojang 许可条款合规） */
export async function offlineModeAllowed(): Promise<boolean> {
  return await invoke('offline_mode_allowed')
}

// ============ AI 助手 ============
export interface AiChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface AiToolCall {
  id: string
  name: string
  arguments: any
}

export interface AiUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

export interface AiChatResult {
  reply: string
  /** 思考模式下模型输出的推理内容（无思考时为空字符串） */
  reasoning: string
  /** 是否注入了 Wiki 参考资料（只有此时才需要标注来源） */
  usedWiki: boolean
  /** 本次请求的 token 用量 */
  usage: AiUsage
  toolCalls: AiToolCall[]
}

export interface AiFileOp {
  action: 'delete_file' | 'write_file'
  path: string
  content?: string
}

/** 发送聊天消息（后端注入 Wiki 上下文；返回回复 + 可能存在的文件操作提议） */
export async function aiChat(messages: AiChatMessage[]): Promise<AiChatResult> {
  return await invoke('ai_chat', { messages })
}

/** 执行用户已批准的文件操作（仅限游戏目录内） */
export async function aiExecuteFileOps(ops: AiFileOp[]): Promise<any> {
  return await invoke('ai_execute_file_ops', { ops })
}

export interface AiModelList {
  models: string[]
}

/** 获取指定提供商可用的模型列表（OpenAI 兼容 / Anthropic，参数为当前表单值，无需先保存） */
export async function listAiModels(baseUrl: string, apiKey: string, provider: string): Promise<AiModelList> {
  return await invoke('list_ai_models', { baseUrl, apiKey, provider })
}

// ============ 插件（Crystal） ============
export interface PluginInfo {
  id: string
  name: string
  version: string
  description: string
  icon: string
  enabled: boolean
  builtin: boolean
  hasControls: boolean
}

/** 插件列表（扫描 plugins/ 目录，含 .cplugin 压缩包与解压文件夹） */
export async function pluginList(): Promise<PluginInfo[]> {
  return await invoke('plugin_list')
}

/** 插件控件树（渲染插件页用） */
export async function pluginUiTree(id: string): Promise<PluginControlNode[]> {
  return await invoke('plugin_ui_tree', { id })
}

export interface PluginControlNode {
  name: string
  type: 'button' | 'text' | 'input' | 'list' | 'toggle' | 'image' | 'line'
  text: string
  layout: 'left' | 'center' | 'right' | 'top' | 'bottom'
  list: string[]
  checked: boolean
  selected: string | null
  lineLength: number | null
  portrait: boolean
}

export interface PluginNotify {
  /** notify = 插件主动发的常驻提示，前端留得比 toast 久 */
  kind: 'toast' | 'popup' | 'notify'
  text: string
}

export interface PluginEventResult {
  notify: PluginNotify[]
  tree: PluginControlNode[]
}

/** 触发插件控件事件（点击/切换等），返回执行后的控件树与通知 */
export async function pluginUiEvent(
  id: string,
  control: string,
  event: string,
  /** 控件当前值（输入框内容），插件里用 `X.value` 读取 */
  value?: string,
): Promise<PluginEventResult> {
  return await invoke('plugin_ui_event', { id, control, event, value })
}

export interface PageInjectEntry {
  pluginId: string
  pluginName: string
  controls: PluginControlNode[]
  overrides: Record<string, string>
}

/** 查询所有启用插件对目标页面的控件注入 */
export async function pluginPageInjects(page: string): Promise<PageInjectEntry[]> {
  return await invoke('plugin_page_injects', { page })
}

/** 启用/停用插件（停用后侧边栏不显示入口，事件分发拒绝） */
export async function pluginSetEnabled(id: string, enabled: boolean): Promise<void> {
  return await invoke('plugin_set_enabled', { id, enabled })
}

/** 删除插件：移除注册表 + 解压目录 + 源 .cplugin 包 */
export async function pluginDelete(id: string): Promise<void> {
  return await invoke('plugin_delete', { id })
}

/** 用系统文件管理器打开插件目录 */
export async function pluginOpenDir(id: string): Promise<void> {
  return await invoke('plugin_open_dir', { id })
}

/** 系统事件广播：通知所有启用的插件执行 listen 系统事件的块（如 game_quit） */
export async function pluginEmitEvent(event: string): Promise<{ notify: PluginNotify[] }> {
  return await invoke('plugin_emit_event', { event })
}

// ============ 本地音乐库 ============
export interface MusicSong {
  filename: string
  /** 播放地址：stream://localhost/<歌单>/<文件>（已编码） */
  relPath: string
  size: number
}

export interface MusicPlaylist {
  name: string
  songs: MusicSong[]
}

export interface MusicImportResult {
  imported: number
  skipped: number
}

/** 按路径导入多个音频/视频文件（系统文件选择器拿绝对路径；后端磁盘复制进应用数据目录，源文件删除不影响） */
export async function musicImportPaths(playlist: string, paths: string[]): Promise<MusicImportResult> {
  return await invoke('music_import_paths', { playlist, paths })
}

/** 导入整个文件夹为一个歌单（歌单名 = 文件夹名；后端递归复制文件夹内所有音频/视频） */
export async function musicImportFolder(folder: string): Promise<MusicImportResult> {
  return await invoke('music_import_folder', { folder })
}

/** 获取全部歌单与歌曲 */
export async function musicList(): Promise<MusicPlaylist[]> {
  return await invoke('music_list')
}

/** 新建空歌单（同名已存在时后端报错） */
export async function musicCreatePlaylist(name: string): Promise<string> {
  return await invoke('music_create_playlist', { name })
}

/** 保存歌单内歌曲顺序（拖动排序后调用） */
export async function musicReorder(playlist: string, filenames: string[]): Promise<void> {
  await invoke('music_reorder', { playlist, filenames })
}

/** 删除整个歌单 */
export async function musicDeletePlaylist(playlist: string): Promise<void> {
  await invoke('music_delete_playlist', { playlist })
}

/** 从歌单中删除一首歌 */
export async function musicRemoveSong(playlist: string, filename: string): Promise<void> {
  await invoke('music_remove_song', { playlist, filename })
}

/** 本地音乐播放 URL（无需后端命令，直接走 stream:// 协议） */
export function musicStreamUrl(relPath: string): string {
  // relPath 形如 "歌单/文件名.mp3"，每段 URL 编码
  const encoded = relPath.split('/').map((seg) => encodeURIComponent(seg)).join('/')
  return `stream://localhost/${encoded}`
}

/** 某个版本的累计游玩时长（秒） */
export async function getPlaytime(version: string): Promise<number> {
  return await invoke('get_playtime', { version })
}

/** 获取应用版本号（Cargo.toml 中的版本） */
export async function getAppVersion(): Promise<string> {
  return await invoke('get_app_version')
}

/** 检查更新结果：只保留界面要用的字段（更新动作改为跳转官网） */
export interface UpdateCheckInfo {
  hasUpdate: boolean
  latest: string
  /** 更新说明：按语言分组，或一整段字符串 */
  notes?: string | Record<string, string>
  /** 官网下载页地址（后端已解析好） */
  downloadUrl: string
}

/** 自动检查新版本（后端请求官方版本 API 并比较） */
export async function checkForUpdates(): Promise<UpdateCheckInfo> {
  return await invoke('check_for_updates')
}

/** 标记更新日志已读（写入配置中的 last_seen_version） */
export async function markChangelogSeen(version: string): Promise<void> {
  await invoke('mark_changelog_seen', { version })
}

// ============ Crystal 账号与游玩数据云端同步 ============
export interface CrystalAccount {
  username: string
  email: string
  cloudSync: boolean
}

export interface CloudSyncResult {
  /** 本次上传的版本条数 */
  versions: number
  /** 这些版本的累计时长（秒） */
  totalSeconds: number
}

/** 当前登录的 Crystal 账号（null = 未登录） */
export async function getCrystalAccount(): Promise<CrystalAccount | null> {
  return await invoke('crystal_account')
}

/** 用官网账号登录（邮箱 + 密码）。断网时会抛「网络不可用」错误 */
export async function crystalLogin(email: string, password: string): Promise<CrystalAccount> {
  return await invoke('crystal_login', { email, password })
}

/** 退出登录（本地游玩数据保留，随时可以再登录同步） */
export async function crystalLogout(): Promise<void> {
  await invoke('crystal_logout')
}

/** 开关「将我的游玩数据同步至云端」，开启时会立刻同步一次 */
export async function setCloudSync(enabled: boolean): Promise<void> {
  await invoke('crystal_set_cloud_sync', { enabled })
}

/** 立即同步一次游玩数据 */
export async function syncPlaytimeNow(): Promise<CloudSyncResult> {
  return await invoke('crystal_sync_now')
}

// ============ Touch Bar（macOS） ============
/** 监听 Touch Bar 按钮点击（动作名：launch / home / versions / download / terracotta / ai / settings / music） */
export async function listenTouchBarAction(callback: (action: string) => void): Promise<() => void> {
  return await listen('touchbar-action', (event) => {
    callback(event.payload as string)
  })
}

/** 更新 Touch Bar 下载进度条（0-100） */
export async function setTouchBarProgress(progress: number): Promise<void> {
  await invoke('touchbar_set_progress', { progress })
}

/** 同步 Touch Bar 可见按钮（与侧边栏显示同步） */
export async function touchbarUpdateActiveItems(active: string[]): Promise<void> {
  await invoke('touchbar_update_active_items', { active })
}

// 关闭窗口（使用 Tauri API）
export async function closeMainWindow(): Promise<void> {
  const window = getCurrentWindow()
  await window.close()
}

// ============ 实验室：种子地图 ============
export interface SeedMapRequest {
  seed: string
  version: string
  dimension?: number
  centerX?: number
  centerZ?: number
  size?: number
  step?: number
}

export interface SeedMapResult {
  width: number
  height: number
  step: number
  originX: number
  originZ: number
  seedValue: string
  biomes: number[]
  palette: number[][]
  names: Record<string, string>
  supports3d: boolean
}

export interface SeedVolume {
  width: number
  depth: number
  layers: number
  step: number
  originX: number
  originZ: number
  yLevels: number[]
  biomes: number[]
  palette: number[][]
  names: Record<string, string>
}

/** 生成某版本/种子在指定维度的群系平面图 */
export async function seedMapGenerate(req: SeedMapRequest): Promise<SeedMapResult> {
  return await invoke('seed_map_generate', { req })
}

/** 生成三维群系体素（1.18+） */
export async function seedMapVolume(req: SeedMapRequest): Promise<SeedVolume> {
  return await invoke('seed_map_volume', { req })
}

/** 后端支持的版本列表 */
export async function seedMapVersions(): Promise<string[]> {
  return await invoke('seed_map_versions')
}
