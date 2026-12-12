import { Fragment, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { useStore } from '../store'
import { draftKey, isSendShortcut } from '../courses/conversation'
import type { ChatMessage, ContextScope } from '../types'
import { activeRoute, authReady, modelOptions, supportsImage } from '../lib/providers'
import { isPdfMode } from '../lib/office'
import { renderAnswer } from '../lib/markdown'
import { scrollWithinPane } from '../lib/domPreview'
import { Popover } from './Popover'
import { IconChevronRight, IconPlus } from './Icons'
import { courseNameOf } from './CourseSelect'
// >>> integration:note-capture-editing
import { formatTime, uid } from '../lib/format'
import { capturePlacement, captureTargetNoteId, stripCiteMarkers } from '../notes/capture'
import { CaptureDraftPanel } from '../notes/CaptureDraftPanel'
import { useNoteUi } from '../notes/ui'
import type { NoteSourceCandidate } from '../notes/contracts'
// <<< integration:note-capture-editing

const SCOPE_LABEL: Record<ContextScope, string> = {
  selection: '选中内容 + 当前页',
  page: '当前页',
  file: '当前文件'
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
  const workspace = useStore((s) => s.workspace)
  const files = useStore((s) => s.files)
  const sessions = useStore((s) => s.sessions)
  const courses = useStore((s) => s.courses)
  const selection = useStore((s) => s.selection)
  const composerFocus = useStore((s) => s.composerFocus)
  const messageFocus = useStore((s) => s.messageFocus)
  const sendQuestion = useStore((s) => s.sendQuestion)
  const stopAnswer = useStore((s) => s.stopAnswer)
  const newSession = useStore((s) => s.newSession)
  const selectSession = useStore((s) => s.selectSession)
  const setContextScope = useStore((s) => s.setContextScope)
  const setActiveModel = useStore((s) => s.setActiveModel)
  const setAttachPageImage = useStore((s) => s.setAttachPageImage)
  const setSelection = useStore((s) => s.setSelection)
  const openSettings = useStore((s) => s.openSettings)

  const input = useStore((s) => s.questionDrafts[draftKey(s.workspace)] ?? '')
  const setInput = useStore((s) => s.setQuestionDraft)
  const [sessionQuery, setSessionQuery] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const followEnd = useRef(true)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const activeFile = files.find((file) => file.id === workspace.activeTab)
  const page = activeFile ? workspace.pages[activeFile.id] ?? 1 : 1
  const active = activeRoute(connections, activeModel)
  // Only configured services belong in the picker; the rest are set up from 设置 → 模型服务.
  const options = modelOptions(connections.filter((connection) => authReady(connection)))
  const scope = workspace.contextScope
  const activeSession = sessions.find((session) => session.id === workspace.activeSessionId)
  const readOnly = Boolean(activeSession && (activeSession.archivedAt || !activeFile || !activeSession.scopeFileIds.includes(activeFile.id)))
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

  useEffect(() => {
    if (!composerFocus) return
    if (collapsed) return onExpand()
    inputRef.current?.focus()
    useStore.setState({ composerFocus: 0 })
  }, [composerFocus, collapsed])

  useEffect(() => {
    if (messageFocus && collapsed) onExpand()
  }, [messageFocus])

  // A new turn starts at the bottom. While streaming, respect a reader
  // who scrolled up, even when the next chunk is taller than the viewport.
  useLayoutEffect(() => {
    followEnd.current = true
  }, [last?.id, collapsed])

  useLayoutEffect(() => {
    const list = listRef.current
    if (list && followEnd.current) list.scrollTop = list.scrollHeight
  }, [last?.id, last?.content, last?.status, collapsed])

  useLayoutEffect(() => {
    const area = inputRef.current
    if (!area) return
    area.style.height = 'auto'
    if (input) area.style.height = `${Math.min(150, area.scrollHeight)}px`
  }, [input, collapsed])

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
        <Popover
          align="right"
          width={300}
          trigger={() => (
            <span className="model-chip">
              {active ? `${active.connection.name} · ${active.model.displayName}` : '选择模型'}
            </span>
          )}
        >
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
          <button type="button" className="menu-item" onClick={() => openSettings()}>
            管理模型服务…
          </button>
        </Popover>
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

      <div
        className="chat"
        ref={listRef}
        onScroll={({ currentTarget: list }) => {
          followEnd.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48
        }}
      >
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
                <button key={question} type="button" disabled={!activeFile || readOnly || !!streaming} onClick={() => void sendQuestion(question)}>
                  {question}
                </button>
              ))}
            </div>
          </div>
        ) : (
          thread.map((message) => <Message key={message.id} message={message} />)
        )}
      </div>

      <div className="composer">
        {selection && activeFile && selection.fileId === activeFile.id ? (
          <div className="ctx-row">
            <span className="ctx-chip">
              第 {selection.page} 页 · 选中 {selection.text.length} 字
              <button type="button" aria-label="移除选中内容" onClick={() => setSelection(null)}>
                ✕
              </button>
            </span>
          </div>
        ) : null}
        <div className="composer-box">
          <textarea
            ref={inputRef}
            rows={2}
            value={input}
            disabled={!activeFile || readOnly}
            aria-label="输入问题"
            placeholder={readOnly ? '此会话只读，请新建会话后提问' : activeFile ? `针对第 ${page} 页提问` : '先打开一份资料'}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (isSendShortcut(event.nativeEvent)) {
                event.preventDefault()
                void sendQuestion()
              }
            }}
          />
          <div className="composer-foot">
            <div className="composer-meta">
              {isPdfMode(activeFile) && supportsImage(active?.model) ? (
                <label className="image-toggle">
                  <input
                    type="checkbox"
                    checked={workspace.attachPageImage}
                    onChange={(event) => setAttachPageImage(event.target.checked)}
                  />
                  附本页截图
                </label>
              ) : null}
              <Popover
                align="left"
                width={230}
                trigger={() => (
                  <span
                    className="scope-btn"
                    title={activeFile ? `当前上下文：${activeFile.name} · 第 ${page} 页` : '选择上下文范围'}
                  >
                    {activeFile ? `第 ${page} 页 · ${SCOPE_LABEL[scope]} ▾` : `${SCOPE_LABEL[scope]} ▾`}
                  </span>
                )}
              >
                {(['selection', 'page', 'file'] as ContextScope[]).map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={`menu-item${scope === item ? ' is-active' : ''}`}
                    onClick={() => setContextScope(item)}
                  >
                    <span className="menu-name">{SCOPE_LABEL[item]}</span>
                    {scope === item ? <span className="menu-check">✓</span> : null}
                  </button>
                ))}
              </Popover>
            </div>
            {streaming && streaming.sessionId !== workspace.activeSessionId ? (
              <button type="button" className="btn btn-small" disabled>其他会话生成中</button>
            ) : streaming ? (
              <button type="button" className="btn btn-small" onClick={stopAnswer}>
                停止生成
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-small" disabled={!input.trim() || !activeFile || readOnly} onClick={() => void sendQuestion()}>
                发送
              </button>
            )}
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
  const openDocument = useStore((s) => s.openDocument)
  // >>> integration:note-capture-editing
  const [selectedText, setSelectedText] = useState('')
  // <<< integration:note-capture-editing
  const notify = useStore((s) => s.notify)
  // >>> integration:unified-content-index
  const messageFocus = useStore((s) => s.messageFocus)
  const rootRef = useRef<HTMLDivElement>(null)
  const focused = messageFocus?.messageId === message.id
  useEffect(() => {
    if (!focused) return
    if (rootRef.current) scrollWithinPane(rootRef.current)
  }, [focused, messageFocus?.nonce])
  // <<< integration:unified-content-index

  const isUser = message.role === 'user'
  const citations = message.citations ?? []
  const inlinePages = Array.from(message.content.matchAll(/\[\[\s*p\s*(\d+)\s*\]\]/gi)).map((match) => Number(match[1]))
  const unverified = inlinePages.filter((page) => !citations.some((citation) => citation.page === page && citation.verified)).length

  const openCitation = async (page: number) => {
    if (!message.fileId) return
    const citation = citations.find((item) => item.page === page)
    try {
      await openDocument(message.fileId, { page, quote: citation?.quote })
      if (!citation?.verified) notify(`第 ${page} 页没有可核实的原文摘录`)
    } catch (error) {
      notify((error as Error).message, 'error')
    }
  }

  const onClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const chip = (event.target as HTMLElement).closest('button.cite')
    if (chip) void openCitation(Number(chip.getAttribute('data-page')))
  }

  // >>> integration:note-capture-editing
  // Selecting part of an answer only prepares a draft; nothing is written yet.
  const onBodyMouseUp = () => {
    const text = window.getSelection()?.toString().trim() ?? ''
    setSelectedText(text)
  }

  const startDraft = async (raw: string) => {
    const text = stripCiteMarkers(raw)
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
      selector: { type: 'message', messageId: message.id, quote: { exact: text } },
      relation: 'derived_from',
      selected: true
    }]
    const file = state.files.find((item) => item.id === message.fileId)
    for (const citation of citations.filter((item) => item.verified)) {
      if (!file) break
      const resource = await state.ensureResource({ kind: 'document', sourceId: file.id, title: file.name })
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
      {message.content ? (
        <div
          className="msg-body"
          onClick={onClick}
          // >>> integration:note-capture-editing
          onMouseUp={onBodyMouseUp}
          // <<< integration:note-capture-editing
          dangerouslySetInnerHTML={{ __html: renderAnswer(message.content, citations) }}
        />
      ) : message.status === 'streaming' ? (
        <div className="msg-body msg-thinking">正在阅读资料…</div>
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
    </div>
    // <<< integration:unified-content-index
  )
}
