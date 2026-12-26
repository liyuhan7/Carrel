import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildHciDemoMindMap,
  buildHciDemoQuiz,
  buildQuestionNoteMarkdown,
  buildQuizFollowUpSystemPrompt,
  extractJsonBlock,
  followUpSources,
  gradeDemoSubjectiveAnswer,
  mapForDisplay,
  mindMapBranchToMarkdown,
  parseMindMapResponse,
  parseQuizResponse,
  pickDefaultTargetNoteId,
  quizForDisplay,
  serializeStudioSources
} from '../src/studio/engine.ts'

import { handleStudioEvent } from '../src/studio/stream.ts'

test('reasoning, tool progress and concurrent chat do not terminate structured generation', async () => {
  const { promise, resolve, reject } = Promise.withResolvers()
  const pending = new Map([['quiz', { text: '', resolve, reject }]])
  const receive = event => handleStudioEvent(pending, { reqId: 'quiz', ...event })
  assert.equal(receive({ type: 'reasoning', reasoning: 'draft' }), true)
  assert.equal(receive({ type: 'done', reqId: 'chat', text: 'unrelated' }), false)
  receive({ type: 'delta', delta: '{"questions":' })
  receive({ type: 'tool' })
  receive({ type: 'delta', delta: '[]}' })
  assert.equal(pending.size, 1)
  receive({ type: 'done' })
  assert.equal(await promise, '{"questions":[]}')
  assert.equal(pending.size, 0)
})

test('studio rejects errors and cancellations even after partial JSON', async () => {
  for (const event of [{ type: 'error', message: 'unavailable' }, { type: 'done', stopped: true }]) {
    const { promise, resolve, reject } = Promise.withResolvers()
    const pending = new Map([['grade', { text: '{', resolve, reject }]])
    handleStudioEvent(pending, { reqId: 'grade', ...event })
    await assert.rejects(promise, /unavailable|已停止生成/)
    assert.equal(pending.size, 0)
  }
})

test('quiz follow-ups reject empty answers but respect stopping before or after the first word', async () => {
  for (const [stopped, text] of [[false, '  '], [true, ''], [true, '部分回答']]) {
    const { promise, resolve, reject } = Promise.withResolvers()
    const pending = new Map([['turn', { text: '', onDelta () {}, resolve, reject }]])
    handleStudioEvent(pending, { reqId: 'turn', type: 'reasoning', reasoning: 'draft' })
    handleStudioEvent(pending, { reqId: 'turn', type: 'done', text, stopped })
    if (stopped) assert.equal(await promise, text)
    else await assert.rejects(promise, /正文/)
    assert.equal(pending.size, 0)
  }
})

test('cancelling a follow-up settles once and ignores late model events', async () => {
  const { promise, resolve, reject } = Promise.withResolvers()
  const pending = new Map([['q', { text: '已收到', onDelta () {}, resolve, reject }]])
  assert.equal(handleStudioEvent(pending, { reqId: 'q', type: 'done', stopped: true }), true)
  assert.equal(await promise, '已收到')
  assert.equal(handleStudioEvent(pending, { reqId: 'q', type: 'delta', delta: '过期' }), false)
  assert.equal(pending.size, 0)
})

let seq = 0
const nextId = () => `id_${++seq}`

const sampleSources = {
  files: [
    { id: 'f1', name: '第04讲_可用性启发式评估.pdf', pages: ['识别而非回忆降低短期记忆负担', '防错设计'] },
    { id: 'f2', name: '实验02_可用性测试与SUS量表.md', pages: ['SUS = 2.5 × sum'] }
  ],
  notes: [
    { id: 'n1', title: '第四讲笔记', body: '启发式评估和放声思考配合使用' }
  ]
}

test('follow-ups keep sources across courses and never substitute the new course defaults', () => {
  const files = [{ id: 'new' }, { id: 'original' }, { id: 'cited' }]
  const notes = [{ id: 'unrelated' }, { id: 'notebook' }]
  const quiz = { sourceFileIds: ['original', 'missing', 'cited'], sourceNoteIds: ['notebook'] }
  assert.deepEqual(followUpSources(quiz, { kind: 'file', id: 'cited' }, files, notes),
    { files: [files[2], files[1]], notes: [notes[1]] })
  assert.deepEqual(followUpSources({ sourceFileIds: [], sourceNoteIds: [] }, { kind: 'note', id: 'notebook' }, files, notes),
    { files: [], notes: [notes[1]] })
})

