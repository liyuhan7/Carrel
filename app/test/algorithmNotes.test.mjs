import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardToPlainText, plainTextToCard } from '../src/lib/cardPlainText.ts'
import { intelligentUiToMarkdown, parseMessageSegments } from '../src/lib/intelligentUi.ts'
import { buildAnswerCaptureMarkdown } from '../src/notes/capture.ts'
import { docToMarkdown, markdownToEditorHtml } from '../src/notes/markdownCodec.ts'

const card = { type: 'algorithm', title: '排序练习', algorithm: 'bubble', values: [5, 2, 9, 1] }

test('sorting cards round-trip through the Chinese note editor without changing default order or source', () => {
  for (const spec of [
    card,
    { ...card, algorithm: 'insertion', order: 'asc', values: [999, -999, 0, 0] },
    { ...card, algorithm: 'selection', order: 'desc', source: '例 2 [第 19 页](csref:link19)' }
  ]) {
    const text = cardToPlainText(spec)
    assert.match(text, /算法：(冒泡|插入|选择)排序/)
    assert.deepEqual(plainTextToCard('algorithm', text), { ok: true, spec })
  }
})

test('editing a sorting card accepts Chinese punctuation but rejects missing elements and invalid options', () => {
  const edit = (values, order = '降序', method = '选择排序') =>
    plainTextToCard('algorithm', '标题：排序练习\n算法：' + method + '\n顺序：' + order + '\n数组：' + values)
  assert.deepEqual(edit('[5，-2，5，0]'), {
    ok: true, spec: { ...card, values: [5, -2, 5, 0], algorithm: 'selection', order: 'desc' }
  })
  for (const input of ['5,,9', '5,', '5', '5,1.1', '5,abc', '5,1000', '1,'.repeat(12) + '2']) {
    assert.match(edit(input).error, /数组/, input)
  }
  assert.match(edit('2,1', '升续').error, /顺序/)
  assert.match(edit('2,1', '升序', '未知算法').error, /算法/)
})

test('captured algorithm cards remain editable with the linked source when converted to prose', () => {
  const content = ['```carrel-ui', JSON.stringify({ ...card, source: '示例 [[c1]]' }), '```'].join('\n')
  const captured = buildAnswerCaptureMarkdown({ content, candidates: [{
    resourceId: 'res-doc', relation: 'derived_from', markers: ['[[c1]]'], citationNumber: 1,
    selector: { type: 'document-text', page: 19, quote: { exact: '比较相邻元素' } }, selected: true
  }] })
  const spec = parseMessageSegments(captured)[0].spec
  assert.equal(spec.type, 'algorithm')
  assert.match(spec.source, /\(csref:NEW1\)/)
  assert.match(intelligentUiToMarkdown(spec, { page: 1 }), /第 1 步 \[2, 5, 9, 1\]/)
  const edited = plainTextToCard('algorithm', cardToPlainText(spec).replace('5, 2, 9, 1', '3, 1'))
  assert.equal(edited.ok, true)
  const markdown = docToMarkdown({ type: 'doc', content: [{ type: 'carrelUi', attrs: { raw: JSON.stringify(edited.spec) } }] })
  assert.match(markdownToEditorHtml(markdown), /data-carrel-ui=/)
  assert.deepEqual(parseMessageSegments(markdown)[0].spec.values, [3, 1])
  const prose = intelligentUiToMarkdown(edited.spec)
  assert.match(prose, /冒泡排序/)
  assert.match(prose, /排序结果 \[1, 3\]/)
  assert.match(prose, /\(csref:NEW1\)/)
})
