// Carrel Study Studio ("学习工坊"):
// NotebookLM-inspired workspace for Course-level & Document-level
// Interactive Quizzes (Choice / Concept / Scenario) & Interactive Mind Maps,
// supporting multi-file + course-note source selection and built-in HCI local demo.

import { useEffect, useMemo, useState } from 'react'
import { textCache, useStore } from '../store'
import { activeRoute, authReady } from '../lib/providers'
import { allocateBudget } from '../lib/contextEngine'
import { currentDraft } from '../courses/questionDrafts'
import { uid } from '../lib/format'
import { capturePlacement, captureTargetNoteId } from '../notes/capture'
import type { NoteSourceCandidate } from '../notes/contracts'
import { useNoteUi } from '../notes/ui'
import {
  buildGradingPrompt,
  buildHciDemoMindMap,
  buildHciDemoQuiz,
  buildMindMapPrompt,
  buildQuizPrompt,
  gradeDemoSubjectiveAnswer,
  mapForDisplay,
  mindMapBranchToMarkdown,
  parseGradingResponse,
  parseMindMapResponse,
  parseQuizResponse,
  quizForDisplay,
  serializeStudioSources,
  type StudioSourceInput
} from './engine'
import type { MindMapArtifact, MindMapNode, QuizQuestion, QuizSet, StudySourceRef } from './types'
import { MindMapCanvas } from './MindMapCanvas'
import { QuizRunner } from './QuizRunner'
import { IconClose } from '../components/Icons'
import './studio.css'

type StudioTab = 'quiz' | 'mindmap'