test('extractJsonBlock parses fenced JSON and raw JSON cleanly', () => {
  const fenced = '```json\n{"title":"测试","ok":true}\n```'
  assert.deepEqual(extractJsonBlock(fenced), { title: '测试', ok: true })
  const wrapped = '说明文字 {"score": 88} 结束'
  assert.deepEqual(extractJsonBlock(wrapped), { score: 88 })
})

test('source checks ignore blank pages regardless of page number and keep short content on its original page', () => {
  const pages = Array(120).fill(' ')
  const sources = { files: [{ id: 'f', name: '课件', pages }], notes: [] }
  assert.equal(serializeStudioSources(sources), '')
  pages[2] = '熵'
  const prompt = serializeStudioSources(sources)
  assert.match(prompt, /第 3 页.*熵/)
  assert.doesNotMatch(prompt, /第 120 页/)
})

test('HCI local demo supports grading without claiming user materials as sources', () => {
  const quiz = buildHciDemoQuiz('c1', nextId)
  assert.equal(quiz.isDemo, true)
  assert.equal(quiz.questions.length, 6)
  const types = new Set(quiz.questions.map((q) => q.type))
  assert.deepEqual([...types].sort(), ['choice', 'concept', 'scenario'])
  assert.deepEqual(quiz.sourceFileIds, [])
  assert.deepEqual(quiz.sourceNoteIds, [])
  assert.ok(quiz.questions.every((q) => !q.source && q.keyPoints.length > 0))

  const conceptQ = quiz.questions.find((q) => q.type === 'concept')
  assert.ok(conceptQ)
  const good = gradeDemoSubjectiveAnswer(
    conceptQ,
    '启发式评估由3-5名评估者独立走查并评定严重度，能早期低成本发现显性缺陷，但不能替代真实用户测试，应先清障再用5人放声思考验证心智模型。'
  )
  assert.ok(good.score >= 75)
  assert.ok(good.matchedPoints.length >= 2)

  const weak = gradeDemoSubjectiveAnswer(conceptQ, '不知道')
  assert.equal(weak.verdict, 'review')
  assert.ok(weak.missedPoints.length >= 2)
})

