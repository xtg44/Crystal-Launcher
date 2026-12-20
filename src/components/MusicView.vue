<script setup lang="ts">
import { ref, computed, nextTick, onMounted } from 'vue'
import {
  musicImportPaths,
  musicImportFolder,
  musicList,
  musicCreatePlaylist,
  musicReorder,
  musicDeletePlaylist,
  musicRemoveSong,
} from '../utils/tauri'
import type { MusicPlaylist, MusicSong } from '../utils/tauri'
import { useI18n } from 'vue-i18n'
import { confirmDialog } from '../utils/dialog'
import { toast } from '../utils/toast'

const { t } = useI18n()

// ===== 歌单 =====
const playlists = ref<MusicPlaylist[]>([])
const currentPlaylistName = ref('')
const loading = ref(true)
const error = ref('')

const currentPlaylist = computed(() =>
  playlists.value.find((p) => p.name === currentPlaylistName.value) || null,
)

async function loadPlaylists() {
  error.value = ''
  try {
    playlists.value = await musicList()
    if (!currentPlaylist.value && playlists.value.length > 0) {
      currentPlaylistName.value = playlists.value[0].name
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

// ===== 新建歌单 =====
const showCreate = ref(false)
const newName = ref('')
const createError = ref('')
const creating = ref(false)
const createInput = ref<HTMLInputElement | null>(null)

function openCreate() {
  newName.value = ''
  createError.value = ''
  showCreate.value = true
  nextTick(() => createInput.value?.focus())
}

function closeCreate() {
  if (creating.value) return
  showCreate.value = false
}

async function submitCreate() {
  if (creating.value) return
  const name = newName.value.trim()
  if (!name) {
    createError.value = t('music.nameEmpty')
    return
  }
  if (name.includes('/') || name.includes('\\')) {
    createError.value = t('music.nameInvalid')
    return
  }
  if (playlists.value.some((p) => p.name === name)) {
    createError.value = t('music.nameExists')
    return
  }
  creating.value = true
  createError.value = ''
  try {
    await musicCreatePlaylist(name)
    showCreate.value = false
    await loadPlaylists()
    currentPlaylistName.value = name
  } catch (err) {
    createError.value = err instanceof Error ? err.message : String(err)
  } finally {
    creating.value = false
  }
}

// ===== 导入 =====
import { open } from '@tauri-apps/plugin-dialog'
const importing = ref(false)
const importMsg = ref('')

/** 系统文件选择器允许的文件类型（音频 + 视频，视频只播音轨） */
const MEDIA_EXTENSIONS = [
  'mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'wma', 'aiff',
  'mp4', 'm4v', 'mov', 'webm', 'ogv', 'mkv',
]

/** 导入音频/视频文件：归入当前歌单；未选中歌单时归入固定「我的音乐」歌单 */
async function importFiles() {
  const selected = await open({
    multiple: true,
    filters: [{ name: t('music.mediaFilter'), extensions: MEDIA_EXTENSIONS }],
  })
  if (!selected) return
  const paths = Array.isArray(selected) ? selected : [selected]
  const playlist = currentPlaylist.value ? currentPlaylist.value.name : t('music.defaultPlaylist')
  await runImport(async () => {
    return await musicImportPaths(playlist, paths)
  })
}

/** 导入文件夹为歌单（歌单名 = 文件夹名，后端自动按名字建歌单） */
async function importFolder() {
  const dir = await open({ directory: true })
  if (!dir) return
  await runImport(async () => {
    return await musicImportFolder(dir)
  })
}

async function runImport(doImport: () => Promise<{ imported: number; skipped: number }>) {
  importing.value = true
  importMsg.value = t('music.importingNow')
  try {
    const result = await doImport()
    const { imported, skipped } = result
    await loadPlaylists()
    if (imported === 0 && skipped === 0) {
      importMsg.value = t('music.importEmpty')
    } else if (skipped > 0) {
      importMsg.value = t('music.importDoneSkipped', { ok: String(imported), skipped: String(skipped) })
    } else {
      importMsg.value = t('music.importDone', { count: String(imported) })
    }
  } catch (err) {
    importMsg.value = err instanceof Error ? err.message : String(err)
  } finally {
    importing.value = false
  }
  setTimeout(() => { importMsg.value = '' }, 5000)
}

// ===== 拖动排序（自己实现指针拖动：系统 DnD 的预览图和落点提示在各平台不一致） =====
const dragIndex = ref<number | null>(null)
const isDragging = ref(false)
const songListRef = ref<HTMLElement | null>(null)
let dragStartY = 0
/** 拖动结束后短暂屏蔽播放点击，避免"松手顺带触发双击播放" */
let lastDragEndAt = 0

function onSongPointerDown(index: number, event: PointerEvent) {
  if (event.button !== 0) return
  // 按在行内的按钮上（播放/删除）不算拖动
  if ((event.target as HTMLElement).closest('button')) return
  dragIndex.value = index
  dragStartY = event.clientY
  isDragging.value = false
  window.addEventListener('pointermove', onSongPointerMove)
  window.addEventListener('pointerup', onSongPointerUp)
  window.addEventListener('pointercancel', onSongPointerUp)
}

/** 指针当前落在第几行上（行高一致，用矩形判断即可） */
function rowIndexAt(clientY: number): number | null {
  const rows = songListRef.value
    ? (Array.from(songListRef.value.children) as HTMLElement[])
    : []
  if (rows.length === 0) return null
  // 拖到列表上方 = 第一行，拖到下方 = 最后一行，避免"拖出边界就没反应"
  if (clientY < rows[0].getBoundingClientRect().top) return 0
  for (let i = 0; i < rows.length; i++) {
    const rect = rows[i].getBoundingClientRect()
    if (clientY >= rect.top && clientY <= rect.bottom) return i
  }
  return rows.length - 1
}

function onSongPointerMove(event: PointerEvent) {
  const from = dragIndex.value
  if (from === null) return
  // 抖动阈值：小于 4px 视为点击，不进入拖动
  if (!isDragging.value && Math.abs(event.clientY - dragStartY) < 4) return
  isDragging.value = true

  const over = rowIndexAt(event.clientY)
  const pl = currentPlaylist.value
  if (over === null || !pl || over === from) return

  // 实时换位：被拖的行跟着指针一行一行挪
  const songs = pl.songs.slice()
  const [moved] = songs.splice(from, 1)
  songs.splice(over, 0, moved)
  pl.songs = songs
  dragIndex.value = over
}

function onSongPointerUp() {
  window.removeEventListener('pointermove', onSongPointerMove)
  window.removeEventListener('pointerup', onSongPointerUp)
  window.removeEventListener('pointercancel', onSongPointerUp)
  const pl = currentPlaylist.value
  const moved = isDragging.value
  dragIndex.value = null
  isDragging.value = false
  if (!moved || !pl) return
  lastDragEndAt = Date.now()
  void saveOrder(pl, pl.songs)
}

async function saveOrder(pl: MusicPlaylist, songs: MusicSong[]) {
  try {
    await musicReorder(pl.name, songs.map((s) => s.filename))
  } catch (err) {
    toast(t('music.reorderFailed', { msg: err instanceof Error ? err.message : String(err) }), 'error')
    await loadPlaylists()
  }
}

// ===== 删除 =====
const deleting = ref(false)
async function onDeletePlaylist(name: string) {
  if (deleting.value) return
  if (!(await confirmDialog(t('music.confirmDeletePlaylist', { name })))) return
  deleting.value = true
  try {
    await musicDeletePlaylist(name)
    // 正在播的歌单被删掉时，停掉播放（文件已经不存在了）
    if (player.current?.playlist === name) {
      player.current = null
      player.playing = false
      player.currentTime = 0
      player.duration = 0
      player.queue = []
    }
    if (currentPlaylistName.value === name) currentPlaylistName.value = ''
    await loadPlaylists()
    toast(t('music.deletedPlaylist', { name }), 'success')
  } catch (err) {
    toast(t('music.deleteFailed', { msg: err instanceof Error ? err.message : String(err) }), 'error')
  } finally {
    deleting.value = false
  }
}

async function onRemoveSong(song: MusicSong) {
  if (!currentPlaylist.value || deleting.value) return
  if (!(await confirmDialog(t('music.confirmRemoveSong', { name: song.filename })))) return
  deleting.value = true
  try {
    await musicRemoveSong(currentPlaylist.value.name, song.filename)
    // 若移除的正是当前播放的歌，停止全局播放并清空
    if (
      player.current
      && player.current.song.filename === song.filename
      && player.current.playlist === currentPlaylist.value.name
    ) {
      player.current = null
      player.playing = false
      player.currentTime = 0
      player.duration = 0
      player.queue = []
    }
    await loadPlaylists()
    toast(t('music.removedSong', { name: song.filename }), 'success')
  } catch (err) {
    toast(t('music.deleteFailed', { msg: err instanceof Error ? err.message : String(err) }), 'error')
  } finally {
    deleting.value = false
  }
}

// ===== 播放（委托给全局播放器，切换页面不中断） =====
import { player, playSong as playerPlay } from '../utils/player'

function formatSize(bytes: number): string {
  if (!bytes) return ''
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

/** 视频文件：WebView 的 <audio> 直接解码音轨，只出声不放画面 */
function isVideo(filename: string): boolean {
  return /\.(mp4|m4v|mov|webm|ogv|mkv)$/i.test(filename)
}

/** 从当前歌单发起播放（整个歌单作为队列，供全局播放条连播） */
function playSong(song: MusicSong) {
  // 刚拖动完的松手别顺带触发播放
  if (Date.now() - lastDragEndAt < 300) return
  if (!currentPlaylist.value) return
  playerPlay(song, currentPlaylist.value.name, currentPlaylist.value.songs)
}

/** 按歌单播放：从第一首开始，整个歌单进队列连播（双击侧栏歌单触发） */
function playPlaylistOf(pl: MusicPlaylist) {
  if (pl.songs.length === 0) return
  playerPlay(pl.songs[0], pl.name, pl.songs)
}

onMounted(async () => {
  await loadPlaylists()
})

defineExpose({ loadPlaylists })
</script>

<template>
  <div class="music-page">
    <div class="music-toolbar">
      <span class="music-toolbar-title">{{ t('music.title') }}</span>
      <div class="music-actions">
        <button class="music-btn" :disabled="importing" @click="importFiles">
          {{ t('music.importFiles') }}
        </button>
        <button class="music-btn" :disabled="importing" @click="importFolder">
          {{ t('music.importFolder') }}
        </button>
      </div>
    </div>

    <div class="music-body">
      <!-- 歌单侧栏 -->
      <aside class="music-playlists">
        <div class="music-playlists-head">
          <span>{{ t('music.playlists') }}</span>
          <button class="music-new-playlist" :title="t('music.newPlaylist')" @click="openCreate">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          </button>
        </div>
        <div v-if="loading" class="music-empty">{{ t('music.loading') }}</div>
        <div v-else-if="playlists.length === 0" class="music-empty">
          {{ t('music.noPlaylists') }}
        </div>
        <ul v-else class="music-playlist-list">
          <li
            v-for="p in playlists"
            :key="p.name"
            class="music-playlist-item"
            :class="{ active: p.name === currentPlaylistName }"
            :title="t('music.playPlaylist')"
            @click="currentPlaylistName = p.name"
            @dblclick="playPlaylistOf(p)"
          >
            <span class="music-playlist-name">{{ p.name }}</span>
            <span class="music-playlist-count">{{ p.songs.length }}</span>
            <button
              class="music-del-icon"
              :title="t('music.deletePlaylist')"
              :disabled="deleting"
              @click.stop="onDeletePlaylist(p.name)"
            ><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg></button>
          </li>
        </ul>
        <p v-if="importMsg" class="music-import-msg">{{ importMsg }}</p>
      </aside>

      <!-- 歌曲列表 -->
      <div class="music-songs">
        <div v-if="!currentPlaylist" class="music-empty music-empty-center">
          {{ t('music.selectPlaylist') }}
        </div>
        <template v-else>
          <div class="music-songs-head">
            <span>{{ currentPlaylist.name }}</span>
            <span class="music-songs-count">{{ currentPlaylist.songs.length }} {{ t('music.songs') }}</span>
          </div>
          <div v-if="currentPlaylist.songs.length === 0" class="music-empty music-empty-center">
            {{ t('music.noSongs') }}
          </div>
          <ul v-else class="music-song-list" ref="songListRef">
            <li
              v-for="(song, index) in currentPlaylist.songs"
              :key="song.filename"
              class="music-song-item"
              :class="{
                active: player.current?.song.filename === song.filename,
                dragging: isDragging && dragIndex === index,
              }"
              :title="t('music.dragToSort')"
              @pointerdown="onSongPointerDown(index, $event)"
              @dblclick="playSong(song)"
            >
              <span class="music-song-name">{{ song.filename }}</span>
              <span v-if="isVideo(song.filename)" class="music-video-badge">{{ t('music.videoBadge') }}</span>
              <span class="music-song-size">{{ formatSize(song.size) }}</span>
              <button
                class="music-play-icon"
                :title="t('music.play')"
                @click.stop="playSong(song)"
              ><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></button>
              <button
                class="music-del-icon"
                :title="t('music.removeSong')"
                :disabled="deleting"
                @click.stop="onRemoveSong(song)"
              ><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg></button>
            </li>
          </ul>
        </template>
      </div>
    </div>

    <p v-if="error" class="music-error">{{ error }}</p>

    <!-- 新建歌单：应用内弹层（不用系统 prompt） -->
    <div v-if="showCreate" class="music-modal-overlay" @click.self="closeCreate">
      <div class="music-modal" role="dialog" aria-modal="true">
        <div class="music-modal-title">{{ t('music.newPlaylist') }}</div>
        <input
          ref="createInput"
          v-model="newName"
          class="music-modal-input"
          type="text"
          maxlength="40"
          :placeholder="t('music.playlistNamePlaceholder')"
          @keydown.enter.prevent="submitCreate"
          @keydown.esc="closeCreate"
        />
        <p v-if="createError" class="music-modal-error">{{ createError }}</p>
        <div class="music-modal-actions">
          <button class="music-btn" :disabled="creating" @click="closeCreate">
            {{ t('common.cancel') }}
          </button>
          <button class="music-btn primary" :disabled="creating" @click="submitCreate">
            {{ creating ? t('music.creating') : t('common.confirm') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.music-page {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--content-bg, transparent);
}

/* ===== 工具栏 ===== */
.music-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 20px 10px 20px;
  border-bottom: 1px solid var(--border-color);
  flex-shrink: 0;
}

.music-toolbar-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-color);
}

.music-actions {
  display: flex;
  gap: 8px;
}

.music-btn {
  padding: 6px 14px;
  border-radius: 8px;
  border: none;
  background: var(--button-bg);
  color: var(--text-color);
  font-size: 13px;
  cursor: pointer;
  transition: background 0.2s ease;
}

.music-btn:hover:not(:disabled) {
  background: var(--button-hover-bg, var(--accent-color));
  color: #fff;
}

.music-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.music-btn.primary {
  background: var(--accent-color);
  color: var(--accent-text-color, #fff);
}

.music-btn.primary:hover:not(:disabled) {
  opacity: 0.9;
}

/* ===== 主体布局 ===== */
.music-body {
  flex: 1;
  display: flex;
  min-height: 0;
}

.music-playlists {
  width: 210px;
  flex-shrink: 0;
  border-right: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 10px 8px;
}

.music-playlists-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-secondary, var(--text-color));
  opacity: 0.7;
  padding: 4px 8px 8px 8px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.music-new-playlist {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  opacity: 0.85;
  transition: background 0.15s ease, opacity 0.15s ease;
}

.music-new-playlist:hover {
  opacity: 1;
  background: var(--button-bg);
}

.music-new-playlist svg {
  width: 13px;
  height: 13px;
  display: block;
}

.music-playlist-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.music-playlist-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 8px;
  cursor: pointer;
  color: var(--text-color);
  font-size: 13px;
  transition: background 0.15s ease;
}

