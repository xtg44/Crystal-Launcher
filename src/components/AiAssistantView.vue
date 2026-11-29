<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import MarkdownIt from 'markdown-it'
import {
  aiState,
  aiSupportsThinking,
  approveAiOps,
  refreshAiConfig,
  rejectAiOps,
  sendAiMessage,
  setAiThinking,
  toggleAiReasoning,
} from '../utils/aiChatStore'

const { t } = useI18n()

// Markdown 渲染：不解析原始 HTML；链接只允许 http(s)/mailto
const md = new MarkdownIt({ html: false, linkify: true, breaks: true })
md.validateLink = (url: string) => /^(https?:|mailto:)/i.test(url)

function renderMd(content: string): string {
  return md.render(content)
}

const input = ref('')
const chatListRef = ref<HTMLElement | null>(null)
const stickToBottom = ref(true)

const messages = computed(() => aiState.messages)
const supportsThinking = computed(() => aiSupportsThinking.value)

async function scrollToBottom() {
  await nextTick()
  const el = chatListRef.value
  if (el) el.scrollTop = el.scrollHeight
}

function onChatScroll() {
  const el = chatListRef.value
  if (!el) return
  stickToBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 48
}

async function send(text?: string) {
  const content = (text ?? input.value).trim()
  if (!content || aiState.sending) return
  input.value = ''
  stickToBottom.value = true
  await sendAiMessage(content)
}

async function analyzeCrash() {
  if (aiState.sending) return
  await send(t('ai.findCrashPrompt'))
}

async function onThinkingChange(event: Event) {
  await setAiThinking((event.target as HTMLInputElement).checked)
}

async function approve() {
  await approveAiOps()
}

async function reject() {
  rejectAiOps()
}

const lastMessageLength = computed(() => {
  const last = aiState.messages[aiState.messages.length - 1]
  if (!last) return 0
  return (last.content?.length || 0) + (last.reasoning?.length || 0) + (last.statuses?.length || 0) * 1000
})

watch(
  () => [aiState.messages.length, lastMessageLength.value],
  () => {
    if (stickToBottom.value) scrollToBottom()
  },
)

onMounted(async () => {
  await refreshAiConfig()
  scrollToBottom()
})
</script>

