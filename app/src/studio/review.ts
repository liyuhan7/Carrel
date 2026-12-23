import type { Attempt, QuizGrading, QuizQuestion, QuizSet } from './types'

export const confidenceLabels = { low: '不确定', medium: '基本确定', high: '非常确定' }

export function historyOf (q: QuizQuestion): Attempt[] {
  if (q.attempts) return q.attempts
  if (q.userChoice === undefined && !q.userAnswer) return []
  return [{ mode: 'practice', at: q.grading?.gradedAt ?? 0, choice: q.userChoice, answer: q.userAnswer, grading: q.grading }]
}

export function answered (q: QuizQuestion, exam = false) {
  const choice = exam ? q.examDraft?.choice : q.userChoice
  const answer = exam ? q.examDraft?.answer : q.userAnswer
  return q.type === 'choice' ? choice !== undefined : Boolean(answer?.trim())
}

export function reviewReason (q: QuizQuestion) {
  if (!answered(q)) return ''
  if (q.type !== 'choice' && !q.grading) return '待批改'
  const correct = q.type === 'choice' ? q.answerIndex === q.userChoice : q.grading?.verdict === 'mastered'
  if (!correct) return q.confidence === 'high' ? '优先复习 · 概念可能混淆' : q.grading?.verdict === 'partial' ? '部分达标 · 待巩固' : '待巩固'
  return q.confidence === 'low' ? '答对但不确定' : ''
}

export function record (q: QuizQuestion, mode: Attempt['mode'], at = Date.now()): QuizQuestion {
  const draft = mode === 'exam' ? q.examDraft : undefined
  const choice = mode === 'exam' ? draft?.choice : q.userChoice
  const answer = (mode === 'exam' ? draft?.answer : q.draft)?.trim() || undefined
  const confidence = mode === 'exam' ? draft?.confidence : q.confidence
  const attempts = historyOf(q)
  return {
    ...q, userChoice: choice, userAnswer: answer, grading: undefined, gradingError: undefined, confidence,
    draft: mode === 'exam' ? q.draft : undefined, examDraft: undefined,
    attempts: [...attempts, { mode, at, choice, answer, confidence }]
  }
}

export function choose (q: QuizQuestion, choice: number) {
  return record({ ...q, attempts: historyOf(q), userChoice: choice }, 'practice')
}

export function retry (q: QuizQuestion): QuizQuestion {
  return { ...q, attempts: historyOf(q), userChoice: undefined, userAnswer: undefined, grading: undefined,
    confidence: undefined, gradingError: undefined }
}

export function submitExam (quiz: QuizSet): QuizSet {
  if (quiz.exam !== 'active') return quiz
  const at = Date.now()
  return { ...quiz, updatedAt: at, filter: 'all', exam: 'submitted', questions: quiz.questions.map(q => record(q, 'exam', at)) }
}

export function gradePatch (q: QuizQuestion, attemptCount: number, grading?: QuizGrading, gradingError?: string) {
  const attempts = historyOf(q)
  // A response from a previous screen must not grade a new attempt.
  if (attempts.length !== attemptCount || !q.userAnswer || q.grading) return null
  return { grading, gradingError, attempts: attempts.map((attempt, i) =>
    i === attempts.length - 1 ? { ...attempt, grading } : attempt) }
}

export function answerText (q: QuizQuestion, attempt?: Attempt) {
  const answer = attempt ? attempt.answer : q.userAnswer
  const choice = attempt ? attempt.choice : q.userChoice
  if (q.type !== 'choice') return answer || '未作答'
  return choice === undefined ? '未作答' : String.fromCharCode(65 + choice) + '. ' + (q.options?.[choice] ?? '')
}
