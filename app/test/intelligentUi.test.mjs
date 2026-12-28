import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  flattenMessageUiToMarkdown,
  intelligentUiToMarkdown,
  parseIntelligentUiBlock,
  parseMessageSegments
} from '../src/lib/intelligentUi.ts'
import { cardToPlainText, isNoteCard, plainTextToCard } from '../src/lib/cardPlainText.ts'
import { docToMarkdown, markdownToEditorHtml } from '../src/notes/markdownCodec.ts'
import { cards as learningFixtureCards } from './cards.fixture.mjs'
import { citationIndex } from '../src/lib/citations.ts'
import { hasAnswerBody, parseAnswerMulti } from '../src/lib/verify.ts'
import { renderAnswer, renderAnswerInline } from '../src/lib/markdown.ts'
import { buildAnswerCaptureMarkdown, citationMarkers, stripCiteMarkers } from '../src/notes/capture.ts'
import { assembleContext, microCompactTurn } from '../src/lib/contextEngine.ts'

test('parseIntelligentUiBlock validates all 4 widget types and rescues trailing commas', () => {
  const callout = parseIntelligentUiBlock(`{
    "type": "callout",
    "variant": "unknown-variant",
    "title": "核心结论",
    "body": "短时记忆容量有限。[[c1]]",
    "bullets": ["约 7±2 个组块",],
  }`)
  assert.equal(callout?.type, 'callout')
  assert.equal(callout?.variant, 'summary')
  assert.deepEqual(callout?.bullets, ['约 7±2 个组块'])

  const comparison = parseIntelligentUiBlock(JSON.stringify({
    type: 'comparison',
    title: '形成性 vs 总结性评估',
    subjects: ['形成性评估', '总结性评估', '启发式评估'],
    rows: [
      { dimension: '时机', values: ['设计过程中', '产品完成后'], highlight: true }
    ],
    takeaway: '两者在项目周期中互补。[[c1]]'
  }))
  assert.equal(comparison?.type, 'comparison')
  // Missing third cell is padded to match subjects length.
  assert.deepEqual(comparison?.rows[0].values, ['设计过程中', '产品完成后', '—'])

  const steps = parseIntelligentUiBlock(JSON.stringify({
    type: 'steps',
    title: '推导步骤',
    steps: [
      { title: '列出条件', summary: '明确输入输出', detail: '设输入长度为 $n$。' },
      { title: '化简公式', detail: '得到 $T(n) = O(n \\log n)$。' }
    ]
  }))
  assert.equal(steps?.type, 'steps')
  assert.equal(steps?.steps.length, 2)

  const tabs = parseIntelligentUiBlock(JSON.stringify({
    type: 'tabs',
    title: '多视角理解',
    tabs: [
      { label: '直觉理解', content: '先看整体直觉。' },
      { label: '严谨定义', content: '再看形式化定义。' }
    ]
  }))
  assert.equal(tabs?.type, 'tabs')
  assert.equal(tabs?.tabs.length, 2)

  assert.equal(parseIntelligentUiBlock('{"type":"callout","title":"缺少内容"}'), null)
  assert.equal(parseIntelligentUiBlock('not json'), null)
})

test('parseMessageSegments handles mixed prose, code, streaming pending cards, and broken JSON safely', () => {
  const streamingMsg = [
    '先看整体结论：',
    '',
    '```carrel-ui',
    '{"type":"comparison","title":"TCP 与 UDP","subjects":["TCP"'
  ].join('\n')

  const pendingSegs = parseMessageSegments(streamingMsg, true)
  assert.equal(pendingSegs.length, 2)
  assert.equal(pendingSegs[0].kind, 'markdown')
  assert.deepEqual(pendingSegs[1], { kind: 'ui-pending', uiType: 'comparison' })

  const doneMsg = [
    '先看代码示例：',
    '',
    '```python',
    'print("hello")',
    '```',
    '',
    '```carrel-ui',
    '{"type":"callout","variant":"pitfall","title":"易混淆点","body":"注意时间复杂度与空间复杂度的区别。"}',
    '```',
    '',
    '```json',
    '{"type":"callout","title":"普通 JSON 示例不应被当成卡片"}',
    '```',
    '',
    '```carrel-ui',
    '{"type":"tabs","broken": true',
    '```'
  ].join('\n')

  const segs = parseMessageSegments(doneMsg, false)
  assert.deepEqual(segs.map((s) => s.kind), ['markdown', 'code', 'ui', 'code', 'markdown'])
  assert.equal(segs[1].kind === 'code' && segs[1].language, 'python')
  assert.equal(segs[2].kind === 'ui' && segs[2].spec.type, 'callout')
  // Plain JSON stays code. An unreadable card gets a visible recovery hint.
  assert.equal(segs[3].kind === 'code' && segs[3].language, 'json')
  assert.match(segs[4].content, /卡片.*重新生成/)
  assert.doesNotMatch(segs[4].content, /broken|carrel-ui/)
})

