// Interactive Quiz Runner supporting:
// - Choice questions (instant check + explanation)
// - Concept explanation questions (subjective answer + AI/demo rubric grading)
// - Concrete scenario questions (scenario box + subjective answer + AI/demo grading)
// Includes source backlinks, inline AI follow-up and note previews.

import { useRef, useState } from 'react'
import { useStore } from '../store'
import { answerText, answered, choose, confidenceLabels, historyOf, retry, reviewReason, submitExam } from './review'
import DOMPurify from 'dompurify'
import { ActionDialog } from '../components/ActionDialog'
import { IconSource } from '../components/Icons'
import { md } from '../lib/markdown'
import type { Confidence, QuizChatMessage, QuizQuestion, QuizQuestionType, QuizSet, StudySourceRef } from './types'

const TYPE_LABEL: Record<QuizQuestionType, string> = {
  choice: '选择题',
  concept: '概念阐释',
  scenario: '情景主观题'
}

function renderChatHtml (content: string): string {
  return DOMPurify.sanitize(md.render(content))
}

export function QuizRunner ({
  quiz,
  chatInputs,
  onChatInput,
  gradingId,
  generating,
  onSimilar,
  onAskQuestion,
  questionChats,
  chatStreaming,
  chatErrors,
  canUseAI,
  onSubmitSubjective,
  onOpenSource,
  onSendChat,
  onStopChat,
  onClearChat,
  onSaveToNote
}: {
  quiz: QuizSet
  chatInputs: Record<string, string>
  onChatInput: (key: string, value: string) => void
  gradingId: string | null
  generating: boolean
  onSimilar: (q: QuizQuestion) => void
  onSubmitSubjective: (q: QuizQuestion, local: boolean) => void
  onAskQuestion: (q: QuizQuestion) => void
  questionChats: Record<string, QuizChatMessage[]>
  chatStreaming: { key: string; prompt: string; text: string } | null
  chatErrors: Record<string, string>
  canUseAI: boolean
  onOpenSource: (source: StudySourceRef) => void
  onSendChat: (question: QuizQuestion, text: string) => void
  onStopChat: () => void
  onClearChat: (questionId: string) => void
  onSaveToNote: (question: QuizQuestion, chat: QuizChatMessage[]) => void
}) {
  const saveQuiz = useStore(s => s.saveQuiz)
  const update = useStore(s => s.updateQuizQuestion)
  const list = useRef<HTMLDivElement>(null)
  const [openChats, setOpenChats] = useState<Record<string, boolean>>({})
  const [confirm, setConfirm] = useState(false)
  const [discardDraft, setDiscardDraft] = useState(false)
  const [lastSubmitted, setLastSubmitted] = useState<string | null>(null)
  const exam = quiz.exam === 'active'
  const submitted = quiz.exam === 'submitted'
  const filter = quiz.filter ?? 'all'
  const total = quiz.questions.length
  const count = quiz.questions.filter(q => answered(q, exam)).length
  const review = quiz.questions.filter(q => reviewReason(q) || (submitted && !answered(q)))
  const correct = quiz.questions.filter(q => q.type === 'choice' && q.userChoice === q.answerIndex).length
  const visible = quiz.questions.filter(q => filter === 'all' || q.id === lastSubmitted ||
    (filter === 'todo' ? !answered(q, exam) : review.includes(q)))
  const chatVisible = visible.some(q => openChats[q.id] && chatStreaming?.key === `${quiz.id}:${q.id}`)
  const setFilter = (filter: QuizSet['filter']) => {
    setLastSubmitted(null)
    saveQuiz({ ...quiz, filter })
    list.current?.scrollTo(0, 0)
  }
  const finish = () => {
    saveQuiz(submitExam(quiz))
    setConfirm(false)
    list.current?.scrollTo(0, 0)
  }
  const mode = (exam?: QuizSet['exam']) => {
    setLastSubmitted(null)
    setConfirm(false)
    saveQuiz({ ...quiz, exam, filter: 'all', updatedAt: Date.now() })
    list.current?.scrollTo(0, 0)
  }
  const leaveExam = () => {
    setDiscardDraft(false)
    setConfirm(false)
    saveQuiz({ ...quiz, exam: undefined, filter: 'all', updatedAt: Date.now(),
      questions: quiz.questions.map(q => ({ ...q, examDraft: undefined })) })
  }
  const redo = (q: QuizQuestion) => {
    saveQuiz({ ...quiz, exam: undefined, filter: 'all', updatedAt: Date.now(),
      questions: quiz.questions.map(item => item.id === q.id ? retry(item) : item) })
    requestAnimationFrame(() => document.getElementById('quiz-' + q.id)?.scrollIntoView({ block: 'center' }))
  }

  return (
    <div className="quiz-wrap">
      {discardDraft && (
        <ActionDialog danger title="放弃本次考试草稿？" action="放弃并返回练习"
          cancelLabel="继续答题" onClose={() => setDiscardDraft(false)} onConfirm={leaveExam}>
          <p>上次作答记录会保留。若想稍后继续考试，请取消后直接关闭学习工坊。</p>
        </ActionDialog>
      )}
      <div className="quiz-head">
        <div className="quiz-head-left">
          <h4>{quiz.title}</h4>
          {quiz.isDemo ? <span className="studio-demo-pill">HCI 本地演示</span> : null}
        </div>
        <div className="quiz-head-right">
          <span className="quiz-stat">已答 {count}/{total}</span>
          <div className="seg seg-small">
            <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              全部 ({total})
            </button>
            {!exam && <button type="button" aria-pressed={filter === 'todo'} onClick={() => setFilter('todo')}>
              未答 ({total - count})
            </button>}
            {!exam && <button type="button" aria-pressed={filter === 'review'} onClick={() => setFilter('review')}>
              待巩固 ({review.length})
            </button>}
          </div>
        </div>
      </div>

      <div className="quiz-mode">
        <strong>{exam ? '考试模式' : submitted ? '已交卷' : '练习模式'}</strong>
        <span>{exam
          ? confirm ? '还有 ' + (total - count) + ' 道未答，交卷后显示解析。' : '交卷前可修改答案，草稿自动保存。'
          : submitted
            ? '选择题答对 ' + correct + ' / ' + quiz.questions.filter(q => q.type === 'choice').length + ' · 主观题请逐题选择批改方式'
            : '选择后立即反馈，重做保留历史。'}</span>
        <div className="quiz-mode-actions">
          {chatStreaming && !chatVisible && (
            <button type="button" className="btn btn-small" onClick={onStopChat}>停止追问</button>
          )}
          {exam ? <>
            <button type="button" className="link" onClick={() => {
              if (confirm) setConfirm(false)
              else if (quiz.questions.some(q => q.examDraft)) setDiscardDraft(true)
              else leaveExam()
            }}>
              {confirm ? '继续答题' : '退出考试'}
            </button>
            <button type="button" className="btn btn-primary btn-small" disabled={!count}
              onClick={() => !confirm && count < total ? setConfirm(true) : finish()}>{confirm ? '确认交卷' : '交卷'}</button>
          </> : <>
            {submitted && <button type="button" className="link" onClick={() => mode()}>返回练习</button>}
            <button type="button" className="btn btn-small" disabled={!!gradingId || !!chatStreaming} onClick={() => mode('active')}>
              考试模式
            </button>
          </>}
        </div>
      </div>
      <div className="quiz-list" ref={list}>
        {visible.length === 0 ? (
          <p className="studio-empty-note">当前筛选下没有题目。</p>
        ) : (
          visible.map(q => {
            const idx = quiz.questions.indexOf(q)
            const draft = exam ? q.examDraft?.answer ?? '' : q.userAnswer ?? (submitted ? '' : q.draft ?? '')
            const confidence = exam ? q.examDraft?.confidence : q.confidence
            const choice = exam ? q.examDraft?.choice : q.userChoice
            const locked = !exam && (submitted || answered(q))
            const reason = submitted && !answered(q) ? '本次未答' : reviewReason(q)
            const attempts = historyOf(q)
            const isGrading = gradingId === q.id
            const choiceAnswered = !exam && q.type === 'choice' && q.userChoice !== undefined
            const chatKey = `${quiz.id}:${q.id}`
            const chatHistory = questionChats[chatKey] ?? []
            const chatOpen = Boolean(openChats[q.id])
            const isChatStreaming = chatStreaming?.key === chatKey
            const chatError = chatErrors[chatKey]
            const chatInput = chatInputs[chatKey] ?? ''
            const canSend = canUseAI && !chatStreaming && Boolean(chatInput.trim())
            const sendChat = () => {
              if (canSend) onSendChat(q, chatInput.trim())
            }

            return (
              <article key={q.id} id={'quiz-' + q.id} className="quiz-card">
                <div className="quiz-card-top">
                  <span className={`quiz-type-badge is-${q.type}`}>
                    {idx + 1}. {TYPE_LABEL[q.type]}
                  </span>
                  {!exam && reason ? (
                    <span className="quiz-verdict is-mid">{q.grading ? q.grading.score + ' 分 · ' : ''}{reason}</span>
                  ) : choiceAnswered ? (
                    <span className="quiz-verdict is-ok">回答正确</span>
                  ) : !exam && q.grading ? (
                    <span className="quiz-verdict is-ok">{q.grading.score} 分 · 本次达标</span>
                  ) : null}
                </div>

                {q.scenario ? (
                  <div className="quiz-scenario">
                    <div className="quiz-scenario-label">情景背景</div>
                    <p>{q.scenario}</p>
                  </div>
                ) : null}

                <p className="quiz-prompt">{q.prompt}</p>
                {!locked && <div className="quiz-confidence" role="group" aria-label="作答信心">
                  <span>把握程度（可选）</span>
                  {(Object.keys(confidenceLabels) as Confidence[]).map(level => (
                    <button key={level} type="button" aria-pressed={level === confidence} onClick={() => {
                      const next = confidence === level ? undefined : level
                      update(quiz.id, q.id, exam ? { examDraft: { ...q.examDraft, confidence: next } } : { confidence: next })
                    }}>{confidenceLabels[level]}</button>
                  ))}
                </div>}

                {q.type === 'choice' && q.options ? (
                  <div className="quiz-options">
                    {q.options.map((opt, optIdx) => {
                      const picked = choice === optIdx
                      const isRight = locked && optIdx === q.answerIndex
                      const isWrong = choiceAnswered && picked && optIdx !== q.answerIndex
                      return (
                        <button
                          key={optIdx}
                          type="button"
                          className={`quiz-opt${picked ? ' is-picked' : ''}${isRight ? ' is-right' : ''}${isWrong ? ' is-wrong' : ''}`}
                          aria-pressed={picked}
                          disabled={locked}
                          onClick={() => {
                            if (!exam) setLastSubmitted(q.id)
                            update(quiz.id, q.id, exam
                              ? { examDraft: { ...q.examDraft, choice: optIdx } } : choose(q, optIdx))
                          }}
                        >
                          <span className="quiz-opt-key">{String.fromCharCode(65 + optIdx)}</span>
                          <span className="quiz-opt-text">{opt}</span>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="quiz-subjective">
                    <textarea
                      rows={q.type === 'scenario' ? 4 : 3}
                      value={draft}
                      readOnly={locked}
                      aria-label={'第 ' + (idx + 1) + ' 题作答'}
                      placeholder={q.type === 'scenario' ? '结合情景约束与课程原理，写出你的分析与设计方案…' : '用自己的话阐释这个概念及其核心机制…'}
                      onChange={e => update(quiz.id, q.id, exam
                        ? { examDraft: { ...q.examDraft, answer: e.target.value } } : { draft: e.target.value })}
                    />
                    {!exam && !q.grading && (!submitted || q.userAnswer) && <>
                      {q.gradingError && <p role="alert" className="quiz-failure">批改未完成，已保留作答。{q.gradingError}</p>}
                      <div className="quiz-sub-actions">
                        <span className="hint">{q.userAnswer ? '已提交' : draft ? '草稿已保留' : ''}</span>
                        <button type="button" className={canUseAI ? 'link' : 'btn btn-primary btn-small'}
                          disabled={!!gradingId || !draft.trim() || !q.keyPoints.length}
                          onClick={() => { setLastSubmitted(q.id); onSubmitSubjective(q, true) }}>本地要点比对</button>
                        <button type="button" className={canUseAI ? 'btn btn-primary btn-small' : 'btn btn-small'}
                          disabled={!canUseAI || !!gradingId || !draft.trim()}
                          title={canUseAI ? undefined : '配置模型服务后可使用 AI 批改'}
                          onClick={() => { setLastSubmitted(q.id); onSubmitSubjective(q, false) }}>
                          {isGrading ? '批改中…' : q.gradingError ? '重试 AI 批改' : q.userAnswer ? 'AI 批改' : '提交并由 AI 批改'}
                        </button>
                      </div>
                    </>}
                  </div>
                )}

                {locked && !isGrading ? (
                  <div className="quiz-feedback">
                    {q.grading ? (
                      <>
                        <p className="quiz-fb-summary">
                          <b>{q.grading.method === 'online' ? 'AI 批改' : q.grading.method === 'local' ? '本地要点比对' : '历史批改'}</b>
                          {' · '}{q.grading.feedback}
                        </p>
                        {q.grading.matchedPoints.length > 0 ? (
                          <div className="quiz-points is-ok">
                            <strong>已答出要点：</strong>
                            {q.grading.matchedPoints.join('；')}
                          </div>
                        ) : null}
                        {q.grading.missedPoints.length > 0 ? (
                          <div className="quiz-points is-miss">
                            <strong>可补充要点：</strong>
                            {q.grading.missedPoints.join('；')}
                          </div>
                        ) : null}
                      </>
                    ) : null}

                    {q.options && <div>正确选项 {String.fromCharCode(65 + (q.answerIndex ?? 0))}</div>}
                    <div className="quiz-ref-answer">
                      <strong>参考解析：</strong>
                      <span>{q.referenceAnswer}</span>
                    </div>

                    <div className="quiz-card-foot">
                      {q.source ? (
                        <button
                          type="button"
                          className="studio-source-chip"
                          onClick={() => onOpenSource(q.source!)}
                        >
                          <IconSource size={12} />
                          <span>{q.source.title}{q.source.page ? ` · 第 ${q.source.page} 页` : ''}</span>
                        </button>
                      ) : !quiz.isDemo ? <span className="hint">来源未核实</span> : null}
                      <span className="tool-spacer" />
                      <button type="button" className="link" disabled={isChatStreaming} onClick={() => redo(q)}>重做</button>
                      <button type="button" className="link" disabled={!canUseAI || generating}
                        title={canUseAI ? '将原题、参考解析和关联原文摘录发送给当前模型，另存为专项练习' : '配置模型服务后可生成类似题'}
                        onClick={() => onSimilar(q)}>生成类似题</button>
                      <button
                        type="button"
                        className="link"
                        aria-expanded={chatOpen}
                        onClick={() => setOpenChats((prev) => ({ ...prev, [q.id]: !prev[q.id] }))}
                      >
                        {chatOpen ? '收起追问' : chatHistory.length > 0 ? `向 AI 追问（${chatHistory.length}）` : '向 AI 追问'}
                      </button>
                      <button type="button" className="link" onClick={() => onSaveToNote(q, chatHistory)}>
                        沉淀到笔记
                      </button>
                    </div>

                    {chatOpen ? (
                      <div className="quiz-chat">
                        <div className="quiz-chat-head">
                          <span>题下追问</span>
                          <div className="quiz-chat-head-actions">
                            <button type="button" className="link" data-nav-jump={q.source?.kind === 'file' || undefined} disabled={!!chatStreaming}
                              onClick={() => onAskQuestion(q)}>在学习助手中追问</button>
                            {chatHistory.length > 0 ? (
                              <button type="button" className="link" disabled={isChatStreaming} onClick={() => onClearChat(q.id)}>
                                清空
                              </button>
                            ) : null}
                            <button type="button" className="link" onClick={() => setOpenChats((prev) => ({ ...prev, [q.id]: false }))}>
                              收起
                            </button>
                          </div>
                        </div>

                        {!canUseAI ? (
                          <p className="quiz-chat-notice">当前未配置可用模型服务，请先在「模型服务」配置。</p>
                        ) : null}

                        {chatHistory.length > 0 || isChatStreaming ? (
                          <div className="quiz-chat-list">
                            {chatHistory.map((msg, msgIdx) => (
                              <div key={msgIdx} className={`quiz-chat-msg is-${msg.role}`}>
                                {msg.role === 'assistant' ? (
                                  <div
                                    className="quiz-chat-body"
                                    dangerouslySetInnerHTML={{ __html: renderChatHtml(msg.content) }}
                                  />
                                ) : (
                                  <div className="quiz-chat-body">{msg.content}</div>
                                )}
                              </div>
                            ))}
                            {isChatStreaming ? <>
                              <div className="quiz-chat-msg is-user">
                                <div className="quiz-chat-body">{chatStreaming.prompt}</div>
                              </div>
                              <div className="quiz-chat-msg is-assistant">
                                <div
                                  className="quiz-chat-body"
                                  dangerouslySetInnerHTML={{
                                    __html: renderChatHtml(chatStreaming.text || '正在思考…')
                                  }}
                                />
                              </div>
                            </> : null}
                          </div>
                        ) : null}

                        {chatError ? <p className="quiz-chat-error" role="alert">{chatError}</p> : null}

                        <div className="quiz-chat-composer">
                          <textarea
                            rows={1}
                            value={chatInput}
                            disabled={!canUseAI}
                            placeholder="追问这道题的考点、易错点或相关概念…"
                            aria-label="题下追问"
                            onChange={(e) => onChatInput(chatKey, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                e.preventDefault()
                                sendChat()
                              }
                            }}
                          />
                          {isChatStreaming ? (
                            <button type="button" className="btn btn-small" onClick={onStopChat}>
                              停止
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-primary btn-small"
                              disabled={!canSend}
                              onClick={sendChat}
                            >
                              {chatStreaming ? '等待回复' : '发送'}
                            </button>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {!exam && attempts.length > 0 && <details className="quiz-history">
                  <summary>作答记录 · {attempts.length} 次</summary>
                  {attempts.map((entry, i) => <div key={i}>
                    <span>第 {i + 1} 次 · {entry.mode === 'exam' ? '考试' : '练习'}
                      {entry.at ? ' · ' + new Date(entry.at).toLocaleString('zh-CN') : ''}
                      {entry.confidence ? ' · ' + confidenceLabels[entry.confidence] : ''}
                      {entry.choice !== undefined ? entry.choice === q.answerIndex ? ' · 正确' : ' · 错误' : ''}
                      {entry.grading ? ' · ' + entry.grading.score + ' 分' : ''}
                    </span>
                    <p>{answerText(q, entry)}</p>
                    {entry.grading && <p>{entry.grading.feedback}</p>}
                  </div>)}
                </details>}
              </article>
            )
          })
        )}
      </div>
    </div>
  )
}
