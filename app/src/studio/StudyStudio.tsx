// Carrel Study Studio ("学习工坊"):
// NotebookLM-inspired workspace for Course-level & Document-level
// Interactive Quizzes (Choice / Concept / Scenario) & Interactive Mind Maps,
// supporting multi-file + course-note source selection and built-in HCI local demo.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ActionDialog } from '../components/ActionDialog'
import { CourseOptions } from '../components/CourseFilter'
import { MoveToCourseDialog } from '../components/MoveToCourseDialog'
import { Select } from '../components/Select'
import { useModalA11y } from '../lib/useModalA11y'
import { textCache, useStore } from '../store'
import { useResume } from '../navigation/useResume'
import { activeRoute, authReady } from '../lib/providers'
import { allocateBudget } from '../lib/contextEngine'
import { currentDraft } from '../courses/questionDrafts'
import { displayFileName, uid } from '../lib/format'
import { capturePlacement } from '../notes/capture'
import { openNoteAt } from '../notes/openNote'
import type { NoteSourceCandidate } from '../notes/contracts'
import {
  buildGradingPrompt,
  buildHciDemoMindMap,
  buildHciDemoQuiz,
  buildMindMapPrompt,
  buildQuizFollowUpSystemPrompt,
  buildQuizPrompt,
  followUpSources,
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
import type { MindMapArtifact, MindMapNode, QuizChatMessage, QuizQuestion, QuizSet, StudySourceRef } from './types'
import { MindMapCanvas } from './MindMapCanvas'
import { QuizRunner } from './QuizRunner'
import { StudioAskDialog, type StudioPrompt } from './StudioAskDialog'
import { answerText, record, historyOf, gradePatch } from './review'
import { IconClose, IconFolderPin, IconMinus, IconPlus, IconTrash } from '../components/Icons'
import { SaveToNoteDialog, type SaveToNotePayload } from './SaveToNoteDialog'
import './studio.css'

type StudioTab = 'quiz' | 'mindmap'
type SavedItem = { kind: '题库' | '导图'; id: string; title: string }

async function readSourcePages (fileId: string): Promise<string[]> {
  const cached = textCache.get(fileId)
  if (cached) return cached
  const pages = await window.cs.getText(fileId).catch(() => null)
  if (pages) textCache.set(fileId, pages)
  return pages ?? []
}

function keepTabInStudio (event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'Tab' || event.defaultPrevented) return
  const controls = event.currentTarget.querySelectorAll<HTMLElement>(
    'button:enabled:not(.select-value), select:enabled, input:enabled, textarea:enabled, [tabindex="0"]'
  )
  const first = controls[0]
  const last = controls[controls.length - 1]
  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault()
    const next = event.shiftKey ? last : first
    next.focus()
  }
}

function QuestionCount ({ label, value, max, onChange }: {
  label: string
  value: number
  max: number
  onChange: (count: number) => void
}) {
  const name = label + '题数量'
  return (
    <div className="studio-count">
      <span>{label}</span>
      <div className="studio-stepper">
        <button type="button" aria-label={'减少' + name} disabled={value <= 0} onClick={() => onChange(value - 1)}>
          <IconMinus size={12} />
        </button>
        <input type="number" aria-label={name} min={0} max={max} value={value}
          onChange={(e) => onChange(Math.max(0, Math.min(max, Math.trunc(Number(e.target.value) || 0))))} />
        <button type="button" aria-label={'增加' + name} disabled={value >= max} onClick={() => onChange(value + 1)}>
          <IconPlus size={12} />
        </button>
      </div>
    </div>
  )
}

