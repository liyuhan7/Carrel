import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerStream } from '../electron/ai.cjs'
import { cards } from './cards.fixture.mjs'
import { questionDeck, learningMarkdown } from '../src/lib/learningCards.ts'
import { cardPolicy, cardPrompt } from '../src/lib/cardPolicy.ts'
import { flattenMessageUiToMarkdown, parseIntelligentUiBlock, parseMessageSegments } from '../src/lib/intelligentUi.ts'
import { compileCurve, evaluateExperiment } from '../src/lib/experiment.ts'
import { allocateBudget, estimateTokens, assembleContext, buildCompactionPrompt, microCompactTurn } from '../src/lib/contextEngine.ts'
import { citationIndex } from '../src/lib/citations.ts'
import { readingCue } from '../src/notes/recall.ts'
import { buildAnswerCaptureMarkdown } from '../src/notes/capture.ts'

const parse = c => parseIntelligentUiBlock(JSON.stringify(c))
const block = c => '\x60\x60\x60carrel-ui\n' + JSON.stringify(c) + '\n\x60\x60\x60'

test('only final text crosses the bridge, including split prefixes and aborted reasoning', () => {
  const output = []
  const send = answerStream(text => output.push(text))
  for (const word of ['  <th','ink>internal','</thi','nk>','<thinking>plan</thinking>']) send(word)
  assert.deepEqual(output, [])
  send('代入公式')
  send('可得。')
  assert.equal(output.join(''), '代入公式可得。')
  const code = []
  const normal = answerStream(text => code.push(text))
  for (const text of ['<','div>', ' literal <think>']) normal(text)
  assert.equal(code.join(''), '<div> literal <think>')
})

test('ordinary questions share the full catalogue, including short and context-dependent questions', () => {
  const doc = { id: 'hci', name: '复习提纲.pdf', pages: ['批处理阶段、联机终端阶段、GUI 阶段、多媒体界面阶段'] }
  const ask = question => assembleContext({
    activeFile: doc, page: 1, scope: 'page', scopedFiles: [], history: [], question
  })
  const original = ask('人机交互发展阶段是什么')
  const expected = ['callout','comparison','steps','tabs','timeline','pros-cons','checklist','flashcards','quiz','formula','chart','simulator','diagram','prompt-form']
  assert.deepEqual(original.cards.types.toSorted(), expected.toSorted())
  for (const question of ['什么是人机交互的发展阶段？','人机交互分为哪几个阶段','HCI 有几个阶段？','这个呢？','考考我','调大它会怎样','翻译这段话','什么是时间线？']) {
    assert.equal(ask(question).system, original.system, question)
  }
  assert.match(original.system, /时间线/)
  assert.match(original.system, /只问数量/)
  const examples = cardPrompt(original.cards).split('\n').filter(line => line.startsWith('{'))
  assert.deepEqual(examples.map(example => parseIntelligentUiBlock(example)?.type).toSorted(), expected.toSorted())
  const answer = block(cards[0])
  assert.equal(parseMessageSegments(answer, true, original.cards)[0].spec.type, 'timeline')
  assert.equal(flattenMessageUiToMarkdown(answer, undefined, original.cards), answer)
  assert.equal(original.messages.filter(m => m.role === 'user').length, 1)
})

test('numbered Q&A becomes a review deck without losing paragraphs or citations', () => {
  const content = '**问答整理**\n\n**Q1：删除要确认吗？**  \n可以撤销。[[c1]]\n\n**Q2：如何恢复？**\n先点撤销。\n\n再检查。[[c2]]'
  const deck = questionDeck(content)
  assert.equal(deck.view, 'list')
  assert.deepEqual(deck.cards, [
    { front:'删除要确认吗？', back:'可以撤销。[[c1]]' },
    { front:'如何恢复？', back:'先点撤销。\n\n再检查。[[c2]]' }
  ])
  assert.match(learningMarkdown(deck), /\*\*答案\*\* 可以撤销。\[\[c1\]\]/)
  assert.equal(questionDeck('问题1：甲\n答：乙\n问题2：丙\n答：丁').cards[1].back, '丁')
  assert.equal(parse(deck).view, 'list')
  assert.match(cardPrompt(cardPolicy('整理一下问答', true)), /"view":"list"/)
  for (const text of ['Q1：只有一问？\n答', 'Q1: 一季度\n20%\nQ2: 二季度\n30%',
    'Q1：甲？\n乙\nQ2：丙？', content.replace('Q2', 'Q3'), '以下是示例\n' + content,
    '~~~text\n' + content + '\n~~~', content + '\n' + block(cards[0])]) {
    assert.equal(questionDeck(text), undefined)
  }
})

