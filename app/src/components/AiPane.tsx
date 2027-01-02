import DOMPurify from 'dompurify'
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { md } from '../lib/markdown'
import { showRelationEntries } from './relationVisibility'
import { currentDraft } from '../courses/questionDrafts'
import { messageCitationIndex } from '../lib/citations'
import { jumpCitation } from '../evidence/jump'
import { CitationPreview } from '../evidence/CitationPreview'
import { Evidence } from '../evidence/Evidence'
import { questionBlockReason } from '../courses/documentTabs'
import { textCache, useStore } from '../store'
import type { ChatMessage, ContextScope, ReasoningEffort, SessionScrollState } from '../types'
import { activeRoute, authReady, modelOptions, supportsImage, supportsReasoning, supportsTools } from '../lib/providers'
import { isPdfMode } from '../lib/office'
import { flattenMessageUiToMarkdown, prepareMessageUiForNote } from '../lib/intelligentUi'
import { allocateBudget, completedHistory, estimateSourceFootprint, questionTarget } from '../lib/contextEngine'
import { MessageContent } from './chat/MessageContent'
import { Popover, PopoverSubmenu } from './Popover'
import {
  IconArrowDown, IconArrowUp, IconCheck, IconChevronRight, IconClose, IconDisclosure, IconExternalLink,
  IconGlobe, IconImage, IconLayoutCards, IconNotes, IconPaneCollapse, IconPenTool, IconPlus, IconRefresh, IconScope, IconSource, IconStack, IconStop
} from './Icons'
import { animateScrollTop } from '../lib/smoothScroll'
import { courseNameOf } from './CourseSelect'
import { BrandMark } from './BrandMark'
import { MoveToCourseDialog } from './MoveToCourseDialog'
import { RenameSessionDialog } from './RenameSessionDialog'
import { notesLinkedToMessage } from '../shared/services/relations'
// >>> integration:note-capture-editing
import { formatTime, uid } from '../lib/format'
import { capturePlacement, captureTargetNoteId, stripCiteMarkers } from '../notes/capture'
import { hasAnswerBody, stripCiteLines } from '../lib/verify'
import { CaptureDraftPanel } from '../notes/CaptureDraftPanel'
import { useNoteUi } from '../notes/ui'
import { openNoteAt } from '../notes/openNote'
import { answerSources } from '../notes/answerSources'
import { selectedAnswerMarkdown } from '../notes/answerSelection'
// <<< integration:note-capture-editing

const SCOPE_LABEL: Record<ContextScope, string> = {
  selection: '选中 + 本页',
  page: '当前页',
  file: '整份资料'
}

const SCOPE_DESC: Record<ContextScope, string> = {
  selection: '附上选中文字和所在页，保留对话历史',
  page: '只附当前页，保留对话历史',
  file: '内容过长时按相关性选取'
}

const EFFORT_OPTIONS: Array<{ id: ReasoningEffort; label: string; short: string }> = [
  { id: 'auto', label: '自动', short: '' },
  { id: 'low', label: '低', short: '低' },
  { id: 'medium', label: '中', short: '中' },
  { id: 'high', label: '高', short: '高' }
]

function ContextRing ({ ratio, warn }: { ratio: number; warn: boolean }) {
  const r = 8
  const c = 2 * Math.PI * r
  const clamped = Math.max(0, Math.min(1, ratio))
  const visible = clamped > 0 ? Math.max(0.06, clamped) : 0
  const dashOffset = c * (1 - visible)
  return (
    <svg className={`ctx-ring${warn ? ' is-warn' : ''}`} width="20" height="20" viewBox="0 0 22 22" aria-hidden="true">
      <circle className="ctx-ring-track" cx="11" cy="11" r={r} />
      {visible > 0 ? (
        <circle
          className="ctx-ring-arc"
          cx="11"
          cy="11"
          r={r}
          strokeDasharray={c}
          strokeDashoffset={dashOffset}
          transform="rotate(-90 11 11)"
        />
      ) : null}
    </svg>
  )
}

