import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flattenMessageUiToMarkdown, parseMessageSegments, prepareMessageUiForNote } from '../src/lib/intelligentUi.ts'
import { cardPolicy } from '../src/lib/cardPolicy.ts'
import { parseAnswerMulti } from '../src/lib/verify.ts'
import { citationMarkers } from '../src/notes/capture.ts'
import { microCompactTurn } from '../src/lib/contextEngine.ts'
import { renderAnswer } from '../src/lib/markdown.ts'

const fence = body => ['~~~carrel-ui', typeof body === 'string' ? body : JSON.stringify(body), '~~~'].join('\n')
const policy = cardPolicy('用一张卡片展示', true)

test('all seven array states survive an oversized tab card through chat, storage, copying and notes', () => {
  const states = [[5,2,9,1], [2,5,9,1], [2,5,9,1], [2,5,1,9], [2,5,1,9], [2,1,5,9], [1,2,5,9]]
  const tabs = states.map((a, i) => ({ label: '状态' + i, content: '[' + a.join(', ') + ']' }))
  tabs[3].content += ' [[c1]]'
  const raw = fence({ type: 'tabs', title: '冒泡排序', tabs })
  const stored = flattenMessageUiToMarkdown(raw, undefined, policy)
  assert.deepEqual(parseMessageSegments(raw), [{ kind: 'markdown', content: stored }])
  assert.equal(flattenMessageUiToMarkdown(raw), stored)
  assert.equal(prepareMessageUiForNote(raw), stored)
  assert.deepEqual(citationMarkers(stored), ['[[c1]]'])
  assert.doesNotMatch(stored, /"tabs"|carrel-ui|"label"/)
  assert.equal(stored.match(/状态\d/g).length, 7)
  for (const tab of tabs) assert.ok(stored.includes('**' + tab.label + '**\n' + tab.content))
  assert.ok(microCompactTurn({ id: 'm', role: 'assistant', content: raw }).includes('状态6'))
  const docs = [{ docKey: 'D1', fileId: 'a', pages: ['最大值到达末尾'] }]
  const answer = parseAnswerMulti(stored + '\n@cite c1 D1:p1 | 最大值到达末尾', docs)
  assert.equal(answer.citations[0]?.verified, true)
  assert.match(renderAnswer(answer.content, answer.citations), /cite is-verified/)
})

test('nested fallback preserves arrays, including repeated values, without consuming another card slot', () => {
  const broken = fence({ type: 'steps', steps: [{ title: '交换前', array: [-1, 0, -1] }, { detail: '仅交换相邻元素' }] })
  const good = fence({ type: 'checklist', title: '复习', items: [{ title: '练习' }] })
  const raw = ['开头', broken, good, '结尾'].join('\n')
  const saved = flattenMessageUiToMarkdown(raw, undefined, policy)
  const parts = parseMessageSegments(saved, false, policy)
  assert.deepEqual(parts.map(s => s.kind), ['markdown', 'ui', 'markdown'])
  assert.match(parts[0].content, /开头[\s\S]*交换前[\s\S]*\[-1, 0, -1\][\s\S]*仅交换相邻元素/)
  assert.equal(parts[1].spec.type, 'checklist')
  assert.equal(parts[2].content, '结尾')
})

test('unfinished cards are pending during streaming and retain complete text on stop', () => {
  const partial = '~~~carrel-ui\n{"type":"tabs","tabs":[{"label":"第一步","content":"读入\\n数据 [[c1]]"},{"label":"后续",'
  assert.deepEqual(parseMessageSegments(partial, true), [{ kind: 'ui-pending', uiType: 'tabs' }])
  const text = flattenMessageUiToMarkdown(partial)
  assert.match(text, /卡片内容不完整[\s\S]*第一步[\s\S]*读入\n数据 \[\[c1\]\]/)
  assert.doesNotMatch(text, /"label"|carrel-ui/)
  assert.equal(prepareMessageUiForNote(partial), text)
  for (const bad of ['', '{', '{"type":"tabs","broken":true', '{"type":"tabs","tabs":[]}', '{"type":"callout","title":"只有标题"}']) {
    assert.match(flattenMessageUiToMarkdown(fence(bad)), /卡片.*重新生成/)
  }
})

test('fallback does not promote malformed or hidden content to another executable card', () => {
  const nested = fence({ type: 'checklist', title: '嵌套', items: [{ title: '项目' }] })
  const unsafe = { type: 'simulator', reasoning: '内部推理', expression: 'window.secret', body: nested,
    parameters: [{ label: '可用标签' }], detail: '<script>alert(0)</script>' }
  const text = flattenMessageUiToMarkdown(fence(unsafe))
  assert.match(text, /可用标签/)
  assert.doesNotMatch(text, /内部推理|window\.secret/)
  assert.deepEqual(parseMessageSegments(text).map(s => s.kind), ['markdown'])
  assert.doesNotMatch(renderAnswer(text), /<script>/)
})