test('diagram references and prompt choices survive Markdown conversion', () => {
  const graph = structuredClone(cards.find(c => c.type === 'diagram'))
  const form = cards.find(c => c.type === 'prompt-form')
  graph.layers[1][0].source = '[[c3]]'
  const raw = block(graph) + '\n' + block(form)
  const md = flattenMessageUiToMarkdown(raw, { 1: { choice: 1 } })
  assert.match(md, /视线定位、手势确认 → 信号融合/)
  assert.match(md, /\[\[c3\]\]/)
  assert.match(md, /✓ 误触发/)
  assert.ok(md.includes(form.options[1].question))
  assert.doesNotMatch(md, /carrel-ui/)
  graph.layers[1][0].from = ['未知节点']
  assert.equal(parse(graph), null)
  assert.equal(parse({ ...form, options: [{ label: '无动作' }, form.options[0]] }), null)
})

test('explicit format instructions and switch control cards without restricting subjects', () => {
  for (const text of ['只用文字回答','只用纯文本回答','请用纯文字对比','不用卡片','不要使用智能卡片','一句话解释两者的区别','只给答案','直接给我一段可以写在试卷上的答案','给我一段可以直接复制的完整文本']) {
    const policy = cardPolicy(text, true)
    assert.equal(policy.limit, 0, text)
    assert.equal(cardPrompt(policy), '')
  }
  assert.equal(cardPolicy('用时间线展示', false).limit, 0)
  assert.equal(cardPolicy('给我三张卡片', true).limit, 3)
  assert.equal(cardPolicy('给我十张卡片', true).limit, 6)
  assert.equal(cardPolicy('分析三张图', true).limit, 2)
  assert.equal(cardPolicy('用一张卡片展示', true).limit, 1)
  const all = cards.slice(0, 3).map(block).join('\n\n')
  const policy = cardPolicy('这个知识点讲一下', true)
  assert.equal(policy.limit, 2)
  assert.deepEqual(parseMessageSegments(all, true, policy).map(s => s.kind), ['ui', 'ui', 'markdown'])
  const result = flattenMessageUiToMarkdown(all, undefined, policy)
  assert.equal(parseMessageSegments(result).filter(s => s.kind === 'ui').length, 2)
  assert.match(result, /- \[ \] 手算/)
  assert.deepEqual(parseMessageSegments(all, true, cardPolicy('纯文字', true)).map(s => s.kind), ['markdown'])
})

test('small contexts reserve space for the full catalogue before selecting study material', () => {
  const contextWindow = 8000
  const question = '人机交互发展阶段是什么'
  const tokens = estimateTokens(cardPrompt(cardPolicy(question, true)))
  const plain = allocateBudget(contextWindow)
  const smart = allocateBudget(contextWindow, tokens)
  assert.ok(smart.sourceBudget < plain.sourceBudget)
  const text = '阶段'.repeat(2200)
  assert.ok(smart.sourceBudget < estimateTokens(text) && estimateTokens(text) < plain.sourceBudget)
  const doc = { id: 'hci', name: '提纲.pdf', pages: [text] }
  const input = { activeFile: doc, page: 1, scope: 'file', scopedFiles: [doc], history: [], question, contextWindow }
  assert.equal(assembleContext({ ...input, enableSmartUi: false }).receipt.mode, 'full')
  assert.equal(assembleContext(input).receipt.mode, 'retrieved')
})

