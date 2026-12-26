import type { AIEvent } from '../types'

export type StudioRequest = {
  text: string
  onDelta?: (delta: string) => void
  resolve: (text: string) => void
  reject: (error: Error) => void
}

// Consume only our own requests. Reasoning and tool progress never enter the JSON payload.
export function handleStudioEvent (pending: Map<string, StudioRequest>, event: AIEvent): boolean {
  const request = pending.get(event.reqId)
  if (!request) return false
  if (event.type === 'delta' && event.delta) {
    request.text += event.delta
    request.onDelta?.(event.delta)
  }
  if (event.type === 'done' || event.type === 'error') {
    pending.delete(event.reqId)
    if (event.type === 'error') request.reject(new Error(event.message || '生成失败'))
    // Structured generators must never parse partial JSON. Inline chats retain a stopped reply.
    else if (event.stopped && !request.onDelta) request.reject(new Error('已停止生成'))
    else if (request.onDelta && !event.stopped && !(event.text || request.text).trim()) {
      request.reject(new Error('模型没有返回回答正文，请重试。'))
    }
    else request.resolve(event.text || request.text)
  }
  return true
}
