import { test } from 'node:test'
import assert from 'node:assert/strict'
import { markdownHeadingId, renderNoteMarkdown, renderMarkdownDocument } from '../src/lib/markdownDoc.ts'
import { looksLikeMarkdown, markdownToEditorHtml } from '../src/notes/markdownCodec.ts'

test('note fragments share the heading slug rules and preserve duplicate ids', () => {
  const { headings } = renderNoteMarkdown('## 测试 A!\n\n## 测试 A!')
  assert.equal(markdownHeadingId('#测试%20A!', headings), 'note-md-h-测试-a')
  assert.equal(markdownHeadingId('#测试-a-1', headings), headings[1].id)
  assert.equal(markdownHeadingId('#' + headings[1].id, headings), headings[1].id)
  assert.equal(markdownHeadingId('#%ZZ', headings), undefined)
})

test('reading view preserves source links, notes, math, code, tables and task lists with stable Markdown offsets', () => {
  const raw = [
    '# 学习笔记', '==标记== [资料](csref:doc-1) [回答](csref:msg-1)',
    '```cpp\nint x = 1;\n```', '$$\nx^2\n$$',
    '- [x] 学习\n- [ ] 温习', '| A | B |\n|---|---|\n| 1 | 2 |',
    '![图示](note-asset:abcd.png)', '# 学习笔记'
  ]
  const body = raw.join('\n\n')
  const { blocks, headings } = renderNoteMarkdown(body)
  assert.deepEqual(blocks.map(b => body.slice(b.from, b.to).trim()), raw)
  assert.notEqual(headings[0].id, headings[1].id)
  assert.match(blocks[1].html, /<mark>标记<\/mark>/)
  assert.match(blocks[1].html, /data-ref="doc-1"/)
  assert.match(blocks[1].html, /data-ref="msg-1"/)
  assert.match(blocks[2].html, /hljs-/)
  assert.match(blocks[3].html, /katex-display/)
  assert.match(blocks[4].html, /checkbox/)
  assert.match(blocks[5].html, /<table>/)
  assert.match(blocks[6].html, /data-local-src="note-asset:abcd.png"/)
  assert.doesNotMatch(renderMarkdownDocument(body).html, /data-ref=|<mark>/)
})

test('notes keep external images inert and never turn code or raw HTML into source controls', () => {
  const { blocks } = renderNoteMarkdown('![x](https://example.org/x.png)\n\n<script>1</script>\n\n`[text](csref:unsafe)`\n\n[官网](https://example.org/)')
  assert.doesNotMatch(blocks.map(b => b.html).join(''), /<img|<script|data-ref=/)
  assert.match(blocks.at(-1).html, /target="_blank"/)
})

test('recognizes Markdown clipboard content without hijacking ordinary prose or code', () => {
  for (const text of ['# 标题', '**粗体**', '- [ ] 待办', '```js\n1\n```', 'a|b\n---|---', '$E=mc^2$']) {
    assert.ok(looksLikeMarkdown(text), text)
  }
  for (const text of ['内容', 'a == b', 'if (i < 10) i++;']) assert.equal(looksLikeMarkdown(text), false)
  assert.match(markdownToEditorHtml('[==阅读== $x$](https://example.org)'), /<mark>阅读<\/mark>/)
  const noteRendered = renderNoteMarkdown('**CPU 虚拟化：**硬件支持，==**重点**==。')
  assert.match(noteRendered.blocks[0].html, /<strong>CPU 虚拟化：<\/strong>硬件支持，<mark><strong>重点<\/strong><\/mark>。/)
})
