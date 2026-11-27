/**
 * 阅读 AI 助手: 统一走 OpenAI 兼容的 chat/completions 接口。
 *  - 预设: 硅基流动 (免费模型) / 智谱 GLM-4-Flash (免费) / 豆包 (火山方舟) /
 *    本地 Ollama / 自定义
 *  - 桌面端经 Rust HTTP (支持代理, 无 CORS 限制), Web 端直接 fetch
 *  - SSE 流式输出
 */
import { fetchRemote } from './net'
import { useSettings } from '../stores/settings'
import { isDDLI } from '../ddli/session'
import { ddliAiStatus, openDDLIChat } from '../ddli/ai'


export interface AiProviderPreset {
  id: string
  /** 展示名 (含免费标注) */
  label: string
  baseUrl: string
  defaultModel: string
  /** 是否需要 API Key */
  needsKey: boolean
  /** 申请 Key 的入口 */
  docsUrl?: string
}

/** 内置试用通道 (Cloudflare Worker 中转, 密钥在服务端): 开箱即用, 有限速 */
export const TRIAL_BASE_URL = 'https://lightread-ai.jiangshu.ai/v1'

export const AI_PROVIDERS: AiProviderPreset[] = [
  {
    id: 'trial',
    label: '内置试用通道',
    baseUrl: TRIAL_BASE_URL,
    // 服务端转发到 SiliconFlow DeepSeek-V4-Flash (关思考); 旧客户端的 glm-4.7-flash 由 relay 映射到同一模型
    defaultModel: 'deepseek-ai/DeepSeek-V4-Flash',
    needsKey: false,
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V4-Flash',
    needsKey: true,
    docsUrl: 'https://cloud.siliconflow.cn/i/TxUlXG3u',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-flash',
    needsKey: true,
    docsUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    needsKey: true,
    docsUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
  },
  {
    id: 'qwen',
    label: '阿里云千问 (百炼)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    needsKey: true,
    docsUrl: 'https://bailian.console.aliyun.com/?apiKey=1',
  },
  {
    id: 'kimi',
    label: 'Kimi (月之暗面)',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    needsKey: true,
    docsUrl: 'https://platform.moonshot.cn/console/api-keys',
  },
  {
    id: 'doubao',
    label: '豆包 (火山方舟)',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: '',
    needsKey: true,
    docsUrl: 'https://console.volcengine.com/ark',
  },
  {
    id: 'ollama',
    label: '本地模型 (Ollama)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:7b',
    needsKey: false,
  },
  {
    id: 'custom',
    label: 'OpenAI 兼容自定义',
    baseUrl: '',
    defaultModel: '',
    needsKey: false,
  },
]

export const providerById = (id: string) =>
  AI_PROVIDERS.find(p => p.id === id) ?? AI_PROVIDERS[0]

export interface AiMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/** 匿名设备标识: 首启生成随机 id, 仅用于试用通道按设备限额, 不含任何个人信息 */
export function trialDeviceId(): string {
  try {
    return deviceId()
  } catch {
    return 'noid-' + Math.random().toString(36).slice(2, 12)
  }
}

function deviceId(): string {
  const KEY = 'lightread-device-id'
  let id = localStorage.getItem(KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(KEY, id)
  }
  return id
}

/** AI 是否已完成必要配置 */
export function aiConfigured(): boolean {
  if (isDDLI()) return !!ddliAiStatus.value?.enabled
  const s = useSettings()
  const preset = providerById(s.aiProvider)
  if (!s.aiBaseUrl.trim() || !s.aiModel.trim()) return false
  if (preset.needsKey && !s.aiApiKey.trim()) return false
  return true
}

/**
 * 流式对话。逐段 yield 增量文本; 非 2xx 时抛出带服务端信息的错误。
 * 服务端不支持流式时回退整段返回。
 */