<template>
  <div class="ai-content">
    <header class="ai-header">
      <h1 class="ai-title">{{ t('ai.title') }}</h1>
      <div class="ai-actions">
        <label v-if="supportsThinking" class="think-toggle" :title="t('ai.thinking')">
          <input type="checkbox" :checked="aiState.thinking" @change="onThinkingChange" />
          <span class="think-track"><span class="think-thumb"></span></span>
          <span class="think-label">{{ t('ai.thinking') }}</span>
        </label>
        <button class="ai-crash-btn" :disabled="aiState.sending" @click="analyzeCrash">
          {{ aiState.sending ? t('ai.sending') : t('ai.analyzeCrash') }}
        </button>
      </div>
    </header>

    <div class="ai-chat" ref="chatListRef" @scroll="onChatScroll">
      <div v-if="messages.length === 0" class="ai-empty">
        <p class="ai-empty-title">{{ t('ai.emptyHint') }}</p>
        <p class="ai-empty-hint">{{ t('ai.hint') }}</p>
      </div>

      <div v-for="(m, i) in messages" :key="i" class="ai-msg" :class="m.role">
        <template v-if="m.role === 'assistant'">
          <!-- 思考过程：放在答案上方，默认折叠；流式推理时自动展开 -->
          <div v-if="m.reasoning" class="ai-reasoning" :class="{ open: m.reasoningOpen }">
            <button class="ai-reasoning-toggle" @click="toggleAiReasoning(i)">
              <svg viewBox="0 0 12 12" class="ai-chevron" aria-hidden="true">
                <path d="M4 2.5 7.5 6 4 9.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              <span>{{ t('ai.thinking') }}</span>
              <span v-if="m.streaming && !m.content" class="ai-reasoning-live">{{ t('ai.sending') }}</span>
            </button>
            <div v-if="m.reasoningOpen" class="ai-reasoning-body">{{ m.reasoning }}</div>
          </div>

          <div v-if="m.content" class="ai-bubble" v-html="renderMd(m.content)"></div>
          <div v-else-if="m.streaming && !m.reasoning" class="ai-thinking">{{ t('ai.sending') }}</div>

          <!-- 工具记录放在回答下方，不再压在对话上面 -->
          <div v-if="m.streaming && m.statuses?.length && !m.content" class="ai-live-tool">
            {{ m.statuses[m.statuses.length - 1] }}…
          </div>
          <details v-if="m.statuses?.length" class="ai-tools">
            <summary>{{ t('ai.toolsUsed', { count: m.statuses.length }) }}</summary>
            <div v-for="(st, si) in m.statuses" :key="si" class="ai-tool-line">{{ st }}</div>
          </details>

          <div v-if="m.usage && m.usage.totalTokens" class="ai-usage">
            ↑{{ m.usage.promptTokens }} ↓{{ m.usage.completionTokens }} tokens
          </div>
        </template>

        <div v-else class="ai-bubble">{{ m.content }}</div>
      </div>
    </div>

    <!-- 文件操作审批 -->
    <div v-if="aiState.pendingOps && aiState.pendingOps.length" class="ai-approval">
      <div class="ai-approval-title">{{ t('ai.toolTitle') }}</div>
      <div v-for="(op, i) in aiState.pendingOps" :key="i" class="ai-op">
        <span class="ai-op-badge" :class="op.action">
          {{ op.action === 'delete_file' ? t('ai.opDelete') : t('ai.opWrite') }}
        </span>
        <span class="ai-op-path">{{ op.path }}</span>
      </div>
      <div v-if="aiState.pendingOps.some((o) => o.action === 'write_file' && o.content)" class="ai-op-preview">
        <pre>{{ aiState.pendingOps.find((o) => o.action === 'write_file' && o.content)?.content }}</pre>
      </div>
      <div class="ai-approval-actions">
        <button class="ai-btn ghost" :disabled="aiState.executing" @click="reject">{{ t('ai.reject') }}</button>
        <button class="ai-btn primary" :disabled="aiState.executing" @click="approve">
          {{ aiState.executing ? t('ai.executing') : t('ai.approve') }}
        </button>
      </div>
    </div>

    <div v-if="aiState.error" class="ai-error">{{ aiState.error }}</div>

    <div class="ai-composer">
      <input
        type="text"
        v-model="input"
        class="ai-input"
        :placeholder="t('ai.inputPlaceholder')"
        :disabled="aiState.sending"
        @keyup.enter="send()"
      />
      <button
        class="ai-send-btn"
        :disabled="aiState.sending || !input.trim()"
        :aria-label="t('ai.send')"
        :title="t('ai.send')"
        @click="send()"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 19V5" />
          <path d="m6 11 6-6 6 6" />
        </svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
.ai-content {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 12px 18px 14px;
  box-sizing: border-box;
  gap: 10px;
  overflow: hidden;
}
.ai-header,
.ai-chat,
.ai-composer,
.ai-approval,
.ai-error {
  width: 100%;
  max-width: 820px;
  margin-left: auto;
  margin-right: auto;
}
.ai-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
  padding: 2px 0;
}
.ai-title {
  margin: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 16px;
  font-weight: 500;
  color: var(--text-color);
}
.ai-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ai-crash-btn {
  flex-shrink: 0;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: transparent;
  color: var(--text-color);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.ai-crash-btn:hover:not(:disabled) {
  background: var(--row-hover);
}
.ai-crash-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* 深度思考开关 */
.think-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  user-select: none;
}
.think-toggle input {
  display: none;
}
.think-track {
  width: 28px;
  height: 16px;
  border-radius: 8px;
  background: var(--button-bg);
  position: relative;
  transition: background-color 160ms ease;
  flex-shrink: 0;
}
.think-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--text-color);
  opacity: 0.65;
  transition: transform 160ms ease, opacity 160ms ease;
}
.think-toggle input:checked + .think-track {
  background: var(--accent-soft);
}
.think-toggle input:checked + .think-track .think-thumb {
  transform: translateX(12px);
  background: var(--accent-color);
  opacity: 1;
}
.think-label {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 11px;
  color: var(--label-color);
  white-space: nowrap;
}

