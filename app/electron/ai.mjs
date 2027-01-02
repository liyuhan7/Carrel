// Request layer, adapted onto the Vercel AI SDK (Apache-2.0). The SDK owns
// streaming, message parts and usage; this module only maps a CourseSpace route
// (protocol + base URL + credential) onto a provider instance and fixes the
// auth headers subscription channels need.
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { streamText, tool, jsonSchema, stepCountIs } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createOpenAI } from '@ai-sdk/openai'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'

const require = createRequire(import.meta.url)
const { createStudyTools } = require('./studyTools.cjs')
const { MAX_READ_PAGES_PER_TURN, supportsNativeSearchRoute, runWebSearch, readWebpage } = require('./webSearch.cjs')
const { appFetch } = require('./http.cjs')

/** The ChatGPT subscription backend, not the public OpenAI API. */
const CHATGPT_CODEX = /chatgpt\.com\/backend-api\/codex/
/** Codex CLI version the backend expects in `client_version` and the user agent. */
const CODEX_VERSION = '0.178.0'
/** OpenCode's plan gateway attributes requests to a project/session. */
const OPENCODE = /opencode\.ai/

/** Non-chat model id filter for `/models` discovery. */
const NON_CHAT_MODEL = /(?:^|[-_/])(embed|embedding|rerank|whisper|tts|stt|dall-e|imagen|veo|wanx[\d.]*|wan\d[\d.]*|cogview|seedance|seedream|lyria|nano-banana|moderation|transcribe|realtime|audio|voice|sora|ocr|asr|mt|intent-detect|translation|live|image-01|h3-image|glm-image|gpt-image|grok-imagine|imageedit|image-gen|t2i|i2i|t2v|i2v|babbage|davinci|omni-moderation|healthcare)(?:$|[-_/.])/i

function isChatModelId (id) {
  return Boolean(id) && !NON_CHAT_MODEL.test(String(id))
}

function apiBase (baseUrl, protocol) {
  const base = (baseUrl || '').replace(/\/$/, '')
  if (protocol === 'google-generate-content') return /\/v\d/.test(base) ? base : `${base}/v1beta`
  if (protocol === 'anthropic-messages') return /\/v1$/.test(base) ? base : `${base}/v1`
  if (protocol === 'openai-responses') return CHATGPT_CODEX.test(base) || /\/v1$/.test(base) ? base : `${base}/v1`
  if (protocol === 'openai-chat' && base) {
    try {
      const parsed = new URL(base)
      if (!parsed.pathname || parsed.pathname === '/') return `${base}/v1`
    } catch {}
  }
  return base
}

function openCodeHeaders () {
  const id = () => randomUUID().replace(/-/g, '')
  return {
    'x-opencode-project': 'global',
    'x-opencode-request': `msg_${id()}`,
    'x-opencode-session': `ses_${id()}`
  }
}

// Subscription tokens are not the header the SDK sends by default; rewrite them.
function authFetch (route, auth) {
  return async (input, init = {}) => {
    const headers = new Headers(init.headers)
    if (auth.headers && route.authMethod !== 'api-key') {
      if (route.protocol === 'anthropic-messages') headers.delete('x-api-key')
      if (route.protocol === 'google-generate-content') headers.delete('x-goog-api-key')
    }
    for (const [key, value] of Object.entries(auth.headers || {})) {
      if (value) headers.set(key, value)
    }
    if (OPENCODE.test(route.baseUrl || '')) {
      for (const [key, value] of Object.entries(openCodeHeaders())) headers.set(key, value)
    }
    return appFetch(input, { ...init, headers })
  }
}