test('HCI local demo mind map builds multi-branch tree and exports clean Markdown branch', () => {
  const map = buildHciDemoMindMap('c1', nextId)
  assert.equal(map.isDemo, true)
  assert.deepEqual(map.sourceFileIds, [])
  assert.deepEqual(map.sourceNoteIds, [])
  assert.doesNotMatch(JSON.stringify(map.root), /"source":/)
  assert.ok((map.root.children?.length ?? 0) >= 4)
  const md = mindMapBranchToMarkdown(map.root.children[0])
  assert.match(md, /^## \*\*启发式评估与十大原则\*\*/)
  assert.match(md, /- \*\*识别而非回忆\*\*/)
})

test('parseQuizResponse and parseMindMapResponse normalize LLM JSON outputs against sources', () => {
  const quizRaw = JSON.stringify({
    title: '自定义测试',
    questions: [
      {
        type: 'scenario',
        scenario: '学生切换课件后写错了笔记',
        prompt: '提出改版方案',
        referenceAnswer: '提供关联笔记切换提示',
        keyPoints: ['关联提示', '防错'],
        source: { kind: 'file', title: '第04讲', page: 2, quote: '防错设计' }
      }
    ]
  })
  const parsedQuiz = parseQuizResponse(quizRaw, sampleSources, nextId)
  assert.equal(parsedQuiz.questions.length, 1)
  assert.equal(parsedQuiz.questions[0].source?.id, 'f1')
  assert.equal(parsedQuiz.questions[0].source?.page, 2)

  const mapRaw = JSON.stringify({
    title: 'HCI 脉络',
    root: {
      label: '可用性工程',
      summary: '核心体系',
      children: [{ label: '启发式评估', source: { kind: 'note', title: '第四讲笔记', quote: '启发式评估' } }]
    }
  })
  const parsedMap = parseMindMapResponse(mapRaw, sampleSources, nextId)
  assert.equal(parsedMap.root.label, '可用性工程')
  assert.equal(parsedMap.root.children?.[0]?.source?.kind, 'note')
  assert.equal(parsedMap.root.children?.[0]?.source?.id, 'n1')
})

test('legacy demos hide unrelated links without modifying saved work', () => {
  const quiz = buildHciDemoQuiz('c1', nextId)
  const map = buildHciDemoMindMap('c1', nextId)
  const source = { kind: 'file', id: 'f1', title: '第04讲', page: 1 }
  quiz.sourceFileIds = map.sourceFileIds = ['f1']
  quiz.questions[0].source = map.root.children[0].source = source
  quiz.questions[0].userAnswer = 'A'
  const displayed = quizForDisplay(quiz)
  assert.equal(displayed.questions[0].userAnswer, 'A')
  assert.equal(displayed.questions[0].source, undefined)
  assert.deepEqual(displayed.sourceFileIds, [])
  assert.equal(mapForDisplay(map).root.children[0].source, undefined)
  assert.equal(quiz.questions[0].source, source)
  assert.equal(map.root.children[0].source, source)
  assert.equal(quizForDisplay({ ...quiz, isDemo: false }).questions[0].source, source)
})

test('only unambiguous citations with matching original text can open a source', () => {
  const source = { kind: 'file', title: '第04讲', page: 2, quote: '防错 设计' }
  const parse = (ref, sources = sampleSources) =>
    parseQuizResponse(JSON.stringify([{ type: 'concept', prompt: '举例', source: ref }]), sources, nextId).questions[0].source
  for (const patch of [{ id: 'unknown' }, { title: '不存在' }, { page: 1 }, { page: 67 },
    { page: 1.5 }, { quote: '虚构内容' }, { quote: '' }, { kind: 'other' }]) {
    assert.equal(parse({ ...source, ...patch }), undefined)
  }
  const duplicate = { ...sampleSources.files[0], id: 'f3' }
  const ambiguous = { ...sampleSources, files: [...sampleSources.files, duplicate] }
  assert.equal(parse(source, ambiguous), undefined)
  assert.equal(parse({ ...source, id: 'f1' }, ambiguous)?.id, 'f1')
  const root = { label: '节点', source: { kind: 'note', title: '第四讲笔记', quote: '编造的原文' } }
  assert.equal(parseMindMapResponse(JSON.stringify(root), sampleSources, nextId).root.source, undefined)
})

test('choice questions with unusable answers are skipped instead of inventing a correct option', () => {
  const choice = { type: 'choice', prompt: '选择', options: ['甲', '乙'], answerIndex: 1 }
  const invalid = [{ answerIndex: undefined }, { answerIndex: 2 }, { answerIndex: 0.5 }, { answerIndex: -1 },
    { options: ['甲', ' '] }, { options: undefined }].map((patch) => ({ ...choice, ...patch }))
  assert.throws(() => parseQuizResponse(JSON.stringify(invalid), sampleSources, nextId), /有效题目/)
  const parsed = parseQuizResponse(JSON.stringify([...invalid, choice]), sampleSources, nextId)
  assert.equal(parsed.questions.length, 1)
  assert.equal(parsed.questions[0].answerIndex, 1)
})

test('buildQuizFollowUpSystemPrompt embeds question, answer verdict and source context', () => {
  const demo = buildHciDemoQuiz('c1', nextId)
  const q = { ...demo.questions[0], userChoice: 2 }
  const prompt = buildQuizFollowUpSystemPrompt(q, '课件第 4 页：识别而非回忆。')
  assert.match(prompt, /当前题目/)
  assert.match(prompt, /学生所选/)
  assert.match(prompt, /正确答案/)
  assert.match(prompt, /相关课程资料/)
  assert.match(prompt, /识别而非回忆/)
})

test('buildQuestionNoteMarkdown respects section toggles and chat history', () => {
  const demo = buildHciDemoQuiz('c1', nextId)
  const q = { ...demo.questions[0], userChoice: 2 }
  const chat = [
    { role: 'user', content: '为什么不选 C？' },
    { role: 'assistant', content: '因为题干强调减少跨页记忆负担。' }
  ]
  const md = buildQuestionNoteMarkdown(q, {
    includePrompt: true,
    includeAnswer: true,
    includeExplanation: false,
    includeChat: true,
    chat
  })
  assert.match(md, /自测复盘/)
  assert.match(md, /我的作答/)
  assert.doesNotMatch(md, /参考解析/)
  assert.match(md, /为什么不选 C/)
  assert.match(md, /减少跨页记忆负担/)
})

test('pickDefaultTargetNoteId prefers same-course review notes before falling back', () => {
  const notes = [
    { id: 'other', title: '错题本', courseId: 'c2', updatedAt: 999 },
    { id: 'plain', title: '课堂速记', courseId: 'c1', updatedAt: 500 },
    { id: 'review', title: 'HCI 错题复盘', courseId: 'c1', updatedAt: 100 }
  ]
  assert.equal(pickDefaultTargetNoteId(notes, 'c1'), 'review')
  assert.equal(pickDefaultTargetNoteId([{ id: 'plain', title: '课堂速记', courseId: 'c1', updatedAt: 500 }], 'c1'), 'plain')
  assert.equal(pickDefaultTargetNoteId(notes, 'c3'), null)
})