.music-playlist-item:hover {
  background: var(--button-bg);
}

.music-playlist-item.active {
  background: var(--accent-color);
  color: #fff;
}

.music-playlist-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.music-playlist-count {
  font-size: 11px;
  opacity: 0.6;
}

.music-playlist-item.active .music-playlist-count {
  opacity: 0.85;
}

.music-import-msg {
  margin: 10px 8px 0 8px;
  font-size: 12px;
  color: var(--text-secondary, var(--text-color));
  opacity: 0.8;
}

/* ===== 歌曲列表 ===== */
.music-songs {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow-y: auto;
  padding: 10px 16px;
}

.music-songs-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 4px 10px 4px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-color);
}

.music-songs-count {
  font-size: 12px;
  font-weight: 400;
  opacity: 0.65;
}

.music-song-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.music-song-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 8px;
  cursor: pointer;
  color: var(--text-color);
  font-size: 13px;
  transition: background 0.15s ease;
}

.music-song-item:hover {
  background: var(--button-bg);
}

.music-song-item.active {
  background: var(--accent-color);
  color: #fff;
}

/* 拖动中的行：抬高一层，跟手移动时能看出是哪一行在被拖 */
.music-song-item.dragging {
  background: var(--accent-soft, rgba(58, 111, 130, 0.16));
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.18);
  cursor: grabbing;
  transition: none;
}