function createProvider (route, auth) {
  const baseURL = apiBase(route.baseUrl, route.protocol)
  const options = {
    baseURL,
    apiKey: auth.credential,
    headers: auth.headers,
    fetch: authFetch(route, auth)
  }
  if (route.protocol === 'anthropic-messages') {
    const provider = createAnthropic(options)
    return { provider, model: provider(route.modelId) }
  }
  if (route.protocol === 'google-generate-content') {
    const provider = createGoogleGenerativeAI(options)
    return { provider, model: provider(route.modelId) }
  }
  if (route.protocol === 'openai-responses') {
    const provider = createOpenAI(options)
    return { provider, model: provider.responses(route.modelId) }
  }
  const provider = createOpenAICompatible({ ...options, name: 'carrel' })
  return { provider, model: provider.chatModel(route.modelId) }
}

function toMessages (messages, protocol) {
  const isAnthropic = protocol === 'anthropic-messages'
  return messages.map((message) => {
    const content = typeof message.content === 'string'
      ? message.content
      : message.content.map((part) => part.type === 'text'
        ? { type: 'text', text: part.text }
        : { type: 'image', image: Buffer.from(part.data, 'base64'), mediaType: part.mediaType })
    const entry = { role: message.role, content }
    if (isAnthropic && message.cacheControl === 'ephemeral') {
      entry.providerOptions = { anthropic: { cacheControl: { type: 'ephemeral' } } }
    }
    return entry
  })
}

function buildTools (toolScope, loadText, onTool) {
  const executors = createStudyTools(toolScope, loadText)
  return {
    search_course_materials: tool({
      description: '在当前会话已授权的课程资料与个人笔记中按关键词检索相关段落，返回匹配页码与精简摘录。',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          query: { type: 'string', description: '检索关键词或核心概念' },
          docKey: { type: 'string', description: '可选，限定检索某份资料的编号（如 D1、D2）' },
          limit: { type: 'number', description: '可选，返回条数上限（1~6，默认 5）' }
        },
        required: ['query']
      }),
      execute: async (args) => {
        const label = args?.docKey ? `检索 ${args.docKey}：「${args.query}」` : `检索课程资料：「${args?.query || ''}」`
        onTool?.({ phase: 'start', tool: 'search_course_materials', label })
        try {
          const res = executors.searchCourseMaterials(args)
          const summary = res.ok ? `命中 ${res.matches.length} 处` : (res.error || '检索失败')
          onTool?.({ phase: 'finish', tool: 'search_course_materials', label, summary })
          return res
        } catch (err) {
          onTool?.({ phase: 'error', tool: 'search_course_materials', label, summary: err?.message || '检索异常' })
          return { ok: false, error: err?.message || '检索异常' }
        }
      }
    }),
    read_document_page: tool({
      description: '读取当前会话已授权资料中指定页码的原文内容（单次最多连续 3 页），用于核实细节与摘录原文。',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          docKey: { type: 'string', description: '资料编号（如 D1、D2）；单份资料可省略或填 D1' },
          page: { type: 'number', description: '要读取的起始页码（从 1 开始）' },
          span: { type: 'number', description: '可选，连续读取页数（1~3，默认 1）' }
        },
        required: ['page']
      }),
      execute: async (args) => {
        const key = args?.docKey ? String(args.docKey).toUpperCase() : 'D1'
        const start = Math.max(1, Math.round(Number(args?.page) || 1))
        const span = Math.max(1, Math.min(3, Math.round(Number(args?.span) || 1)))
        const pageLabel = span > 1 ? `第 ${start}-${start + span - 1} 页` : `第 ${start} 页`
        const label = `翻阅 ${key} ${pageLabel}`
        onTool?.({ phase: 'start', tool: 'read_document_page', label })
        try {
          const res = executors.readDocumentPage(args)
          const summary = res.ok ? `已读取《${res.fileName}》${pageLabel}` : (res.error || '读取失败')
          onTool?.({ phase: 'finish', tool: 'read_document_page', label, summary })
          return res
        } catch (err) {
          onTool?.({ phase: 'error', tool: 'read_document_page', label, summary: err?.message || '读取异常' })
          return { ok: false, error: err?.message || '读取异常' }
        }
      }
    })
  }
}