export function StudyStudio ({
  courseId,
  onCourseChange,
  initialFileId,
  variant = 'page',
  onClose
}: {
  courseId: string | null
  onCourseChange: (courseId: string | null) => void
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
  const runStudioChat = useStore((s) => s.runStudioChat)
  const cancelStudioAI = useStore((s) => s.cancelStudioAI)
  const saveQuiz = useStore((s) => s.saveQuiz)
  const updateQuizQuestion = useStore((s) => s.updateQuizQuestion)
  const deleteQuiz = useStore((s) => s.deleteQuiz)
  const saveMindMap = useStore((s) => s.saveMindMap)
  const deleteMindMap = useStore((s) => s.deleteMindMap)
  const setStudioCourse = useStore(s => s.setStudioCourse)
  const [pendingDelete, setPendingDelete] = useState<SavedItem | null>(null)
  const [moving, setMoving] = useState<SavedItem | null>(null)
  const [prompt, setPrompt] = useState<StudioPrompt | null>(null)
  const openFile = useStore((s) => s.openFile)
  const setPage = useStore((s) => s.setPage)
  const focusOn = useStore((s) => s.focusOn)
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
  const [questionChats, setQuestionChats] = useState<Record<string, QuizChatMessage[]>>({})
  const [chatInputs, setChatInputs] = useState<Record<string, string>>({})
  const [chatStreaming, setChatStreaming] = useState<{ key: string; prompt: string; text: string } | null>(null)
  const [chatErrors, setChatErrors] = useState<Record<string, string>>({})
  const [saveDialog, setSaveDialog] = useState<{
    mode: 'quiz' | 'mindmap'
    question?: QuizQuestion
    chat?: QuizChatMessage[]
    initialMarkdown?: string
    defaultTitle: string
    source?: StudySourceRef
    toast: string
  } | null>(null)
  // Reserve the turn while local sources load, before the AI request has an id.
  const chatReqRef = useRef<{ reqId: string; key: string; prompt: string; quizId: string; questionId: string } | null>(null)
  const activeReqsRef = useRef(new Set<string>())
  const mountedRef = useRef(true)

  const runTrackedAI = async (system: string, prompt: string): Promise<string> => {
    const { reqId, promise } = runStudioChat(system, [{ role: 'user', content: prompt }])
    if (reqId) activeReqsRef.current.add(reqId)
    try {
      return await promise
    } finally {
      if (reqId) activeReqsRef.current.delete(reqId)
    }
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      const request = chatReqRef.current
      chatReqRef.current = null
      if (request?.reqId) cancelStudioAI(request.reqId)
      for (const reqId of activeReqsRef.current) cancelStudioAI(reqId)
      activeReqsRef.current.clear()
    }
  }, [cancelStudioAI])

  const modal = variant === 'modal'
  const initialTab = useRef<HTMLButtonElement>(null)
  useModalA11y(modal, () => onClose?.())
  useEffect(() => {
    if (modal) initialTab.current?.focus({ preventScroll: true })
  }, [modal])

  useResume(location => {
    if (location.studioTab === 'quiz' || location.studioTab === 'mindmap') setTab(location.studioTab)
    if (location.quizId) setActiveQuizId(location.quizId)
    if (location.mapId) setActiveMapId(location.mapId)
  })

  // Keep selections synced if course changes
  useEffect(() => {
    setSelectedFileIds(initialFileId ? [initialFileId] : courseFiles.slice(0, 3).map((f) => f.id))
    setSelectedNoteIds([])
    setFocusTopic('')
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
  const savedItems = tab === 'quiz' ? courseQuizzes : courseMaps
  const savedKind = tab === 'quiz' ? '题库' : '导图'
  const route = activeRoute(connections, activeModel)
  const isDemoModel = !route || route.connection.protocol === 'demo' || !authReady(route.connection)

  // Inspect only the selected course files locally. Ignore results from an
  // earlier course/selection so the button and the eventual prompt agree.
  const pickedFiles = useMemo(() => courseFiles.filter(f => !f.missing && selectedFileIds.includes(f.id)),
    [courseFiles, selectedFileIds])
  const pickedNotes = courseNotes.filter(n => selectedNoteIds.includes(n.id) && n.body.trim())
  const [checked, setChecked] = useState<{
    selection: typeof pickedFiles
    files: StudioSourceInput['files']
  } | null>(null)
  useEffect(() => {
    if (isDemoModel || !pickedFiles.length) return
    let current = true
    void Promise.all(pickedFiles.map(async f => ({
      id: f.id, name: f.name, pages: await readSourcePages(f.id)
    }))).then(files => {
      if (current) setChecked({ selection: pickedFiles, files })
    })
    return () => { current = false }
  }, [pickedFiles, isDemoModel])

  const checkedFiles = checked?.selection === pickedFiles ? checked.files : []
  const unreadable = checkedFiles.find(f => !f.pages.some(page => page.trim()))
  const sourceHint = isDemoModel ? '在「模型服务」中启用并授权可用模型，即可用所选资料生成。'
    : pickedFiles.length !== checkedFiles.length ? '正在检查所选课件的正文…'
    : unreadable ? '《' + unreadable.name + '》没有可读正文，请取消勾选或更换课件。'
    : !checkedFiles.length && !pickedNotes.length ? '请勾选至少一份有正文的课件或笔记。' : ''
  const generationHint = sourceHint || (tab === 'quiz' && choiceCount + conceptCount + scenarioCount === 0
    ? '请至少设置一道题。' : '')

  const gatherSources = (): StudioSourceInput => {
    if (sourceHint) throw new Error(sourceHint)
    return {
      files: checkedFiles,
      notes: pickedNotes.map(n => ({ id: n.id, title: n.title || '未命名笔记', body: n.body }))
    }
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
      const sources = gatherSources()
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
      const raw = await runTrackedAI('你是一位严谨的大学课程助教，严格输出合法 JSON。', prompt)
      if (!mountedRef.current) return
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
      if (!mountedRef.current) return
      notify((err as Error).message || '生成自测题库失败', 'error')
    } finally {
      if (mountedRef.current) setGenerating(false)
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
      const sources = gatherSources()
      const maxChars = allocateBudget(route?.model.contextWindow).studioMaxChars
      const prompt = buildMindMapPrompt(sources, focusTopic, maxChars)
      const raw = await runTrackedAI('你是一位擅长梳理课程知识体系的大学助教，严格输出合法 JSON。', prompt)
      if (!mountedRef.current) return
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
      if (!mountedRef.current) return
      notify((err as Error).message || '生成知识导图失败', 'error')
    } finally {
      if (mountedRef.current) setGenerating(false)
    }
  }

  const handleSimilar = async (q: QuizQuestion) => {
    if (generating || isDemoModel) return
    setGenerating(true)
    try {
      // Only send the source excerpt and original exercise, never unrelated selected files or answers.
      const src = q.source
      const sources: StudioSourceInput = { files: [], notes: [] }
      if (src?.kind === 'file' && src.page && src.quote) {
        const pages: string[] = []
        pages[src.page - 1] = src.quote
        sources.files.push({ id: src.id, name: src.title, pages })
      } else if (src?.kind === 'note' && src.quote) {
        sources.notes.push({ id: src.id, title: src.title, body: src.quote })
      }
      const prompt = buildQuizPrompt(sources, {
        counts: { choice: Number(q.type === 'choice'), concept: Number(q.type === 'concept'), scenario: Number(q.type === 'scenario') },
        focusTopic: '基于原题更换情境或数据，考查同一个知识点。原题：' + q.prompt +
          '\n参考知识：' + q.referenceAnswer + '\n没有可核实的来源时省略 source。'
      })
      const raw = await runTrackedAI('请只生成一道同类型变式题，避免复述原题和泄露答案，输出合法 JSON。', prompt)
      if (!mountedRef.current) return
      const parsed = parseQuizResponse(raw, sources, uid)
      const question = parsed.questions.find(item => item.type === q.type && item.prompt.trim() !== q.prompt.trim())
      if (!question) throw new Error('模型未生成新的同类题，请重试。')
      const now = Date.now()
      const quiz: QuizSet = {
        id: uid(), courseId, title: '专项练习 · ' + parsed.title, questions: [question],
        sourceFileIds: sources.files.map(f => f.id), sourceNoteIds: sources.notes.map(n => n.id),
        createdAt: now, updatedAt: now
      }
      saveQuiz(quiz)
      setActiveQuizId(quiz.id)
      setTab('quiz')
      notify('已生成类似题，原题记录保留在之前的题库中。')
    } catch (error) {
      if (!mountedRef.current) return
      notify((error as Error).message || '生成类似题失败，请重试', 'error')
    } finally {
      if (mountedRef.current) setGenerating(false)
    }
  }

  const handleSubmitSubjective = async (q: QuizQuestion, local: boolean) => {
    if (!activeQuiz || gradingId || activeQuiz.exam === 'active' || (!local && isDemoModel)) return
    const submitted = q.userAnswer ? q : record(q, 'practice')
    const answer = submitted.userAnswer
    if (!answer) return
    const id = activeQuiz.id
    const count = historyOf(submitted).length
    if (!q.userAnswer) updateQuizQuestion(id, q.id, submitted)
    const finish = (grading?: QuizQuestion['grading'], error?: string) => {
      const current = useStore.getState().quizzes.find(quiz => quiz.id === id)?.questions.find(item => item.id === q.id)
      if (!current) return
      const patch = gradePatch(current, count, grading, error)
      if (patch) updateQuizQuestion(id, q.id, patch)
    }
    setGradingId(q.id)
    try {
      if (local) {
        finish({ ...gradeDemoSubjectiveAnswer(q, answer), method: 'local' })
      } else {
        const raw = await runTrackedAI('你是一位严谨友善的大学助教，严格输出合法 JSON 评分。', buildGradingPrompt(q, answer))
        if (!mountedRef.current) return
        finish({ ...parseGradingResponse(raw), method: 'online' })
      }
    } catch (err) {
      if (!mountedRef.current) return
      finish(undefined, (err as Error).message || '请重试或选择本地要点比对。')
    } finally {
      if (mountedRef.current) setGradingId(null)
    }
  }

  const handleOpenSource = async (source: StudySourceRef) => {
    if (source.kind === 'note') {
      if (!notes.some((n) => n.id === source.id)) {
        notify('来源笔记已移除，可在笔记回收站恢复。', 'error')
        return
      }
      if (modal) onClose?.()
      openNoteAt(source.id)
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

  const handleAsk = async (questionText: string, source?: StudySourceRef) => {
    // Workspace conversations require a file. Never borrow one from the generator.
    if (source?.kind !== 'file') {
      const item = tab === 'quiz' ? activeQuiz : activeMap
      const onlyNote = item && !item.sourceFileIds.length && item.sourceNoteIds.length === 1
      const noteId = source?.id ?? (onlyNote ? item.sourceNoteIds[0] : undefined)
      const note = notes.find(n => n.id === noteId)
      if (noteId && !note?.body.trim()) {
        notify('来源笔记已移除或内容为空，请先检查原笔记。', 'error')
        return
      }
      const compact = (s: string) => s.normalize('NFKC').replace(/\s+/g, '')
      if (note && source?.quote && !compact(note.body).includes(compact(source.quote))) {
        notify('原笔记中已找不到这段摘录，请先核对来源。', 'error')
        return
      }
      setPrompt({ questionText, note, quote: source?.quote })
      return
    }
    const fileId = source.id
    const file = files.find(f => f.id === fileId && !f.missing)
    if (!file || (source.page && file.pageCount && source.page > file.pageCount)) {
      notify('原课件或引用页不可用，请先检查来源。', 'error')
      return
    }
    try {
      await openFile(fileId)
    } catch {
      notify('无法打开来源课件，请检查原文件。', 'error')
      return
    }
    const state = useStore.getState()
    if (state.workspace.activeTab !== fileId) return
    onClose?.()
    if (currentDraft(state.questionDrafts, state.workspace)) {
      notify('当前会话有未发送的草稿，请处理后再追问。')
      return
    }
    if (source.page && state.workspace.pages[fileId] !== source.page) setPage(fileId, source.page)
    if (source.page && source.quote) {
      state.setContextScope('selection')
      state.setSelection({ fileId, page: source.page, text: source.quote })
    } else state.setContextScope('page')
    state.setQuestionDraft(questionText)
    state.focusComposer()
    notify('问题已填入，请确认提问范围后发送。')
  }

  const gatherFollowUpSourcesText = async (question: QuizQuestion): Promise<string> => {
    if (!activeQuiz) return ''
    const { files: pickedFiles, notes: pickedNotes } = followUpSources(activeQuiz, question.source, files, notes)

    const blocks: string[] = []
    const budget = Math.min(allocateBudget(route?.model.contextWindow).studioMaxChars, 10000)

    const source = question.source
    const resolvedFiles: StudioSourceInput['files'] = []
    for (const file of pickedFiles) {
      const pages = await readSourcePages(file.id)
      if (source?.kind === 'file' && source.id === file.id && source.page) {
        const excerpt = pages[source.page - 1]?.trim().slice(0, 2400)
        if (excerpt) {
          blocks.push(`=== 题目出处：${file.name} · 第 ${source.page} 页 ===\n${excerpt}`)
        }
      }
      if (pages.length) resolvedFiles.push({ id: file.id, name: file.name, pages })
    }
    if (source?.kind === 'note') {
      const note = pickedNotes.find(n => n.id === source.id)
      const excerpt = note?.body.trim().slice(0, 2400)
      if (note && excerpt) blocks.push(`=== 题目出处：${note.title || '未命名笔记'} ===\n${excerpt}`)
    }
    const extra = serializeStudioSources(
      {
        files: resolvedFiles,
        notes: pickedNotes.map((n) => ({ id: n.id, title: n.title || '未命名笔记', body: n.body }))
      },
      Math.max(2000, budget - blocks.join('\n\n').length)
    )
    if (extra) blocks.push(extra)
    return blocks.join('\n\n').slice(0, budget)
  }

  const restorePrompt = (key: string, prompt: string) => {
    // The user may already be composing the next question.
    setChatInputs(prev => prev[key] ? prev : { ...prev, [key]: prompt })
  }

  const handleSendQuizChat = async (question: QuizQuestion, text: string) => {
    if (!activeQuiz || chatReqRef.current || isDemoModel) return
    const key = `${activeQuiz.id}:${question.id}`
    const request = { reqId: '', key, prompt: text, quizId: activeQuiz.id, questionId: question.id }
    chatReqRef.current = request
    setChatInputs(prev => ({ ...prev, [key]: '' }))
    const history = questionChats[key] ?? []
    const nextMessages: QuizChatMessage[] = [...history, { role: 'user', content: text }]
    setChatErrors((prev) => {
      if (!prev[key]) return prev
      const copy = { ...prev }
      delete copy[key]
      return copy
    })
    setChatStreaming({ key, prompt: text, text: '' })

    try {
      const sourcesText = await gatherFollowUpSourcesText(question)
      if (chatReqRef.current !== request) return
      const system = buildQuizFollowUpSystemPrompt(question, sourcesText)
      const { reqId, promise } = runStudioChat(system, nextMessages, (delta) => {
        if (chatReqRef.current !== request) return
        setChatStreaming((curr) => (curr && curr.key === key ? { ...curr, text: curr.text + delta } : curr))
      })
      request.reqId = reqId
      const reply = (await promise).trim()
      if (chatReqRef.current !== request) return
      // Only completed pairs enter the history sent to the next request.
      if (reply) {
        setQuestionChats((prev) => ({
          ...prev,
          [key]: [...nextMessages, { role: 'assistant', content: reply }]
        }))
      } else restorePrompt(key, text)
    } catch (err) {
      if (chatReqRef.current !== request) return
      restorePrompt(key, text)
      const message = (err as Error).message || '追问失败，请重试'
      setChatErrors((prev) => ({ ...prev, [key]: message }))
    } finally {
      if (chatReqRef.current === request) {
        chatReqRef.current = null
        setChatStreaming(null)
      }
    }
  }

  function handleStopQuizChat () {
    const request = chatReqRef.current
    if (request?.reqId) cancelStudioAI(request.reqId)
    else {
      if (request) restorePrompt(request.key, request.prompt)
      chatReqRef.current = null
      setChatStreaming(null)
    }
  }

  // This also covers history navigation and moving/deleting the active quiz.
  useEffect(() => {
    const request = chatReqRef.current
    if (request && (tab !== 'quiz' || activeQuiz?.id !== request.quizId ||
      !activeQuiz.questions.some(q => q.id === request.questionId))) handleStopQuizChat()
  }, [tab, activeQuiz])

  const handleClearQuizChat = (questionId: string) => {
    if (!activeQuiz) return
    const key = `${activeQuiz.id}:${questionId}`
    setQuestionChats((prev) => {
      const copy = { ...prev }
      delete copy[key]
      return copy
    })
    setChatErrors((prev) => {
      const copy = { ...prev }
      delete copy[key]
      return copy
    })
  }

  const handleConfirmSaveToNote = async (payload: SaveToNotePayload, toastText: string) => {
    const targetId = payload.targetNoteId ?? uid()
    const state = useStore.getState()
    const candidates: NoteSourceCandidate[] = []
    let content = payload.content
    const source = payload.source
    if (source?.kind === 'file' && state.files.some((f) => f.id === source.id)) {
      const res = await ensureResource({ kind: 'document', sourceId: source.id, title: source.title })
      candidates.push({
        resourceId: res.id,
        selector: { type: 'document-text', page: source.page ?? 1, quote: { exact: source.quote || source.title } },
        relation: 'derived_from',
        selected: true
      })
      content += `\n\n[来源：${source.title}${source.page ? ` · 第 ${source.page} 页` : ''}](csref:NEW)`
    } else if (source?.kind === 'note' && state.notes.some((n) => n.id === source.id) && source.id !== targetId) {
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
    const result = await insertCapture({
      targetNoteId: targetId,
      newNote: payload.newNote,
      placement,
      contentMarkdown: content,
      sourceCandidates: candidates,
      operationId: payload.operationId
    })
    setSaveDialog(null)
    notify(toastText, 'info', {
      label: '前往查看',
      onClick: () => {
        if (modal) onClose?.()
        openNoteAt(result.noteId, result.insertedBlockId)
      }
    })
  }

  const handleSaveQuestionToNote = (q: QuizQuestion, chat: QuizChatMessage[]) => {
    setSaveDialog({
      mode: 'quiz',
      question: q,
      chat,
      defaultTitle: activeQuiz?.title ? `${activeQuiz.title} · 复盘` : '自测复盘笔记',
      source: q.source,
      toast: '已沉淀到笔记'
    })
  }

  const handleSaveBranchToNote = (node: MindMapNode) => {
    setSaveDialog({
      mode: 'mindmap',
      initialMarkdown: mindMapBranchToMarkdown(node),
      defaultTitle: `${node.label} · 导图摘录`,
      source: node.source,
      toast: `已将「${node.label}」知识分支摘录到笔记`
    })
  }

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  }

  const generationActions = (sidebar = false) => {
    const size = sidebar ? ' btn-small' : ''
    const generate = (
      <button type="button" className={'btn btn-primary' + size}
        aria-busy={generating} disabled={generating || !!generationHint}
        onClick={() => tab === 'quiz' ? void handleGenerateQuiz() : void handleGenerateMindMap()}>
        {generating ? '生成中…' : tab === 'quiz' ? '生成自测题库' : '生成知识导图'}
      </button>
    )
    const demo = (
      <button type="button" className={sidebar ? 'link studio-demo-link' : 'btn btn-ghost'}
        disabled={generating}
        onClick={() => tab === 'quiz' ? void handleGenerateQuiz(undefined, true) : void handleGenerateMindMap(true)}>
        加载 HCI 示例{savedKind}
      </button>
    )
    return <>
      <div className={sidebar ? 'studio-gen-actions' : 'studio-blank-actions'}>
        {generate}
        {demo}
      </div>
      {generationHint && (
        <p className="hint studio-gen-hint">
          {generationHint}
          {isDemoModel ? (
            <>
              {' '}
              <button type="button" className="link" onClick={() => useStore.getState().openSettings()}>
                去配置模型服务 →
              </button>
            </>
          ) : null}
        </p>
      )}
    </>
  }

  return (
    <div
      className={`studio-shell studio-${variant}`}
      data-tab={tab} data-quiz={activeQuizId} data-map={activeMapId} data-studio-course={courseId ?? ''}
      role={modal ? 'dialog' : undefined}
      aria-modal={modal || undefined}
      aria-labelledby={modal ? 'studio-title' : undefined}
      onKeyDown={modal ? keepTabInStudio : undefined}
    >
      {prompt && <StudioAskDialog prompt={prompt} canUseAI={!isDemoModel} onClose={() => setPrompt(null)} />}
      {moving && (
        <MoveToCourseDialog kind={moving.kind} title={moving.title} courseId={courseId}
          onMove={id => setStudioCourse(moving.kind === '题库' ? 'quiz' : 'mindmap', moving.id, id)}
          onClose={() => setMoving(null)} />
      )}
      {pendingDelete && (
        <ActionDialog
          danger
          title={`永久删除${pendingDelete.kind}？`}
          action="永久删除"
          onClose={() => setPendingDelete(null)}
          onConfirm={() => {
            setPendingDelete(null)
            if (pendingDelete.kind === '题库') deleteQuiz(pendingDelete.id)
            else deleteMindMap(pendingDelete.id)
          }}
        >
          <p className="action-subject">{pendingDelete.title}</p>
          <p>{pendingDelete.kind === '题库' ? '题目及答题记录' : '导图及所有分支'}将永久删除，无法恢复。原资料和笔记会保留。</p>
        </ActionDialog>
      )}
      {saveDialog && (
        <SaveToNoteDialog
          courseId={courseId}
          notes={notes}
          mode={saveDialog.mode}
          question={saveDialog.question}
          chat={saveDialog.chat}
          initialMarkdown={saveDialog.initialMarkdown}
          defaultTitle={saveDialog.defaultTitle}
          source={saveDialog.source}
          onClose={() => setSaveDialog(null)}
          onConfirm={(payload) => handleConfirmSaveToNote(payload, saveDialog.toast)}
        />
      )}
      {modal ? (
        <div className="studio-modal-head">
          <div className="studio-modal-title">
            <h3 id="studio-title">学习工坊</h3>
            <div className="seg seg-small" role="group" aria-label="学习方式">
              <button ref={initialTab} type="button" aria-pressed={tab === 'quiz'} onClick={() => setTab('quiz')}>
                自测题库 ({courseQuizzes.length})
              </button>
              <button type="button" aria-pressed={tab === 'mindmap'} onClick={() => setTab('mindmap')}>
                知识脉络导图 ({courseMaps.length})
              </button>
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭学习工坊" title="关闭学习工坊" onClick={onClose}>
            <IconClose />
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
            <label className="studio-sec-label studio-course">
              当前课程
              <Select className="select" aria-label="切换学习工坊课程" value={courseId ?? ''}
                disabled={generating || gradingId !== null || chatStreaming !== null}
                onChange={event => onCourseChange(event.target.value || null)}>
                <option value="">未归类</option>
                <CourseOptions />
              </Select>
            </label>
            <div className="studio-source-list">
              {courseFiles.map((f) => (
                <label key={f.id} className="studio-check-row">
                  <input
                    type="checkbox"
                    disabled={f.missing}
                    checked={!f.missing && selectedFileIds.includes(f.id)}
                    onChange={() => toggleId(selectedFileIds, f.id, setSelectedFileIds)}
                  />
                  <span className="studio-src-tag">课件</span>
                  <span className="studio-src-name" title={f.name}>{f.missing ? '文件缺失 · ' : ''}{displayFileName(f.name)}</span>
                </label>
              ))}
              {courseNotes.map((n) => (
                <label key={n.id} className="studio-check-row">
                  <input
                    type="checkbox"
                    disabled={!n.body.trim()}
                    checked={!!n.body.trim() && selectedNoteIds.includes(n.id)}
                    onChange={() => toggleId(selectedNoteIds, n.id, setSelectedNoteIds)}
                  />
                  <span className="studio-src-tag is-note">笔记</span>
                  <span className="studio-src-name">{!n.body.trim() ? '无正文 · ' : ''}{n.title || '未命名笔记'}</span>
                </label>
              ))}
              {courseFiles.length === 0 && courseNotes.length === 0 ? (
                <p className="studio-side-empty">暂无资料或笔记，可直接体验内置 HCI 演示样例。</p>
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
                <QuestionCount label="选择" value={choiceCount} max={6} onChange={setChoiceCount} />
                <QuestionCount label="概念" value={conceptCount} max={5} onChange={setConceptCount} />
                <QuestionCount label="情景" value={scenarioCount} max={4} onChange={setScenarioCount} />
              </div>
            ) : null}

            {generationActions(true)}
          </section>

          <section className="studio-side-sec studio-saved-sec">
            <div className="studio-sec-label">
              已保存{savedKind} ({savedItems.length})
            </div>
            <div className="studio-saved-list">
              {savedItems.length === 0 ? (
                <p className="studio-side-empty">生成或载入演示后，{savedKind}会保存在这里。</p>
              ) : savedItems.map(item => {
                const { id, title } = item
                const active = tab === 'quiz' ? activeQuiz : activeMap
                return (
                  <div key={id} className={`studio-saved-item${active?.id === id ? ' is-active' : ''}`}>
                    <button type="button" className="studio-saved-btn"
                      onClick={() => tab === 'quiz' ? setActiveQuizId(id) : setActiveMapId(id)}>
                      <span className="studio-saved-name">{title}</span>
                      {'questions' in item && <span className="studio-saved-meta">{item.exam === 'active' ? '考试中' : item.questions.length + ' 题'}</span>}
                    </button>
                    <button type="button" className="icon-btn" aria-label={`修改${savedKind}归属`}
                      title={`修改${savedKind}「${title}」归属`} aria-haspopup="dialog"
                      onClick={() => setMoving({ kind: savedKind, id, title })}>
                      <IconFolderPin />
                    </button>
                    <button type="button" className="studio-saved-del icon-danger" aria-label={`删除${savedKind}`}
                      title={`删除${savedKind}「${title}」`} aria-haspopup="dialog"
                      onClick={() => setPendingDelete({ kind: savedKind, id, title })}>
                      <IconTrash />
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        </aside>

        {/* Right Main Canvas */}
        <main className="studio-main">
          {tab === 'quiz' ? (
            activeQuiz ? (
              <QuizRunner
                key={activeQuiz.id}
                quiz={activeQuiz}
                gradingId={gradingId}
                generating={generating}
                onSimilar={q => void handleSimilar(q)}
                onSubmitSubjective={(q, local) => void handleSubmitSubjective(q, local)}
                onOpenSource={(src) => void handleOpenSource(src)}
                onAskQuestion={q => void handleAsk(
                  ['请讲解这道题，分析我的作答与易错点。', q.scenario, q.prompt, q.options?.join(' / '),
                    '我的作答：' + answerText(q), '参考解析：' + q.referenceAnswer].filter(Boolean).join('\n'), q.source)}
                questionChats={questionChats}
                chatInputs={chatInputs}
                onChatInput={(key, value) => setChatInputs(prev => ({ ...prev, [key]: value }))}
                chatStreaming={chatStreaming}
                chatErrors={chatErrors}
                canUseAI={!isDemoModel}
                onSendChat={(q, text) => void handleSendQuizChat(q, text)}
                onStopChat={handleStopQuizChat}
                onClearChat={handleClearQuizChat}
                onSaveToNote={(q, chat) => handleSaveQuestionToNote(q, chat)}
              />
            ) : (
              <div className="studio-blank">
                <h4>课程自测题库</h4>
                <p>{isDemoModel
                  ? '内置题库不使用你的资料。可以直接作答、查看解析，或用本地要点比对检查主观题。'
                  : '勾选左侧课件或笔记，生成选择题、概念题与情景题。也可以先体验内置样例。'}</p>
                {generationActions()}
              </div>
            )
          ) : (
            activeMap ? (
              <MindMapCanvas
                key={activeMap.id}
                artifact={activeMap}
                onOpenSource={(src) => void handleOpenSource(src)}
                onAskNode={(node) => void handleAsk(`请详细讲解「${node.label}」的核心概念、应用场景与常见误区。`, node.source)}
                canUseAI={!isDemoModel}
                canQuiz={!generating && (Boolean(activeMap.isDemo) || !sourceHint)}
                onQuizNode={(node) => void handleGenerateQuiz(node.label, Boolean(activeMap.isDemo))}
                onSaveBranchToNote={(node) => void handleSaveBranchToNote(node)}
              />
            ) : (
              <div className="studio-blank">
                <h4>交互式知识脉络导图</h4>
                <p>{isDemoModel
                  ? '内置导图不使用你的资料。展开分支、查看节点摘要，或把一个分支摘录到笔记。'
                  : '勾选左侧课件或笔记，生成知识导图。带有已核实来源的节点可以跳回原文。'}</p>
                {generationActions()}
              </div>
            )
          )}
        </main>
      </div>
    </div>
  )
}
