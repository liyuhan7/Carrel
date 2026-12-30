import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  allocateBudget,
  assembleContext,
  buildCompactionPrompt,
  estimateSourceFootprint,
  estimateTokens,
  questionTarget,
  microCompactTurn,
  selectHistoryWindow
} from '../src/lib/contextEngine.ts'

test('turning a page keeps an explicit quote on its original page until it is removed', () => {
  const workspace = { activeTab: 'a', pages: { a: 2, b: 3 }, contextScope: 'selection' }
  const selection = { fileId: 'a', page: 1, text: 'quoted' }
  const target = questionTarget(workspace, selection)
  assert.deepEqual(target, { page: 1, selection })
  const request = assembleContext({
    ...target, activeFile: { id: 'a', name: 'A', pages: ['first page', 'second page'] },
    scope: 'selection', scopedFiles: [], question: 'explain', history: []
  })
  assert.match(request.label, /第 1 页/)
  assert.match(JSON.stringify(request.messages), /first page/)
  assert.doesNotMatch(JSON.stringify(request.messages), /second page/)
  assert.deepEqual(questionTarget(workspace, null), { page: 2, selection: null })
  assert.deepEqual(questionTarget({ ...workspace, contextScope: 'page' }, selection), { page: 2, selection: null })
  assert.deepEqual(questionTarget({ ...workspace, activeTab: 'b' }, selection), { page: 3, selection: null })
})

test('page and selection scopes exclude other documents and notes, even with study tools enabled', () => {
  const activeFile = { id: 'a', name: 'A.md', pages: ['visible page', 'private second page'] }
  const input = {
    activeFile, page: 1, history: [], question: 'explain',
    scopedFiles: [activeFile, { id: 'b', name: 'B.md', pages: ['other document'] }],
    scopedNotes: [{ id: 'n', title: 'personal title', body: 'personal text' }],
    selection: { text: 'selected excerpt' }, toolsCapable: true, enableStudyTools: true
  }
  for (const scope of ['page', 'selection']) {
    const result = assembleContext({ ...input, scope })
    const request = JSON.stringify(result.messages)
    assert.match(request, /visible page/)
    assert.doesNotMatch(request, /private second page|other document|B\.md|personal title|personal text/)
    assert.equal(request.includes('selected excerpt'), scope === 'selection')
    assert.deepEqual(result.docRegistry.map((doc) => doc.fileId), ['a'])
    assert.equal(result.receipt.noteCount, 0)
    assert.equal(result.receipt.pagesIncluded, 1)
    assert.equal(result.toolsEnabled, false)
  }
  const full = assembleContext({ ...input, scope: 'file' })
  assert.match(JSON.stringify(full.messages), /private second page/)
  assert.match(JSON.stringify(full.messages), /other document/)
  assert.match(JSON.stringify(full.messages), /personal text/)
  assert.equal(full.receipt.noteCount, 1)
})

test('only a supplied region image gets per-turn visual source guidance, while text still requires exact quotes', () => {
  const activeFile = { id: 'a', name: 'A.pdf', pages: ['讨论：从下表中可以得出什么结论？'] }
  const input = {
    activeFile, page: 1, scope: 'selection', scopedFiles: [activeFile], history: [],
    selection: { text: '框选区域文字' }, question: '回答这个问题', region: true
  }
  const crop = assembleContext({ ...input, hasImage: true })
  const turn = crop.messages.at(-1).content
  assert.match(turn, /本次框选截图/)
  assert.match(turn, /正文和卡片中都不要标 \[\[cN\]\].*@cite/)
  assert.match(turn, /若另用课件文本，仍须按规则引用对应原文/)
  assert.ok(turn.includes(activeFile.pages[0]))
  assert.equal(crop.evidence.text, undefined)
  assert.match(crop.system, /@cite c1 p8/)
  assert.match(crop.system, /连续、逐字存在/)

  const text = assembleContext({ ...input, hasImage: false })
  assert.equal(text.evidence.text, input.selection.text)
  assert.equal(text.system, crop.system)
  assert.doesNotMatch(text.messages.at(-1).content, /本次框选截图/)
  const page = assembleContext({ ...input, scope: 'page', region: false, hasImage: true })
  assert.doesNotMatch(page.messages.at(-1).content, /本次框选截图/)
})

test('allocateBudget scales with model contextWindow and clamps extremes', () => {
  const def = allocateBudget(undefined)
  assert.equal(def.contextWindow, 32000)
  assert.ok(def.sourceBudget > def.historyBudget)

  const large = allocateBudget(128000)
  assert.equal(large.contextWindow, 128000)
  assert.ok(large.sourceBudget > def.sourceBudget * 3)
  assert.ok(large.studioMaxChars > 40000)

  const huge = allocateBudget(1000000)
  assert.equal(huge.contextWindow, 200000)

  const tiny = allocateBudget(2000)
  assert.equal(tiny.contextWindow, 8000)
})