function buildWebTools ({ signal, onTool, collectedSources }) {
  let pagesRead = 0
  return {
    web_search: tool({
      description: '搜索公开网页，返回标题、链接与正文摘要。',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          query: { type: 'string', description: '搜索关键词' },
          limit: { type: 'number', description: '返回条数（1~6，默认 5）' }
        },
        required: ['query']
      }),
      execute: async (args) => {
        const query = String(args?.query || '').trim()
        const label = `联网搜索：「${query}」`
        onTool?.({ phase: 'start', tool: 'web_search', label })
        try {
          const res = await runWebSearch({
            query,
            limit: args?.limit ?? 5,
            signal
          })
          if (res.ok && Array.isArray(res.results)) {
            for (const item of res.results) {
              if (item?.url && !collectedSources.has(item.url)) {
                collectedSources.set(item.url, {
                  title: item.title,
                  url: item.url,
                  snippet: item.snippet,
                  siteName: item.siteName
                })
              }
            }
          }
          const summary = res.ok
            ? `命中 ${res.results.length} 条`
            : (res.error || '检索失败')
          onTool?.({ phase: res.ok ? 'finish' : 'error', tool: 'web_search', label, summary })
          return res
        } catch (err) {
          onTool?.({ phase: 'error', tool: 'web_search', label, summary: err?.message || '搜索异常' })
          return { ok: false, error: err?.message || '搜索异常', results: [] }
        }
      }
    }),
    read_webpage: tool({
      description: '读取指定公开网页的正文内容。',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          url: { type: 'string', description: '网页链接（http/https）' }
        },
        required: ['url']
      }),
      execute: async (args) => {
        const url = String(args?.url || '').trim()
        let host = url
        try { host = new URL(url).hostname.replace(/^www\./, '') } catch {}
        const label = `阅读网页：${host}`
        if (pagesRead >= MAX_READ_PAGES_PER_TURN) {
          return { ok: false, url, error: `本轮已达到网页读取上限（最多 ${MAX_READ_PAGES_PER_TURN} 页），请基于已有资料作答` }
        }
        pagesRead += 1
        onTool?.({ phase: 'start', tool: 'read_webpage', label })
        try {
          const res = await readWebpage({ url, signal })
          if (res.ok && res.url) {
            const existing = collectedSources.get(res.url)
            collectedSources.set(res.url, {
              title: res.title || existing?.title || host,
              url: res.url,
              snippet: existing?.snippet || res.content?.slice(0, 180) || '',
              siteName: res.siteName || existing?.siteName || host
            })
          }
          onTool?.({
            phase: res.ok ? 'finish' : 'error',
            tool: 'read_webpage',
            label,
            summary: res.ok ? '已提取正文' : (res.error || '读取失败')
          })
          return res
        } catch (err) {
          onTool?.({ phase: 'error', tool: 'read_webpage', label, summary: err?.message || '读取异常' })
          return { ok: false, url, error: err?.message || '读取异常' }
        }
      }
    })
  }
}

function tryNativeSearchTool (route, provider, hasCustomTools) {
  if (!provider?.tools) return null
  const kind = supportsNativeSearchRoute(route, hasCustomTools)
  if (kind === 'openai' && typeof provider.tools.webSearch === 'function') {
    return { web_search: provider.tools.webSearch() }
  }
  if (kind === 'anthropic' && typeof provider.tools.webSearch_20250305 === 'function') {
    return { web_search: provider.tools.webSearch_20250305({ maxUses: 3 }) }
  }
  if (kind === 'google' && typeof provider.tools.googleSearch === 'function') {
    return { google_search: provider.tools.googleSearch({}) }
  }
  return null
}

/** API errors carry the response body; surface it so a 400 is actionable. */
function withBody (err) {
  const body = err?.responseBody ?? err?.cause?.responseBody
  if (!body) return err
  return Object.assign(new Error(`${err.message || '请求失败'}：${String(body).slice(0, 300)}`), {
    statusCode: err.statusCode
  })
}

