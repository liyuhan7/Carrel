import { Fragment, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { currentDraft } from '../courses/questionDrafts'
import { questionBlockReason } from '../courses/documentTabs'
import { textCache, useStore } from '../store'
import type { ChatMessage, ContextScope, ReasoningEffort } from '../types'
import { activeRoute, authReady, modelOptions, supportsImage, supportsReasoning, supportsTools } from '../lib/providers'
import { isPdfMode } from '../lib/office'
import { renderAnswer } from '../lib/markdown'
import { allocateBudget, estimateSourceFootprint, questionTarget } from '../lib/contextEngine'
import { Popover, PopoverSubmenu } from './Popover'
import { IconChevronRight, IconPlus } from './Icons'
import { courseNameOf } from './CourseSelect'
import { notesLinkedToMessage } from '../shared/services/relations'
// >>> integration:note-capture-editing
import { formatTime, uid } from '../lib/format'
import { capturePlacement, captureTargetNoteId, stripCiteMarkers } from '../notes/capture'
import { stripCiteLines } from '../lib/verify'
import { CaptureDraftPanel } from '../notes/CaptureDraftPanel'
import { useNoteUi } from '../notes/ui'
import type { NoteSourceCandidate } from '../notes/contracts'
// <<< integration:note-capture-editing

const SCOPE_LABEL: Record<ContextScope, string> = {
  selection: '选中 + 本页',
  page: '当前页',
  file: '整份及关联资料'
}

const SCOPE_DESC: Record<ContextScope, string> = {
  selection: '附上选中文字和所在页，保留对话历史',
  page: '只附当前页，保留对话历史',
  file: '包含已关联的资料和笔记，过长时按相关性选取'
}

function IconCheck () {
  return (
    <svg className="cmenu-check-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.2 8.4 6.4 11.6 12.8 4.8" />
    </svg>
  )
}

function IconScope () {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="2.5" width="10" height="11" rx="1.8" />
      <path d="M5.5 6h5M5.5 8.8h5M5.5 11.4h3" />
    </svg>
  )
}

function IconStack () {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 2.4 2.5 5.4 8 8.4l5.5-3-5.5-3Z" />
      <path d="M2.5 8.2 8 11.2l5.5-3M2.5 11 8 14l5.5-3" />
    </svg>
  )
}

function IconGlobe () {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M2.6 8h10.8M8 2.5c1.6 1.5 2.4 3.4 2.4 5.5S9.6 12 8 13.5C6.4 12 5.6 10.1 5.6 8S6.4 4 8 2.5Z" />
    </svg>
  )
}

function IconImage () {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="3" width="11" height="10" rx="1.8" />
      <circle cx="6" cy="6.4" r="1" fill="currentColor" stroke="none" />
      <path d="M3 11.2 6.4 8.2l2.4 2.1 1.7-1.5L13 11.2" />
    </svg>
  )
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

