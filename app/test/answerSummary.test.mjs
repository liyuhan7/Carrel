import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { streamAnswerSummary, summaryMarkdown } from '../src/notes/answerSummary.ts'

function preload () {
  const ipcRenderer = new EventEmitter()
  const bridge = {}
  const contextBridge = { exposeInMainWorld: (_, api) => Object.assign(bridge, api) }
  runInNewContext(readFileSync(new URL('../electron/preload.cjs', import.meta.url), 'utf8'), {
    require: () => ({ contextBridge, ipcRenderer })
  })
  return { ipcRenderer, bridge }
}

test('summary streams only matching text, respects custom requirements and leaves the chat listener installed', async () => {
  const { bridge, ipcRenderer } = preload()
  let chat = 0
  bridge.onAI(() => chat++)
  let received
  bridge.startAI = async (reqId, payload) => {
    received = payload
    ipcRenderer.emit('ai:delta', {}, { reqId: 'chat', delta: '无关回答' })
    ipcRenderer.emit('ai:reasoning', {}, { reqId, delta: 'thinking' })
    ipcRenderer.emit('ai:delta', {}, { reqId, delta: '概要' })
    ipcRenderer.emit('ai:done', {}, { reqId, text: '概要[[p9]] [来源](csref:fake)' })
    return true
  }
  const chunks = []
  const text = await streamAnswerSummary(bridge, { protocol: 'openai-chat' }, '片段[[p3]]', '问答卡', '只用两句',
    new AbortController().signal, t => chunks.push(t))
  assert.deepEqual(chunks, ['概要'])
  assert.equal(text, '概要 来源')
  assert.match(received.messages[0].content, /问题.*答案[\s\S]+只用两句[\s\S]+片段$/)
  assert.equal(received.enableWebSearch, false)
  assert.equal(received.enableTools, false)
  assert.equal(ipcRenderer.listenerCount('ai:done'), 1)
  ipcRenderer.emit('ai:done', {}, { reqId: 'chat' })
  assert.equal(chat, 5)
})

test('summary can be cancelled and rejects unavailable models and empty replies', async () => {
  const { bridge, ipcRenderer } = preload()
  const controller = new AbortController()
  let cancelled
  bridge.cancelAI = async id => { cancelled = id }
  const generate = (protocol = 'openai-chat') => streamAnswerSummary(bridge, { protocol }, '原文', '精简要点', '', controller.signal, () => {})
  await assert.rejects(generate('demo'), /在线模型/)
  bridge.startAI = async reqId => {
    ipcRenderer.emit('ai:done', {}, { reqId, text: '' })
    return true
  }
  await assert.rejects(generate(), /正文/)
  let running
  bridge.startAI = async id => { running = id; return true }
  const pending = generate()
  controller.abort()
  await assert.rejects(pending, /停止/)
  assert.equal(cancelled, running)
  assert.equal(ipcRenderer.listenerCount('ai:delta'), 0)
})

test('summary persists only selected local sources, with separate student reflection', () => {
  const candidates = [
    { selected: true, selector: { type: 'message' } },
    { selected: true, resourceId: 'd', selector: { type: 'document-text', page: 3 } }
  ]
  const build = () => summaryMarkdown({ sourceCandidates: candidates }, '概要', '练习', { d: '课件' })
  assert.equal(build(), '**AI 总结**\n\n概要\n\n**我的理解**\n\n练习\n\n[AI 回答](csref:NEW1)  [课件 · 第 3 页](csref:NEW2)')
  candidates[0].selected = false
  assert.match(build(), /第 3 页\]\(csref:NEW1\)/)
  candidates[1].selected = false
  assert.doesNotMatch(build(), /csref:/)
})