test('citations inside carrel-ui blocks integrate with verification, indexing, capture, and compaction', () => {
  const pageText = '可用性评估分为形成性评估与总结性评估。形成性评估用于迭代改进设计，总结性评估用于验证最终成品。'
  const raw = [
    '本页区分了两种评估方式：',
    '',
    '```carrel-ui',
    JSON.stringify({
      type: 'comparison',
      title: '两种可用性评估',
      subjects: ['形成性评估', '总结性评估'],
      rows: [
        { dimension: '目标', values: ['迭代改进设计 [[c1]]', '验证最终成品 [[c2]]'], highlight: true }
      ]
    }),
    '```',
    '',
    '```',
    '示例里的 [[c9]] 不应被编号',
    '```',
    '',
    '@cite c1 D1:p1 | 形成性评估用于迭代改进设计',
    '@cite c2 D1:p1 | 总结性评估用于验证最终成品'
  ].join('\n')

  const docs = [{ docKey: 'D1', fileId: 'f1', pages: [pageText] }]
  const manifest = [{ docKey: 'D1', fileId: 'f1', fileName: '人机交互.pdf' }]
  const parsed = parseAnswerMulti(raw, docs, 'f1')

  assert.equal(hasAnswerBody(parsed.content), true)
  assert.equal(parsed.citations.length, 2)

  const index = citationIndex(parsed.content, parsed.citations, manifest, 'f1')
  assert.equal(index.unverified, 0)
  assert.equal(index.resolve('[[c1]]').number, 1)
  assert.equal(index.resolve('[[c2]]').number, 2)
  assert.deepEqual(citationMarkers(parsed.content), ['[[c1]]', '[[c2]]'])

  const widgetInline = renderAnswerInline('迭代改进设计 [[c1]]', parsed.citations, manifest, index)
  assert.match(widgetInline, /class="cite is-verified"/)
  assert.match(widgetInline, /data-marker="\[\[c1\]\]"/)

  const copied = stripCiteMarkers(parsed.content)
  assert.ok(!copied.includes('carrel-ui'))
  assert.ok(copied.includes('| 维度 | 形成性评估 | 总结性评估 |'))
  assert.ok(copied.includes('迭代改进设计'))
  assert.ok(!copied.includes('[[c1]]'))

  const captured = buildAnswerCaptureMarkdown({
    content: parsed.content,
    candidates: [
      {
        resourceId: 'res-doc',
        selector: { type: 'document-text', page: 1, quote: { exact: '形成性评估用于迭代改进设计' } },
        relation: 'derived_from',
        markers: ['[[c1]]'],
        citationNumber: 1,
        selected: true
      },
      {
        resourceId: 'res-doc',
        selector: { type: 'document-text', page: 1, quote: { exact: '总结性评估用于验证最终成品' } },
        relation: 'derived_from',
        markers: ['[[c2]]'],
        citationNumber: 2,
        selected: true
      }
    ],
    resourceTitles: { 'res-doc': '人机交互.pdf' }
  })
  assert.match(captured, /```carrel-ui/)
  assert.match(captured, /\[〔1〕\]\(csref:NEW1\)/)
  assert.match(captured, /\[〔2〕\]\(csref:NEW2\)/)
  const capturedCard = parseMessageSegments(captured).find((s) => s.kind === 'ui')
  assert.equal(capturedCard?.kind === 'ui' && capturedCard.spec.type, 'comparison')

  const compacted = microCompactTurn({ id: 'a1', role: 'assistant', content: raw })
  assert.ok(!compacted.includes('@cite'))
  assert.ok(!compacted.includes('carrel-ui'))
  assert.ok(compacted.includes('两种可用性评估'))
})

test('widget-only answer counts as non-empty body and flattens cleanly', () => {
  const onlyWidget = [
    '```carrel-ui',
    JSON.stringify({
      type: 'steps',
      steps: [
        { title: '第一步', detail: '确认前提条件。' },
        { title: '第二步', detail: '得出结论。' }
      ]
    }),
    '```'
  ].join('\n')
  assert.equal(hasAnswerBody(onlyWidget), true)
  const flat = flattenMessageUiToMarkdown(onlyWidget)
  assert.match(flat, /1\. \*\*第一步\*\*/)
  assert.match(flat, /2\. \*\*第二步\*\*/)
})

test('renderAnswer highlights code blocks without adding buttons and wraps tables', () => {
  const html = renderAnswer('```ts\nconst x = 1\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |')
  assert.match(html, /class="hljs"/)
  assert.match(html, /class="language-ts"/)
  assert.match(html, /hljs-keyword/)
  assert.doesNotMatch(html, /<button/)
  assert.match(html, /class="md-table-wrap"/)
})