/** Identifies OpenAI-compatible domestic/vendor gateways that require vendor-specific thinking params. */
function detectOpenAICompatVendor (route) {
  const host = (() => {
    try { return new URL(route?.baseUrl || '').hostname.toLowerCase() } catch { return '' }
  })()
  const id = String(route?.connectionId || '').toLowerCase()
  if (host.includes('dashscope.aliyuncs.com') || id === 'dashscope') return 'dashscope'
  if (host.includes('deepseek.com') || id === 'deepseek') return 'deepseek'
  if (host.includes('bigmodel.cn') || host.includes('z.ai') || id === 'zhipu') return 'zhipu'
  if (host.includes('volces.com') || host.includes('volcengine.com') || id === 'doubao') return 'doubao'
  if (host.includes('moonshot.cn') || host.includes('moonshot.ai') || host.includes('kimi.com') || id === 'moonshot') return 'moonshot'
  if (host.includes('minimaxi.com') || host.includes('minimax.io') || id === 'minimax') return 'minimax'
  return 'generic'
}

function isOpenAIResponsesSummaryHost (route) {
  const base = String(route?.baseUrl || '').toLowerCase()
  const id = String(route?.connectionId || '').toLowerCase()
  if (CHATGPT_CODEX.test(base) || id === 'openai-codex') return true
  if (base.includes('api.openai.com') || id === 'openai') return true
  return false
}

/**
 * Resolves AI SDK v7 top-level `reasoning` and protocol/vendor-specific `providerOptions`
 * from the user's effort preference (`low` | `medium` | `high`).
 */
export function reasoningRequestConfig (route, effort) {
  if (!effort || effort === 'auto') return {}
  if (effort !== 'low' && effort !== 'medium' && effort !== 'high') return {}

  if (route?.protocol === 'openai-responses') {
    return {
      providerOptions: {
        openai: {
          reasoningEffort: effort,
          forceReasoning: true,
          ...(isOpenAIResponsesSummaryHost(route) ? { reasoningSummary: 'auto' } : {})
        }
      }
    }
  }

  // Anthropic and Google SDKs natively adapt top-level `reasoning` per model generation
  // (e.g. Claude 4.6+/5 adaptive+effort vs Claude 4/4.5 budgetTokens; Gemini 3+ level vs Gemini 2.5 budget).
  if (route?.protocol === 'anthropic-messages') {
    return { reasoning: effort }
  }

  if (route?.protocol === 'google-generate-content') {
    return {
      reasoning: effort,
      providerOptions: {
        google: { thinkingConfig: { includeThoughts: true } }
      }
    }
  }

  if (route?.protocol === 'openai-chat') {
    const vendor = detectOpenAICompatVendor(route)
    if (vendor === 'dashscope') {
      const thinkingBudget = effort === 'low' ? 2048 : effort === 'high' ? 16384 : 6144
      return {
        providerOptions: {
          carrel: { enable_thinking: true, thinking_budget: thinkingBudget }
        }
      }
    }
    if (vendor === 'deepseek' || vendor === 'zhipu') {
      // DeepSeek and Zhipu GLM map effort tiers as low / high / max (medium collapses to high).
      const mapped = effort === 'low' ? 'low' : effort === 'high' ? 'max' : 'high'
      return {
        providerOptions: {
          carrel: { thinking: { type: 'enabled' }, reasoningEffort: mapped }
        }
      }
    }
    if (vendor === 'doubao' || vendor === 'moonshot') {
      return {
        providerOptions: {
          carrel: { thinking: { type: 'enabled' }, reasoningEffort: effort }
        }
      }
    }
    // MiniMax M4 and generic OpenAI-compatible gateways use standard reasoning_effort.
    return {
      providerOptions: {
        carrel: { reasoningEffort: effort }
      }
    }
  }

  return {}
}

