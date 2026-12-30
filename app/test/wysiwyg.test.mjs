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

test('CJK bold, italic, strike and highlight round-trip across punctuation and boundary spaces', () => {
  const sample = [
    '二、基于硬件辅助的虚拟化',
    '',
    '**CPU 虚拟化：**硬件支持虚拟化，敏感指令的捕获与状态切换由硬件完成。',
    '',
    '**内存虚拟化：**采用扩展页表（EPT），在硬件上支持 GVA→GPA→HPA 的两次地址转换。',
    '',
    '**I/O 虚拟化：**客户机直接访问 I/O 地址空间，设备直接访问客户机内存。',
    '',
    '节点通过**“任期（Term）”**和**（随机超时）**竞选，**人机交互(HCI)**是一门学科，支持**C++**开发与~~旧方案：~~新方案。',
    '',
    '这是==**加粗高亮**==，保持 `foo_bar_baz`、普通 foo_bar_baz、注*：说明，见*附表 与 2 * 3 * 4 原样。'
  ].join('\n')

  const html = markdownToEditorHtml(sample)
  assert.match(html, /<strong>CPU 虚拟化：<\/strong>硬件支持虚拟化/)
  assert.match(html, /<strong>内存虚拟化：<\/strong>采用扩展页表/)
  assert.match(html, /<strong>I\/O 虚拟化：<\/strong>客户机直接访问/)
  assert.match(html, /节点通过<strong>“任期（Term）”<\/strong>和<strong>（随机超时）<\/strong>竞选/)
  assert.match(html, /<strong>人机交互\(HCI\)<\/strong>是一门学科/)
  assert.match(html, /支持<strong>C\+\+<\/strong>开发/)
  assert.match(html, /<s>旧方案：<\/s>新方案/)
  assert.match(html, /<mark><strong>加粗高亮<\/strong><\/mark>/)
  assert.match(html, /普通 foo_bar_baz、注\*：说明，见\*附表 与 2 \* 3 \* 4 原样/)
  assert.doesNotMatch(html, /<em>：说明/)
  assert.doesNotMatch(html, /\*\*CPU|\*\*内存|\*\*I\/O|\*\*“|\*\*人机|\*\*C\+\+|\*\*加粗/)

  // Boundary whitespace inside marks is hoisted outside delimiters and shared marks coalesce cleanly.
  const serialized = docToMarkdown({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'CPU 虚拟化： ', marks: [{ type: 'bold' }] },
          { type: 'text', text: '硬件支持，' },
          { type: 'text', text: ' 重点', marks: [{ type: 'bold' }] },
          { type: 'text', text: '与' },
          { type: 'text', text: '支持 ', marks: [{ type: 'bold' }] },
          { type: 'text', text: 'EPT', marks: [{ type: 'bold' }, { type: 'code' }] },
          { type: 'text', text: ' 转换', marks: [{ type: 'bold' }] }
        ]
      }
    ]
  })
  assert.equal(serialized, '**CPU 虚拟化：** 硬件支持， **重点**与**支持 `EPT` 转换**')
  const roundTripped = markdownToEditorHtml(serialized)
  assert.match(roundTripped, /<strong>CPU 虚拟化：<\/strong> 硬件支持， <strong>重点<\/strong>与<strong>支持 <code>EPT<\/code> 转换<\/strong>/)

  // Full-width Tab prose indent survives Markdown round-trip without becoming a code block.
  const indented = markdownToEditorHtml('\u3000\u3000**CPU 虚拟化：**硬件支持')
  assert.match(indented, /^<p>\u3000\u3000<strong>CPU 虚拟化：<\/strong>硬件支持<\/p>\n?$/)
})

test('code blocks strip structural trailing newline and stay idempotent across reloads', () => {
  const fencedHtml = markdownToEditorHtml('```ts\nconst a = 1\nconst b = 2\n```')
  assert.equal(fencedHtml, '<pre><code class="language-ts">const a = 1\nconst b = 2</code></pre>\n')

  const indentedHtml = markdownToEditorHtml('    line 1\n    line 2')
  assert.equal(indentedHtml, '<pre><code>line 1\nline 2</code></pre>\n')

  const emptyMd = docToMarkdown({
    type: 'doc',
    content: [{ type: 'codeBlock', attrs: { language: 'python' } }]
  })
  assert.equal(emptyMd, '```python\n```')
  assert.equal(markdownToEditorHtml(emptyMd), '<pre><code class="language-python"></code></pre>\n')

  const withTrailingBlank = docToMarkdown({
    type: 'doc',
    content: [{ type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'const x = 1\n' }] }]
  })
  assert.equal(withTrailingBlank, '```js\nconst x = 1\n\n```')
  assert.equal(markdownToEditorHtml(withTrailingBlank), '<pre><code class="language-js">const x = 1\n</code></pre>\n')

  const nestedFenceMd = docToMarkdown({
    type: 'doc',
    content: [{ type: 'codeBlock', attrs: { language: 'md' }, content: [{ type: 'text', text: '```js\nhi()\n```' }] }]
  })
  assert.equal(nestedFenceMd, '````md\n```js\nhi()\n```\n````')
  assert.equal(markdownToEditorHtml(nestedFenceMd), '<pre><code class="language-md">```js\nhi()\n```</code></pre>\n')
})
