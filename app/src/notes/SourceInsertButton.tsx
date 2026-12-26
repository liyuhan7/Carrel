// "插入来源" entry for notes: supports Reader (selection/page/annotations),
// AI Chat answers (conversation link), and Note-to-Note interlinking.

import { useEffect, useRef, useState } from 'react'
import { textCache, useStore } from '../store'
import { truncate } from '../lib/format'
import { useNoteUi, type CaptureSourceInput } from './ui'
import { stripCiteMarkers } from './capture'
import './notes.css'

export function SourceInsertButton ({
  label = '插入来源',
  align = 'left',
  openSignal = 0,
  noteId,
  onInsertRef
}: {
  label?: string
  align?: 'left' | 'right'
  openSignal?: number
  noteId?: string
  onInsertRef?: (linkId: string, label: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [section, setSection] = useState<'reader' | 'chat' | 'note'>('reader')
  const wrapRef = useRef<HTMLDivElement>(null)
  const selection = useStore((s) => s.selection)
  const files = useStore((s) => s.files)
  const notes = useStore((s) => s.notes)
  const sessions = useStore((s) => s.sessions)
  const messages = useStore((s) => s.messages)
  const annotations = useStore((s) => s.annotations)
  const workspace = useStore((s) => s.workspace)
  const openCapture = useNoteUi((s) => s.openCapture)
  const createNoteLink = useStore((s) => s.createNoteLink)
  const createMessageLink = useStore((s) => s.createMessageLink)
  const notify = useStore((s) => s.notify)

  const previousSignal = useRef(openSignal)
  useEffect(() => {
    if (openSignal !== previousSignal.current && openSignal > 0) setOpen(true)
    previousSignal.current = openSignal
  }, [openSignal])

  const activeFile = files.find((file) => file.id === workspace.activeTab)
  const page = activeFile ? workspace.pages[activeFile.id] ?? 1 : 1
  const pageText = activeFile ? (textCache.get(activeFile.id)?.[page - 1] ?? '').trim() : ''
  const resources = useStore((s) => s.resources)
  const anchorService = useStore((s) => s.anchorService)
  const recent = annotations
    .map((item) => {
      const anchor = anchorService.getAnchor(item.anchorId)
      const resource = anchor ? resources[anchor.resourceId] : undefined
      if (!anchor || !resource || resource.kind !== 'document' || resource.sourceId !== activeFile?.id) return null
      const selector = anchor.accepted.selector
      if (selector.type !== 'document-text' && selector.type !== 'document-region') return null
      const base = { resourceId: resource.id, revision: anchor.accepted.revision }
      const text = selector.type === 'document-text' ? selector.quote.exact : item.body || (selector.point ? '页面位置批注' : '框选截图')
      const draft = selector.type === 'document-text'
        ? { textAnchor: { ...base, kind: 'text' as const, text, selector: { ...selector, annotationId: item.id } } }
        : { region: { ...base, kind: 'region' as const, selector: { ...selector, annotationId: item.id } } }
      return { id: item.id, page: selector.page, text, draft, updatedAt: item.updatedAt }
    })
    .filter(item => item !== null)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5)
  const selectionFile = selection ? files.find((file) => file.id === selection.fileId) : undefined

  const targetNoteId = noteId || workspace.activeNoteId || notes[0]?.id
  const otherNotes = notes
    .filter((n) => n.id !== targetNoteId)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 12)

  const recentAnswers = messages
    .filter((m) => m.role === 'assistant' && m.status === 'done' && m.content.trim())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 8)

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const choose = (source: CaptureSourceInput) => {
    openCapture(source)
    setOpen(false)
  }

  const linkNote = async (toId: string) => {
    if (!targetNoteId) return
    try {
      const created = await createNoteLink(targetNoteId, toId)
      onInsertRef?.(created.linkId, created.label)
      setOpen(false)
    } catch (err) {
      notify((err as Error).message || '建立笔记互链失败', 'error')
    }
  }

  const linkMessage = async (sessionId: string, messageId: string, content: string) => {
    if (!targetNoteId) return
    try {
      const clean = stripCiteMarkers(content)
      const created = await createMessageLink(targetNoteId, sessionId, messageId, clean)
      onInsertRef?.(created.linkId, created.label)
      setOpen(false)
    } catch (err) {
      notify((err as Error).message || '插入回答链接失败', 'error')
    }
  }

  return (
    <div className="popover-wrap" ref={wrapRef}>
      <button
        type="button"
        className="btn btn-ghost btn-small"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
      >
        {label}
      </button>
      {open ? (
        <div className={`popover popover-${align}`} style={{ width: 310 }} role="menu">
          <div className="seg seg-small" style={{ margin: '4px 6px 8px' }} role="tablist">
            <button type="button" aria-pressed={section === 'reader'} onClick={() => setSection('reader')}>
              课件
            </button>
            <button type="button" aria-pressed={section === 'chat'} onClick={() => setSection('chat')}>
              聊天回答
            </button>
            <button type="button" aria-pressed={section === 'note'} onClick={() => setSection('note')}>
              互链笔记
            </button>
          </div>

          {section === 'reader' ? (
            <>
              <div className="note-source-group">
                <div className="note-source-label">阅读区选区</div>
                {selection && selectionFile ? (
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => choose({
                      fileId: selectionFile.id,
                      fileName: selectionFile.name,
                      page: selection.page,
                      text: selection.text,
                      region: selection.draft?.kind === 'region' ? selection.draft : undefined,
                      textAnchor: selection.draft?.kind === 'text' ? selection.draft : undefined
                    })}
                  >
                    <span className="menu-name">当前选区 · 第 {selection.page} 页</span>
                    <span className="menu-meta">{truncate(selection.text, 42)}</span>
                  </button>
                ) : (
                  <p className="note-source-empty">没有选区</p>
                )}
              </div>

              <div className="note-source-group">
                <div className="note-source-label">当前页</div>
                {activeFile && pageText ? (
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => choose({ fileId: activeFile.id, fileName: activeFile.name, page, text: pageText })}
                  >
                    <span className="menu-name">{activeFile.name} · 第 {page} 页</span>
                    <span className="menu-meta">{truncate(pageText, 42)}</span>
                  </button>
                ) : (
                  <p className="note-source-empty">没有可用的当前页文字</p>
                )}
              </div>

              <div className="note-source-group">
                <div className="note-source-label">最近标注</div>
                {recent.length > 0 ? (
                  recent.map((annotation) => (
                    <button
                      key={annotation.id}
                      type="button"
                      className="menu-item"
                      onClick={() => choose({
                        fileId: activeFile?.id ?? '',
                        fileName: activeFile?.name ?? '资料',
                        ...annotation.draft,
                        page: annotation.page,
                        text: annotation.text
                      })}
                    >
                      <span className="menu-name">第 {annotation.page} 页</span>
                      <span className="menu-meta">{truncate(annotation.text, 42)}</span>
                    </button>
                  ))
                ) : (
                  <p className="note-source-empty">这份资料还没有标注</p>
                )}
              </div>
            </>
          ) : null}

          {section === 'chat' ? (
            <div className="note-source-group">
              <div className="note-source-label">最近 AI 回答</div>
              {recentAnswers.length === 0 ? (
                <p className="note-source-empty">还没有可引用的 AI 回答</p>
              ) : (
                recentAnswers.map((msg) => {
                  const sess = sessions.find((s) => s.id === msg.sessionId)
                  const clean = stripCiteMarkers(msg.content)
                  return (
                    <button
                      key={msg.id}
                      type="button"
                      className="menu-item"
                      onClick={() => void linkMessage(msg.sessionId, msg.id, msg.content)}
                    >
                      <span className="menu-name">{sess?.title || 'AI 会话'}</span>
                      <span className="menu-meta">{truncate(clean, 44)}</span>
                    </button>
                  )
                })
              )}
            </div>
          ) : null}

          {section === 'note' ? (
            <div className="note-source-group">
              <div className="note-source-label">选择笔记建立双向互链（也可输入 [[ ）</div>
              {otherNotes.length === 0 ? (
                <p className="note-source-empty">没有其他笔记可关联</p>
              ) : (
                otherNotes.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="menu-item"
                    onClick={() => void linkNote(item.id)}
                  >
                    <span className="menu-name">{item.title || '未命名笔记'}</span>
                    <span className="menu-meta">建立互链</span>
                  </button>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
