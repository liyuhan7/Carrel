import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseGradingResponse } from '../src/studio/engine.ts'
import { answerText, answered, choose, gradePatch, historyOf, record, retry, reviewReason, submitExam } from '../src/studio/review.ts'

const choice = { id: 'q', type: 'choice', answerIndex: 0, options: ['A1', 'B2'] }
const short = { id: 's', type: 'concept', draft: '练习草稿' }

test('a low-confidence correct answer and a high-confidence error both need review', () => {
  const first = choose({ ...choice, confidence: 'low' }, 0)
  assert.match(reviewReason(first), /不确定/)
  const second = choose({ ...retry(first), confidence: 'high' }, 1)
  assert.match(reviewReason(second), /优先/)
  assert.equal(answerText(second, second.attempts[0]), 'A. A1')
  assert.equal(answerText(second), 'B. B2')
  const third = choose(retry(second), 0)
  assert.equal(reviewReason(third), '')
  assert.equal(historyOf(third).length, 3)
})

test('exam drafts survive JSON persistence and answers remain independent of practice until submission', () => {
  const first = { ...choice, userChoice: 1, examDraft: { choice: 0, confidence: 'medium' } }
  const second = { ...short, examDraft: { answer: '考试答案' } }
  const quiz = JSON.parse(JSON.stringify({ exam: 'active', questions: [first, second] }))
  assert.equal(answered(quiz.questions[0], true), true)
  assert.equal(quiz.questions[0].userChoice, 1)
  assert.equal(answered(quiz.questions[1]), false)
  const result = submitExam(quiz)
  assert.equal(result.exam, 'submitted')
  assert.equal(result.questions[1].draft, '练习草稿')
  assert.equal(result.questions[1].userAnswer, '考试答案')
  assert.equal(result.questions[1].grading, undefined)
  assert.equal(result.questions[0].confidence, 'medium')
  assert.deepEqual(historyOf(result.questions[0]).map(a => a.choice), [1, 0])
  assert.equal(submitExam(result), result)
})

test('skipped exam questions never inherit the previous choice and retain prior history', () => {
  const [q] = submitExam({ exam: 'active', questions: [choose(choice, 1)] }).questions
  assert.equal(answered(q), false)
  assert.equal(answerText(q, q.attempts[1]), '未作答')
  assert.equal(q.attempts[0].choice, 1)
})

test('a failed AI request preserves the answer with no substitution; retry updates the same attempt', () => {
  const q = record(short, 'practice')
  const failed = { ...q, ...gradePatch(q, 1, undefined, '网络异常') }
  assert.equal(failed.userAnswer, '练习草稿')
  assert.equal(failed.grading, undefined)
  assert.equal(reviewReason(failed), '待批改')
  assert.throws(() => parseGradingResponse('{}'), /有效分数/)
  const grading = { ...parseGradingResponse('{"score":87}'), method: 'online' }
  const passed = { ...failed, ...gradePatch(failed, 1, grading) }
  assert.equal(passed.attempts.length, 1)
  assert.equal(passed.attempts[0].grading.method, 'online')
  assert.equal(reviewReason(passed), '')
  assert.equal(gradePatch(passed, 1, grading), null)
  assert.equal(gradePatch(record({ ...retry(q), draft: '新的作答' }, 'practice'), 1, grading), null)
})
