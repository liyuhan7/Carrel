import test from 'node:test'
import assert from 'node:assert/strict'
import { Schema } from '@tiptap/pm/model'
import { docToMarkdown, editorBlockIndex, editorBlockPosition, markdownToEditorHtml } from '../src/notes/markdownCodec.ts'

test('markdownToEditorHtml converts csref links into atomic data-csref spans', () => {
  const html = markdownToEditorHtml('核心原则见 [第04讲.pdf · 第 1 页](csref:link_1)。')
  assert.match(html, /data-csref="link_1"/)
  assert.match(html, /data-label="第04讲\.pdf · 第 1 页"/)
})

test('markdownToEditorHtml converts task lists, highlight marks, math and local note-asset images', () => {
  const md = [
    '# 标题一',
    '',
    '这是 ==重点高亮== 与行内公式 $E = mc^2$。',
    '',
    '$$',
    '\\text{SUS} = 2.5 \\times \\sum x_i',
    '$$',
    '',
    '- [x] 完成原型测试',
    '- [ ] 整理报告',
    '',
    '![截图](note-asset:img-123.png)'
  ].join('\n')
  const html = markdownToEditorHtml(md)
  assert.match(html, /<mark>重点高亮<\/mark>/)
  assert.match(html, /data-math-inline="E = mc\^2"/)
  assert.match(html, /data-math-block="\\text\{SUS\} = 2\.5 \\times \\sum x_i"/)
  assert.match(html, /data-type="taskList"/)
  assert.match(html, /data-type="taskItem" data-checked="true"/)
  assert.match(html, /data-type="taskItem" data-checked="false"/)
  assert.match(html, /src="note-asset:img-123\.png"/)
})

test('docToMarkdown serializes ProseMirror tree cleanly back to standard Markdown', () => {
  const md = docToMarkdown({
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '启发式评估' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: '强调 ' },
          { type: 'text', text: '识别而非回忆', marks: [{ type: 'bold' }, { type: 'highlight' }] },
          { type: 'text', text: ' ' },
          { type: 'csref', attrs: { linkId: 'r1', label: '第04讲.pdf · 第 1 页' } },
          { type: 'text', text: ' 与公式 ' },
          { type: 'mathInline', attrs: { latex: 'x + y' } }
        ]
      },
      { type: 'mathBlock', attrs: { latex: 'a^2 + b^2 = c^2' } },
      { type: 'image', attrs: { src: 'note-asset:img-1.png', alt: '界面截图' } },
      {
        type: 'taskList',
        content: [
          { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '核对出处' }] }] },
          { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '补充案例' }] }] }
        ]
      },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: '原则' }] }] },
              { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: '做法' }] }] }
            ]
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '状态可见' }] }] },
              { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '即时反馈' }] }] }
            ]
          }
        ]
      }
    ]
  })

  assert.ok(md.includes('## 启发式评估'))
  assert.ok(md.includes('==**识别而非回忆**=='))
  assert.ok(md.includes('[第04讲.pdf · 第 1 页](csref:r1)'))
  assert.ok(md.includes('$x + y$'))
  assert.ok(md.includes('$$\na^2 + b^2 = c^2\n$$'))
  assert.ok(md.includes('![界面截图](note-asset:img-1.png)'))
  assert.ok(md.includes('- [x] 核对出处\n- [ ] 补充案例'))
  assert.ok(md.includes('| 原则 | 做法 |\n| --- | --- |\n| 状态可见 | 即时反馈 |'))
})

test('repeated headings, lists and screenshot blocks are located by their Markdown offset', () => {
  const md = ['# 标题', '- 第一\n- 第二', '![选区](note-asset:s.png)', '# 标题'].join('\n\n')
  assert.equal(editorBlockIndex(md, md.indexOf('第二')), 1)
  assert.equal(editorBlockIndex(md, md.indexOf('!')), 2)
  assert.equal(editorBlockIndex(md, md.lastIndexOf('#')), 3)
})

test('editor jumps skip image placeholders but count image and formula nodes', () => {
  const schema = new Schema({ nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*' },
    image: { group: 'block' },
    mathBlock: { group: 'block' },
    text: {}
  } })
  const p = text => schema.node('paragraph', null, text ? schema.text(text) : null)
  const blocks = [p('AI 总结'), p(), schema.node('image'), schema.node('mathBlock'),
    p('AI 总结'), p(), schema.node('image'), p()]
  const doc = schema.node('doc', null, blocks)
  const md = ['AI 总结', '![截图](note-asset:a.png)', '$$\nx\n$$', 'AI 总结', '![截图](note-asset:b.png)'].join('\n\n')
  for (const [offset, index] of [[0, 0], [md.indexOf('!'), 2], [md.indexOf('x'), 3],
    [md.lastIndexOf('AI'), 4], [md.lastIndexOf('!'), 6]]) {
    assert.equal(doc.nodeAt(editorBlockPosition(doc, md, offset)), blocks[index])
  }
})
