import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recoverInterruptedAnswers } from '../src/lib/interruptedAnswers.ts'
import { completedHistory } from '../src/lib/contextEngine.ts'
import { answerRegion } from '../src/region/source.ts'
import { parseMessageSegments } from '../src/lib/intelligentUi.ts'

const question = { id: 'q', sessionId: 's', role: 'user', content: '回答这个问题' }
const answer = { id: 'a', questionMessageId: 'q', sessionId: 's', role: 'assistant', content: '', status: 'streaming' }

test('a restart before the first token keeps the original question, page and region available for retry', () => {
  const selector = { type: 'document-region', page: 31, geometry: { type: 'rect', rect: [.1,.2,.8,.3] } }
  const regionDraft = { kind: 'region', selector, revision: 'v1', previewImageId: 'capture.png' }
  const interrupted = { ...answer, page: 31, fileId: 'file', withImage: true,
    evidence: { hash: 'v1', region: true, regionDraft }, contextReceipt: { mode: 'selection' } }
  const messages = recoverInterruptedAnswers([question, interrupted])
  assert.equal(messages[0], question)
  assert.equal(interrupted.status, 'streaming')
  assert.deepEqual(messages[1], { ...interrupted, status: 'error', error: '上次退出时生成已中断。', toolTrace: undefined })
  const restored = JSON.parse(JSON.stringify(messages))
  const source = answerRegion(restored[1], 'doc')
  assert.deepEqual(source.selector, selector)
  assert.equal(source.regionImageId, 'capture.png')
  assert.deepEqual(completedHistory(restored), [])
  assert.equal(recoverInterruptedAnswers(restored), restored)
})

test('partial replies retain citations and completed cards, recover truncated cards, and stop pending tools', () => {
  const complete = { type: 'checklist', title: '复习', items: [{ title: '验证结论' }] }
  const content = ['已生成的部分 [[c1]]', '~~~carrel-ui', JSON.stringify(complete), '~~~',
    '~~~carrel-ui', '{"type":"tabs","tabs":[{"label":"第一步","content":"已知条件"},{"label":'].join('\n')
  const citations = [{ citeId: 'c1', quote: '原文摘录', page: 31, verified: true }]
  const finished = { tool: 'read_page', label: '第 31 页', status: 'done', summary: '摘录' }
  const pending = { tool: 'read_page', label: '第 32 页', status: 'running' }
  const [, recovered] = recoverInterruptedAnswers([question, {
    ...answer, content, citations, toolTrace: [finished, pending]
  }])
  assert.equal(recovered.status, 'error')
  assert.equal(recovered.citations, citations)
  assert.equal(recovered.toolTrace[0], finished)
  assert.equal(recovered.toolTrace[1].status, 'error')
  assert.equal(pending.status, 'running')
  const segments = parseMessageSegments(recovered.content)
  assert.equal(segments[0].content, '已生成的部分 [[c1]]')
  assert.deepEqual(segments[1].spec, complete)
  assert.match(segments[2].content, /已知条件/)
  assert.doesNotMatch(segments[2].content, /"tabs"|"label"|carrel-ui/)
})

test('only interrupted assistant messages change and the original card setting applies to each', () => {
  const unchanged = [question, ...['done', 'stopped', 'error'].map(status => ({ ...answer, status }))]
  assert.equal(recoverInterruptedAnswers(unchanged), unchanged)
  const content = '~~~carrel-ui\n{"type":"callout","title":"结论","body":"保留内容"}\n~~~'
  const recovered = recoverInterruptedAnswers([...unchanged, { ...answer, content, smartUiDisabled: true },
    { ...answer, id: 'other', sessionId: 'other', questionMessageId: undefined, content: '另一条' }])
  unchanged.forEach((m, index) => assert.equal(recovered[index], m))
  assert.match(recovered.at(-2).content, /保留内容/)
  assert.doesNotMatch(recovered.at(-2).content, /carrel-ui/)
  assert.equal(recovered.at(-1).status, 'error')
  assert.equal(recovered.at(-1).content, '另一条')
})
