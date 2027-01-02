import test from 'node:test'
import assert from 'node:assert/strict'
import { hashString } from '../src/index/text.ts'
import { exportCardToMarkdown } from '../src/notes/cardExport.ts'
import {
  ASSET_DIR_PLACEHOLDER,
  buildMarkdownExport,
  buildPdfExport,
  sanitizeExportFilename
} from '../src/notes/noteExport.ts'
import {
  extractImportedTitle,
  parseFrontmatter,
  prepareImportedNote,
  rewriteMarkdownForImport
} from '../src/notes/noteImport.ts'

test('sanitizeExportFilename filters invalid chars, Windows reserved names and long strings', () => {
  assert.equal(sanitizeExportFilename('第三章: <注意/力>*?'), '第三章 注意 力')
  assert.equal(sanitizeExportFilename('CON'), 'CON_note')
  assert.equal(sanitizeExportFilename('   ...   '), '未命名笔记')
  assert.ok(sanitizeExportFilename('a'.repeat(120)).length <= 72)
})

test('parseFrontmatter and extractImportedTitle avoid duplicating top H1', () => {
  const raw = [
    '---',
    'title: "注意力机制复习"',
    'course: 深度学习',
    '---',
    '',
    '正文第一段'
  ].join('\n')
  const fm = parseFrontmatter(raw)
  assert.equal(fm.fields.title, '注意力机制复习')
  assert.equal(fm.fields.course, '深度学习')
  assert.equal(fm.body, '正文第一段')

  const fromH1 = extractImportedTitle(undefined, '# 卷积神经网络\n\n第一段', 'lec3.md')
  assert.equal(fromH1.title, '卷积神经网络')
  assert.equal(fromH1.body, '第一段')

  const fromName = extractImportedTitle(undefined, '## 二级标题\n\n正文', 'lec3.markdown')
  assert.equal(fromName.title, 'lec3')
  assert.match(fromName.body, /^## 二级标题/)
})

test('rewriteMarkdownForImport migrates local, Obsidian, HTML and base64 images while skipping code blocks', async () => {
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const importedLocal = []
  let savedBase64Count = 0

  const md = [
    '标准图片 ![图1](./assets/fig 1.png) 与尖括号 ![图2](<./assets/fig 1.png> "标题")',
    'Obsidian ![[imgs/shot.png|300]] 和 HTML <img src="imgs/shot.png" alt="内嵌" width="400">',
    `内嵌数据图 ![像素](data:image/png;base64,${pngBase64})`,
    '外链图 ![网络](https://example.com/pic.png)',
    '行内代码 `![不要改](./assets/fig 1.png)`',
    '```markdown',
    '![代码块内不要改](./assets/fig 1.png)',
    '![[imgs/shot.png]]',
    '```'
  ].join('\n\n')

  const { body, stats } = await rewriteMarkdownForImport(md, {
    importLocalImage: async (relPath) => {
      importedLocal.push(relPath)
      if (relPath.includes('fig 1.png')) return { assetId: 'img-aaa.png', url: 'note-asset:img-aaa.png' }
      if (relPath.includes('shot.png')) return { assetId: 'img-bbb.png', url: 'note-asset:img-bbb.png' }
      return null
    },
    saveDataImage: async (bytes, mime) => {
      savedBase64Count++
      assert.ok(bytes.byteLength > 0)
      assert.equal(mime, 'image/png')
      return { assetId: 'img-ccc.png', url: 'note-asset:img-ccc.png' }
    }
  })

  // Cached per unique relative path within the note
  assert.equal(importedLocal.length, 2)
  assert.equal(savedBase64Count, 1)
  assert.equal(stats.importedImages, 5)
  assert.equal(stats.externalImages, 1)
  assert.equal(stats.skippedLocalImages, 0)

  assert.match(body, /!\[图1\]\(note-asset:img-aaa\.png\)/)
  assert.match(body, /!\[图2\]\(note-asset:img-aaa\.png "标题"\)/)
  assert.match(body, /!\[shot\.png\]\(note-asset:img-bbb\.png\)/)
  assert.match(body, /!\[内嵌\]\(note-asset:img-bbb\.png\)/)
  assert.match(body, /!\[像素\]\(note-asset:img-ccc\.png\)/)
  assert.match(body, /!\[网络\]\(https:\/\/example\.com\/pic\.png\)/)
  assert.match(body, /`!\[不要改\]\(\.\/assets\/fig 1\.png\)`/)
  assert.match(body, /!\[代码块内不要改\]\(\.\/assets\/fig 1\.png\)/)
})

test('prepareImportedNote matches course from frontmatter when no default course is set', async () => {
  const prepared = await prepareImportedNote(
    { fileName: 'week1.md', content: '---\ncourse: 人机交互\n---\n\n# 启发式评估\n\n十条原则。' },
    {
      defaultCourseId: null,
      courses: [{ id: 'c1', name: '人机交互' }],
      handlers: { importLocalImage: async () => null, saveDataImage: async () => null }
    }
  )
  assert.equal(prepared.title, '启发式评估')
  assert.equal(prepared.courseId, 'c1')
  assert.equal(prepared.body, '十条原则。')
})

test('exportCardToMarkdown formats all 14 Carrel learning card types clearly', () => {
  const cards = [
    { type: 'callout', variant: 'pitfall', title: '梯度消失', body: '深层网络中常见。', bullets: ['使用残差连接'] },
    {
      type: 'comparison',
      title: 'RNN vs Transformer',
      subjects: ['RNN', 'Transformer'],
      rows: [{ dimension: '并行性', values: ['串行', '高度并行'], highlight: true }],
      takeaway: 'Transformer 更利于长序列并行训练。'
    },
    {
      type: 'pros-cons',
      title: '微调策略',
      proLabel: '优势',
      conLabel: '代价',
      pros: [{ title: '效果好', detail: '贴合任务分布' }],
      cons: [{ title: '成本高', detail: '需要显存与标注数据' }],
      takeaway: '小数据优先 LoRA。'
    },
    {
      type: 'checklist',
      title: '实验检查单',
      items: [{ title: '固定随机种子', detail: '确保可复现' }, { title: '记录超参' }]
    },
    {
      type: 'steps',
      title: '推导流程',
      steps: [
        { title: '计算点积', summary: 'QK^T', detail: '衡量查询与键的相似度。' },
        { title: '缩放归一化', detail: '除以根号 d_k 后做 softmax。' }
      ]
    },
    {
      type: 'timeline',
      title: '架构演进',
      events: [
        { date: '2014', title: 'Seq2Seq', detail: '编码器-解码器框架' },
        { date: '2017', title: 'Transformer', detail: '完全基于注意力', impact: '奠定大模型基石' }
      ]
    },
    {
      type: 'tabs',
      title: '多视角理解',
      tabs: [
        { label: '直觉视角', content: '按相似度加权检索。' },
        { label: '矩阵视角', content: '一次 batched MatMul。' }
      ]
    },
    {
      type: 'flashcards',
      title: '核心术语',
      cards: [{ front: '什么是 LayerNorm？', back: '沿特征维度做均值方差归一化。' }]
    },
    {
      type: 'quiz',
      title: '自测题',
      questions: [{
        question: '为什么除以 sqrt(d_k)？',
        options: ['降低复杂度', '稳定点积方差'],
        answer: 1,
        explanation: '避免 softmax 进入饱和区。'
      }]
    },
    {
      type: 'formula',
      title: '缩放点积注意力',
      latex: '\\text{Attention}(Q,K,V)=\\text{softmax}(QK^T/\\sqrt{d_k})V',
      symbols: [{ symbol: 'd_k', name: '键维度', meaning: '每个头的键向量维数', range: 'd_k > 0' }],
      boundary: 'Q 与 K 维度一致'
    },
    {
      type: 'chart',
      title: 'BLEU 对比',
      kind: 'bar',
      labels: ['Base', 'Big'],
      series: [{ label: 'WMT14', values: [27.3, 28.4] }],
      unit: 'BLEU',
      origin: '示例数据'
    },
    {
      type: 'simulator',
      title: 'Softmax 温度实验',
      mode: 'softmax',
      parameters: [{ id: 'T', label: '温度 T', min: 0.2, max: 3, step: 0.2, value: 1 }],
      scores: [2, 1, 0]
    },
    {
      type: 'algorithm',
      title: '冒泡排序演示',
      algorithm: 'bubble',
      values: [5, 2, 4, 1],
      order: 'asc'
    },
    {
      type: 'diagram',
      title: '编码器流向',
      layers: [
        [{ label: '输入嵌入', detail: '词元向量化', from: [] }],
        [{ label: '自注意力', detail: '建立全局依赖', from: ['输入嵌入'] }]
      ]
    }
  ]

  const calloutMd = exportCardToMarkdown(cards[0])
  assert.match(calloutMd, /^> \*\*【易错点】梯度消失\*\*/)

  const checklistMd = exportCardToMarkdown(cards[3], { progress: { checked: [0] } })
  assert.match(checklistMd, /- \[x\] \*\*固定随机种子\*\*/)
  assert.match(checklistMd, /- \[ \] \*\*记录超参\*\*/)

  const flashMd = exportCardToMarkdown(cards[7], { progress: { marks: ['known'] } })
  assert.match(flashMd, /（已掌握）/)
  assert.match(flashMd, /<details>/)

  const quizMd = exportCardToMarkdown(cards[8], { progress: { answers: [1] } })
  assert.match(quizMd, /我的选择：B（正确）/)
  assert.match(quizMd, /<details>/)

  const formulaMd = exportCardToMarkdown(cards[9])
  assert.match(formulaMd, /\| 符号 \| 名称 \| 含义与说明 \|/)
  assert.match(formulaMd, /\$d_k\$/)

  const algMd = exportCardToMarkdown(cards[12])
  assert.match(algMd, /\| 阶段 \| 数组状态 \| 说明 \|/)
  assert.match(algMd, /`\[1, 2, 4, 5\]`/)

  const diagMd = exportCardToMarkdown(cards[13])
  assert.match(diagMd, /```mermaid\nflowchart TD/)
  assert.match(diagMd, /N0 --> N1/)

  for (const card of cards) {
    const out = exportCardToMarkdown(card)
    assert.ok(out.trim().length > 10, `empty export for ${card.type}`)
    assert.doesNotMatch(out, /^#{1,3} /m, `card ${card.type} should not inject heading tags`)
  }
})

test('buildMarkdownExport and buildPdfExport strip app links, preserve images, and render cards appropriately', () => {
  const card = {
    type: 'checklist',
    title: '复盘清单',
    items: [{ title: '核对公式 [Transformer.pdf · 第 8 页](csref:lnk1)' }]
  }
  const normalizedCard = JSON.stringify(card)
  const note = {
    id: 'n1',
    title: 'Transformer 笔记',
    body: [
      '> Self-Attention allows each token to attend to other tokens.',
      '',
      '[来源：Transformer.pdf · 第 8 页](csref:lnk1)',
      '',
      '![第 8 页框选截图](note-asset:img-1234.png "csref:lnk1")',
      '',
      '再次提到 [Transformer.pdf · 第 8 页](csref:lnk1)，保留 ==重点== 与 [论文链接](https://arxiv.org/abs/1706.03762)。',
      '',
      '```carrel-ui',
      normalizedCard,
      '```',
      '',
      '```md',
      '[示例代码不要改](csref:lnk1) ![代码图](note-asset:img-skip.png)',
      '```'
    ].join('\n'),
    refs: [],
    cardProgress: { [`${hashString(normalizedCard)}-0`]: { checked: [0] } },
    createdAt: Date.UTC(2026, 0, 10, 8, 30),
    updatedAt: Date.UTC(2026, 0, 11, 9, 45),
    courseId: 'c1'
  }

  const ctx = { courseName: '深度学习' }

  // 1. Clean Markdown export: no csref links, no footnotes, no YAML, clean image & card Markdown
  const mdRes = buildMarkdownExport(note)
  assert.match(mdRes.markdown, /^# Transformer 笔记/)
  assert.doesNotMatch(mdRes.markdown, /^---/m)
  assert.doesNotMatch(mdRes.markdown, /\[\^1\]/)
  assert.doesNotMatch(mdRes.markdown, /"csref:lnk1"/)
  assert.doesNotMatch(mdRes.markdown, /\[来源：/)
  assert.doesNotMatch(mdRes.markdown, /---\n+---/)
  assert.match(mdRes.markdown, /\[论文链接\]\(https:\/\/arxiv\.org\/abs\/1706\.03762\)/)
  assert.match(mdRes.markdown, new RegExp(`!\\[第 8 页框选截图\\]\\(\\./${ASSET_DIR_PLACEHOLDER}/img-1234\\.png\\)`))
  assert.match(mdRes.markdown, /- \[x\] \*\*核对公式\*\*/)
  assert.match(mdRes.markdown, /\[示例代码不要改\]\(csref:lnk1\)/)
  assert.deepEqual(mdRes.assets, [{ assetId: 'img-1234.png', fileName: 'img-1234.png' }])

  // 2. Structured PDF export: prose HTML + visual card segment with csref stripped
  const pdfRes = buildPdfExport(note, ctx)
  assert.equal(pdfRes.title, 'Transformer 笔记')
  assert.equal(pdfRes.courseName, '深度学习')
  assert.equal(pdfRes.segments.length, 3)
  assert.equal(pdfRes.segments[0].kind, 'html')
  assert.match(pdfRes.segments[0].html, /data-note-asset="img-1234\.png"/)
  assert.match(pdfRes.segments[0].html, /<mark>重点<\/mark>/)
  assert.doesNotMatch(pdfRes.segments[0].html, /csref:lnk1/)
  assert.doesNotMatch(pdfRes.segments[0].html, /print-footnotes/)

  assert.equal(pdfRes.segments[1].kind, 'card')
  assert.equal(pdfRes.segments[1].spec.type, 'checklist')
  assert.equal(pdfRes.segments[1].spec.items[0].title, '核对公式')
  assert.deepEqual(pdfRes.segments[1].progress, { checked: [0] })

  assert.equal(pdfRes.segments[2].kind, 'html')
  assert.match(pdfRes.segments[2].html, /示例代码不要改/)
})