test('full mode maintains strict byte-identical prefix across page turns for prompt caching', () => {
  const doc = {
    id: 'f1',
    name: '交互设计原则.pdf',
    pages: [
      '第1页：可用性目标包括有效性、高效率、安全性、通用性、易学性、易记性。',
      '第2页：高效率指用户学会产品后能够达到的稳定生产力水平。',
      '第3页：尼尔森十大启发式原则包括系统状态可见性、匹配真实世界等。',
      '第4页：防错原则强调在设计阶段就防止用户出错。'
    ]
  }
  const common = {
    activeFile: doc,
    scope: 'file',
    scopedFiles: [doc],
    history: [],
    contextWindow: 64000,
    toolsCapable: true,
    enableStudyTools: true
  }

  const turn1 = assembleContext({ ...common, page: 1, question: '什么是可用性目标？' })
  const turn2 = assembleContext({
    ...common,
    page: 3,
    selection: { text: '尼尔森十大启发式原则' },
    pageAnnotations: [{ kind: 'note', quote: '启发式原则', body: '期末必考' }],
    question: '展开解释这个原则'
  })

  assert.equal(turn1.receipt.mode, 'full')
  assert.equal(turn2.receipt.mode, 'full')
  assert.equal(turn1.cacheSystem, true)
  assert.equal(turn1.receipt.prefixCached, true)
  assert.equal(turn1.toolsEnabled, false)
  // Strict prefix invariance: system prompt and cached source prefix stay byte-identical across turns.
  assert.equal(turn1.system, turn2.system)
  assert.equal(turn1.messages[0].cacheControl, 'ephemeral')
  assert.equal(turn1.messages[0].content, turn2.messages[0].content)
  // Volatile focus (page 3, selection, annotation) lives only in the final turn user message.
  const lastContent = String(turn2.messages[turn2.messages.length - 1].content)
  assert.ok(lastContent.includes('第 3 页'))
  assert.ok(lastContent.includes('期末必考'))
})

test('oversized 80-page document auto-switches to BM25 retrieval, recalls late relevant pages, and honors tool toggle', () => {
  const filler = '本页介绍一般性的课程背景材料与日常案例分析内容，用于说明基础流程。'.repeat(28)
  const pages = Array.from({ length: 80 }, (_, idx) => {
    if (idx === 67) {
      return '第68页核心定理：菲茨定律（Fitts Law）指出指向目标所需时间与距离和目标宽度之比的对数呈线性关系。'
    }
    return `第${idx + 1}页：${filler}`
  })
  const doc = { id: 'f-big', name: '人机交互完整教材.pdf', pages }

  const resWithTools = assembleContext({
    activeFile: doc,
    page: 2,
    scope: 'file',
    scopedFiles: [doc],
    scopedNotes: [{ id: 'n1', title: '复习笔记', body: '菲茨定律常用于分析移动端按钮大小与边缘吸附。' }],
    pageAnnotations: [{ kind: 'highlight', quote: '第2页重点' }],
    history: [],
    question: '菲茨定律（Fitts Law）的公式含义是什么？',
    contextWindow: 16000,
    toolsCapable: true,
    enableStudyTools: true
  })

  assert.equal(resWithTools.receipt.mode, 'retrieved')
  assert.equal(resWithTools.toolsRecommended, true)
  assert.equal(resWithTools.toolsEnabled, true)
  assert.ok(resWithTools.receipt.pagesIncluded < 80)
  const finalTurn = String(resWithTools.messages[resWithTools.messages.length - 1].content)
  // Recalled late page 68 + anchored current page 2 + relevant personal note.
  assert.ok(finalTurn.includes('第 68 页'))
  assert.ok(finalTurn.includes('菲茨定律'))
  assert.ok(finalTurn.includes('第 2 页'))
  assert.ok(finalTurn.includes('复习笔记'))

  // Respects user toggle disabling study tools.
  const resToolsOff = assembleContext({
    activeFile: doc,
    page: 2,
    scope: 'file',
    scopedFiles: [doc],
    history: [],
    question: '菲茨定律是什么？',
    contextWindow: 16000,
    toolsCapable: true,
    enableStudyTools: false
  })
  assert.equal(resToolsOff.toolsRecommended, true)
  assert.equal(resToolsOff.toolsEnabled, false)
})