export function StudyStudio ({
  courseId,
  initialFileId,
  variant = 'page',
  onClose
}: {
  courseId: string | null
  initialFileId?: string | null
  variant?: 'page' | 'modal'
  onClose?: () => void
}) {
  const files = useStore((s) => s.files)
  const notes = useStore((s) => s.notes)
  const quizzes = useStore((s) => s.quizzes)
  const mindMaps = useStore((s) => s.mindMaps)
  const connections = useStore((s) => s.connections)
  const activeModel = useStore((s) => s.activeModel)
  const runStudioAI = useStore((s) => s.runStudioAI)
  const saveQuiz = useStore((s) => s.saveQuiz)
  const updateQuizQuestion = useStore((s) => s.updateQuizQuestion)
  const deleteQuiz = useStore((s) => s.deleteQuiz)
  const saveMindMap = useStore((s) => s.saveMindMap)
  const deleteMindMap = useStore((s) => s.deleteMindMap)
  const openFile = useStore((s) => s.openFile)
  const setPage = useStore((s) => s.setPage)
  const focusOn = useStore((s) => s.focusOn)
  const selectNote = useStore((s) => s.selectNote)
  const setView = useStore((s) => s.setView)
  const sendQuestion = useStore((s) => s.sendQuestion)
  const ensureResource = useStore((s) => s.ensureResource)
  const insertCapture = useStore((s) => s.insertCapture)
  const notify = useStore((s) => s.notify)

  const courseFiles = useMemo(
    () => files.filter((f) => (f.courseId ?? null) === courseId),
    [files, courseId]
  )
  const courseNotes = useMemo(
    () => notes.filter((n) => (n.courseId ?? null) === courseId),
    [notes, courseId]
  )
  const courseQuizzes = useMemo(
    () => quizzes.filter((q) => (q.courseId ?? null) === courseId).map(quizForDisplay).sort((a, b) => b.updatedAt - a.updatedAt),
    [quizzes, courseId]
  )
  const courseMaps = useMemo(
    () => mindMaps.filter((m) => (m.courseId ?? null) === courseId).map(mapForDisplay).sort((a, b) => b.updatedAt - a.updatedAt),
    [mindMaps, courseId]
  )

  const [tab, setTab] = useState<StudioTab>('quiz')
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>(() =>
    initialFileId ? [initialFileId] : courseFiles.slice(0, 3).map((f) => f.id)
  )
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([])
  const [choiceCount, setChoiceCount] = useState(2)
  const [conceptCount, setConceptCount] = useState(2)
  const [scenarioCount, setScenarioCount] = useState(2)
  const [focusTopic, setFocusTopic] = useState('')
  const [generating, setGenerating] = useState(false)
  const [gradingId, setGradingId] = useState<string | null>(null)
  const [activeQuizId, setActiveQuizId] = useState<string | null>(() => courseQuizzes[0]?.id ?? null)
  const [activeMapId, setActiveMapId] = useState<string | null>(() => courseMaps[0]?.id ?? null)

  // Keep selections synced if course changes
  useEffect(() => {
    setSelectedFileIds(initialFileId ? [initialFileId] : courseFiles.slice(0, 3).map((f) => f.id))
    setSelectedNoteIds([])
  }, [courseId, initialFileId])

  useEffect(() => {
    if (!activeQuizId || !courseQuizzes.some((q) => q.id === activeQuizId)) {
      setActiveQuizId(courseQuizzes[0]?.id ?? null)
    }
  }, [activeQuizId, courseQuizzes])

  useEffect(() => {
    if (!activeMapId || !courseMaps.some((m) => m.id === activeMapId)) {
      setActiveMapId(courseMaps[0]?.id ?? null)
    }
  }, [activeMapId, courseMaps])

  const activeQuiz: QuizSet | null = courseQuizzes.find((q) => q.id === activeQuizId) ?? courseQuizzes[0] ?? null
  const activeMap: MindMapArtifact | null = courseMaps.find((m) => m.id === activeMapId) ?? courseMaps[0] ?? null
  const route = activeRoute(connections, activeModel)
  const isDemoModel = !route || route.connection.protocol === 'demo' || !authReady(route.connection)

  const gatherSources = async (): Promise<StudioSourceInput> => {
    if (isDemoModel) throw new Error('请先配置可用模型，或点击「HCI 演示样例」体验内置内容。')
    const pickedFiles = courseFiles.filter((f) => selectedFileIds.includes(f.id))
    const pickedNotes = courseNotes.filter((n) => selectedNoteIds.includes(n.id))
    const resolvedFiles: StudioSourceInput['files'] = []
    for (const file of pickedFiles) {
      let pages = textCache.get(file.id)
      if (!pages) {
        const loaded = await window.cs.getText(file.id).catch(() => null)
        if (loaded) {
          textCache.set(file.id, loaded)
          pages = loaded
        }
      }
      resolvedFiles.push({ id: file.id, name: file.name, pages: pages ?? [] })
    }
    const sources = {
      files: resolvedFiles,
      notes: pickedNotes.map((n) => ({ id: n.id, title: n.title || '未命名笔记', body: n.body }))
    }
    if (!serializeStudioSources(sources).trim()) throw new Error('请先选择有可读正文的课件或笔记。')
    return sources
  }

  const handleGenerateQuiz = async (overrideTopic?: string, forceDemo = false) => {
    setGenerating(true)
    try {
      if (forceDemo) {
        const demo = buildHciDemoQuiz(courseId, uid)
        saveQuiz(demo)
        setActiveQuizId(demo.id)
        setTab('quiz')
        notify('已加载 HCI 演示题库，未使用个人资料。')
        return
      }
      const sources = await gatherSources()
      const topic = overrideTopic ?? focusTopic
      const maxChars = allocateBudget(route?.model.contextWindow).studioMaxChars
      const prompt = buildQuizPrompt(sources, {
        counts: {
          choice: overrideTopic ? 1 : choiceCount,
          concept: overrideTopic ? 1 : conceptCount,
          scenario: overrideTopic ? 1 : scenarioCount
        },
        focusTopic: topic
      }, maxChars)
      const raw = await runStudioAI('你是一位严谨的大学课程助教，严格输出合法 JSON。', prompt)
      const parsed = parseQuizResponse(raw, sources, uid)
      const now = Date.now()
      const quiz: QuizSet = {
        id: uid(),
        courseId,
        title: parsed.title,
        sourceFileIds: sources.files.map((f) => f.id),
        sourceNoteIds: sources.notes.map((n) => n.id),
        questions: parsed.questions,
        createdAt: now,
        updatedAt: now
      }
      saveQuiz(quiz)
      setActiveQuizId(quiz.id)
      setTab('quiz')
      notify(`已生成 ${quiz.questions.length} 道自测题`)
    } catch (err) {
      notify((err as Error).message || '生成自测题库失败', 'error')
    } finally {
      setGenerating(false)
    }
  }

  const handleGenerateMindMap = async (forceDemo = false) => {
    setGenerating(true)
    try {
      if (forceDemo) {
        const demo = buildHciDemoMindMap(courseId, uid)
        saveMindMap(demo)
        setActiveMapId(demo.id)
        setTab('mindmap')
        notify('已加载 HCI 演示导图，未使用个人资料。')
        return
      }
      const sources = await gatherSources()
      const maxChars = allocateBudget(route?.model.contextWindow).studioMaxChars
      const prompt = buildMindMapPrompt(sources, focusTopic, maxChars)
      const raw = await runStudioAI('你是一位擅长梳理课程知识体系的大学助教，严格输出合法 JSON。', prompt)
      const parsed = parseMindMapResponse(raw, sources, uid)
      const now = Date.now()
      const map: MindMapArtifact = {
        id: uid(),
        courseId,
        title: parsed.title,
        sourceFileIds: sources.files.map((f) => f.id),
        sourceNoteIds: sources.notes.map((n) => n.id),
        root: parsed.root,
        createdAt: now,
        updatedAt: now
      }
      saveMindMap(map)
      setActiveMapId(map.id)
      setTab('mindmap')
      notify('已生成交互式知识脉络导图')
    } catch (err) {
      notify((err as Error).message || '生成知识导图失败', 'error')
    } finally {
      setGenerating(false)
    }
  }

  const handleSubmitSubjective = async (questionId: string, answer: string) => {
    if (!activeQuiz) return
    const q = activeQuiz.questions.find((item) => item.id === questionId)
    if (!q) return
    setGradingId(questionId)
    try {
      let grading
      if (activeQuiz.isDemo || isDemoModel) {
        grading = gradeDemoSubjectiveAnswer(q, answer)
      } else {
        const raw = await runStudioAI('你是一位严谨友善的大学助教，严格输出合法 JSON 评分。', buildGradingPrompt(q, answer))
        grading = parseGradingResponse(raw)
      }
      updateQuizQuestion(activeQuiz.id, questionId, { userAnswer: answer, grading })
    } catch (err) {
      notify((err as Error).message || 'AI 批改失败，已改用本地要点比对', 'error')
      updateQuizQuestion(activeQuiz.id, questionId, {
        userAnswer: answer,
        grading: gradeDemoSubjectiveAnswer(q, answer)
      })
    } finally {
      setGradingId(null)
    }
  }

  const handleOpenSource = async (source: StudySourceRef) => {
    if (source.kind === 'note') {
      if (!notes.some((n) => n.id === source.id)) {
        notify('来源笔记已移除，可在笔记回收站恢复。', 'error')
        return
      }
      selectNote(source.id)
      if (variant === 'modal') onClose?.()
      else setView('notes')
      return
    }
    const target = files.find((f) => f.id === source.id)
    if (!target) {
      notify('来源资料已移除，可在资料回收站恢复。', 'error')
      return
    }
    await openFile(target.id)
    if (source.page) setPage(target.id, source.page)
    if (source.quote) focusOn(target.id, source.page ?? 1, source.quote)
    onClose?.()
  }

  const handleAskInWorkspace = async (questionText: string, source?: StudySourceRef) => {
    const fileId = source?.kind === 'file' ? source.id : selectedFileIds[0]
    if (!fileId || !files.some((f) => f.id === fileId && !f.missing)) {
      notify('请先选择可打开的课件，再向 AI 提问。', 'error')
      return
    }
    await openFile(fileId)
    const state = useStore.getState()
    if (state.workspace.activeTab !== fileId) return
    if (source?.page) setPage(fileId, source.page)
    onClose?.()
    if (source?.kind !== 'file' || state.selection || state.workspace.contextScope === 'file') {
      if (currentDraft(state.questionDrafts, state.workspace)) {
        notify('当前会话有未发送的草稿，请处理后再追问。')
        return
      }
      state.setQuestionDraft(questionText)
      state.focusComposer()
      notify('问题已填入，请确认提问范围后发送。')
      return
    }
    void sendQuestion(questionText)
  }

  const saveMarkdownWithSource = async (markdown: string, source?: StudySourceRef, toast = '已沉淀到笔记') => {
    const state = useStore.getState()
    const targetId = captureTargetNoteId(state.notes, state.workspace.activeNoteId, useNoteUi.getState().lastTargetNoteId)
    if (!targetId) {
      notify('请先新建一篇笔记', 'error')
      return
    }
    const candidates: NoteSourceCandidate[] = []
    let content = markdown
    if (source?.kind === 'file' && files.some((f) => f.id === source.id)) {
      const res = await ensureResource({ kind: 'document', sourceId: source.id, title: source.title })
      candidates.push({
        resourceId: res.id,
        selector: { type: 'document-text', page: source.page ?? 1, quote: { exact: source.quote || source.title } },
        relation: 'derived_from',
        selected: true
      })
      content += `\n\n[来源：${source.title}${source.page ? ` · 第 ${source.page} 页` : ''}](csref:NEW)`
    } else if (source?.kind === 'note' && notes.some((n) => n.id === source.id) && source.id !== targetId) {
      const res = await ensureResource({ kind: 'note', sourceId: source.id, title: source.title })
      candidates.push({
        resourceId: res.id,
        selector: { type: 'resource' },
        relation: 'references',
        selected: true
      })
      content += `\n\n[来源：${source.title}](csref:NEW)`
    }
    const placement = capturePlacement(state.notePositions[targetId], state.noteBlocks[targetId] ?? [])
    await insertCapture({
      targetNoteId: targetId,
      placement,
      contentMarkdown: content,
      sourceCandidates: candidates,
      operationId: uid()
    })
    notify(toast)
  }

  const handleSaveQuestionToNote = async (q: QuizQuestion) => {
    const lines = [
      `### 自测复盘：${q.prompt}`,
      q.scenario ? `\n> **情景**：${q.scenario}` : '',
      q.userAnswer ? `\n**我的作答**：${q.userAnswer}` : '',
      q.grading ? `\n**评估（${q.grading.score} 分）**：${q.grading.feedback}` : '',
      `\n**参考解析**：${q.referenceAnswer}`
    ].filter(Boolean)
    await saveMarkdownWithSource(lines.join('\n'), q.source, '已将题目与解析沉淀到笔记')
  }

  const handleSaveBranchToNote = async (node: MindMapNode) => {
    const md = mindMapBranchToMarkdown(node)
    await saveMarkdownWithSource(md, node.source, `已将「${node.label}」知识分支摘录到笔记`)
  }

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  }

  return (
    <div className={`studio-shell studio-${variant}`}>
      {variant === 'modal' ? (
        <div className="studio-modal-head">
          <div className="studio-modal-title">
            <h3>学习工坊</h3>
            <div className="seg seg-small" role="tablist">
              <button type="button" aria-pressed={tab === 'quiz'} onClick={() => setTab('quiz')}>
                自测题库 ({courseQuizzes.length})
              </button>
              <button type="button" aria-pressed={tab === 'mindmap'} onClick={() => setTab('mindmap')}>
                知识脉络导图 ({courseMaps.length})
              </button>
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭学习工坊" onClick={onClose}>
            <IconClose size={15} />
          </button>
        </div>
      ) : null}

      <div className="studio-grid">
        {/* Left Sidebar: Sources (Course Files + Course Notes) + Generator + Saved Artifacts */}
        <aside className="studio-side">
          {variant === 'page' ? (
            <div className="seg" role="tablist" style={{ width: '100%' }}>
              <button type="button" style={{ flex: 1 }} aria-pressed={tab === 'quiz'} onClick={() => setTab('quiz')}>
                自测题库
              </button>
              <button type="button" style={{ flex: 1 }} aria-pressed={tab === 'mindmap'} onClick={() => setTab('mindmap')}>
                知识导图
              </button>
            </div>
          ) : null}

          <section className="studio-side-sec">
            <div className="studio-sec-label">选择来源（课件与笔记）</div>
            <div className="studio-source-list">
              {courseFiles.map((f) => (
                <label key={f.id} className="studio-check-row">
                  <input
                    type="checkbox"
                    checked={selectedFileIds.includes(f.id)}
                    onChange={() => toggleId(selectedFileIds, f.id, setSelectedFileIds)}
                  />
                  <span className="studio-src-tag">课件</span>
                  <span className="studio-src-name">{f.name}</span>
                </label>
              ))}
              {courseNotes.map((n) => (
                <label key={n.id} className="studio-check-row">
                  <input
                    type="checkbox"
                    checked={selectedNoteIds.includes(n.id)}
                    onChange={() => toggleId(selectedNoteIds, n.id, setSelectedNoteIds)}
                  />
                  <span className="studio-src-tag is-note">笔记</span>
                  <span className="studio-src-name">{n.title || '未命名笔记'}</span>
                </label>
              ))}
              {courseFiles.length === 0 && courseNotes.length === 0 ? (
                <p className="studio-side-empty">本课暂未导入资料，可直接体验内置 HCI 演示样例。</p>
              ) : null}
            </div>
          </section>

          <section className="studio-side-sec">
            <input
              className="studio-topic-input"
              value={focusTopic}
              onChange={(e) => setFocusTopic(e.target.value)}
              placeholder="聚焦主题（可选，如：启发式评估）"
            />
            {tab === 'quiz' ? (
              <div className="studio-counts">
                <label>
                  <span>选择</span>
                  <input type="number" min={0} max={6} value={choiceCount} onChange={(e) => setChoiceCount(Math.max(0, Math.min(6, Number(e.target.value) || 0)))} />
                </label>
                <label>
                  <span>概念</span>
                  <input type="number" min={0} max={5} value={conceptCount} onChange={(e) => setConceptCount(Math.max(0, Math.min(5, Number(e.target.value) || 0)))} />
                </label>
                <label>
                  <span>情景</span>
                  <input type="number" min={0} max={4} value={scenarioCount} onChange={(e) => setScenarioCount(Math.max(0, Math.min(4, Number(e.target.value) || 0)))} />
                </label>
              </div>
            ) : null}

            <div className="studio-gen-actions">
              <button
                type="button"
                className="btn btn-primary btn-small"
                aria-busy={generating}
                disabled={generating}
                onClick={() => (tab === 'quiz' ? void handleGenerateQuiz() : void handleGenerateMindMap())}
              >
                {generating ? '生成中…' : tab === 'quiz' ? '生成自测题库' : '生成知识导图'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                disabled={generating}
                title="无需模型密钥，直接载入人机交互（HCI）演示样例"
                onClick={() => (tab === 'quiz' ? void handleGenerateQuiz(undefined, true) : void handleGenerateMindMap(true))}
              >
                HCI 演示样例
              </button>
            </div>
            {isDemoModel ? <p className="hint">当前可体验内置 HCI 样例。使用所选资料生成内容需配置模型。</p> : null}
          </section>

          <section className="studio-side-sec studio-saved-sec">
            <div className="studio-sec-label">
              {tab === 'quiz' ? `已保存题库 (${courseQuizzes.length})` : `已保存导图 (${courseMaps.length})`}
            </div>
            <div className="studio-saved-list">
              {tab === 'quiz' ? (
                courseQuizzes.length === 0 ? (
                  <p className="studio-side-empty">点击上方生成，或载入 HCI 演示样例。</p>
                ) : (
                  courseQuizzes.map((q) => (
                    <div
                      key={q.id}
                      className={`studio-saved-item${activeQuiz?.id === q.id ? ' is-active' : ''}`}
                    >
                      <button type="button" className="studio-saved-btn" onClick={() => setActiveQuizId(q.id)}>
                        <span className="studio-saved-name">{q.title}</span>
                        <span className="studio-saved-meta">{q.questions.length} 题</span>
                      </button>
                      <button
                        type="button"
                        className="studio-saved-del icon-danger"
                        aria-label="删除题库"
                        onClick={() => deleteQuiz(q.id)}
                      >
                        ×
                      </button>
                    </div>
                  ))
                )
              ) : (
                courseMaps.length === 0 ? (
                  <p className="studio-side-empty">点击上方生成，或载入 HCI 演示样例。</p>
                ) : (
                  courseMaps.map((m) => (
                    <div
                      key={m.id}
                      className={`studio-saved-item${activeMap?.id === m.id ? ' is-active' : ''}`}
                    >
                      <button type="button" className="studio-saved-btn" onClick={() => setActiveMapId(m.id)}>
                        <span className="studio-saved-name">{m.title}</span>
                      </button>
                      <button
                        type="button"
                        className="studio-saved-del icon-danger"
                        aria-label="删除导图"
                        onClick={() => deleteMindMap(m.id)}
                      >
                        ×
                      </button>
                    </div>
                  ))
                )
              )}
            </div>
          </section>
        </aside>

        {/* Right Main Canvas */}
        <main className="studio-main">
          {tab === 'quiz' ? (
            activeQuiz ? (
              <QuizRunner
                quiz={activeQuiz}
                gradingId={gradingId}
                onSelectChoice={(qId, optIdx) => updateQuizQuestion(activeQuiz.id, qId, { userChoice: optIdx })}
                onSubmitSubjective={(qId, ans) => void handleSubmitSubjective(qId, ans)}
                onOpenSource={(src) => void handleOpenSource(src)}
                onAskQuestion={(q) => void handleAskInWorkspace(`请结合课件深入讲解这道题的核心考点与易错处：${q.prompt}`, q.source)}
                onSaveToNote={(q) => void handleSaveQuestionToNote(q)}
              />
            ) : (
              <div className="studio-blank">
                <h4>课程自测题库</h4>
                <p>勾选左侧课件与笔记，一键生成选择题、概念阐释题与具体情景主观题；每道题支持 AI 批改、原文溯源回跳与错题沉淀。</p>
                <div className="studio-blank-actions">
                  <button type="button" className="btn btn-primary" disabled={generating} onClick={() => void handleGenerateQuiz()}>
                    立即生成自测题库
                  </button>
                  <button type="button" className="btn" disabled={generating} onClick={() => void handleGenerateQuiz(undefined, true)}>
                    体验 HCI 演示题库
                  </button>
                </div>
              </div>
            )
          ) : (
            activeMap ? (
              <MindMapCanvas
                artifact={activeMap}
                onOpenSource={(src) => void handleOpenSource(src)}
                onAskNode={(node) => void handleAskInWorkspace(`请结合课程资料详细讲解「${node.label}」的核心概念、应用场景与常见误区。`, node.source)}
                onQuizNode={(node) => void handleGenerateQuiz(node.label, Boolean(activeMap.isDemo))}
                onSaveBranchToNote={(node) => void handleSaveBranchToNote(node)}
              />
            ) : (
              <div className="studio-blank">
                <h4>交互式知识脉络导图</h4>
                <p>自动梳理多份课件与笔记的层级概念结构，支持缩放展开、点击节点查看出处回跳原文、针对节点出专项题或摘录进笔记。</p>
                <div className="studio-blank-actions">
                  <button type="button" className="btn btn-primary" disabled={generating} onClick={() => void handleGenerateMindMap()}>
                    立即生成知识导图
                  </button>
                  <button type="button" className="btn" disabled={generating} onClick={() => void handleGenerateMindMap(true)}>
                    体验 HCI 演示导图
                  </button>
                </div>
              </div>
            )
          )}
        </main>
      </div>
    </div>
  )
}
