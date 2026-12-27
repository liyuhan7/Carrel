import { useStore } from '../../store'
import { formatTime } from '../../lib/format'
import { Popover } from '../../components/Popover'
import { openNoteAt } from '../../notes/openNote'
import type { AnnotationTurn, ReaderBacklink } from '../backlinks'
import '../backlinks.css'

export function BacklinkRows ({ rows, onOpen }: { rows: ReaderBacklink[]; onOpen?: () => void }) {
  if (!rows.length) return null
  return (
    <div className="reader-backlinks">
      {rows.map(row => (
        <button type="button" key={row.noteId + ':' + row.linkId} data-note-id={row.noteId}
          data-note-block-id={row.blockId} onClick={() => { openNoteAt(row.noteId, row.blockId); onOpen?.() }}>
          <strong>↗ {row.title}</strong>
          {row.page && <small>第 {row.page} 页</small>}
          {(row.quote || row.excerpt) && <span>{row.quote || row.excerpt}</span>}
        </button>
      ))}
    </div>
  )
}

export function DocumentBacklinks ({ rows, page }: { rows: ReaderBacklink[]; page: number }) {
  const here = rows.filter(row => row.page === page)
  const others = rows.filter(row => row.page !== page)
  return (
    <Popover width={318} align="right" dismissOnClick trigger={() => (
      <span className="link reader-related-trigger">
        关联笔记 {new Set(rows.map(row => row.noteId)).size}
      </span>
    )}>
      <div className="reader-links-menu">
        {!rows.length && <p>选中原文或打开批注，加入笔记并保留来源后，可在这里返回对应段落。</p>}
        {here.length > 0 && <h4>本页 · {here.length} 处</h4>}
        <BacklinkRows rows={here} />
        {others.length > 0 && <h4>这份资料的其他引用</h4>}
        <BacklinkRows rows={others} />
      </div>
    </Popover>
  )
}

export function AnnotationAnswers ({ rows, onOpen }: { rows: AnnotationTurn[]; onOpen: () => void }) {
  const open = async ({ sessionId, messageId }: AnnotationTurn) => {
    const state = useStore.getState()
    if (state.workspace.activeSessionId !== sessionId) await state.selectSession(sessionId, true)
    const current = useStore.getState()
    if (current.workspace.activeSessionId !== sessionId || !current.messages.some(m => m.id === messageId)) {
      return current.notify('找不到这条回答，请检查会话是否仍然可用。')
    }
    current.focusMessage(messageId)
    onOpen()
  }
  return (
    <section className="annotation-related" aria-label="相关 AI 问答">
      <h4>相关 AI 问答（{rows.length}）</h4>
      {rows.length > 0 && <div className="reader-backlinks">
        {rows.map(row => (
          <button type="button" key={row.messageId} title={row.question} onClick={() => void open(row)}>
            <strong>↗ {row.question}</strong>
            <small>{formatTime(row.createdAt)}</small>
          </button>
        ))}
      </div>}
    </section>
  )
}

function excerpt (row: ReaderBacklink) {
  return row.excerpt?.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[[^\]]+\]\(csref:[^)]+\)/g, '')
    .replace(/^\s*(?:[-+*]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__|~~|\x60)(.*?)\1/g, '$2').replace(/\x60([^\x60]+)\x60/g, '$1')
    .replace(/^[>#*\s]+/, '').replace(/\s+([。！？；，])/g, '$1').replace(/\s+/g, ' ').trim() || '查看来源所在段落'
}

export function AnnotationNotes ({ rows, onOpen }: { rows: ReaderBacklink[]; onOpen: () => void }) {
  return (
    <section className="annotation-related" aria-label="相关笔记">
      <h4>相关笔记（{rows.length} 处）</h4>
      {rows.length > 0 && <div className="reader-backlinks">
        {rows.map(row => (
          <button type="button" key={row.linkId} data-note-id={row.noteId} data-note-block-id={row.blockId}
            onClick={() => { openNoteAt(row.noteId, row.blockId); onOpen() }}>
            <strong>↗ {row.title}</strong>
            <small>{row.viaAnswer ? '通过回答整理' : '直接摘录'}</small>
            <span>{row.passage ? '第 ' + row.passage + ' 段 · ' : ''}{excerpt(row)}</span>
          </button>
        ))}
      </div>}
    </section>
  )
}