.music-song-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.music-song-size {
  font-size: 11px;
  opacity: 0.6;
  flex-shrink: 0;
}

.music-video-badge {
  flex-shrink: 0;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(128, 128, 128, 0.22);
  color: inherit;
  opacity: 0.75;
}

.music-play-icon,
.music-del-icon {
  flex-shrink: 0;
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.7;
  font-size: 12px;
  cursor: pointer;
  padding: 3px 5px;
  border-radius: 4px;
}

.music-play-icon:hover,
.music-del-icon:hover:not(:disabled) {
  opacity: 1;
  background: rgba(128, 128, 128, 0.25);
}

.music-del-icon:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.music-play-icon svg,
.music-del-icon svg {
  width: 13px;
  height: 13px;
  display: block;
}

/* ===== 空态/错误 ===== */
.music-empty {
  font-size: 13px;
  color: var(--text-secondary, var(--text-color));
  opacity: 0.6;
  padding: 12px 8px;
}

.music-empty-center {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}

.music-error {
  margin: 0 20px 6px 20px;
  font-size: 12px;
  color: var(--danger-color, #e5484d);
}

/* ===== 新建歌单弹层（铺满整窗：侧栏与标题栏一起压暗，和其它弹窗一致） ===== */
.music-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.4);
}

.music-modal {
  width: 320px;
  max-width: 80%;
  padding: 20px 22px;
  border-radius: 14px;
  background: var(--popup-bg, #ffffff);
  border: 1px solid var(--border-color);
  box-shadow: var(--popup-shadow, 0 12px 40px rgba(0, 0, 0, 0.18));
}

.music-modal-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-color);
  margin-bottom: 14px;
}

.music-modal-input {
  width: 100%;
  box-sizing: border-box;
  padding: 9px 12px;
  border-radius: 8px;
  border: 1px solid var(--border-color);
  background: var(--input-bg, var(--button-bg));
  color: var(--text-color);
  font-size: 13px;
  outline: none;
}

.music-modal-input:focus {
  border-color: var(--accent-color);
}

.music-modal-error {
  margin: 10px 0 0 0;
  font-size: 12px;
  color: var(--danger-color, #e5484d);
}

.music-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 18px;
}
</style>