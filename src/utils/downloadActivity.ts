import { reactive } from 'vue'

/**
 * 轻量下载活动状态：模组 / 资源包 / 光影包 / 在线整合包文件下载时，
 * 顶部标题栏复用它显示一条和「游戏本体」一致的进度条。
 *
 * 具体百分比由后端 mod-install-progress 事件更新；没有细粒度进度的操作
 * 会显示不确定进度条，直到 finishDownloadActivity()。
 */
export const downloadActivity = reactive({
  visible: false,
  label: '',
  stage: '',
  progress: 0,
  indeterminate: false,
  status: 'idle' as 'idle' | 'downloading' | 'completed' | 'failed',
  error: '',
})

let hideTimer: ReturnType<typeof setTimeout> | null = null

function clearHideTimer() {
  if (hideTimer) {
    clearTimeout(hideTimer)
    hideTimer = null
  }
}

export function startDownloadActivity(label: string) {
  clearHideTimer()
  downloadActivity.visible = true
  downloadActivity.label = label
  downloadActivity.stage = label
  downloadActivity.progress = 0
  downloadActivity.indeterminate = true
  downloadActivity.status = 'downloading'
  downloadActivity.error = ''
}

export function updateDownloadActivity(payload: any) {
  if (!downloadActivity.visible) return
  if (typeof payload?.progress === 'number') {
    downloadActivity.progress = Math.min(99, Math.max(0, Math.round(payload.progress)))
    downloadActivity.indeterminate = false
  } else {
    downloadActivity.indeterminate = true
  }
  if (payload?.stage) downloadActivity.stage = String(payload.stage)
}

export function finishDownloadActivity() {
  if (!downloadActivity.visible) return
  clearHideTimer()
  downloadActivity.progress = 100
  downloadActivity.indeterminate = false
  downloadActivity.status = 'completed'
  hideTimer = setTimeout(() => {
    downloadActivity.visible = false
    downloadActivity.progress = 0
    downloadActivity.stage = ''
    hideTimer = null
  }, 900)
}

export function failDownloadActivity() {
  clearHideTimer()
  downloadActivity.visible = false
  downloadActivity.progress = 0
  downloadActivity.stage = ''
  downloadActivity.status = 'failed'
}
