import { PALETTE, paletteColor } from '../palette'
// Popover for an existing annotation: comment, colour, edit,
// delete, ask AI and send to notes. Also lists overlapping annotations.

import { useEffect, useState } from 'react'
import { IconCheck, IconClose } from '../../components/Icons'
import type { AnnotationStyle, ResolvedAnnotation } from '../../shared/contracts/reader'
import { STATUS_HINT, STATUS_LABEL } from '../annotationResolve'
import { KIND_LABEL } from './AnnotationSidebar'
import { DoubtToggle } from './Doubts'


interface PopoverProps {
  x: number
  y: number
  items: ResolvedAnnotation[]
  index: number
  onSelect: (index: number) => void
  relatedContent: (item: ResolvedAnnotation) => React.ReactNode
  onClose: () => void
  onUpdate: (annotationId: string, changes: { body?: string; style?: AnnotationStyle }) => Promise<void>
  onRemove: (annotationId: string) => Promise<void>
  onAsk: (item: ResolvedAnnotation) => void
  onAddToNote: (item: ResolvedAnnotation) => void
}

export function AnnotationPopover (props: PopoverProps) {
  const item = props.items[props.index]
  // A new hit test can keep the first candidate while changing the active one.
  return item ? <AnnotationDetails key={item.annotation.id} {...props} item={item} /> : null
}

function AnnotationDetails ({
  item,
  x,
  y,
  items,
  index,
  onSelect,
  relatedContent,
  onClose,
  onUpdate,
  onRemove,
  onAsk,
  onAddToNote
}: PopoverProps & { item: ResolvedAnnotation }) {
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (editing) setEditing(false)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing, onClose])
  const annotation = item.annotation

  const left = typeof window === 'undefined' ? x : Math.max(8, Math.min(x, window.innerWidth - 340))
  const top = typeof window === 'undefined' ? y : Math.max(8, Math.min(y + 14, window.innerHeight * .42 - 12))

  const startEdit = () => {
    setBody(annotation.body ?? '')
    setEditing(true)
  }

  const save = async () => {
    setSaving(true)
    try {
      await onUpdate(annotation.id, { body })
      setEditing(false)
    } catch {
      // Validation message comes from the store; keep the editor open.
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="anno-popover" role="dialog" aria-label="标注详情" style={{ left, top, maxHeight: 'min(58vh, calc(100vh - ' + (top + 12) + 'px))' }}>
      <div className="anno-popover-head">
        <span className="ann-swatch" style={{ background: paletteColor(annotation.style.color) }} />
        <span className="anno-popover-kind">{KIND_LABEL[annotation.kind]}</span>
        {annotation.doubt && <span className={'doubt-tag is-' + annotation.doubt}>{annotation.doubt === 'open' ? '待解决' : '已解决'}</span>}
        {item.page ? <span className="anno-popover-page">第 {item.page} 页</span> : null}
        <span className="tool-spacer" />
        <button type="button" className="icon-btn" aria-label="关闭" title="关闭标注详情" onClick={onClose}>
          <IconClose />
        </button>
      </div>

      {items.length > 1 ? (
        <div className="anno-popover-candidates" role="group" aria-label="切换此处标注">
          <span className="muted">此处有 {items.length} 条标注</span>
          {items.map((candidate, candidateIndex) => (
            <button
              key={candidate.annotation.id}
              type="button"
              aria-pressed={candidateIndex === index}
              disabled={editing || saving}
              onClick={() => onSelect(candidateIndex)}
            >
              {KIND_LABEL[candidate.annotation.kind]} {candidateIndex + 1}
              {candidateIndex === index ? <IconCheck size={12} /> : null}
            </button>
          ))}
        </div>
      ) : null}

      {item.status !== 'ok' ? (
        <p className="anno-popover-status">{STATUS_LABEL[item.status]}：{STATUS_HINT[item.status]}</p>
      ) : null}

      {editing ? (
        <div className="anno-popover-editor">
          <textarea
            autoFocus
            rows={3}
            value={body}
            placeholder="批注正文（可留空）"
            onChange={(event) => setBody(event.target.value)}
          />
          <div className="anno-popover-row">
            {PALETTE.map((color) => (
              <button
                key={color}
                type="button"
                className={`ann-color${paletteColor(annotation.style.color) === color ? ' is-active' : ''}`}
                style={{ background: color }}
                aria-label={`颜色 ${color}`}
                title={`标注颜色 ${color}`}
                onClick={() => {
                  void onUpdate(annotation.id, { style: { ...annotation.style, color } }).catch(() => undefined)
                }}
              />
            ))}
            <span className="tool-spacer" />
            <button type="button" className="btn btn-small" onClick={() => setEditing(false)}>
              取消
            </button>
            <button type="button" className="btn btn-primary btn-small" disabled={saving} onClick={() => void save()}>
              保存
            </button>
          </div>
        </div>
      ) : (
        <>
          {annotation.body && <p className="anno-popover-body">{annotation.body}</p>}
          {relatedContent(item)}
          <div className="anno-popover-actions">
            <DoubtToggle annotation={annotation} />
            <button type="button" className="link" onClick={startEdit}>
              编辑
            </button>
            <button type="button" className="link" onClick={() => onAsk(item)}>
              向 AI 提问
            </button>
            <button type="button" className="link" onClick={() => onAddToNote(item)}>
              整理到笔记
            </button>
            <button type="button" className="link is-danger" onClick={() => void onRemove(annotation.id)}>
              删除
            </button>
          </div>
        </>
      )}
    </div>
  )
}
