// ============ 全局播放器（单例 store） ============
// 播放状态提升到应用级：切换页面时 <audio> 常驻不销毁，音乐继续放。
// PlayerBar.vue 负责渲染播放条 + audio 元素；MusicView.vue 通过这里的
// 函数发起播放。audio 元素绑定在模块级变量（组件挂载时 bindAudio）。

import { reactive } from 'vue'
import { musicStreamUrl } from './tauri'
import type { MusicSong } from './tauri'

export interface QueueItem {
  song: MusicSong
  playlist: string
}

/** 播放模式：顺序 / 单曲循环 / 随机 */
export type PlayMode = 'order' | 'repeatOne' | 'shuffle'

export interface PlayerState {
  /** 当前播放的歌曲（null = 没有播放） */
  current: QueueItem | null
  playing: boolean
  currentTime: number
  duration: number
  volume: number
  /** 播放队列（当前歌单全部歌曲），供上一首/下一首/连播使用 */
  queue: QueueItem[]
  /** 播放模式：顺序 / 单曲循环 / 随机 */
  mode: PlayMode
}

export const player = reactive<PlayerState>({
  current: null,
  playing: false,
  currentTime: 0,
  duration: 0,
  volume: 0.8,
  queue: [],
  mode: 'order',
})

/** 常驻的 <audio> 元素句柄（由 PlayerBar 绑定；切页不销毁） */
let audioEl: HTMLAudioElement | null = null

/** PlayerBar 挂载时调用；传入 null 解绑 */
export function bindAudio(el: HTMLAudioElement | null) {
  audioEl = el
  if (el) el.volume = player.volume
}

/** 从歌单发起播放：songs 为当前歌单全部歌曲，组成播放队列 */
export function playSong(song: MusicSong, playlist: string, songs: MusicSong[]) {
  player.queue = songs.map((s) => ({ song: s, playlist }))
  player.current = { song, playlist }
  player.currentTime = 0
  player.duration = 0
  if (!audioEl) return
  audioEl.src = musicStreamUrl(song.relPath)
  audioEl.volume = player.volume
  audioEl.play().catch(() => {
    player.playing = false
  })
  player.playing = true
}

/** 播放 / 暂停 */
export function togglePlay() {
  if (!audioEl || !player.current) return
  if (audioEl.paused) {
    audioEl.play().catch(() => {})
    player.playing = true
  } else {
    audioEl.pause()
    player.playing = false
  }
}

function move(step: number) {
  if (!player.current || player.queue.length === 0) return
  const idx = player.queue.findIndex(
    (q) => q.song.filename === player.current?.song.filename && q.playlist === player.current?.playlist,
  )
  if (idx < 0) return

  let next: number
  if (player.mode === 'shuffle' && player.queue.length > 1) {
    // 随机：随便挑一首，但不连着放同一首
    do {
      next = Math.floor(Math.random() * player.queue.length)
    } while (next === idx)
  } else {
    next = (idx + step + player.queue.length) % player.queue.length
  }

  const target = player.queue[next]
  playSong(target.song, target.playlist, player.queue.map((q) => q.song))
}

export function playNext() {
  move(1)
}

export function playPrev() {
  move(-1)
}

/** 切换播放模式：顺序 → 单曲循环 → 随机 → 顺序 */
export function cycleMode(): PlayMode {
  player.mode = player.mode === 'order'
    ? 'repeatOne'
    : player.mode === 'repeatOne'
      ? 'shuffle'
      : 'order'
  return player.mode
}

export function seek(time: number) {
  player.currentTime = time
  if (audioEl) audioEl.currentTime = time
}

export function setVolume(v: number) {
  player.volume = v
  if (audioEl) audioEl.volume = v
}

// ===== audio 元素事件回调（PlayerBar 的 <audio> 绑定到这些） =====
export function onTimeUpdate() {
  if (audioEl) player.currentTime = audioEl.currentTime
}

export function onLoadedMetadata() {
  if (audioEl) player.duration = audioEl.duration || 0
}

export function onEnded() {
  // 单曲循环：原地重播，队列不动
  if (player.mode === 'repeatOne' && audioEl && player.current) {
    audioEl.currentTime = 0
    audioEl.play().catch(() => {
      player.playing = false
    })
    player.currentTime = 0
    return
  }
  player.playing = false
  playNext()
}

export function onAudioError() {
  player.playing = false
}

export function formatTime(sec: number): string {
  if (!sec || Number.isNaN(sec)) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}