export function AiPane ({
  collapsed,
  canCollapse = true,
  dragHandle,
  onHeaderPointerDown,
  onRailPointerDown,
  onExpand,
  onCollapse
}: {
  collapsed: boolean
  canCollapse?: boolean
  dragHandle?: ReactNode
  onHeaderPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void
  onRailPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onExpand: () => void
  onCollapse: () => void
}) {
  const messages = useStore((s) => s.messages)
  const streaming = useStore((s) => s.streaming)
  const connections = useStore((s) => s.connections)
  const activeModel = useStore((s) => s.activeModel)
  const catalogVersion = useStore((s) => s.catalogVersion)
  const refreshingModels = useStore((s) => s.refreshingModels)
  const workspace = useStore((s) => s.workspace)
  const files = useStore((s) => s.files)
  const notes = useStore((s) => s.notes)
  const sessions = useStore((s) => s.sessions)
  const courses = useStore((s) => s.courses)
  const selected = useStore((s) => s.selection)
  const composerFocus = useStore((s) => s.composerFocus)
  const compactingSessionId = useStore((s) => s.compactingSessionId)
  const sendQuestion = useStore((s) => s.sendQuestion)
  const stopAnswer = useStore((s) => s.stopAnswer)
  const newSession = useStore((s) => s.newSession)
  const selectSession = useStore((s) => s.selectSession)
  const setSessionScroll = useStore((s) => s.setSessionScroll)
  const getSessionScroll = useStore((s) => s.getSessionScroll)
  const setSessionCourse = useStore(s => s.setSessionCourse)
  const openCourse = useStore(s => s.openCourse)
  const setSessionScope = useStore((s) => s.setSessionScope)
  const setSessionNoteScope = useStore((s) => s.setSessionNoteScope)
  const setSessionIncludeAnnotations = useStore((s) => s.setSessionIncludeAnnotations)
  const compactSession = useStore((s) => s.compactSession)
  const clearSessionSummary = useStore((s) => s.clearSessionSummary)
  const resetSessionContext = useStore((s) => s.resetSessionContext)
  const setAutoCompact = useStore((s) => s.setAutoCompact)
  const setEnableStudyTools = useStore((s) => s.setEnableStudyTools)
  const setEnableWebSearch = useStore((s) => s.setEnableWebSearch)
  const setEnableSmartUi = useStore((s) => s.setEnableSmartUi)
  const setReasoningEffort = useStore((s) => s.setReasoningEffort)
  const setContextScope = useStore((s) => s.setContextScope)
  const setActiveModel = useStore((s) => s.setActiveModel)
  const setAttachPageImage = useStore((s) => s.setAttachPageImage)
  const setSelection = useStore((s) => s.setSelection)
  const openSettings = useStore((s) => s.openSettings)
  const refreshStaleModels = useStore((s) => s.refreshStaleModels)
  const refreshAllReadyModels = useStore((s) => s.refreshAllReadyModels)

  const draft = useStore((s) => currentDraft(s.questionDrafts, s.workspace))
  const setInput = useStore((s) => s.setQuestionDraft)
  const input = draft?.text ?? ''
  const [sessionQuery, setSessionQuery] = useState('')
  const [movingSession, setMovingSession] = useState<string | null>(null)
  const [renamingSession, setRenamingSession] = useState<string | null>(null)
  const [summaryExpanded, setSummaryExpanded] = useState(false)
  const [plusSub, setPlusSub] = useState<'scope' | 'sources' | null>(null)
  const subCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const forceScrollBottomRef = useRef(false)
  const replyBottomRef = useRef<{ id: string; top: number } | null>(null)
  const restoringScrollRef = useRef(false)
  const scrollAnimCancelRef = useRef<(() => void) | null>(null)
  const lastCapturedRef = useRef<{ sessionId: string; state: SessionScrollState } | null>(null)
  const [showScrollBottom, setShowScrollBottom] = useState(false)

  const cancelSubClose = () => {
    if (subCloseTimer.current) {
      clearTimeout(subCloseTimer.current)
      subCloseTimer.current = null
    }
  }
  const scheduleSubClose = () => {
    cancelSubClose()
    subCloseTimer.current = setTimeout(() => setPlusSub(null), 150)
  }

  // Touch catalogVersion so hot remote catalog updates refresh labels & capabilities.
  void catalogVersion
  const activeFile = files.find((file) => file.id === workspace.activeTab)
  const { selection, page } = questionTarget(workspace, selected)
  const active = activeRoute(connections, activeModel)
  // Only configured services belong in the picker; the rest are set up from 设置 → 模型服务.
  const options = modelOptions(connections.filter((connection) => authReady(connection)))
  const scope = workspace.contextScope
  const activeSession = sessions.find((session) => session.id === workspace.activeSessionId)
  const includeAnnotations = activeSession?.includeAnnotations ?? true
  const answeringHere = streaming && streaming.sessionId === workspace.activeSessionId
  const moveTarget = sessions.find(session => session.id === movingSession)
  const renameTarget = sessions.find(session => session.id === renamingSession)
  const blocked = activeFile ? questionBlockReason(workspace.activeSessionId, activeSession, activeFile.id) : null
  const courseSessions = activeFile
    ? sessions
        .filter((session) => !session.archivedAt && session.scopeFileIds.includes(activeFile.id))
        .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt)
    : []
  const keyword = sessionQuery.trim().toLowerCase()
  const visibleSessions = keyword
    ? courseSessions.filter((session) => session.title.toLowerCase().includes(keyword))
    : courseSessions
  const thread = workspace.activeSessionId
    ? messages.filter((message) => message.sessionId === workspace.activeSessionId)
    : []
  const questions = new Map(thread.filter(m => m.role === 'user').map(m => [m.id, m.content]))
  const last = thread[thread.length - 1]
  const latestReceiptMsg = [...thread].reverse().find((m) => m.role === 'assistant' && m.contextReceipt)
  const latestReceipt = latestReceiptMsg?.contextReceipt
  const latestUsage = latestReceiptMsg?.usage
  const modelBudget = allocateBudget(active?.model.contextWindow)
  const autoCompact = workspace.autoCompact ?? false
  const enableStudyTools = workspace.enableStudyTools ?? true
  const enableWebSearch = workspace.enableWebSearch ?? true
  const enableSmartUi = workspace.enableSmartUi ?? true
  const reasoningEffort: ReasoningEffort = workspace.reasoningEffort ?? 'auto'
  const modelSupportsTools = Boolean(active && active.connection.protocol !== 'demo' && supportsTools(active.model))
  const modelSupportsWebSearch = Boolean(active && active.connection.protocol !== 'demo')
  const modelSupportsReasoning = Boolean(active && active.connection.protocol !== 'demo' && supportsReasoning(active.model))
  const effortShort = modelSupportsReasoning
    ? (EFFORT_OPTIONS.find((item) => item.id === reasoningEffort)?.short ?? '')
    : ''
  const isCompacting = Boolean(activeSession && compactingSessionId === activeSession.id)

  const scopedFileIds = activeSession?.scopeFileIds ?? (activeFile ? [activeFile.id] : [])
  const scopedNoteIds = activeSession?.scopeNoteIds ?? []
  const extraSources = scopedFileIds.length > 1 || scopedNoteIds.length > 0
  const footprint = estimateSourceFootprint({
    files: (scope === 'file' ? scopedFileIds : activeFile ? [activeFile.id] : [])
      .map((fid) => files.find((f) => f.id === fid))
      .filter((f): f is NonNullable<typeof f> => Boolean(f))
      .map((f) => {
        const pages = textCache.get(f.id) ?? []
        return { id: f.id, name: f.name, pages: scope === 'file' ? pages : [pages[page - 1] ?? ''] }
      }),
    notes: (scope === 'file' ? scopedNoteIds : [])
      .map((nid) => notes.find((n) => n.id === nid))
      .filter((n): n is NonNullable<typeof n> => Boolean(n))
      .map((n) => ({ id: n.id, title: n.title || '未命名笔记', body: n.body })),
    contextWindow: active?.model.contextWindow
  })
  const liveTokens = latestUsage?.inputTokens ?? latestReceipt?.estimatedInputTokens ?? Math.min(modelBudget.contextWindow, footprint.totalTokens)
  const liveWindow = latestReceipt?.contextWindow ?? modelBudget.contextWindow
  const liveRatio = Math.min(1, liveTokens / Math.max(1, liveWindow))
  const uncompactedCount = (() => {
    if (!activeSession) return 0
    let slice = completedHistory(thread, activeSession.contextResetAfterId)
    if (activeSession.summaryUpToId) {
      const idx = slice.findIndex((m) => m.id === activeSession.summaryUpToId)
      if (idx >= 0) slice = slice.slice(idx + 1)
    }
    return Math.max(0, slice.length - 4)
  })()

  useEffect(() => {
    if (composerFocus > 0) inputRef.current?.focus()
  }, [composerFocus, collapsed])

  useLayoutEffect(() => {
    const area = inputRef.current
    if (!area) return
    area.style.height = 'auto'
    area.style.height = `${Math.min(150, area.scrollHeight)}px`
  }, [input, collapsed])

  const userCount = thread.reduce((count, m) => count + (m.role === 'user' ? 1 : 0), 0)
  const prevSessionIdRef = useRef(workspace.activeSessionId)
  const prevUserCountRef = useRef(userCount)

  const syncScrollBottomFlag = useCallback((list: HTMLDivElement | null) => {
    if (!list) {
      setShowScrollBottom(false)
      return
    }
    const maxScroll = Math.max(0, list.scrollHeight - list.clientHeight)
    const gap = maxScroll - list.scrollTop
    setShowScrollBottom(maxScroll > 40 && gap > 120)
  }, [])

  const captureSessionScroll = useCallback((list: HTMLDivElement, sessionId: string, immediate = false) => {
    const maxScroll = Math.max(0, list.scrollHeight - list.clientHeight)
    const atBottom = maxScroll - list.scrollTop <= 36
    let anchorMessageId: string | undefined
    let anchorOffset: number | undefined
    if (!atBottom) {
      const listTop = list.getBoundingClientRect().top
      const items = list.querySelectorAll<HTMLElement>('[data-message-id]')
      for (const el of items) {
        const rect = el.getBoundingClientRect()
        if (rect.bottom > listTop + 8) {
          anchorMessageId = el.dataset.messageId
          anchorOffset = Math.round(rect.top - listTop)
          break
        }
      }
    }
    const snapshot = {
      scrollTop: list.scrollTop,
      anchorMessageId,
      anchorOffset,
      atBottom
    }
    lastCapturedRef.current = { sessionId, state: snapshot }
    setSessionScroll(sessionId, snapshot, immediate)
    syncScrollBottomFlag(list)
  }, [setSessionScroll, syncScrollBottomFlag])

  // Restore saved browsing position when mounting, expanding, or switching sessions.
  useLayoutEffect(() => {
    const sessionId = workspace.activeSessionId
    const list = listRef.current
    scrollAnimCancelRef.current?.()
    scrollAnimCancelRef.current = null
    restoringScrollRef.current = false
    if (collapsed || !list || !sessionId || thread.length === 0) {
      setShowScrollBottom(false)
      return
    }

    const activeFocus = useStore.getState().messageFocus
    const focusedHere = Boolean(activeFocus && thread.some((m) => m.id === activeFocus.messageId))
    let rafId = 0

    if (!focusedHere) {
      const saved = getSessionScroll(sessionId)
      const applyRestore = () => {
        const maxScroll = Math.max(0, list.scrollHeight - list.clientHeight)
        if (!saved || saved.atBottom || maxScroll <= 0) {
          list.scrollTop = maxScroll
          setShowScrollBottom(false)
          return
        }
        let targetTop = Math.min(saved.scrollTop, maxScroll)
        if (saved.anchorMessageId) {
          const anchor = list.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(saved.anchorMessageId)}"]`)
          if (anchor) {
            const listTop = list.getBoundingClientRect().top
            const anchorTop = anchor.getBoundingClientRect().top - listTop + list.scrollTop
            targetTop = Math.max(0, Math.min(maxScroll, Math.round(anchorTop - (saved.anchorOffset ?? 0))))
          }
        }
        restoringScrollRef.current = true
        scrollAnimCancelRef.current = animateScrollTop(list, targetTop, {
          mode: 'restore',
          onDone: () => {
            restoringScrollRef.current = false
            scrollAnimCancelRef.current = null
            syncScrollBottomFlag(list)
          },
          onCancel: () => {
            restoringScrollRef.current = false
            scrollAnimCancelRef.current = null
            captureSessionScroll(list, sessionId)
          }
        })
      }
      if (list.scrollHeight > list.clientHeight) applyRestore()
      else rafId = window.requestAnimationFrame(applyRestore)
    }

    return () => {
      window.cancelAnimationFrame(rafId)
      scrollAnimCancelRef.current?.()
      scrollAnimCancelRef.current = null
      restoringScrollRef.current = false
      // Flush the last captured scroll for this session without re-reading the
      // DOM, which may already hold the next session's messages during switches.
      if (lastCapturedRef.current?.sessionId === sessionId) {
        setSessionScroll(sessionId, lastCapturedRef.current.state, true)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.activeSessionId, collapsed])

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const sameSession = prevSessionIdRef.current === workspace.activeSessionId
    const sentNewQuestion = sameSession && userCount > prevUserCountRef.current
    prevSessionIdRef.current = workspace.activeSessionId
    prevUserCountRef.current = userCount
    if (restoringScrollRef.current && !forceScrollBottomRef.current && !sentNewQuestion) return
    // Remember whether the reader was at the bottom BEFORE a pending
    // placeholder grew into a full card. A manual scroll up cancels follow.
    const previous = replyBottomRef.current
    const bottom = Math.max(0, list.scrollHeight - list.clientHeight)
    const follow = forceScrollBottomRef.current || sentNewQuestion ||
      (sameSession && (bottom - list.scrollTop < 40 ||
        (previous && previous.id === last?.id && previous.top - list.scrollTop < 40)))
    forceScrollBottomRef.current = false
    replyBottomRef.current = last?.status === 'streaming' ? { id: last.id, top: bottom } : null
    if (follow) {
      scrollAnimCancelRef.current?.()
      scrollAnimCancelRef.current = null
      restoringScrollRef.current = false
      list.scrollTop = bottom
      setShowScrollBottom(false)
    } else {
      syncScrollBottomFlag(list)
    }
  }, [last?.id, last?.content, last?.status, thread.length, userCount, workspace.activeSessionId, syncScrollBottomFlag])

  const scrollToBottom = useCallback(() => {
    const list = listRef.current
    if (!list) return
    scrollAnimCancelRef.current?.()
    restoringScrollRef.current = true
    const sessionId = workspace.activeSessionId
    scrollAnimCancelRef.current = animateScrollTop(list, list.scrollHeight - list.clientHeight, {
      mode: 'jump',
      onDone: () => {
        restoringScrollRef.current = false
        scrollAnimCancelRef.current = null
        replyBottomRef.current = last?.status === 'streaming'
          ? { id: last.id, top: Math.max(0, list.scrollHeight - list.clientHeight) }
          : null
        if (sessionId) captureSessionScroll(list, sessionId, true)
        else setShowScrollBottom(false)
      },
      onCancel: () => {
        restoringScrollRef.current = false
        scrollAnimCancelRef.current = null
        if (sessionId) captureSessionScroll(list, sessionId)
      }
    })
  }, [workspace.activeSessionId, last?.id, last?.status, captureSessionScroll])

  const send = () => {
    if (!draft || !input.trim() || streaming) return
    forceScrollBottomRef.current = true
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
    if (workspace.activeSessionId) {
      setSessionScroll(workspace.activeSessionId, { scrollTop: listRef.current?.scrollHeight ?? 0, atBottom: true })
    }
    void sendQuestion(input, draft)
  }

  const askFromCard = useCallback(async (text: string) => {
    if (!activeFile || blocked || useStore.getState().streaming) return false
    forceScrollBottomRef.current = true
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
    const ok = (await useStore.getState().sendQuestion(text)) === true
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
    return ok
  }, [activeFile, blocked])

  if (collapsed) {
    return (
      <button type="button" className="pane-rail" onPointerDown={onRailPointerDown} onClick={onExpand} title="展开 AI 学习助手">
        <span>AI 学习助手</span>
      </button>
    )
  }

  return (
    <section className="pane ai-pane">
      {moveTarget && (
        <MoveToCourseDialog kind="会话" title={moveTarget.title} courseId={moveTarget.courseId}
          onMove={id => setSessionCourse(moveTarget.id, id)} onClose={() => setMovingSession(null)} />
      )}
      {renameTarget && (
        <RenameSessionDialog session={renameTarget} onClose={() => setRenamingSession(null)} />
      )}
      <div className="pane-head" onPointerDown={onHeaderPointerDown}>
        {dragHandle}
        <span className="pane-title">AI 学习助手</span>
        <span className="tool-spacer" />
        <button
          type="button"
          className="icon-btn"
          disabled={!canCollapse}
          title={canCollapse ? '收起 AI 区' : '至少保留一栏'}
          aria-label="收起 AI 区"
          onClick={onCollapse}
        >
          <IconPaneCollapse size={15} />
        </button>
      </div>

      <div className="session-strip">
        <span className="context-label">会话</span>
        <Popover
          align="left"
          width={340}
          dismissOnClick
          trigger={(open) => (
            <span className="session-chip">
              <span className="session-chip-title" title={activeSession?.title ?? '新会话'}>{activeSession?.title ?? '新会话'}</span>
              <IconDisclosure size={12} expanded={open} />
            </span>
          )}
        >
          <button type="button" className="menu-item" onClick={() => newSession()}>
            <span className="menu-name">新建会话</span>
            <IconPlus className="menu-meta" size={14} />
          </button>
          {activeSession && (
            <button type="button" className="menu-item" aria-haspopup="dialog" onClick={() => setRenamingSession(activeSession.id)}>
              <span className="menu-name">重命名会话</span>
              <IconPenTool className="menu-meta" size={14} />
            </button>
          )}
          {activeSession && (
            <button type="button" className="menu-item" aria-haspopup="dialog" onClick={() => setMovingSession(activeSession.id)}>
              <span className="menu-name">修改会话归属</span>
              <span className="menu-meta">{courseNameOf(activeSession.courseId, courses)}</span>
            </button>
          )}
          <button type="button" className="menu-item" onClick={() => openCourse(null)}>
            <span className="menu-name">未归类会话</span>
            <IconChevronRight className="menu-meta" size={14} />
          </button>
          <div className="menu-sep" />
          <input
            className="session-search"
            value={sessionQuery}
            onChange={(event) => setSessionQuery(event.target.value)}
            placeholder="搜索会话"
            aria-label="搜索会话"
          />
          {visibleSessions.length === 0 ? (
            <p className="menu-group">还没有会话</p>
          ) : (
            visibleSessions.map((session) => (
              <div key={session.id} className="session-menu-row">
                <button
                  type="button"
                  className={`menu-item session-menu-item${session.id === workspace.activeSessionId ? ' is-active' : ''}`}
                  onClick={() => void selectSession(session.id)}
                >
                  <span className="menu-name">{session.pinned ? '· ' : ''}{session.title}</span>
                  <span className="menu-meta">{courseNameOf(session.courseId, courses)} · {formatTime(session.updatedAt)}</span>
                </button>
                <button
                  type="button"
                  className="session-menu-action"
                  title="重命名会话"
                  aria-label={`重命名会话 ${session.title}`}
                  aria-haspopup="dialog"
                  onClick={() => setRenamingSession(session.id)}
                >
                  <IconPenTool size={13} />
                </button>
              </div>
            ))
          )}
        </Popover>
        {activeSession && (
          <button
            type="button"
            className="icon-btn"
            title="重命名当前会话"
            aria-label="重命名当前会话"
            aria-haspopup="dialog"
            onClick={() => setRenamingSession(activeSession.id)}
          >
            <IconPenTool size={14} />
          </button>
        )}
        <button type="button" className="icon-btn" title="新建会话" aria-label="新建会话" onClick={() => newSession()}>
          <IconPlus />
        </button>
      </div>

      <div className={`chat-stage${showScrollBottom ? ' has-scroll-bottom' : ''}`}>
        <div
          className="chat"
          ref={listRef}
          onScroll={(event) => {
            if (restoringScrollRef.current) return
            const el = event.currentTarget
            if (workspace.activeSessionId) captureSessionScroll(el, workspace.activeSessionId)
            else syncScrollBottomFlag(el)
          }}
        >
          {thread.length === 0 ? (
            <div className="chat-empty">
              <div className="ai-welcome">
                <span className="ai-welcome-mark" aria-hidden="true">
                  <BrandMark size={26} />
                </span>
                <h4>围绕当前课件提问</h4>
                <p>文字引用会核对原文，框选截图可点击回看原区域。</p>
                <div className="ai-welcome-pillars">
                  <span>
                    <IconPenTool size={13} />
                    划词直问
                  </span>
                  <span>
                    <IconSource size={13} />
                    出处核验
                  </span>
                  <span>
                    <IconNotes size={13} />
                    回溯笔记
                  </span>
                </div>
              </div>
              <div className="suggestions">
                {['解释这一页的核心概念', '这一页有哪些容易混淆的地方', '帮我总结本页要点'].map((question) => (
                  <button key={question} type="button" disabled={!activeFile || !!blocked || !!streaming} onClick={() => void sendQuestion(question)}>
                    {question}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            thread.map((message) => (
              <Fragment key={message.id}>
                <Message
                  message={message}
                  question={enableSmartUi && message.questionMessageId ? questions.get(message.questionMessageId) : undefined}
                  onAsk={askFromCard}
                />
                {activeSession?.contextResetAfterId === message.id ? (
                  <div className="ctx-reset-divider">
                    <span>以下开启新上下文</span>
                    <button
                      type="button"
                      className="link"
                      onClick={() => resetSessionContext(activeSession.id, null)}
                    >
                      撤销
                    </button>
                  </div>
                ) : null}
              </Fragment>
            ))
          )}
        </div>
        <button
          type="button"
          className={`chat-scroll-bottom${showScrollBottom ? ' is-visible' : ''}${answeringHere ? ' is-streaming' : ''}`}
          aria-label="回到底部"
          aria-hidden={!showScrollBottom}
          tabIndex={showScrollBottom ? 0 : -1}
          onClick={scrollToBottom}
        >
          <IconArrowDown size={14} />
          <span>{answeringHere ? '回到最新回复' : '回到底部'}</span>
        </button>
      </div>

      <div className="composer">
        {blocked ? <p className="hint" role="status">{blocked}</p> : null}
        {!blocked && streaming && !answeringHere && (
          <p className="hint" role="status">其他会话正在生成回答，可先编辑问题，稍后发送。</p>
        )}
        {((scope === 'file' && extraSources) || selection || (workspace.attachPageImage && isPdfMode(activeFile) && supportsImage(active?.model))) ? (
          <div className="ctx-row">
            {scope === 'file' && extraSources ? (
              <span className="ctx-chip is-subtle">
                本次参考 {scopedFileIds.length} 份资料、{scopedNoteIds.length} 篇笔记
              </span>
            ) : null}
            {selection ? (
              <span className="ctx-chip" title={selection.text}>
                第 {page} 页 · {selection.pageContext
                  ? (selection.pageContext === 'point' ? '位置批注，参考整页' : '整页疑问')
                  : selection.draft?.kind === 'region'
                  ? (supportsImage(active?.model) ? '区域截图与本页文字' : '区域文字行与本页文字')
                  : `选中 ${selection.text.length} 字`}
                <button type="button" title="移除选中内容" aria-label="移除选中内容" onClick={() => setSelection(null)}>
                  <IconClose size={12} />
                </button>
              </span>
            ) : null}
            {(selection?.pageContext || selection?.draft?.kind !== 'region') && workspace.attachPageImage && isPdfMode(activeFile) && supportsImage(active?.model) ? (
              <span className="ctx-chip is-subtle">
                已附第 {page} 页截图
                <button type="button" title="取消附带截图" aria-label="取消附带截图" onClick={() => setAttachPageImage(false)}>
                  <IconClose size={12} />
                </button>
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="composer-box composer-capsule">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            disabled={!activeFile || !!blocked}
            placeholder={
              !activeFile
                ? '先打开一份资料'
                : selection
                  ? '针对选中内容提问'
                  : thread.length > 0
                    ? `继续追问，或针对第 ${page} 页提问`
                    : `针对第 ${page} 页提问`
            }
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                send()
              }
            }}
          />
          <div className="composer-foot">
            <div className="composer-left">
              <Popover
                align="left"
                width={232}
                className="cmenu"
                triggerLabel="更多提问选项"
                onOpenChange={(open) => {
                  if (!open) {
                    cancelSubClose()
                    setPlusSub(null)
                  }
                }}
                trigger={(open) => (
                  <span
                    className={`composer-plus-btn${open ? ' is-open' : ''}`}
                    title="资料范围、附本页截图与联网搜索"
                  >
                    <IconPlus size={16} />
                  </span>
                )}
              >
                <div className="cmenu-list">
                  <PopoverSubmenu
                    open={plusSub === 'scope'}
                    onOpen={() => setPlusSub('scope')}
                    onCancelClose={cancelSubClose}
                    onScheduleClose={scheduleSubClose}
                    width={240}
                    trigger={
                      <button
                        type="button"
                        className={`cmenu-row${plusSub === 'scope' ? ' is-open' : ''}`}
                        onClick={() => setPlusSub((v) => (v === 'scope' ? null : 'scope'))}
                      >
                        <span className="cmenu-icon"><IconScope /></span>
                        <span className="cmenu-label">提问范围</span>
                        <span className="cmenu-meta">{SCOPE_LABEL[scope]}</span>
                        <IconChevronRight size={14} className="cmenu-arrow" />
                      </button>
                    }
                  >
                    <div className="cmenu-list">
                      {(['selection', 'page', 'file'] as ContextScope[]).map((item) => {
                        const activeItem = scope === item
                        return (
                          <button
                            key={item}
                            type="button"
                            className={`cmenu-check-row${activeItem ? ' is-selected' : ''}`}
                            onClick={() => setContextScope(item)}
                          >
                            <span className="cmenu-check-slot">{activeItem ? <IconCheck size={14} /> : null}</span>
                            <span className="cmenu-text">
                              <span className="cmenu-title">{SCOPE_LABEL[item]}</span>
                              <span className="cmenu-sub">{SCOPE_DESC[item]}</span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </PopoverSubmenu>

                  {showRelationEntries && activeFile && activeSession ? (() => {
                    const sameCourseFiles = files.filter((f) => (f.courseId ?? null) === (activeFile.courseId ?? null))
                    const sameCourseNotes = notes.filter((n) => (n.courseId ?? null) === (activeFile.courseId ?? null) || n.id === workspace.activeNoteId)
                    const selectedTotal = activeSession.scopeFileIds.length + scopedNoteIds.length
                    return (
                      <PopoverSubmenu
                        open={plusSub === 'sources'}
                        onOpen={() => setPlusSub('sources')}
                        onCancelClose={cancelSubClose}
                        onScheduleClose={scheduleSubClose}
                        width={276}
                        trigger={
                          <button
                            type="button"
                            className={`cmenu-row${plusSub === 'sources' ? ' is-open' : ''}`}
                            onClick={() => setPlusSub((v) => (v === 'sources' ? null : 'sources'))}
                          >
                            <span className="cmenu-icon"><IconStack /></span>
                            <span className="cmenu-label">关联资料与笔记</span>
                            <span className="cmenu-meta">{selectedTotal}</span>
                            <IconChevronRight size={14} className="cmenu-arrow" />
                          </button>
                        }
                      >
                        <div className="cmenu-list">
                          {scope !== 'file' ? (
                            <button type="button" className="cmenu-row" onClick={() => setContextScope('file')}>
                              切换到「整份及关联资料」以使用下列来源
                            </button>
                          ) : null}
                          <p className="menu-group">课程资料</p>
                          {sameCourseFiles.map((f) => {
                            const checked = activeSession.scopeFileIds.includes(f.id)
                            const isCurrent = f.id === activeFile.id
                            const locked = isCurrent && checked
                            const cachedPages = textCache.get(f.id)
                            const pageLabel = cachedPages?.length
                              ? `${cachedPages.length} 页`
                              : f.pageCount ? `${f.pageCount} 页` : ''
                            return (
                              <button
                                key={f.id}
                                type="button"
                                disabled={locked}
                                title={locked ? '请先切换到要保留的资料，再取消当前资料的关联' : undefined}
                                className={`cmenu-check-row is-compact${checked ? ' is-selected' : ''}`}
                                onClick={() => {
                                  const next = checked
                                    ? activeSession.scopeFileIds.filter((id) => id !== f.id)
                                    : [...activeSession.scopeFileIds, f.id]
                                  if (next.length > 0) setSessionScope(activeSession.id, next)
                                }}
                              >
                                <span className="cmenu-check-slot">{checked ? <IconCheck size={14} /> : null}</span>
                                <span className="cmenu-name">{f.name}</span>
                                {locked || pageLabel ? <span className="multi-src-size">{locked ? '当前资料' : pageLabel}</span> : null}
                              </button>
                            )
                          })}
                          {sameCourseNotes.length > 0 ? (
                            <>
                              <p className="menu-group">个人笔记</p>
                              {sameCourseNotes.map((n) => {
                                const checked = scopedNoteIds.includes(n.id)
                                return (
                                  <button
                                    key={n.id}
                                    type="button"
                                    className={`cmenu-check-row is-compact${checked ? ' is-selected' : ''}`}
                                    onClick={() => {
                                      const next = checked
                                        ? scopedNoteIds.filter((id) => id !== n.id)
                                        : [...scopedNoteIds, n.id]
                                      setSessionNoteScope(activeSession.id, next)
                                    }}
                                  >
                                    <span className="cmenu-check-slot">{checked ? <IconCheck size={14} /> : null}</span>
                                    <span className="cmenu-name">{n.title || '未命名笔记'}</span>
                                  </button>
                                )
                              })}
                            </>
                          ) : null}
                        </div>
                      </PopoverSubmenu>
                    )
                  })() : null}

                  {activeFile && activeSession && (
                    <button type="button" className={`cmenu-row${includeAnnotations ? ' is-selected' : ''}`}
                      aria-pressed={includeAnnotations} onMouseEnter={scheduleSubClose}
                      onClick={() => setSessionIncludeAnnotations(activeSession.id, !includeAnnotations)}>
                      <span className="cmenu-icon"><IconSource /></span>
                      <span className="cmenu-label">附带当前页批注</span>
                      <span className="cmenu-right-check">{includeAnnotations && <IconCheck size={14} />}</span>
                    </button>
                  )}

                  <div className="menu-sep" />

                  <button
                    type="button"
                    disabled={!modelSupportsWebSearch}
                    className={`cmenu-row${enableWebSearch && modelSupportsWebSearch ? ' is-selected' : ''}`}
                    onMouseEnter={scheduleSubClose}
                    onClick={() => setEnableWebSearch(!enableWebSearch)}
                  >
                    <span className="cmenu-icon"><IconGlobe /></span>
                    <span className="cmenu-label">联网搜索</span>
                    <span className="cmenu-right-check">{enableWebSearch && modelSupportsWebSearch ? <IconCheck size={14} /> : null}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!modelSupportsWebSearch}
                    className={`cmenu-row${enableSmartUi && modelSupportsWebSearch ? ' is-selected' : ''}`}
                    onMouseEnter={scheduleSubClose}
                    onClick={() => setEnableSmartUi(!enableSmartUi)}
                  >
                    <span className="cmenu-icon"><IconLayoutCards /></span>
                    <span className="cmenu-label">智能卡片</span>
                    <span className="cmenu-right-check">{enableSmartUi && modelSupportsWebSearch ? <IconCheck size={14} /> : null}</span>
                  </button>

                  {(selection?.pageContext || selection?.draft?.kind !== 'region') && isPdfMode(activeFile) && supportsImage(active?.model) ? (
                    <button
                      type="button"
                      className={`cmenu-row${workspace.attachPageImage ? ' is-selected' : ''}`}
                      onMouseEnter={scheduleSubClose}
                      onClick={() => setAttachPageImage(!workspace.attachPageImage)}
                    >
                      <span className="cmenu-icon"><IconImage /></span>
                      <span className="cmenu-label">附本页截图</span>
                      <span className="cmenu-right-check">{workspace.attachPageImage ? <IconCheck size={14} /> : null}</span>
                    </button>
                  ) : null}
                </div>
              </Popover>
            </div>

            <div className="composer-right">
              <Popover
                align="right"
                width={308}
                dismissOnClick
                onOpenChange={(open) => {
                  if (open) void refreshStaleModels()
                }}
                trigger={(open) => (
                  <span
                    className="composer-model-btn"
                    title={active ? `${active.connection.name} · ${active.model.displayName}` : '选择模型'}
                  >
                    <span className="composer-model-name">
                      {active ? active.model.displayName : '选择模型'}
                    </span>
                    {effortShort ? <span className="composer-model-effort">{effortShort}</span> : null}
                    <IconDisclosure size={12} className="composer-model-caret" expanded={open} />
                  </span>
                )}
              >
                {modelSupportsReasoning ? (
                  <div data-keep-open="true">
                    <div className="effort-header">
                      <p className="menu-group">思考深度</p>
                      <span className="effort-cur">{EFFORT_OPTIONS.find((item) => item.id === reasoningEffort)?.label}</span>
                    </div>
                    <div className="seg-group" role="group" aria-label="思考深度">
                      {EFFORT_OPTIONS.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className={`seg-btn${reasoningEffort === item.id ? ' is-active' : ''}`}
                          onClick={() => setReasoningEffort(item.id)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                    <div className="menu-sep" />
                  </div>
                ) : null}
                {options.map(({ connection, model }, index) => {
                  const first = options[index - 1]?.connection.id !== connection.id
                  return (
                    <Fragment key={`${connection.id}/${model.modelId}`}>
                      {first ? <p className="menu-group">{connection.name}</p> : null}
                      <button
                        type="button"
                        className={`menu-item${connection.id === active?.connection.id && model.modelId === active.model.modelId ? ' is-active' : ''}`}
                        onClick={() => {
                          if (!authReady(connection)) {
                            openSettings(connection.id)
                            return
                          }
                          setActiveModel(connection.id, model.modelId)
                        }}
                      >
                        <span className="menu-name">{model.displayName}</span>
                        <span className="menu-meta">{authReady(connection) ? '' : '未配置'}</span>
                      </button>
                    </Fragment>
                  )
                })}
                <div className="menu-sep" />
                <div className="model-picker-foot">
                  <button type="button" className="menu-item" onClick={() => openSettings()}>
                    管理模型服务…
                  </button>
                  <button
                    type="button"
                    className="model-refresh-btn icon-label"
                    data-keep-open="true"
                    aria-busy={refreshingModels}
                    disabled={refreshingModels}
                    title="更新模型列表"
                    onClick={() => void refreshAllReadyModels()}
                  >
                    {refreshingModels ? '更新中…' : <><IconRefresh size={14} />更新</>}
                  </button>
                </div>
              </Popover>

              <Popover
                align="right"
                width={276}
                triggerLabel={`查看上下文详情，当前占用 ${Math.round(liveRatio * 100)}%`}
                trigger={() => (
                  <span
                    className="ctx-ring-btn"
                    title={`上下文占用 ${Math.round(liveRatio * 100)}%`}
                  >
                    <ContextRing ratio={liveRatio} warn={liveRatio >= 0.78} />
                    <span className="ctx-ring-pct">{Math.round(liveRatio * 100)}%</span>
                  </span>
                )}
              >
                <div className="ctx-pop">
                  <div className="ctx-cap-head">
                    <span>上下文占用</span>
                    <strong>{Math.round(liveRatio * 100)}%</strong>
                  </div>
                  <div className="ctx-bar"><span style={{ width: `${Math.round(liveRatio * 100)}%` }} /></div>
                  {latestReceipt ? (
                    <div className="ctx-stats">
                      <div><span>资料范围</span><strong>{latestReceipt.pagesIncluded}/{latestReceipt.pagesTotal} 页{latestReceipt.noteCount ? ` · ${latestReceipt.noteCount} 篇笔记` : ''}</strong></div>
                      <div><span>对话记录</span><strong>{latestReceipt.historyMessages} 条{latestReceipt.hasSummary ? ' · 含早期摘要' : ''}</strong></div>
                    </div>
                  ) : null}

                  <div className="menu-sep" />
                  <div className="ctx-actions">
                    <button
                      type="button"
                      className="btn btn-small"
                      aria-busy={isCompacting}
                      disabled={!activeSession || isCompacting || uncompactedCount === 0}
                      onClick={() => activeSession && void compactSession(activeSession.id)}
                    >
                      {isCompacting ? '正在压缩…' : '压缩早期对话'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={!activeSession || thread.length === 0}
                      onClick={() => {
                        if (!activeSession) return
                        const atEnd = activeSession.contextResetAfterId === thread[thread.length - 1]?.id
                        resetSessionContext(activeSession.id, atEnd ? null : undefined)
                      }}
                    >
                      {activeSession && thread.length > 0 && activeSession.contextResetAfterId === thread[thread.length - 1]?.id
                        ? '撤销新上下文'
                        : '开启新上下文'}
                    </button>
                  </div>

                  {activeSession?.summary ? (
                    <div className="ctx-summary-box">
                      <div className="ctx-summary-head">
                        <button type="button" className="link icon-label" aria-expanded={summaryExpanded} onClick={() => setSummaryExpanded((v) => !v)}>
                          {summaryExpanded ? '收起早期摘要' : '查看早期摘要'}<IconDisclosure size={12} expanded={summaryExpanded} />
                        </button>
                        <button type="button" className="link" onClick={() => clearSessionSummary(activeSession.id)}>
                          清除摘要
                        </button>
                      </div>
                      {summaryExpanded ? <pre className="ctx-summary-text">{activeSession.summary}</pre> : null}
                    </div>
                  ) : null}

                  <div className="menu-sep" />
                  <div className="cmenu-list">
                    <button
                      type="button"
                      className={`cmenu-check-row is-compact${autoCompact ? ' is-selected' : ''}`}
                      onClick={() => setAutoCompact(!autoCompact)}
                    >
                      <span className="cmenu-check-slot">{autoCompact ? <IconCheck size={14} /> : null}</span>
                      <span className="cmenu-name">长对话自动压缩</span>
                    </button>
                    {modelSupportsTools ? (
                      <button
                        type="button"
                        className={`cmenu-check-row is-compact${enableStudyTools ? ' is-selected' : ''}`}
                        onClick={() => setEnableStudyTools(!enableStudyTools)}
                      >
                        <span className="cmenu-check-slot">{enableStudyTools ? <IconCheck size={14} /> : null}</span>
                        <span className="cmenu-name">超长资料自动翻页</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              </Popover>

              {answeringHere ? (
                <button
                  type="button"
                  className="composer-send-btn is-stop"
                  title="停止生成"
                  aria-label="停止生成"
                  onClick={() => stopAnswer(streaming.reqId)}
                >
                  <IconStop />
                </button>
              ) : (
                <button
                  type="button"
                  className="composer-send-btn"
                  title="发送（Enter），换行（Shift+Enter）"
                  aria-label="发送"
                  disabled={!input.trim() || !activeFile || !!blocked || !!streaming}
                  onClick={send}
                >
                  <IconArrowUp />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      {/* >>> integration:note-capture-editing */}
      <CaptureDraftPanel />
      <CitationPreview />
      {/* <<< integration:note-capture-editing */}
    </section>
  )
}

const Message = memo(function Message ({
  message,
  question,
  onAsk
}: {
  message: ChatMessage
  question?: string
  onAsk: (text: string) => Promise<boolean>
}) {
  // >>> integration:note-capture-editing
  const [selectedText, setSelectedText] = useState('')
  const [traceOpen, setTraceOpen] = useState(false)
  const [reasoningOpen, setReasoningOpen] = useState(false)
  const [webSourcesOpen, setWebSourcesOpen] = useState(false)
  // <<< integration:note-capture-editing
  const notify = useStore((s) => s.notify)
  // >>> integration:unified-content-index
  const messageFocus = useStore((s) => s.messageFocus)
  const rootRef = useRef<HTMLDivElement>(null)
  const focused = messageFocus?.messageId === message.id
  useEffect(() => {
    if (!focused) return
    // Let thread mount/auto-scroll finish first; the explicit jump takes precedence.
    const frame = requestAnimationFrame(() => rootRef.current?.scrollIntoView({ block: 'center', behavior: 'instant' }))
    return () => cancelAnimationFrame(frame)
  }, [focused, messageFocus?.nonce])
  // <<< integration:unified-content-index

  const isUser = message.role === 'user'
  const policy = useStore(s => s.streaming?.messageId === message.id ? s.streaming.cards : undefined)
  const saveProgress = useStore(s => s.saveCardProgress)
  const busy = useStore(s => Boolean(s.streaming))
  const empty = !isUser && message.status === 'done' && !hasAnswerBody(message.content)
  const retryable = message.status === 'error' || message.status === 'stopped' || empty
  const citations = message.citations ?? []
  const docRegistry = message.docRegistry ?? []
  const toolTrace = message.toolTrace ?? []
  const webSources = message.webSources ?? []
  const index = useMemo(() => messageCitationIndex(message), [message])
  const onClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const marker = (event.target as HTMLElement).closest<HTMLElement>('button.cite')?.dataset.marker
    if (marker) void jumpCitation(message, index.resolve(marker))
  }

  // >>> integration:note-capture-editing
  // Selecting part of an answer only prepares a draft; nothing is written yet.
  const captureRange = (root: HTMLDivElement) => {
    const selection = window.getSelection()
    setSelectedText(selection?.rangeCount ? selectedAnswerMarkdown(root, selection.getRangeAt(0)) : '')
  }

  const startDraft = async (raw: string, forceExcerpt?: boolean) => {
    const text = prepareMessageUiForNote(stripCiteLines(raw)).trim()
    if (!text) {
      notify('先选择回答中的一段内容', 'error')
      return
    }
    const isExcerpt = forceExcerpt ?? Boolean(selectedText)
    const state = useStore.getState()
    const targetId = captureTargetNoteId(state.notes, state.workspace.activeNoteId) ?? ''
    const { candidates, docKeyToResourceId, resourceTitles } = await answerSources(
      message, text, isExcerpt, state.files, state.ensureResource,
      state.sessions.find(session => session.id === message.sessionId)?.title
    )
    useNoteUi.getState().openDraft({
      id: uid(),
      targetNoteId: targetId,
      content: text,
      excerpt: isExcerpt,
      placement: capturePlacement(state.notePositions[targetId], state.noteBlocks[targetId] ?? []),
      sourceCandidates: candidates,
      resourceTitles,
      docKeyToResourceId: Object.keys(docKeyToResourceId).length > 0 ? docKeyToResourceId : undefined,
      createdAt: Date.now()
    })
  }
  // <<< integration:note-capture-editing

  const reasoningText = message.reasoning?.trim() ?? ''
  const reasoningHtml = useMemo(
    () => (reasoningOpen && reasoningText ? DOMPurify.sanitize(md.render(reasoningText)) : ''),
    [reasoningOpen, reasoningText]
  )
  const reasoningTokens = message.usage?.reasoningTokens
  const activelyReasoning = !isUser && message.status === 'streaming' && !message.content && Boolean(reasoningText)
  const showReasoningTrace = !isUser && (Boolean(reasoningText) || Boolean(reasoningTokens && reasoningTokens > 0))
  const reasoningSummary = (() => {
    if (activelyReasoning) return '正在思考中…'
    const parts: string[] = []
    if (message.reasoningMs && message.reasoningMs >= 1000) {
      parts.push(`已思考 ${(message.reasoningMs / 1000).toFixed(1)} 秒`)
    } else if (message.reasoningMs) {
      parts.push('已思考 <1 秒')
    } else {
      parts.push('已思考')
    }
    if (reasoningTokens && reasoningTokens > 0) parts.push(`${reasoningTokens} tokens`)
    return parts.join(' · ')
  })()

  const isThinking = !isUser && !message.content && message.status === 'streaming'
  const assistantBody = (
    <>
      {toolTrace.length > 0 ? (
        <div className="tool-trace">
          <button
            type="button"
            className="tool-trace-toggle"
            aria-expanded={traceOpen}
            onClick={() => setTraceOpen((v) => !v)}
          >
            <span>
              {toolTrace.some((t) => t.status === 'running')
                ? `正在查阅资料：${toolTrace[toolTrace.length - 1]?.label}`
                : toolTrace.some((t) => t.status === 'error')
                  ? '资料查阅未完成'
                  : `已自主查阅 ${toolTrace.length} 处资料`}
            </span>
            <IconDisclosure size={14} expanded={traceOpen} />
          </button>
          {traceOpen ? (
            <ul className="tool-trace-list">
              {toolTrace.map((item, idx) => (
                <li key={`${item.tool}-${idx}`} className={`is-${item.status}`}>
                  <span>{item.label}</span>
                  {item.summary ? <span className="tool-trace-summary">{item.summary}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {showReasoningTrace ? (
        <div className={`reasoning-trace${activelyReasoning ? ' is-streaming' : ''}`}>
          {reasoningText ? (
            <>
              <button
                type="button"
                className="reasoning-trace-toggle"
                aria-expanded={reasoningOpen}
                onClick={() => setReasoningOpen((v) => !v)}
              >
                <span>{reasoningSummary}</span>
                <IconDisclosure size={14} expanded={reasoningOpen} />
              </button>
              {reasoningOpen ? (
                <div className="reasoning-trace-body" dangerouslySetInnerHTML={{ __html: reasoningHtml }} />
              ) : null}
            </>
          ) : (
            <div className="reasoning-trace-static">{reasoningSummary}</div>
          )}
        </div>
      ) : null}
      {message.content ? (
        <div
          className="msg-body"
          onClick={onClick}
          // >>> integration:note-capture-editing
          onMouseUp={event => captureRange(event.currentTarget)}
          onKeyUp={event => { if (event.shiftKey) captureRange(event.currentTarget) }}
          // <<< integration:note-capture-editing
        >
          <MessageContent
            content={message.content}
            question={message.status === 'done' && !message.smartUiDisabled ? question : undefined}
            isUser={false}
            policy={policy}
            progress={message.cardProgress}
            onProgress={(i, next) => saveProgress(message.id, i, next)}
            onAsk={busy ? undefined : onAsk}
            isStreaming={message.status === 'streaming'}
            citations={citations}
            docRegistry={docRegistry}
            index={index}
            onCaptureCard={message.status === 'done' ? (fence) => void startDraft(fence, true) : undefined}
          />
        </div>
      ) : message.status === 'streaming' && !activelyReasoning ? (
        <div className="msg-body msg-thinking">
          {toolTrace.some((t) => t.status === 'running')
            ? (() => {
                const running = toolTrace[toolTrace.length - 1]
                if (running?.tool === 'web_search') return '正在联网搜索参考资料…'
                if (running?.tool === 'read_webpage') return '正在阅读网页正文…'
                return '正在翻阅相关页面…'
              })()
            : '正在思考中…'}
        </div>
      ) : null}
      {webSources.length > 0 ? (
        <div className="web-sources">
          <button
            type="button"
            className="web-sources-toggle"
            aria-expanded={webSourcesOpen}
            onClick={() => setWebSourcesOpen((v) => !v)}
          >
            <span>参考网页（{webSources.length}）</span>
            <IconDisclosure size={14} expanded={webSourcesOpen} />
          </button>
          {webSourcesOpen ? (
            <ul className="web-sources-list">
              {webSources.map((src) => (
                <li key={src.url}>
                  <a href={src.url} target="_blank" rel="noopener noreferrer" title={src.url}>
                    <span className="web-source-title">{src.title}</span>
                    {src.siteName ? <span className="web-source-host">{src.siteName}</span> : null}
                  </a>
                  {src.snippet ? <p className="web-source-snippet">{src.snippet}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <div className="web-source-chips">
              {webSources.slice(0, 4).map((src) => (
                <a
                  key={src.url}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="web-source-chip"
                  title={src.title}
                >
                  {src.siteName || src.title} <IconExternalLink size={12} />
                </a>
              ))}
              {webSources.length > 4 ? (
                <button type="button" className="web-source-more" onClick={() => setWebSourcesOpen(true)}>
                  +{webSources.length - 4}
                </button>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
      {message.status !== 'streaming' && <Evidence message={message} index={index} />}
      {message.status === 'error' || empty ? <p className="msg-error">{message.error || '模型未返回回答正文，请重新尝试。'}</p> : null}
      {message.status === 'stopped' ? <p className="msg-note">已停止生成</p> : null}
    </>
  )

  return (
    // >>> integration:unified-content-index
    <div ref={rootRef} data-message-id={message.id} className={`msg msg-${message.role}${focused ? ' is-focused' : ''}`}>
      <div className="msg-head">
        {isUser ? null : <span className="msg-who">{`${message.providerName ?? 'AI'}${message.model ? ` · ${message.model}` : ''}`}</span>}
        {message.contextLabel ? <span className="msg-context">{message.contextLabel}</span> : null}
      </div>
      {isUser ? (
        message.content ? (
          <div className="msg-body">
            <MessageContent
              content={message.content}
              isUser
              policy={policy}
              progress={message.cardProgress}
              onProgress={(i, next) => saveProgress(message.id, i, next)}
              onAsk={busy ? undefined : onAsk}
              isStreaming={false}
              citations={citations}
              docRegistry={docRegistry}
              index={index}
            />
          </div>
        ) : null
      ) : (
        <div className={`msg-bubble${isThinking ? ' is-thinking' : ''}`}>
          {assistantBody}
        </div>
      )}
      {retryable && message.questionMessageId ? (
        <div className="msg-foot">
          <button type="button" className="link" disabled={busy} onClick={() => useStore.getState().retryQuestion(message.id)}>
            重新尝试
          </button>
          <span className="msg-note">恢复到输入框，确认后发送</span>
        </div>
      ) : null}
      {!isUser && message.status === 'done' && !empty ? (
        <div className="msg-foot">
          {/* >>> integration:note-capture-editing */}
          <button type="button" className="link" onClick={() => void startDraft(selectedText || message.content)}>
            {selectedText ? '整理选中片段到笔记' : '整理到笔记'}
          </button>
          {selectedText ? (
            <button type="button" className="link" onClick={() => setSelectedText('')}>
              取消选择
            </button>
          ) : null}
          {/* <<< integration:note-capture-editing */}
          <button
            type="button"
            className="link"
            onClick={() => {
              void navigator.clipboard.writeText(stripCiteMarkers(flattenMessageUiToMarkdown(message.content, message.cardProgress)))
                .then(() => notify('已复制回答'), () => notify('复制失败，请重试', 'error'))
            }}
          >
            复制
          </button>
        </div>
      ) : null}
      {showRelationEntries && !isUser && message.status === 'done' && !empty ? <MessageBacklinks messageId={message.id} /> : null}
    </div>
    // <<< integration:unified-content-index
  )
})

function MessageBacklinks ({ messageId }: { messageId: string }) {
  const files = useStore((s) => s.files)
  const sessions = useStore((s) => s.sessions)
  const messages = useStore((s) => s.messages)
  const notes = useStore((s) => s.notes)
  const annotations = useStore((s) => s.annotations)
  const resources = useStore((s) => s.resources)
  const anchors = useStore((s) => s.anchors)
  const links = useStore((s) => s.links)

  const linked = notesLinkedToMessage(messageId, { files, sessions, messages, notes, annotations, resources, anchors, links })
  if (linked.length === 0) return null

  return (
    <div className="msg-note-links">
      {linked.map((item) => (
        <button
          key={item.linkId}
          type="button"
          className="msg-note-chip"
          data-note-id={item.noteId}
          data-note-block-id={item.blockId}
          title="点击定位到关联笔记段落"
          onClick={() => openNoteAt(item.noteId, item.blockId)}
        >
          已收入《{item.title}》<IconSource size={12} />
        </button>
      ))}
    </div>
  )
}