export async function* chatStream(
  messages: AiMessage[],
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const hosted = isDDLI() ? await openDDLIChat(messages, signal) : null
  const s = useSettings()
  const url = s.aiBaseUrl.trim().replace(/\/+$/, '') + '/chat/completions'
  let res: Response
  try {
    res = hosted ? hosted.response : await fetchRemote(url, undefined, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream, application/json',
        ...(s.aiApiKey.trim() ? { authorization: `Bearer ${s.aiApiKey.trim()}` } : {}),
        ...(s.aiBaseUrl.startsWith(TRIAL_BASE_URL) ? { 'x-device-id': deviceId() } : {}),
      },
      body: JSON.stringify({ model: s.aiModel.trim(), messages, stream: true, temperature: 0.6 }),
      signal,
      raw: true,
    })
  } catch (error) {
    hosted?.cleanup()
    throw error
  }
  try {
  if (!res.ok) {
    const text = (await res.text().catch(() => '')).slice(0, 300)
    let message = text || res.statusText
    try {
      const data = JSON.parse(text)
      if (typeof data?.error?.message === 'string') message = data.error.message
    } catch { /* Non-JSON provider error. */ }
    hosted?.assertCurrent()
    throw new Error(`${res.status} ${message}`)
  }

  const contentType = res.headers.get('content-type') ?? ''
  // 服务端不支持流式 (返回整段 JSON)
  if (contentType.includes('application/json')) {
    const data = await res.json()
    hosted?.assertCurrent()
    if (data?.error) throw new Error(data.error.message || String(data.error))
    const content = data?.choices?.[0]?.message?.content
    if (content) yield String(content)
    return
  }

  const reader = res.body?.getReader?.()
  if (!reader) {
    const data = JSON.parse(await res.text())
    hosted?.assertCurrent()
    if (data?.error) throw new Error(data.error.message || String(data.error))
    const content = data?.choices?.[0]?.message?.content
    if (content) yield String(content)
    return
  }
  const decoder = new TextDecoder()
  let buffer = ''
  let doneFrame = false
  const parseLine = (line: string): string | null => {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) return null
    const payload = trimmed.slice(5).trim()
    if (payload === '[DONE]') { doneFrame = true; return null }
    let data: { error?: { message?: string }; choices?: Array<{ delta?: { content?: string } }> }
    try { data = JSON.parse(payload) } catch { return null }
    if (data?.error) throw new Error(data.error.message || String(data.error))
    return data?.choices?.[0]?.delta?.content ? String(data.choices[0].delta.content) : null
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      hosted?.assertCurrent()
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      if (done && buffer) lines.push(buffer)
      for (const line of lines) {
        const delta = parseLine(line)
        if (delta) { hosted?.assertCurrent(); yield delta }
        if (doneFrame) return
      }
      if (done) break
    }
    if (hosted && !doneFrame) throw new Error('AI stream ended before completion')
  } finally {
    try { await reader.cancel() } catch { /* Already closed. */ }
    reader.releaseLock()
  }
  } finally {
    hosted?.abort()
    hosted?.cleanup()
  }
}

/** 阅读场景的系统提示 */
export function readerSystemPrompt(book: { title?: string; author?: string }, chapter: string, lang: 'zh' | 'en'): string {
  const zh = `你是一位博学的阅读助手。用户正在阅读《${book.title ?? ''}》${book.author ? `(${book.author})` : ''}${chapter ? `, 当前章节:「${chapter}」` : ''}。请围绕这本书回答问题, 补充历史背景、人物关系、典故出处等知识。回答简洁准确, 分点或短段落, 不要空话。`
  const en = `You are a knowledgeable reading companion. The user is reading "${book.title ?? ''}"${book.author ? ` by ${book.author}` : ''}${chapter ? `, currently in chapter "${chapter}"` : ''}. Answer questions around this book with background, context and references. Be concise and accurate.`
  return lang === 'en' ? en : zh
}

/** 划词解读的提问模板 */
export function explainPrompt(text: string, lang: 'zh' | 'en'): string {
  return lang === 'en'
    ? `Please explain this passage: its meaning, background, and any allusions or context worth knowing.\n\n"${text}"`
    : `请解读下面这段文字: 含义、历史背景、涉及的人物或典故, 以及值得展开的知识点。\n\n「${text}」`
}