test('new cards support incremental rendering, note conversion, citations and study state', () => {
  for (const card of cards) {
    assert.equal(parse(card)?.type,card.type)
    assert.deepEqual(parseMessageSegments(block(card).slice(0,-4),true),[{kind:'ui-pending',uiType:card.type}])
    assert.ok(flattenMessageUiToMarkdown(block(card)).includes(card.title))
  }
  const raw = cards.map(block).join('\n\n')
  const progress = { 2:{ checked:[0] }, 4:{ answers:[0,1] }, 7:{ values:[0,2] } }
  const markdown = flattenMessageUiToMarkdown(raw,progress)
  assert.equal(citationIndex(raw,[],[]).unverified,1)
  const source = { citeId:'c1', page:6, quote:'欧氏距离', verified:true }
  assert.equal(citationIndex(raw,[source],[]).resolve('[[c1]]').number,1)
  assert.match(markdown,/- \[x\] 手算/)
  assert.match(markdown,/我的选择：A（错误）/)
  assert.match(markdown,/标准差 σ = 2/)
  assert.match(markdown,/\| SVM \| 98 \| 91 \|/)
  assert.doesNotMatch(markdown,/carrel-ui|\{"type"/)
  const note = buildAnswerCaptureMarkdown({content:markdown,candidates:[]})
  const blocks = note.split('\n\n')
  assert.equal(readingCue(blocks.find(b=>b.startsWith('**问题**'))).cover,false)
  assert.equal(readingCue(blocks.find(b=>b.startsWith('**答案**'))).cover,true)
  const turn = {id:'a',role:'assistant',content:block(cards[4]),cardProgress:{0:progress[4]}}
  assert.match(microCompactTurn(turn),/我的选择：A/)
  assert.match(buildCompactionPrompt({turns:[turn],docNames:[]}).prompt,/我的选择：A/)
})

test('a single-layer diagram cannot interrupt streaming, completion or a later card', () => {
  const invalid = { type: 'diagram', title: '输入流程', layers: [[{ label: '输入', detail: '数据采集' }]] }
  const raw = ['保留正文', block(invalid), block(cards[2])].join('\n')
  assert.equal(parse(invalid), null)
  for (const streaming of [true, false]) {
    assert.deepEqual(parseMessageSegments(raw, streaming).map(s => s.kind), ['markdown', 'ui'])
  }
  const text = flattenMessageUiToMarkdown(raw)
  assert.match(text, /保留正文/)
  assert.match(text, /欧氏距离/)
  assert.doesNotMatch(text, /layers|carrel-ui/)
})

test('invalid data cannot become a chart, quiz or runnable expression', () => {
  const malformed = block({type:'timeline',summary:'可以保留的内容。',events:[]})
  assert.equal(flattenMessageUiToMarkdown(malformed),'可以保留的内容。')
  assert.equal(parseMessageSegments(malformed)[0].content,'可以保留的内容。')
  assert.equal(parse({...cards[6],labels:['one','two']}),null)
  assert.equal(parse({...cards[6],origin:'资料'}),null)
  assert.equal(parse({...cards[4],questions:[{...cards[4].questions[0],answer:10}]}),null)
  for (const expression of ['a.b', 'window', 'constructor(1)', 'x=5', 'sin(1,2)', 'x[0]', 'x;1', 'x+'.repeat(100), 'x()']) {
    assert.throws(()=>compileCurve(expression,['a']))
    assert.equal(parse({...cards[7],curves:[{label:'y',expression}]}),null)
  }
  assert.equal(parse({...cards[8],parameters:[{...cards[8].parameters[0],min:0}]}),null)
})

test('math precedence, domain gaps, Gaussian, stable softmax and gradient descent', () => {
  assert.equal(compileCurve('-x^2+2^3^2+min(1,2)',[])(3,[]),504)
  assert.equal(compileCurve('2^-2',[])(0,[]),0.25)
  const normal = evaluateExperiment(parse(cards[7]), [0,1]).series[0].values
  assert.ok(Math.abs(normal[60]-1/Math.sqrt(2*Math.PI))<1e-10)
  assert.equal(evaluateExperiment(parse({...cards[7],curves:[{label:'f',expression:'1/x'}]}),[0,1]).series[0].values[60],null)
  const probabilities = t => evaluateExperiment(parse(cards[8]), [t]).series[0].values
  assert.ok(probabilities(0.1)[0] > probabilities(5)[0])
  assert.ok(Math.abs(probabilities(1).reduce((a,b)=>a+b)-100)<1e-9)
  assert.deepEqual(evaluateExperiment(parse(cards[9]),[0.5,4]).series[0].values.slice(0,3),[4,2,1])
})
