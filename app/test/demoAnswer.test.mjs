import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demoAnswer } from '../src/lib/demoAnswer.ts'
import { parseAnswerMulti } from '../src/lib/verify.ts'
import { citationIndex } from '../src/lib/citations.ts'

const first = '本章主要讨论人机交互的基本概念。'
const second = '可用性测试应当观察用户能否独立完成任务。'
const render = (selectedText, pageText = first + '\n' + second) => {
  const docs = [
    { docKey: 'D1', fileId: 'other', pages: [second] },
    { docKey: 'D2', fileId: 'active', pages: [second, pageText] }
  ]
  const raw = demoAnswer({ fileName: '课件.pdf', page: 2, pageText, selectedText, question: '解释一下', docKey: 'D2' })
  return parseAnswerMulti(raw, docs, 'active')
}

test('local demo quotes only the selected paragraph on the actual page and file', () => {
  const { content, citations } = render(second)
  assert.match(content, /演示模式.*本地模板/)
  assert.ok(content.includes(second) && !content.includes(first))
  assert.doesNotMatch(content, /输入长度与处理单位/)
  assert.equal(citations.length, 1)
  const target = citationIndex(content, citations).resolve('[[c1]]')
  assert.deepEqual([target.fileId, target.page, target.citation.quote], ['active', 2, second])
  assert.equal(render().citations[0].quote, first)
  assert.equal(render('可用性测试应当观察用户\n能否独立完成任务。').citations.length, 1)
})

test('demo never substitutes another sentence, page or file for an unverifiable selection', () => {
  for (const pageText of [second + second, first, '']) {
    const result = render(second, pageText)
    assert.equal(result.citations.length, 0)
    assert.doesNotMatch(result.content, /\[\[c1\]\]/)
    assert.match(result.content, /多次出现|无法在本页核实|没有可提取/)
  }
  assert.equal(render('观察').citations.length, 0)
})
