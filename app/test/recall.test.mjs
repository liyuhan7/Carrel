import { test } from 'node:test'
import assert from 'node:assert/strict'
import { originsByOffset, readingCue, reflectionMarkdown } from '../src/notes/recall.ts'

test('recall keeps headings, prompts and source links visible, concealing answers and prose', () => {
  for (const text of ['### 多态', '**问题** 为什么？', '**AI 总结**', '[第8页](csref:812)\n[回答](csref:id2)']) {
    assert.equal(readingCue(text).cover, false, text)
  }
  for (const text of ['**答案** 示例', '我的复习内容', '> 摘录', '原文 [第1页](csref:one)']) {
    assert.equal(readingCue(text).cover, true, text)
  }
  assert.equal(readingCue('**我的理解**', 'AI 回答').origin, undefined)
  assert.equal(reflectionMarkdown('  '), '')
  assert.equal(reflectionMarkdown('  比如 **C++** '), '**我的理解**\n\n比如 **C++**')
})

test('origin follows note block identity and relation, not visible link labels or guessed authorship', () => {
  const blocks = [{ blockId: 'a', from: 3 }, { blockId: 'b', from: 18 }]
  const noteAnchor = blockId => ({ resourceId: 'note', accepted: { selector: { type: 'note-block', blockId } } })
  const input = {
    resources: { note: {sourceId: 'n'}, chat: {kind: 'conversation'}, pdf: {kind: 'document'} },
    anchors: { a: noteAnchor('a'), b: noteAnchor('b'), reply: {resourceId: 'chat'}, source: {resourceId: 'pdf'} },
    links: {
      reply: {fromAnchorId: 'a', toAnchorId: 'reply', relation: 'derived_from'},
      reference: {fromAnchorId: 'a', toAnchorId: 'source', relation: 'references'},
      quote: {fromAnchorId: 'b', toAnchorId: 'source', relation: 'quotes'}
    }
  }
  assert.deepEqual([...originsByOffset('n', blocks, input)], [[3, 'AI 回答'], [18, '课件摘录']])
  assert.equal(originsByOffset('another-note', blocks, input).size, 0)
})