test('microCompactTurn strips @cite ledger lines and inline markers, and trims huge turns safely', () => {
  const cleaned = microCompactTurn({
    id: 'm1',
    role: 'assistant',
    content: '结论是高效率指熟练后的表现。[[p12]][[c1]]\n\n@cite 12 | 高效率指熟练后的表现'
  })
  assert.ok(!cleaned.includes('[[p12]]'))
  assert.ok(!cleaned.includes('[[c1]]'))
  assert.ok(!cleaned.includes('@cite'))
  assert.ok(cleaned.includes('结论是高效率指熟练后的表现。'))

  const huge = '很长的解释段落。'.repeat(600)
  const trimmed = microCompactTurn({ id: 'm2', role: 'assistant', content: huge }, 300)
  assert.ok(trimmed.includes('早期长内容已精简'))
  assert.ok(estimateTokens(trimmed) < estimateTokens(huge))
})

test('conversational follow-up places the user question ahead of background page context', () => {
  const doc = {
    id: 'dist',
    name: '分布式计算.pdf',
    pages: [
      '第 1 页：Gossip 协议通过周期性随机转发实现最终一致传播。',
      '第 2 页：MapReduce 将计算拆分为 Map 与 Reduce 两个阶段。'
    ]
  }
  const history = [
    { id: 'u1', role: 'user', content: '讲一下 Gossip 协议' },
    { id: 'a1', role: 'assistant', questionMessageId: 'u1', status: 'done', content: 'Gossip 是流言传播协议，轮数按 O(log N) 增长。[[c1]]' }
  ]
  const follow = assembleContext({
    activeFile: doc,
    page: 2,
    scope: 'selection',
    scopedFiles: [doc],
    history,
    question: '为什么轮数是 O(log N)？'
  })
  const finalTurn = String(follow.messages.at(-1)?.content ?? '')
  assert.ok(finalTurn.startsWith('问题：为什么轮数是 O(log N)？'))
  assert.match(finalTurn, /阅读器当前停靠参考/)
  assert.ok(finalTurn.indexOf('问题：为什么轮数是 O(log N)？') < finalTurn.indexOf('MapReduce'))
  assert.match(follow.system, /优先顺着对话历史直接回答/)
  // History turn should not expose orphaned inline markers to the model.
  assert.doesNotMatch(String(follow.messages[1]?.content ?? ''), /\[\[c1\]\]/)
})

test('disabling smart UI omits follow-up guidance and strips prior prompt-form history', () => {
  const doc = { id: 'virt', name: '虚拟化.pdf', pages: ['硬件辅助虚拟化通过根模式与非根模式实现隔离。'] }
  const history = [
    { id: 'u1', role: 'user', content: '讲一下硬件辅助虚拟化' },
    {
      id: 'a1',
      role: 'assistant',
      questionMessageId: 'u1',
      status: 'done',
      content: [
        '硬件辅助虚拟化依赖根操作模式与非根操作模式。[[c1]]',
        '',
        '```carrel-ui',
        '{"type":"prompt-form","title":"继续深入哪一块？","options":[{"label":"EPT 机制","question":"EPT 如何完成两次地址转换？"},{"label":"I/O 虚拟化","question":"DMA 重映射解决了什么问题？"}]}',
        '```'
      ].join('\n')
    },
    { id: 'u2', role: 'user', content: '再讲下内存虚拟化' },
    {
      id: 'a2',
      role: 'assistant',
      questionMessageId: 'u2',
      status: 'done',
      content: [
        '内存虚拟化采用扩展页表 EPT。',
        '',
        '**追问方向**',
        '- **地址转换**：GVA 到 GPA 再到 HPA 的具体过程是什么？',
        '- **性能代价**：二级页表缺页会带来哪些开销？'
      ].join('\n')
    }
  ]

  const off = assembleContext({
    activeFile: doc,
    page: 1,
    scope: 'page',
    scopedFiles: [doc],
    history,
    question: '总结一下 I/O 虚拟化',
    enableSmartUi: false
  })
  assert.equal(off.cards.limit, 0)
  assert.doesNotMatch(off.system, /prompt-form|引导下一步提问|carrel-ui/)
  const compactedA1 = String(off.messages[1]?.content ?? '')
  const compactedA2 = String(off.messages[3]?.content ?? '')
  assert.match(compactedA1, /根操作模式与非根操作模式/)
  assert.doesNotMatch(compactedA1, /继续深入哪一块|EPT 机制|prompt-form/)
  assert.match(compactedA2, /扩展页表 EPT/)
  assert.doesNotMatch(compactedA2, /追问方向|性能代价/)

  // With smart UI enabled, the immediately preceding turn preserves its prompt-form
  // context so verbal follow-ups still resolve, while older turns stay compact.
  const on = assembleContext({
    activeFile: doc,
    page: 1,
    scope: 'page',
    scopedFiles: [doc],
    history,
    question: '刚才第二个方向再展开说说',
    enableSmartUi: true
  })
  assert.doesNotMatch(String(on.messages[1]?.content ?? ''), /继续深入哪一块|EPT 机制/)
  assert.match(String(on.messages[3]?.content ?? ''), /性能代价/)

  // A standalone answer whose entire body is a follow-up-style list is never erased to empty.
  const standalone = microCompactTurn({
    id: 'a3',
    role: 'assistant',
    content: '**进一步思考**\n- **方向一**：边界条件如何影响结论？\n- **方向二**：与容器隔离有何差异？'
  }, 1600, { stripFollowUp: true })
  assert.match(standalone, /边界条件如何影响结论/)
})

