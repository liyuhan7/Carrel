'use strict'
// CJS bridge to the ESM AI SDK runtime. Keys are resolved in main and never
// sent to the renderer.

const running = new Map()
let runtime

function load () {
  runtime ??= import('./ai.mjs')
  return runtime
}

function streamDemo ({ text, signal, onDelta }) {
  return new Promise((resolve) => {
    let i = 0
    const step = () => {
      if (signal.aborted) return resolve()
      const size = 6 + Math.floor(Math.random() * 10)
      onDelta(text.slice(i, i + size))
      i += size
      if (i >= text.length) return resolve()
      setTimeout(step, 18)
    }
    step()
  })
}

// Some compatible endpoints put a leading <think> block in the text channel.
// Keep answer text strictly separated while optionally forwarding extracted thinking text.
function answerStream (emit, onReasoning) {
  let pending = ''
  let closing = ''
  let started = false
  const tags = ['think', 'thinking', 'reasoning']
  return delta => {
    if (started) return emit(delta)
    pending += delta
    while (pending) {
      if (closing) {
        const end = pending.toLowerCase().indexOf(closing)
        if (end < 0) {
          const safeLen = Math.max(0, pending.length - (closing.length - 1))
          if (safeLen > 0) {
            onReasoning?.(pending.slice(0, safeLen))
            pending = pending.slice(safeLen)
          }
          return
        }
        if (end > 0) onReasoning?.(pending.slice(0, end))
        pending = pending.slice(end + closing.length)
        closing = ''
      }
      const head = pending.trimStart().toLowerCase()
      if (tags.some(tag => ('<' + tag + '>').startsWith(head) && head.length < tag.length + 2)) return
      const tag = tags.find(name => head.startsWith('<' + name + '>'))
      if (!tag) {
        started = true
        emit(pending)
        pending = ''
        return
      }
      pending = pending.trimStart().slice(tag.length + 2)
      closing = '</' + tag + '>'
    }
  }
}

async function start (reqId, payload, authFor, emit, loadText) {
  const controller = new AbortController()
  running.set(reqId, controller)
  const {
    route, system, messages, demoText, cacheSystem,
    enableTools, toolScope, enableWebSearch, reasoningEffort
  } = payload
  let text = ''
  let reasoning = ''
  let reasoningSegStart = 0
  let reasoningTotalMs = 0
  let reasoningStarted = false
  let usage
  let webSources

  const startReasoningTimer = () => {
    if (!reasoningSegStart) reasoningSegStart = Date.now()
    if (!reasoningStarted) {
      reasoningStarted = true
      emit('ai:reasoning', { reqId, phase: 'start' })
    }
  }
  const stopReasoningTimer = () => {
    if (!reasoningSegStart) return
    reasoningTotalMs += Math.max(0, Date.now() - reasoningSegStart)
    reasoningSegStart = 0
  }
  const emitReasoning = (delta) => {
    if (!delta) return
    startReasoningTimer()
    reasoning += delta
    emit('ai:reasoning', { reqId, delta })
  }
  const onDelta = answerStream(delta => {
    stopReasoningTimer()
    text += delta
    emit('ai:delta', { reqId, delta })
  }, emitReasoning)
  const onTool = (toolEvent) => {
    stopReasoningTimer()
    emit('ai:tool', { reqId, toolEvent })
  }
  const finalizeReasoning = () => {
    stopReasoningTimer()
    const trimmed = reasoning.trim()
    const ms = reasoningTotalMs > 0 ? Math.max(100, reasoningTotalMs) : undefined
    return {
      ...(trimmed ? { reasoning: trimmed } : {}),
      ...(ms != null && (trimmed || reasoningStarted) ? { reasoningMs: ms } : {})
    }
  }
  try {
    if (route.protocol === 'demo') {
      await streamDemo({ text: demoText || '演示模式没有可用的资料内容。', signal: controller.signal, onDelta })
    } else {
      const auth = await authFor(route)
      if (!auth?.credential) {
        throw new Error(route.authMethod === 'api-key' ? '该模型服务尚未配置 API Key' : '该服务尚未授权')
      }
      const { streamChat } = await load()
      const outcome = await streamChat({
        route,
        auth,
        system,
        messages,
        signal: controller.signal,
        onDelta,
        onReasoningStart: startReasoningTimer,
        onReasoning: emitReasoning,
        onReasoningEnd: stopReasoningTimer,
        onTool,
        cacheSystem,
        enableTools,
        toolScope,
        enableWebSearch,
        reasoningEffort,
        loadText
      })
      usage = outcome?.usage
      webSources = outcome?.webSources
    }
    emit('ai:done', { reqId, text, ...finalizeReasoning(), stopped: controller.signal.aborted, usage, webSources })
  } catch (err) {
    if (controller.signal.aborted) {
      emit('ai:done', { reqId, text, ...finalizeReasoning(), stopped: true, usage, webSources })
    } else {
      emit('ai:error', { reqId, message: err?.message || '请求失败' })
    }
  } finally {
    running.delete(reqId)
  }
}

function cancel (reqId) {
  running.get(reqId)?.abort()
}

function activeRequests () {
  return [...running].filter(([, controller]) => !controller.signal.aborted).map(([id]) => id)
}

async function listModels (route, auth) {
  try {
    if (route.protocol === 'demo') return { ok: false, models: [], message: '本地演示没有模型列表' }
    if (route.protocol !== 'openai-chat' && route.protocol !== 'anthropic-messages' &&
      route.protocol !== 'google-generate-content' && route.protocol !== 'openai-responses') {
      return { ok: false, models: [], message: '不支持的接口协议' }
    }
    if (!auth?.credential) {
      return { ok: false, models: [], message: route.authMethod === 'api-key' ? '请先填写 API Key' : '请先完成授权' }
    }
    const models = await (await load()).listModels(route, auth)
    return { ok: true, models, message: models.length ? `发现 ${models.length} 个模型` : '服务没有返回模型' }
  } catch (err) {
    return { ok: false, models: [], message: err?.message || '拉取模型失败' }
  }
}

async function testConnection (route, auth) {
  try {
    if (route.protocol === 'demo') return { ok: true, message: '本地演示不需要连接' }
    if (!auth?.credential) {
      return { ok: false, message: route.authMethod === 'api-key' ? '请先填写 API Key' : '请先完成授权' }
    }
    return await (await load()).testConnection(route, auth)
  } catch (err) {
    return { ok: false, message: `无法连接：${err?.message || '网络错误'}` }
  }
}

module.exports = { answerStream, start, cancel, activeRequests, listModels, testConnection }