/** Maps a user reasoning effort preference onto protocol-specific providerOptions. */
export function reasoningProviderOptions (route, effort) {
  return reasoningRequestConfig(route, effort).providerOptions
}

export async function streamChat ({
  route,
  auth,
  system,
  messages,
  signal,
  onDelta,
  onReasoningStart,
  onReasoning,
  onReasoningEnd,
  onTool,
  cacheSystem,
  enableTools,
  toolScope,
  enableWebSearch,
  reasoningEffort,
  loadText
}) {
  // The ChatGPT Codex backend rejects stored responses and takes the system
  // prompt as `instructions` instead of a developer message.
  const codex = CHATGPT_CODEX.test(route.baseUrl || '')
  const isAnthropic = route.protocol === 'anthropic-messages'
  const baseProviderOptions = codex
    ? { openai: { store: false, instructions: system || 'You are a helpful study assistant.' } }
    : undefined
  const { reasoning, providerOptions: reasoningOpts } = reasoningRequestConfig(route, reasoningEffort)
  let providerOptions = baseProviderOptions
  if (reasoningOpts) {
    providerOptions = {
      ...(baseProviderOptions || {}),
      ...reasoningOpts,
      ...(baseProviderOptions?.openai && reasoningOpts.openai
        ? { openai: { ...baseProviderOptions.openai, ...reasoningOpts.openai } }
        : {})
    }
  }

  const mappedMessages = toMessages(messages, route.protocol)
  const useCachedSystemMsg = !codex && isAnthropic && cacheSystem && Boolean(system)
  if (useCachedSystemMsg) {
    mappedMessages.unshift({
      role: 'system',
      content: system,
      providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }
    })
  }

  const { provider, model } = createProvider(route, auth)
  const collectedSources = new Map()
  const hasScope = Boolean(toolScope && ((toolScope.docs && toolScope.docs.length > 0) || (toolScope.notes && toolScope.notes.length > 0)))
  const studyTools = enableTools && hasScope ? buildTools(toolScope, loadText, onTool) : null

  // Prefer native web search on supported first-party routes; otherwise use built-in web tools.
  let webTools = null
  if (enableWebSearch) {
    webTools = tryNativeSearchTool(route, provider, Boolean(studyTools))
      ?? buildWebTools({ signal, onTool, collectedSources })
  }

  const mergedTools = studyTools || webTools
    ? { ...(studyTools || {}), ...(webTools || {}) }
    : undefined

  const result = streamText({
    model,
    ...((codex || useCachedSystemMsg) ? {} : { system }),
    messages: mappedMessages,
    ...(mergedTools ? { tools: mergedTools, stopWhen: stepCountIs(5) } : {}),
    ...(reasoning ? { reasoning } : {}),
    providerOptions,
    abortSignal: signal,
    maxRetries: 0
  })
  let hasReasoningText = false
  let needReasoningBreak = false
  try {
    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        const chunk = part.text ?? part.delta
        if (chunk) onDelta(chunk)
      } else if (part.type === 'reasoning-start') {
        if (hasReasoningText) needReasoningBreak = true
        onReasoningStart?.()
      } else if (part.type === 'reasoning-delta') {
        const chunk = part.text ?? part.delta
        if (chunk) {
          if (needReasoningBreak) {
            onReasoning?.('\n\n')
            needReasoningBreak = false
          }
          hasReasoningText = true
          onReasoning?.(chunk)
        }
      } else if (part.type === 'reasoning-end') {
        onReasoningEnd?.()
      } else if (part.type === 'error') {
        throw part.error
      }
    }
  } catch (err) {
    throw withBody(err)
  }

  // Merge native provider sources (OpenAI / Anthropic / Google) if returned by AI SDK.
  const nativeSources = (await result.sources?.catch?.(() => [])) || []
  if (Array.isArray(nativeSources)) {
    for (const src of nativeSources) {
      const url = src?.url
      if (url && /^https?:\/\//i.test(url) && !collectedSources.has(url)) {
        let siteName = ''
        try { siteName = new URL(url).hostname.replace(/^www\./, '') } catch {}
        collectedSources.set(url, {
          title: src.title || siteName || url,
          url,
          snippet: '',
          siteName
        })
      }
    }
  }

  const usage = (await result.totalUsage?.catch?.(() => null)) || (await result.usage?.catch?.(() => null)) || {}
  const cachedInputTokens =
    usage?.inputTokenDetails?.cacheReadTokens ??
    usage?.cachedInputTokens ??
    undefined
  const reasoningTokens =
    usage?.outputTokenDetails?.reasoningTokens ??
    usage?.reasoningTokens ??
    undefined
  return {
    usage: {
      inputTokens: usage?.inputTokens,
      outputTokens: usage?.outputTokens,
      cachedInputTokens,
      ...(reasoningTokens ? { reasoningTokens } : {})
    },
    webSources: Array.from(collectedSources.values())
  }
}