test('new prompts retain completed pairs only, even when a context divider is a failed answer', () => {
  const pair = (id, content, status = 'done') => [
    { id, role: 'user', content: id },
    { id: id + '-answer', role: 'assistant', questionMessageId: id, content, status }
  ]
  const history = [
    ...pair('保留问题', '上次回答'),
    ...pair('断网', '部分文字', 'error'),
    ...pair('取消', '', 'stopped'),
    ...pair('半途停止', '未完成', 'stopped'),
    ...pair('仍在输出', '部分', 'streaming'),
    ...pair('思考', ' '),
    ...pair('仅有引用', '[[c1]]\n@cite c1 D1:p1 | 「这是引用内容」'),
    ...pair('错配', '回答').map((m) => ({ ...m, questionMessageId: '另一轮' })),
    { id: 'orphan', role: 'user', content: '无回答' },
    ...pair('第二问', '新的回答')
  ]
  const request = assembleContext({
    activeFile: { id: 'doc', name: '讲义', pages: ['正文'] },
    page: 1, scope: 'page', scopedFiles: [], history, question: '第三问'
  })
  assert.deepEqual(request.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant', 'user'])
  assert.deepEqual(request.messages.slice(0, -1).map(m => m.content), ['保留问题', '上次回答', '第二问', '新的回答'])
  assert.match(request.messages.at(-1).content, /第三问/)
  const reset = selectHistoryWindow({ history, historyBudget: 2000, contextResetAfterId: '断网-answer' })
  assert.deepEqual(reset.messages.map(m => m.content), ['第二问', '新的回答'])
})

test('selectHistoryWindow respects contextResetAfterId, rolling summary, and auto-compact threshold', () => {
  const history = Array.from({ length: 12 }, (_, idx) => ({
    id: `m${idx + 1}`,
    role: idx % 2 === 0 ? 'user' : 'assistant',
    content: `第 ${idx + 1} 条讨论：${'关于交互设计启发式评估与可用性工程的详细分析内容。'.repeat(16)}`,
    status: 'done'
  }))

  // 1. Tight budget drops early turns and flags shouldAutoCompact.
  const tight = selectHistoryWindow({ history, historyBudget: 900 })
  assert.ok(tight.droppedCount > 0)
  assert.equal(tight.shouldAutoCompact, true)
  assert.equal(tight.compactCandidateCount, 8)

  // 2. Summary up to m8 injects summary block and starts raw turns at m9.
  const withSummary = selectHistoryWindow({
    history,
    historyBudget: 2400,
    summary: '1. 当前学习主题与目标：启发式评估',
    summaryUpToId: 'm8'
  })
  assert.equal(withSummary.hasSummary, true)
  assert.equal(withSummary.includedCount, 4)
  assert.ok(String(withSummary.messages[0].content).includes('早期对话结构化摘要'))

  // 3. New context divider after m10 excludes everything <= m10 and ignores older summary.
  const afterReset = selectHistoryWindow({
    history,
    historyBudget: 2400,
    summary: '旧摘要',
    summaryUpToId: 'm8',
    contextResetAfterId: 'm10'
  })
  assert.equal(afterReset.hasSummary, false)
  assert.equal(afterReset.includedCount, 2)
})

test('buildCompactionPrompt outputs structured 5-section instructions and merges prior summary', () => {
  const { system, prompt } = buildCompactionPrompt({
    previousSummary: '旧摘要内容',
    turns: [{ id: 'u1', role: 'user', content: '什么是 Norman 行动七阶段？' }],
    docNames: ['第2讲_认知模型.pdf']
  })
  assert.ok(system.includes('压缩器'))
  assert.ok(prompt.includes('已有早期摘要'))
  assert.ok(prompt.includes('当前学习主题与目标'))
  assert.ok(prompt.includes('已涉及的资料与页码锚点'))
})

test('estimateSourceFootprint predicts full vs retrieved mode accurately', () => {
  const small = estimateSourceFootprint({
    files: [{ id: 'f1', name: '短课件.pdf', pages: ['短内容'] }],
    notes: [{ id: 'n1', title: '笔记', body: '少量笔记' }],
    contextWindow: 32000
  })
  assert.equal(small.willRetrieve, false)
  assert.ok(small.perFile.f1 > 0)
  assert.ok(small.perNote.n1 > 0)
})
