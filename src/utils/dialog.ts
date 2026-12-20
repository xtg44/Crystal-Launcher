import { ref } from 'vue'

// 用 ref 而不是 reactive：ConfirmHost 会解构 useConfirmDialog() 的返回值，
// 布尔/字符串这类原始值从 reactive 对象里解构出来是快照，v-if 就永远不会变 true
// （弹窗不显示，表现为"点了删除没反应"）。解构 ref 则保持响应式。
const visible = ref(false)
const message = ref('')
let resolver: null | ((ok: boolean) => void) = null

export function confirmDialog(msg: string): Promise<boolean> {
  // 上一个确认框还开着时（连点两下删除），先把它的 Promise 以「取消」收尾，
  // 否则旧 Promise 永远悬着，调用方的 deleting 状态会一直卡住，按钮全部变灰。
  if (resolver) resolveConfirm(false)
  message.value = msg
  visible.value = true
  return new Promise(resolve => {
    resolver = resolve
  })
}

export function resolveConfirm(ok: boolean) {
  const r = resolver
  resolver = null
  visible.value = false
  if (r) r(ok)
}

export function useConfirmDialog() {
  return { visible, message }
}
