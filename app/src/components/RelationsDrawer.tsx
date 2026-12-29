// Collapsible "关联脉络" drawer for Workspace:
// Unifies bidirectional relations across active Document, Sessions, and Notes
// (including note-to-note backlinks).

import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../store'
import { relationsForDocument, relationsForNote } from '../shared/services/relations'
import { formatTime, truncate } from '../lib/format'
import { IconClose, IconPenTool, IconPlus } from './Icons'
import { RenameSessionDialog } from './RenameSessionDialog'
import { useNoteUi } from '../notes/ui'
import { openNewNote } from '../notes/openNote'
import '../relations.css'

type DrawerTab = 'file' | 'note'

export function RelationsDrawer ({ open, onClose }: { open: boolean; onClose: () => void }) {
  const files = useStore((s) => s.files)
  const sessions = useStore((s) => s.sessions)
  const messages = useStore((s) => s.messages)
  const notes = useStore((s) => s.notes)
  const annotations = useStore((s) => s.annotations)
  const resources = useStore((s) => s.resources)
  const anchors = useStore((s) => s.anchors)
  const links = useStore((s) => s.links)
  const workspace = useStore((s) => s.workspace)
  const selectSession = useStore((s) => s.selectSession)
  const newSession = useStore((s) => s.newSession)
  const selectNote = useStore((s) => s.selectNote)
  const setReaderPanel = useStore((s) => s.setReaderPanel)
  const navigation = useStore((s) => s.navigation)
  const openFile = useStore((s) => s.openFile)
  const setPage = useStore((s) => s.setPage)
  const focusOn = useStore((s) => s.focusOn)
  const notify = useStore((s) => s.notify)

  const activeFile = files.find((f) => f.id === workspace.activeTab) ?? null
  const activeNote = notes.find((n) => n.id === workspace.activeNoteId)
  const [tab, setTab] = useState<DrawerTab>(() => (activeFile ? 'file' : 'note'))
  const [renamingSession, setRenamingSession] = useState<string | null>(null)
  const renameTarget = sessions.find((session) => session.id === renamingSession)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog:modal')) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const graph = useMemo(
    () => ({ files, sessions, messages, notes, annotations, resources, anchors, links }),
    [files, sessions, messages, notes, annotations, resources, anchors, links]
  )

  const docRel = useMemo(
    () => (activeFile ? relationsForDocument(activeFile.id, graph) : null),
    [activeFile, graph]
  )
  const noteRel = useMemo(
    () => (activeNote ? relationsForNote(activeNote.id, graph) : null),
    [activeNote, graph]
  )

  if (!open) return null

  const openLinkedNote = (noteId: string, blockId?: string) => {
    selectNote(noteId)
    useNoteUi.getState().requestFocus(noteId, blockId ? 'block' : 'end', blockId)
  }

  const openOutgoing = async (item: NonNullable<typeof noteRel>['outgoing'][number]) => {
    try {
      if (links[item.linkId]) {
        await navigation.navigateToLink(item.linkId)
        return
      }
      if (item.targetKind === 'document') {
        await openFile(item.targetSourceId)
        if (item.page) setPage(item.targetSourceId, item.page)
        if (item.quote) focusOn(item.targetSourceId, item.page ?? 1, item.quote)
      } else if (item.targetKind === 'note') {
        openLinkedNote(item.targetSourceId, item.blockId)
      }
    } catch (err) {
      notify((err as Error).message || '无法跳转到来源', 'error')
    }
  }

  return (
    <div className="rel-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      {renameTarget && (
        <RenameSessionDialog session={renameTarget} onClose={() => setRenamingSession(null)} />
      )}
      <aside className="rel-drawer" role="dialog" aria-label="关联脉络">
        <div className="rel-head">
          <div className="rel-head-title">
            <h3>关联脉络</h3>
            <div className="seg seg-small" role="tablist">
              <button type="button" role="tab" aria-pressed={tab === 'file'} onClick={() => setTab('file')}>
                当前资料
              </button>
              <button type="button" role="tab" aria-pressed={tab === 'note'} onClick={() => setTab('note')}>
                当前笔记
              </button>
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭关联脉络" title="关闭关联脉络" onClick={onClose}>
            <IconClose />
          </button>
        </div>

        <div className="rel-body">
          {tab === 'file' ? (
            !activeFile || !docRel ? (
              <p className="rel-empty">当前没有打开的资料。</p>
            ) : (
              <>
                <div className="rel-context-chip">{activeFile.name}</div>

                <section className="rel-section">
                  <div className="rel-sec-head">
                    <span>关联会话 ({docRel.sessions.length})</span>
                    <button
                      type="button"
                      className="link rel-mini-act"
                      onClick={() => {
                        newSession()
                        onClose()
                      }}
                    >
                      <IconPlus size={12} /> 新建
                    </button>
                  </div>
                  {docRel.sessions.length === 0 ? (
                    <p className="rel-empty">这份资料还没有会话。</p>
                  ) : (
                    <div className="rel-list">
                      {docRel.sessions.map((s) => (
                        <div key={s.id} className="rel-item-row">
                          <button
                            type="button"
                            className={`rel-item${s.id === workspace.activeSessionId ? ' is-active' : ''}`}
                            onClick={() => {
                              void selectSession(s.id)
                              onClose()
                            }}
                          >
                            <div className="rel-item-main">
                              <span className="rel-item-title">{s.title}</span>
                              {s.scopeFileIds.length > 1 ? (
                                <span className="rel-badge">跨 {s.scopeFileIds.length} 份资料</span>
                              ) : null}
                            </div>
                            <span className="rel-item-meta">{formatTime(s.updatedAt)}</span>
                          </button>
                          <button
                            type="button"
                            className="rel-item-action"
                            title="重命名会话"
                            aria-label={`重命名会话 ${s.title}`}
                            aria-haspopup="dialog"
                            onClick={() => setRenamingSession(s.id)}
                          >
                            <IconPenTool size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rel-section">
                  <div className="rel-sec-head">
                    <span>引用本资料的笔记 ({docRel.notes.length})</span>
                    <button
                      type="button"
                      className="link rel-mini-act"
                      aria-haspopup="dialog"
                      aria-label="为当前资料新建笔记"
                      onClick={() => openNewNote({
                        title: `${activeFile.name.replace(/\.[^.]+$/, '')} · 笔记`,
                        courseId: activeFile.courseId,
                        origin: { fileId: activeFile.id, page: workspace.pages[activeFile.id] ?? 1 },
                        onCreated: onClose
                      })}
                    >
                      <IconPlus size={12} /> 新建
                    </button>
                  </div>
                  {docRel.notes.length === 0 ? (
                    <p className="rel-empty">还没有笔记引用这份资料。</p>
                  ) : (
                    <div className="rel-list">
                      {docRel.notes.map(({ note, items }) => (
                        <div key={note.id} className="rel-card">
                          <button
                            type="button"
                            className="rel-card-head"
                            onClick={() => {
                              openLinkedNote(note.id, items[0]?.blockId)
                              onClose()
                            }}
                          >
                            <span className="rel-item-title">{note.title || '未命名笔记'}</span>
                            <span className="rel-badge is-ochre">{items.length > 0 ? `${items.length} 处引用` : '同源笔记'}</span>
                          </button>
                          {items.slice(0, 3).map((it, idx) => (
                            <button
                              key={`${it.linkId ?? idx}`}
                              type="button"
                              className="rel-quote-row"
                              onClick={() => {
                                openLinkedNote(note.id, it.blockId)
                                onClose()
                              }}
                            >
                              {it.page ? <span className="rel-page-tag">p.{it.page}</span> : null}
                              <span className="rel-quote-text">{truncate(it.quote || '跳转至对应段落', 48)}</span>
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rel-section">
                  <div className="rel-sec-head">
                    <span>阅读批注 ({docRel.annotationCount})</span>
                    {docRel.annotationCount > 0 ? (
                      <button
                        type="button"
                        className="link rel-mini-act"
                        onClick={() => {
                          setReaderPanel('ann')
                          onClose()
                        }}
                      >
                        查看全部
                      </button>
                    ) : null}
                  </div>
                </section>
              </>
            )
          ) : (
            !activeNote || !noteRel ? (
              <p className="rel-empty">当前没有打开的笔记。</p>
            ) : (
              <>
                <div className="rel-context-chip">{activeNote.title || '未命名笔记'}</div>

                <section className="rel-section">
                  <div className="rel-sec-head">
                    <span>本文引用的来源 ({noteRel.outgoing.length})</span>
                  </div>
                  {noteRel.outgoing.length === 0 ? (
                    <p className="rel-empty">正文暂未链接课件、回答或其他笔记。</p>
                  ) : (
                    <div className="rel-list">
                      {noteRel.outgoing.map((item) => (
                        <button
                          key={item.linkId}
                          type="button"
                          className="rel-item"
                          onClick={() => {
                            void openOutgoing(item)
                            onClose()
                          }}
                        >
                          <div className="rel-item-main">
                            <span className={`rel-kind is-${item.targetKind}`}>
                              {item.targetKind === 'document' ? '课件' : item.targetKind === 'conversation' ? '回答' : '笔记'}
                            </span>
                            <span className="rel-item-title">{item.label}</span>
                          </div>
                          {item.quote ? <span className="rel-item-sub">{truncate(item.quote, 52)}</span> : null}
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rel-section">
                  <div className="rel-sec-head">
                    <span>反向引用 · 链接到本文 ({noteRel.backlinks.length})</span>
                  </div>
                  {noteRel.backlinks.length === 0 ? (
                    <p className="rel-empty">暂无其他笔记引用本篇；在笔记中输入 [[ 可建立互链。</p>
                  ) : (
                    <div className="rel-list">
                      {noteRel.backlinks.map((item) => (
                        <button
                          key={item.linkId}
                          type="button"
                          className="rel-item"
                          onClick={() => {
                            if (item.sourceKind === 'note') {
                              openLinkedNote(item.sourceId, item.blockId)
                            } else if (item.sourceKind === 'conversation') {
                              void selectSession(item.sourceId)
                            }
                            onClose()
                          }}
                        >
                          <div className="rel-item-main">
                            <span className="rel-kind is-note">反链</span>
                            <span className="rel-item-title">{item.title}</span>
                          </div>
                          {item.quote ? <span className="rel-item-sub">{truncate(item.quote, 48)}</span> : null}
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )
          )}
        </div>
      </aside>
    </div>
  )
}