/* 对话 */
.ai-chat {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 6px 2px 8px;
  min-height: 0;
}
.ai-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 24px 24px;
  text-align: center;
}
.ai-empty-title {
  margin: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 14px;
  font-weight: 500;
  color: var(--text-color);
}
.ai-empty-hint {
  margin: 0;
  max-width: 430px;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--label-color);
}
.ai-msg {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ai-msg.user {
  align-items: flex-end;
}
.ai-msg.assistant {
  align-items: flex-start;
}
.ai-bubble {
  max-width: 100%;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 13px;
  line-height: 1.7;
  white-space: normal;
  word-break: break-word;
  color: var(--text-color);
}
.ai-msg.user .ai-bubble {
  max-width: 72%;
  padding: 8px 12px;
  border-radius: 12px 12px 4px 12px;
  background: var(--accent-soft);
  color: var(--text-color);
}
.ai-msg.assistant .ai-bubble {
  padding: 0;
  background: transparent;
}
.ai-thinking {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 12px;
  color: var(--label-color);
}
.ai-usage {
  font-family: 'SF Mono', 'Menlo', 'Consolas', monospace;
  font-size: 9.5px;
  color: var(--label-color);
  opacity: 0.7;
  font-variant-numeric: tabular-nums;
}

/* 深度思考块 */
.ai-reasoning {
  width: 100%;
  max-width: 100%;
  border: 1px solid var(--border-color);
  border-radius: 9px;
  background: var(--card-bg);
  overflow: hidden;
}
.ai-reasoning-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border: none;
  background: transparent;
  color: var(--label-color);
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 11px;
  cursor: pointer;
  text-align: left;
}
.ai-reasoning-toggle:hover {
  background: var(--row-hover);
}
.ai-chevron {
  width: 10px;
  height: 10px;
  flex-shrink: 0;
  transition: transform 160ms ease;
}
.ai-reasoning.open .ai-chevron {
  transform: rotate(90deg);
}
.ai-reasoning-live {
  margin-left: auto;
  font-size: 10px;
  opacity: 0.75;
}
.ai-reasoning-body {
  max-height: 220px;
  overflow-y: auto;
  padding: 0 10px 9px 24px;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--label-color);
  white-space: pre-wrap;
  word-break: break-word;
}

/* 工具记录 */
.ai-tools {
  width: 100%;
  font-family: 'SF Mono', 'Menlo', 'Consolas', monospace;
  font-size: 10.5px;
  color: var(--label-color);
}
.ai-tools summary {
  cursor: pointer;
  padding: 2px 0;
  opacity: 0.8;
}
.ai-tool-line {
  padding: 1px 0 1px 12px;
  opacity: 0.7;
  word-break: break-all;
}
.ai-live-tool {
  font-family: 'SF Mono', 'Menlo', 'Consolas', monospace;
  font-size: 10.5px;
  color: var(--label-color);
  opacity: 0.75;
}

/* 气泡内 Markdown 排版 */
.ai-bubble p {
  margin: 0 0 7px;
}
.ai-bubble p:last-child {
  margin-bottom: 0;
}
.ai-bubble h1,
.ai-bubble h2,
.ai-bubble h3,
.ai-bubble h4 {
  margin: 10px 0 5px;
  font-size: 13.5px;
  font-weight: 600;
}
.ai-bubble ul,
.ai-bubble ol {
  margin: 5px 0;
  padding-left: 20px;
}
.ai-bubble li {
  margin: 2px 0;
}
.ai-bubble code {
  font-family: 'SF Mono', 'Menlo', 'Consolas', monospace;
  font-size: 11.5px;
  background: var(--button-bg);
  border-radius: 4px;
  padding: 1px 5px;
}
.ai-bubble pre {
  margin: 7px 0;
  padding: 9px 11px;
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  overflow-x: auto;
}
.ai-bubble pre code {
  background: transparent;
  padding: 0;
}
.ai-bubble a {
  color: var(--accent-color);
  text-decoration: none;
  border-bottom: 1px solid var(--border-color);
}
.ai-bubble blockquote {
  margin: 7px 0;
  padding: 2px 10px;
  border-left: 2px solid var(--border-color);
  color: var(--label-color);
}
.ai-bubble table {
  border-collapse: collapse;
  margin: 7px 0;
  font-size: 12px;
}
.ai-bubble th,
.ai-bubble td {
  border: 1px solid var(--border-color);
  padding: 4px 8px;
}
.ai-bubble th {
  font-weight: 500;
  color: var(--label-color);
}
.ai-bubble hr {
  border: none;
  border-top: 1px solid var(--border-color);
  margin: 10px 0;
}