export function AiPane ({ collapsed, onExpand, onCollapse }: {
  collapsed: boolean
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
  const setSessionScope = useStore((s) => s.setSessionScope)
  const setSessionNoteScope = useStore((s) => s.setSessionNoteScope)
  const setSessionIncludeAnnotations = useStore((s) => s.setSessionIncludeAnnotations)
  const compactSession = useStore((s) => s.compactSession)
  const clearSessionSummary = useStore((s) => s.clearSessionSummary)
  const resetSessionContext = useStore((s) => s.resetSessionContext)
  const setAutoCompact = useStore((s) => s.setAutoCompact)
  const setEnableStudyTools = useStore((s) => s.setEnableStudyTools)
  const setEnableWebSearch = useStore((s) => s.setEnableWebSearch)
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
  const [summaryExpanded, setSummaryExpanded] = useState(false)
  const [plusSub, setPlusSub] = useState<'scope' | 'sources' | null>(null)
  const subCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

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
  const last = thread[thread.length - 1]
  const latestReceiptMsg = [...thread].reverse().find((m) => m.role === 'assistant' && m.contextReceipt)
  const latestReceipt = latestReceiptMsg?.contextReceipt
  const latestUsage = latestReceiptMsg?.usage
  const modelBudget = allocateBudget(active?.model.contextWindow)
  const autoCompact = workspace.autoCompact ?? false
  const enableStudyTools = workspace.enableStudyTools ?? true
  const enableWebSearch = workspace.enableWebSearch ?? true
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
    const valid = thread.filter((m) => m.content.trim() && m.status !== 'error')
    let start = 0
    if (activeSession.contextResetAfterId) {
      const idx = valid.findIndex((m) => m.id === activeSession.contextResetAfterId)
      if (idx >= 0) start = idx + 1
    }
    let slice = valid.slice(start)
    if (activeSession.summaryUpToId) {
      const idx = slice.findIndex((m) => m.id === activeSession.summaryUpToId)
      if (idx >= 0) slice = slice.slice(idx + 1)
    }
    return Math.max(0, slice.length - 4)
  })()

  useEffect(() => {
    if (composerFocus > 0) inputRef.current?.focus()
  }, [composerFocus])

  useLayoutEffect(() => {
    const area = inputRef.current
    if (!area) return
    area.style.height = 'auto'
    area.style.height = `${Math.min(150, area.scrollHeight)}px`
  }, [input, collapsed])

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 160
    if (nearBottom) list.scrollTop = list.scrollHeight
  }, [last?.content, last?.reasoning, thread.length])

  const send = () => {
    if (!draft || !input.trim() || streaming) return
    void sendQuestion(input, draft)
  }

  if (collapsed) {
    return (
      <button type="button" className="pane-rail" onClick={onExpand} title="展开 AI 学习助手">
        <span>AI 学习助手</span>
      </button>
    )
  }

  return (
    <section className="pane ai-pane">
      <div className="pane-head">
        <span className="pane-title">AI 学习助手</span>
        <span className="tool-spacer" />
        <button type="button" className="icon-btn" title="收起 AI 区" aria-label="收起 AI 区" onClick={onCollapse}>
          <IconChevronRight />
        </button>
      </div>

      <div className="session-strip">
        <span className="context-label">会话</span>
        <Popover
          align="left"
          width={340}
          dismissOnClick
          trigger={() => (
            <span className="session-chip">
              <span className="session-chip-title">{activeSession?.title ?? '新会话'}</span>
              <span aria-hidden="true">▾</span>
            </span>
          )}
        >
          <button type="button" className="menu-item" onClick={() => newSession()}>
            <span className="menu-name">新建会话</span>
            <span className="menu-meta">＋</span>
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
              <button
                key={session.id}
                type="button"
                className={`menu-item session-menu-item${session.id === workspace.activeSessionId ? ' is-active' : ''}`}
                onClick={() => void selectSession(session.id)}
              >
                <span className="menu-name">{session.pinned ? '· ' : ''}{session.title}</span>
                <span className="menu-meta">{courseNameOf(session.courseId, courses)} · {formatTime(session.updatedAt)}</span>
              </button>
            ))
          )}
        </Popover>
        <button type="button" className="icon-btn" title="新建会话" aria-label="新建会话" onClick={() => newSession()}>
          <IconPlus />
        </button>
      </div>

      <div className="chat" ref={listRef}>
        {thread.length === 0 ? (
          <div className="chat-empty">
            <div className="ai-welcome">
              <img src="icons/feature-citation.png" className="ai-welcome-icon" alt="" aria-hidden="true" />
              <h4>围绕当前课件提问</h4>
              <p>每个回答都会核对原文页码，点击出处即可跳回左侧高亮。</p>
              <div className="ai-welcome-pillars">
                <span>
                  <img src="icons/feature-reader.png" alt="" aria-hidden="true" />
                  划词直问
                </span>
                <span>
                  <img src="icons/feature-citation.png" alt="" aria-hidden="true" />
                  出处核验
                </span>
                <span>
                  <img src="icons/feature-backlink.png" alt="" aria-hidden="true" />
                  回溯笔记
                </span>
              </div>
            </div>
            <div className="suggestions">
              {['解释这一页的核心概念', '这一页有哪些容易混淆的地方', '帮我总结本页要点'].map((question) => (
                <button key={question} type="button" disabled={!activeFile || !!blocked} onClick={() => void sendQuestion(question)}>
                  {question}
                </button>
              ))}
            </div>
          </div>
        ) : (
          thread.map((message) => (
            <Fragment key={message.id}>
              <Message message={message} />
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

      <div className="composer">
        {blocked ? <p className="hint" role="status">{blocked}</p> : null}
        {((scope === 'file' && extraSources) || selection || (workspace.attachPageImage && isPdfMode(activeFile) && supportsImage(active?.model))) ? (
          <div className="ctx-row">
            {scope === 'file' && extraSources ? (
              <span className="ctx-chip is-subtle">
                本次参考 {scopedFileIds.length} 份资料、{scopedNoteIds.length} 篇笔记
              </span>
            ) : null}
            {selection ? (
              <span className="ctx-chip" title={selection.text}>
                第 {page} 页 · 选中 {selection.text.length} 字
                <button type="button" aria-label="移除选中内容" onClick={() => setSelection(null)}>
                  ✕
                </button>
              </span>
            ) : null}
            {workspace.attachPageImage && isPdfMode(activeFile) && supportsImage(active?.model) ? (
              <span className="ctx-chip is-subtle">
                已附第 {page} 页截图
                <button type="button" aria-label="取消附带截图" onClick={() => setAttachPageImage(false)}>
                  ✕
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
            placeholder={activeFile ? `针对第 ${page} 页提问` : '先打开一份资料'}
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
                    aria-label="更多提问选项"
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
                        <span className="cmenu-arrow" aria-hidden="true">›</span>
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
                            <span className="cmenu-check-slot">{activeItem ? <IconCheck /> : null}</span>
                            <span className="cmenu-text">
                              <span className="cmenu-title">{SCOPE_LABEL[item]}</span>
                              <span className="cmenu-sub">{SCOPE_DESC[item]}</span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </PopoverSubmenu>

                  {activeFile && activeSession ? (() => {
                    const sameCourseFiles = files.filter((f) => (f.courseId ?? null) === (activeFile.courseId ?? null))
                    const sameCourseNotes = notes.filter((n) => (n.courseId ?? null) === (activeFile.courseId ?? null) || n.id === workspace.activeNoteId)
                    const includeAnnotations = activeSession.includeAnnotations ?? true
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
                            <span className="cmenu-arrow" aria-hidden="true">›</span>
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
                                <span className="cmenu-check-slot">{checked ? <IconCheck /> : null}</span>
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
                                    <span className="cmenu-check-slot">{checked ? <IconCheck /> : null}</span>
                                    <span className="cmenu-name">{n.title || '未命名笔记'}</span>
                                  </button>
                                )
                              })}
                            </>
                          ) : null}
                          <div className="menu-sep" />
                          <button
                            type="button"
                            className={`cmenu-check-row is-compact${includeAnnotations ? ' is-selected' : ''}`}
                            onClick={() => setSessionIncludeAnnotations(activeSession.id, !includeAnnotations)}
                          >
                            <span className="cmenu-check-slot">{includeAnnotations ? <IconCheck /> : null}</span>
                            <span className="cmenu-name">附带当前页批注</span>
                          </button>
                        </div>
                      </PopoverSubmenu>
                    )
                  })() : null}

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
                    <span className="cmenu-right-check">{enableWebSearch && modelSupportsWebSearch ? <IconCheck /> : null}</span>
                  </button>

                  {isPdfMode(activeFile) && supportsImage(active?.model) ? (
                    <button
                      type="button"
                      className={`cmenu-row${workspace.attachPageImage ? ' is-selected' : ''}`}
                      onMouseEnter={scheduleSubClose}
                      onClick={() => setAttachPageImage(!workspace.attachPageImage)}
                    >
                      <span className="cmenu-icon"><IconImage /></span>
                      <span className="cmenu-label">附本页截图</span>
                      <span className="cmenu-right-check">{workspace.attachPageImage ? <IconCheck /> : null}</span>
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
                trigger={() => (
                  <span
                    className="composer-model-btn"
                    title={active ? `${active.connection.name} · ${active.model.displayName}` : '选择模型'}
                  >
                    <span className="composer-model-name">
                      {active ? active.model.displayName : '选择模型'}
                    </span>
                    {effortShort ? <span className="composer-model-effort">{effortShort}</span> : null}
                    <span className="composer-model-caret" aria-hidden="true">▾</span>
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
                    className="model-refresh-btn"
                    data-keep-open="true"
                    aria-busy={refreshingModels}
                    disabled={refreshingModels}
                    title="更新模型列表"
                    onClick={() => void refreshAllReadyModels()}
                  >
                    {refreshingModels ? '更新中…' : '↻ 更新'}
                  </button>
                </div>
              </Popover>

              <Popover
                align="right"
                width={276}
                trigger={() => (
                  <span
                    className="ctx-ring-btn"
                    title={`上下文占用 ${Math.round(liveRatio * 100)}%`}
                    aria-label={`查看上下文详情，当前占用 ${Math.round(liveRatio * 100)}%`}
                  >
                    <ContextRing ratio={liveRatio} warn={liveRatio >= 0.78} />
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
                        <button type="button" className="link" onClick={() => setSummaryExpanded((v) => !v)}>
                          {summaryExpanded ? '收起早期摘要 ▴' : '查看早期摘要 ▾'}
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
                      <span className="cmenu-check-slot">{autoCompact ? <IconCheck /> : null}</span>
                      <span className="cmenu-name">长对话自动压缩</span>
                    </button>
                    {modelSupportsTools ? (
                      <button
                        type="button"
                        className={`cmenu-check-row is-compact${enableStudyTools ? ' is-selected' : ''}`}
                        onClick={() => setEnableStudyTools(!enableStudyTools)}
                      >
                        <span className="cmenu-check-slot">{enableStudyTools ? <IconCheck /> : null}</span>
                        <span className="cmenu-name">超长资料自动翻页</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              </Popover>

              {streaming ? (
                <button
                  type="button"
                  className="composer-send-btn is-stop"
                  title="停止生成"
                  aria-label="停止生成"
                  onClick={stopAnswer}
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                    <rect x="2" y="2" width="8" height="8" rx="1.5" fill="currentColor" />
                  </svg>
                </button>
              ) : (
                <button
                  type="button"
                  className="composer-send-btn"
                  title="发送"
                  aria-label="发送"
                  disabled={!input.trim() || !activeFile || !!blocked}
                  onClick={send}
                >
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M8 12.5V3.5M4 7.2 8 3.2l4 4" />
                  </svg>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      {/* >>> integration:note-capture-editing */}
      <CaptureDraftPanel />
      {/* <<< integration:note-capture-editing */}
    </section>
  )
}

function Message ({ message }: { message: ChatMessage }) {
  const files = useStore((s) => s.files)
  const openFile = useStore((s) => s.openFile)
  const setPage = useStore((s) => s.setPage)
  const focusOn = useStore((s) => s.focusOn)
  const setReaderPanel = useStore((s) => s.setReaderPanel)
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
    rootRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [focused, messageFocus?.nonce])
  // <<< integration:unified-content-index

  const isUser = message.role === 'user'
  const citations = message.citations ?? []
  const docRegistry = message.docRegistry ?? []
  const toolTrace = message.toolTrace ?? []
  const webSources = message.webSources ?? []
  const inlineRefs = Array.from(message.content.matchAll(/\[\[\s*(?:([dD]\d+)\s*[:：]\s*)?p\s*(\d+)\s*\]\]/gi)).map((match) => ({
    docKey: match[1]?.toUpperCase(),
    page: Number(match[2])
  }))
  const unverified = inlineRefs.filter(({ docKey, page }) => !citations.some((citation) => (
    citation.verified &&
    citation.page === page &&
    (!docKey || citation.docKey?.toUpperCase() === docKey)
  ))).length

  const openCitation = async (page: number, fileIdHint?: string | null, docKeyHint?: string | null) => {
    const normalizedKey = docKeyHint?.toUpperCase()
    const citation = normalizedKey
      ? citations.find((item) => item.page === page && (item.docKey?.toUpperCase() === normalizedKey || (fileIdHint && item.fileId === fileIdHint)))
      : citations.find((item) => item.page === page && (!fileIdHint || item.fileId === fileIdHint)) ??
        citations.find((item) => item.page === page)
    const registryFileId = normalizedKey
      ? docRegistry.find((d) => d.docKey.toUpperCase() === normalizedKey)?.fileId
      : undefined
    const targetFileId = fileIdHint || citation?.fileId || registryFileId || message.fileId
    if (!targetFileId) return
    const file = files.find((item) => item.id === targetFileId)
    if (!file) {
      notify('来源资料已不在资料库中', 'error')
      return
    }
    if (!citation?.verified) notify(`第 ${page} 页没有可核实的原文摘录`)
    await openFile(file.id)
    setPage(file.id, page)
    setReaderPanel('doc')
    focusOn(file.id, page, citation?.quote ?? '')
  }

  const onClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const chip = (event.target as HTMLElement).closest('button.cite')
    if (chip) {
      void openCitation(
        Number(chip.getAttribute('data-page')),
        chip.getAttribute('data-file-id'),
        chip.getAttribute('data-doc')
      )
    }
  }

  // >>> integration:note-capture-editing
  // Selecting part of an answer only prepares a draft; nothing is written yet.
  const onBodyMouseUp = () => {
    const text = window.getSelection()?.toString().trim() ?? ''
    setSelectedText(text)
  }

  const startDraft = async (raw: string) => {
    const text = stripCiteLines(raw).trim()
    if (!text) {
      notify('先选择回答中的一段内容', 'error')
      return
    }
    const state = useStore.getState()
    const targetId = captureTargetNoteId(state.notes, state.workspace.activeNoteId, useNoteUi.getState().lastTargetNoteId)
    if (!targetId) {
      notify('先新建一份笔记', 'error')
      return
    }
    const conversation = await state.ensureResource({ kind: 'conversation', sourceId: message.sessionId, title: 'AI 学习会话' })
    const candidates: NoteSourceCandidate[] = [{
      resourceId: conversation.id,
      selector: { type: 'message', messageId: message.id, quote: { exact: stripCiteMarkers(text) } },
      relation: 'derived_from',
      selected: true
    }]
    const fallbackFile = state.files.find((item) => item.id === message.fileId)
    const docKeyToResourceId: Record<string, string | undefined> = {}
    const registryByFile = new Map(docRegistry.map((entry) => [entry.fileId, entry.docKey]))
    for (const citation of citations.filter((item) => item.verified)) {
      const targetFile = (citation.fileId ? state.files.find((item) => item.id === citation.fileId) : undefined) ?? fallbackFile
      if (!targetFile) continue
      const resource = await state.ensureResource({ kind: 'document', sourceId: targetFile.id, title: targetFile.name })
      const key = citation.docKey?.toUpperCase() ?? registryByFile.get(targetFile.id)?.toUpperCase()
      if (key) docKeyToResourceId[key] = resource.id
      candidates.push({
        resourceId: resource.id,
        selector: { type: 'document-text', page: citation.page, quote: { exact: citation.quote } },
        relation: 'derived_from',
        selected: true
      })
    }
    useNoteUi.getState().openDraft({
      id: uid(),
      targetNoteId: targetId,
      content: text,
      placement: capturePlacement(state.notePositions[targetId], state.noteBlocks[targetId] ?? []),
      sourceCandidates: candidates,
      docKeyToResourceId: Object.keys(docKeyToResourceId).length > 0 ? docKeyToResourceId : undefined,
      createdAt: Date.now()
    })
  }
  // <<< integration:note-capture-editing

  return (
    // >>> integration:unified-content-index
    <div ref={rootRef} className={`msg msg-${message.role}${focused ? ' is-focused' : ''}`}>
      <div className="msg-head">
        {isUser ? null : <span className="msg-who">{`${message.providerName ?? 'AI'}${message.model ? ` · ${message.model}` : ''}`}</span>}
        {message.contextLabel ? <span className="msg-context">{message.contextLabel}</span> : null}
      </div>
      {!isUser && message.reasoning ? (
        <div className="reasoning-box">
          <button
            type="button"
            className="reasoning-toggle"
            onClick={() => setReasoningOpen((v) => !v)}
          >
            <span>{message.status === 'streaming' && !message.content ? '正在思考…' : '思考过程'}</span>
            <span aria-hidden="true">{reasoningOpen ? '▴' : '▾'}</span>
          </button>
          {reasoningOpen ? <div className="reasoning-body">{message.reasoning}</div> : null}
        </div>
      ) : null}
      {!isUser && toolTrace.length > 0 ? (
        <div className="tool-trace">
          <button
            type="button"
            className="tool-trace-toggle"
            onClick={() => setTraceOpen((v) => !v)}
          >
            <span>
              {toolTrace.some((t) => t.status === 'running')
                ? `正在查阅资料：${toolTrace[toolTrace.length - 1]?.label}`
                : `已自主查阅 ${toolTrace.length} 处资料`}
            </span>
            <span aria-hidden="true">{traceOpen ? '▴' : '▾'}</span>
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
      {message.content ? (
        <div
          className="msg-body"
          onClick={onClick}
          // >>> integration:note-capture-editing
          onMouseUp={onBodyMouseUp}
          // <<< integration:note-capture-editing
          dangerouslySetInnerHTML={{ __html: renderAnswer(message.content, citations, docRegistry) }}
        />
      ) : message.status === 'streaming' ? (
        <div className="msg-body msg-thinking">
          {toolTrace.some((t) => t.status === 'running')
            ? (() => {
                const running = toolTrace[toolTrace.length - 1]
                if (running?.tool === 'web_search') return '正在联网搜索参考资料…'
                if (running?.tool === 'read_webpage') return '正在阅读网页正文…'
                return '正在翻阅相关页面…'
              })()
            : '正在阅读资料…'}
        </div>
      ) : null}
      {!isUser && webSources.length > 0 ? (
        <div className="web-sources">
          <button
            type="button"
            className="web-sources-toggle"
            onClick={() => setWebSourcesOpen((v) => !v)}
          >
            <span>参考网页（{webSources.length}）</span>
            <span aria-hidden="true">{webSourcesOpen ? '▴' : '▾'}</span>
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
                  {src.siteName || src.title} ↗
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
      {message.status === 'error' ? <p className="msg-error">{message.error}</p> : null}
      {message.status === 'stopped' ? <p className="msg-note">已停止生成</p> : null}
      {!isUser && message.status === 'done' ? (
        <div className="msg-foot">
          {/* >>> integration:note-capture-editing */}
          <button type="button" className="link" onClick={() => void startDraft(selectedText || message.content)}>
            {selectedText ? '整理选中片段到笔记' : '整理到笔记'}
          </button>
          <button
            type="button"
            className="link"
            onClick={() => {
              const state = useStore.getState()
              const session = state.sessions.find((item) => item.id === message.sessionId)
              const noteId = state.createNote(
                session?.title ?? '会话笔记',
                session?.courseId ?? null,
                { sessionId: message.sessionId, fileId: message.fileId, page: message.page }
              )
              useNoteUi.getState().setTargetNote(noteId)
              state.insertAnswerToNote(message.id)
            }}
          >
            存为新笔记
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
              void navigator.clipboard.writeText(stripCiteMarkers(message.content))
              notify('已复制回答')
            }}
          >
            复制
          </button>
          {unverified > 0 ? <span className="msg-warn">{unverified} 处引用未能核实</span> : null}
        </div>
      ) : null}
      {!isUser && message.status === 'done' ? <MessageBacklinks messageId={message.id} /> : null}
    </div>
    // <<< integration:unified-content-index
  )
}

function MessageBacklinks ({ messageId }: { messageId: string }) {
  const files = useStore((s) => s.files)
  const sessions = useStore((s) => s.sessions)
  const messages = useStore((s) => s.messages)
  const notes = useStore((s) => s.notes)
  const annotations = useStore((s) => s.annotations)
  const resources = useStore((s) => s.resources)
  const anchors = useStore((s) => s.anchors)
  const links = useStore((s) => s.links)
  const selectNote = useStore((s) => s.selectNote)

  const linked = notesLinkedToMessage(messageId, { files, sessions, messages, notes, annotations, resources, anchors, links })
  if (linked.length === 0) return null

  return (
    <div className="msg-note-links">
      {linked.map((item) => (
        <button
          key={item.linkId}
          type="button"
          className="msg-note-chip"
          title="点击定位到关联笔记段落"
          onClick={() => {
            selectNote(item.noteId)
            useNoteUi.getState().requestFocus(item.noteId, item.blockId ? 'block' : 'end', item.blockId)
          }}
        >
          已收入《{item.title}》↗
        </button>
      ))}
    </div>
  )
}
