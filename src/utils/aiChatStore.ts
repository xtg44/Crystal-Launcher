import { computed, reactive } from 'vue'
import { listen } from '@tauri-apps/api/event'
import { aiChat, aiExecuteFileOps, getConfig, saveConfig } from './tauri'
import type { AiChatMessage, AiFileOp, AiUsage } from './tauri'
import { i18n } from '../i18n'

/**
 * AI 对话状态放在模块级 store 里，原因有两个：
 * 1. AiAssistantView 在 App.vue 里是 v-else-if 渲染，切到别的页面就卸载；
 *    状态留在组件内的话，回来时对话全没了，看起来就像「AI 中断了」。
 * 2. 流式事件在等待期间持续写入，卸载后仍需要落到同一份状态上。
 */

export interface ChatMsg {
  role: 'user' | 'assistant'
  content: string
  /** 深度思考内容（DeepSeek reasoning_content） */
  reasoning?: string
  /** 思考块是否展开 */
  reasoningOpen?: boolean
  /** 工具执行记录 */
  statuses?: string[]
  usage?: AiUsage
  /** 正在流式接收 */
  streaming?: boolean
}

type Translate = (key: string, named?: Record<string, unknown>) => string
const t = i18n.global.t as unknown as Translate

export const aiState = reactive({
  messages: [] as ChatMsg[],
  sending: false,
  error: '',
  pendingOps: null as AiFileOp[] | null,
  executing: false,
  /** 深度思考开关（仅 DeepSeek 生效） */
  thinking: true,
  provider: 'deepseek',
  configLoaded: false,
})

export const aiSupportsThinking = computed(
  () => aiState.provider === 'deepseek',
)

function withAttribution(reply: string, usedWiki: boolean): string {
  if (!reply.trim() || !usedWiki) return reply
  if (reply.includes('Minecraft Wiki')) return reply
  return reply + '\n\n' + t('ai.attribution')
}

function toolLabel(tool: string): string {
  if (tool === 'list_dir') return t('ai.toolList')
  if (tool === 'read_file') return t('ai.toolRead')
  return tool
}

/** 读取配置（每次进入 AI 页都刷新，设置里换了提供商也能立刻反映） */
export async function refreshAiConfig() {
  try {
    const config = await getConfig() as Record<string, unknown>
    aiState.provider = (config.ai_provider as string) || 'deepseek'
    aiState.thinking = config.ai_thinking !== false
  } catch {
    // 读取失败保持上次的值
  } finally {
    aiState.configLoaded = true
  }
}

/** 切换深度思考并持久化；失败时静默保留当前 UI 状态 */
export async function setAiThinking(value: boolean) {
  aiState.thinking = value
  try {
    const config = await getConfig() as Record<string, unknown>
    config.ai_thinking = value
    await saveConfig(config)
  } catch {
    // 保存失败不影响本次会话使用
  }
}

export async function sendAiMessage(content: string): Promise<void> {
  const text = content.trim()
  if (!text || aiState.sending) return

  aiState.error = ''
  aiState.messages.push({ role: 'user', content: text })

  // 占位 assistant 消息：流式事件逐字填充
  const assistant = reactive<ChatMsg>({
    role: 'assistant',
    content: '',
    reasoning: '',
    reasoningOpen: false,
    statuses: [],
    streaming: true,
  })
  aiState.messages.push(assistant)

  // 历史消息不含占位 assistant，也不含仅用于展示的 reasoning/statuses
  const history: AiChatMessage[] = aiState.messages
    .filter((m) => m !== assistant)
    .map((m) => ({ role: m.role, content: m.content }))

  aiState.sending = true
  let unlisten: (() => void) | null = null
  try {
    unlisten = await listen<any>('ai-stream', (event) => {
      const p = event.payload
      if (p.kind === 'content') {
        // 内容开始输出时收起思考块，避免长推理把答案挤到屏幕外
        if (!assistant.content) assistant.reasoningOpen = false
        assistant.content += p.text
      } else if (p.kind === 'reasoning') {
        if (!assistant.reasoning) assistant.reasoningOpen = true
        assistant.reasoning = (assistant.reasoning || '') + p.text
      } else if (p.kind === 'status') {
        const line = toolLabel(p.tool) + (p.path ? ' ' + p.path : '')
        assistant.statuses = [...(assistant.statuses || []), line]
      } else if (p.kind === 'reset') {
        // 后端自动重试前清空本轮，避免重复文本
        assistant.content = ''
        assistant.reasoning = ''
        assistant.statuses = []
      }
    })

    const result = await aiChat(history)
    assistant.content = withAttribution(result.reply || assistant.content, result.usedWiki)
    assistant.reasoning = result.reasoning || assistant.reasoning
    assistant.usage = result.usage
    // 回答结束后把思考块收起，需要时可手动展开
    assistant.reasoningOpen = false

    const ops: AiFileOp[] = []
    for (const call of result.toolCalls || []) {
      if (call.name === 'modify_files' && call.arguments?.operations) {
        for (const op of call.arguments.operations) {
          if (op && op.action && op.path) {
            ops.push({ action: op.action, path: op.path, content: op.content })
          }
        }
      }
    }
    if (ops.length > 0) aiState.pendingOps = ops
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    aiState.error = t('ai.errorPrefix', { msg })
    if (!assistant.content) assistant.content = aiState.error
  } finally {
    aiState.sending = false
    assistant.streaming = false
    if (unlisten) unlisten()
  }
}

/** 用户批准后执行文件操作 */
export async function approveAiOps(): Promise<void> {
  if (!aiState.pendingOps || aiState.executing) return
  aiState.executing = true
  aiState.error = ''
  try {
    await aiExecuteFileOps(aiState.pendingOps)
    aiState.pendingOps = null
    aiState.messages.push({ role: 'assistant', content: t('ai.execDone') })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    aiState.error = t('ai.errorPrefix', { msg })
  } finally {
    aiState.executing = false
  }
}

export function rejectAiOps(): void {
  if (aiState.executing) return
  aiState.pendingOps = null
  aiState.messages.push({ role: 'assistant', content: t('ai.execRejected') })
}

export function toggleAiReasoning(index: number): void {
  const msg = aiState.messages[index]
  if (!msg) return
  msg.reasoningOpen = !msg.reasoningOpen
}