/* 文件操作审批 */
.ai-approval {
  flex-shrink: 0;
  border: 1px solid var(--border-color);
  background: var(--card-bg);
  border-radius: 10px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ai-approval-title {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-color);
}
.ai-op {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ai-op-badge {
  flex-shrink: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 10px;
  padding: 2px 7px;
  border-radius: 4px;
  color: var(--text-color);
  background: var(--button-bg);
}
.ai-op-badge.delete_file {
  color: #b91c1c;
  background: rgba(255, 59, 48, 0.12);
}
.ai-op-badge.write_file {
  color: var(--accent-color);
  background: var(--accent-soft);
}
.ai-op-path {
  font-family: 'SF Mono', 'Menlo', 'Consolas', monospace;
  font-size: 11px;
  color: var(--label-color);
  word-break: break-all;
}
.ai-op-preview pre {
  margin: 0;
  max-height: 120px;
  overflow: auto;
  font-family: 'SF Mono', 'Menlo', 'Consolas', monospace;
  font-size: 10.5px;
  color: var(--text-color);
  background: var(--input-bg);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  padding: 6px 8px;
  white-space: pre-wrap;
  word-break: break-all;
}
.ai-approval-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}
.ai-btn {
  height: 28px;
  padding: 0 12px;
  border: none;
  border-radius: 7px;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 12px;
  cursor: pointer;
  transition: opacity 140ms ease, background-color 140ms ease;
}
.ai-btn.ghost {
  background: transparent;
  color: var(--label-color);
  border: 1px solid var(--border-color);
}
.ai-btn.ghost:hover:not(:disabled) {
  background: var(--row-hover);
}
.ai-btn.primary {
  background: var(--accent-color);
  color: var(--accent-text-color);
}
.ai-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.ai-error {
  flex-shrink: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 11.5px;
  color: #ff3b30;
  line-height: 1.5;
}

/* 输入区：一个整体容器，发送按钮是唯一的强调元素 */
.ai-composer {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 6px 6px 12px;
  border: 1px solid var(--border-color);
  border-radius: 12px;
  background: var(--input-bg);
  transition: border-color 140ms ease;
}
.ai-composer:focus-within {
  border-color: var(--accent-color);
}
.ai-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0;
  border: none;
  background: transparent;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 13px;
  color: var(--text-color);
  outline: none;
}
.ai-input::placeholder {
  color: var(--label-color);
}
.ai-input:disabled {
  opacity: 0.6;
}
.ai-send-btn {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: var(--accent-color);
  color: var(--accent-text-color);
  cursor: pointer;
  transition: opacity 140ms ease;
}
.ai-send-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.ai-send-btn svg {
  width: 16px;
  height: 16px;
}

.ai-chat::-webkit-scrollbar,
.ai-reasoning-body::-webkit-scrollbar,
.ai-op-preview pre::-webkit-scrollbar {
  width: 4px;
}
.ai-chat::-webkit-scrollbar-track,
.ai-reasoning-body::-webkit-scrollbar-track,
.ai-op-preview pre::-webkit-scrollbar-track {
  background: transparent;
}
.ai-chat::-webkit-scrollbar-thumb,
.ai-reasoning-body::-webkit-scrollbar-thumb,
.ai-op-preview pre::-webkit-scrollbar-thumb {
  background: var(--button-bg);
  border-radius: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .ai-chevron,
  .think-thumb,
  .think-track,
  .ai-composer {
    transition: none;
  }
}
</style>