function authHeaders (route, auth) {
  const headers = { ...(auth.headers || {}) }
  if (route.projectId) headers['x-goog-user-project'] = route.projectId
  if (OPENCODE.test(route.baseUrl || '')) Object.assign(headers, openCodeHeaders())
  if (route.protocol === 'google-generate-content' && route.authMethod === 'api-key') return headers
  if (route.authMethod === 'api-key' && route.protocol === 'anthropic-messages') {
    headers['x-api-key'] = auth.credential
    headers['anthropic-version'] = '2023-06-01'
  } else {
    headers.authorization = `Bearer ${auth.credential}`
  }
  return headers
}

function modelsUrl (route, auth) {
  const base = apiBase(route.baseUrl, route.protocol)
  const url = new URL(`${base}/models`)
  if (CHATGPT_CODEX.test(route.baseUrl || '')) url.searchParams.set('client_version', CODEX_VERSION)
  if (route.protocol === 'google-generate-content' && route.authMethod === 'api-key') {
    url.searchParams.set('key', auth.credential)
    url.searchParams.set('pageSize', '200')
  }
  if (route.protocol === 'anthropic-messages') url.searchParams.set('limit', '1000')
  return url
}

async function fetchModels (route, auth) {
  const response = await appFetch(modelsUrl(route, auth), { headers: authHeaders(route, auth) })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(`${statusMessage(response.status)}${body ? `：${body.slice(0, 200)}` : ''}`)
  }
  const data = await response.json()
  if (route.protocol === 'google-generate-content') {
    return (data.models || [])
      .filter((item) => !Array.isArray(item.supportedGenerationMethods) ||
        item.supportedGenerationMethods.includes('generateContent'))
      .map((item) => ({
        id: String(item.name || '').replace(/^models\//, ''),
        name: item.displayName
      }))
      .filter((item) => isChatModelId(item.id))
  }
  // The ChatGPT Codex backend lists `{ models: [{ slug, display_name, visibility }] }`.
  if (Array.isArray(data.models)) {
    return data.models
      .filter((item) => !item.visibility || item.visibility === 'list')
      .map((item) => ({
        id: String(item.slug || item.id || ''),
        name: item.display_name || item.displayName || item.name
      }))
      .filter((item) => isChatModelId(item.id))
  }
  return (data.data || [])
    .map((item) => ({ id: item.id, name: item.name || item.display_name }))
    .filter((item) => isChatModelId(item.id))
}

function statusMessage (status) {
  const hints = {
    401: '凭证无效或已过期',
    403: '没有访问该模型的权限',
    404: '接口地址或模型不存在',
    429: '请求过于频繁或额度不足'
  }
  return hints[status] || `服务返回错误（HTTP ${status}）`
}

export async function listModels (route, auth) {
  return fetchModels(route, auth)
}

export async function testConnection (route, auth) {
  const models = await fetchModels(route, auth)
  if (models.length) return { ok: true, message: `连接成功，可用模型 ${models.length} 个` }
  return { ok: true, message: '连接成功' }
}