test('assembleContext toggles smart UI prompt guidance via enableSmartUi and disables it in demo mode', () => {
  const base = {
    activeFile: { id: 'f1', name: '讲义.pdf', pages: ['测试正文内容。'] },
    page: 1,
    scope: 'page',
    scopedFiles: [],
    history: [],
    question: '对比这两个概念'
  }
  const on = assembleContext({ ...base, enableSmartUi: true, isDemo: false })
  assert.match(on.system, /carrel-ui/)

  const off = assembleContext({ ...base, enableSmartUi: false, isDemo: false })
  assert.doesNotMatch(off.system, /carrel-ui/)

  const demo = assembleContext({ ...base, enableSmartUi: true, isDemo: true })
  assert.doesNotMatch(demo.system, /carrel-ui/)
})

test('intelligentUiToMarkdown produces readable fallback for tabs', () => {
  const md = intelligentUiToMarkdown({
    type: 'tabs',
    title: '理解梯度下降',
    tabs: [
      { label: '直觉', content: '像下山找最低点。' },
      { label: '公式', content: '$\\theta \\leftarrow \\theta - \\eta \\nabla J(\\theta)$' }
    ]
  })
  assert.match(md, /\*\*理解梯度下降\*\*/)
  assert.match(md, /\*\*直觉\*\*/)
  assert.match(md, /\*\*公式\*\*/)
})

test('cardPlainText round-trips all 14 note card types and markdownCodec preserves carrel-ui nodes', () => {
  const coreCards = [
    parseIntelligentUiBlock(JSON.stringify({
      type: 'callout', variant: 'pitfall', title: '易错提醒', body: '注意边界条件。', bullets: ['条目一', '条目二']
    })),
    parseIntelligentUiBlock(JSON.stringify({
      type: 'comparison', title: '两种隔阂', subjects: ['执行隔阂', '评估隔阂'],
      rows: [{ dimension: '目标', values: ['删去重复句', '删去重复句'] }, { dimension: '卡点', values: ['不知道怎么做', '不确定做成了没'], highlight: true }],
      takeaway: '先定位隔阂再改界面。'
    })),
    parseIntelligentUiBlock(JSON.stringify({
      type: 'steps', title: '两步验证',
      steps: [{ title: '第一步', summary: '列出条件', detail: '设 $n > 0$。' }, { title: '第二步', detail: '得出结论。' }]
    })),
    parseIntelligentUiBlock(JSON.stringify({
      type: 'tabs', title: '多视角',
      tabs: [{ label: '直觉', content: '先看直觉。' }, { label: '公式', content: '$E=mc^2$' }]
    }))
  ]
  const allNoteCards = [
    ...coreCards,
    parseIntelligentUiBlock(JSON.stringify({ type: 'algorithm', title: '排序', algorithm: 'bubble', values: [5, 2, 9, 1] })),
    ...learningFixtureCards.map((c) => parseIntelligentUiBlock(JSON.stringify(c)))
  ].filter((c) => c && isNoteCard(c))

  assert.equal(new Set(allNoteCards.map((c) => c.type)).size, 14)

  for (const spec of allNoteCards) {
    const plain = cardToPlainText(spec)
    assert.ok(!plain.includes('"type"'), `${spec.type} plain text should not expose JSON`)
    const restored = plainTextToCard(spec.type, plain)
    assert.equal(restored.ok, true, `${spec.type} failed round-trip: ${!restored.ok ? restored.error : ''}`)
    if (restored.ok) {
      assert.deepEqual(restored.spec, spec, `${spec.type} round-trip mismatch`)
    }
  }

  const bad = plainTextToCard('callout', '样式：核心结论\n标题：')
  assert.equal(bad.ok, false)

  const promptForm = learningFixtureCards.find((c) => c.type === 'prompt-form')
  const mixed = [
    '正文结论。',
    '```carrel-ui\n' + JSON.stringify(coreCards[0]) + '\n```',
    '```carrel-ui\n' + JSON.stringify(promptForm) + '\n```'
  ].join('\n\n')
  const captured = buildAnswerCaptureMarkdown({ content: mixed, candidates: [] })
  assert.match(captured, /"type":"callout"/)
  assert.doesNotMatch(captured, /"type":"prompt-form"/)

  const html = markdownToEditorHtml(captured)
  assert.match(html, /data-carrel-ui="/)
  const rawCard = JSON.stringify(coreCards[0])
  assert.equal(
    docToMarkdown({ type: 'doc', content: [{ type: 'carrelUi', attrs: { raw: rawCard } }] }),
    '```carrel-ui\n' + rawCard + '\n```'
  )
})
