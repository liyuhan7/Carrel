// Floating menu for a fresh text/region selection. The draft behind it is
// in-memory only; closing the menu drops it and creates nothing.

import { useEffect, useRef, useState } from 'react'
import type { AnnotationKind } from '../../shared/contracts/reader'
import type { CaptureSourceInput } from '../../notes/ui'
import { ReaderCaptureEntry } from '../../notes/ReaderCaptureEntry'

interface SelectionMenuProps {
  x: number
  y: number
  text: string
  initialNote?: boolean
  /** False for pure-JS previews that do not yet persist highlight/note annotations. */
  allowAnnotate?: boolean
  onClose: () => void
  onHighlight: (kind: Extract<AnnotationKind, 'highlight' | 'underline' | 'strikethrough'>) => void
  onNote: (body: string, ask?: boolean) => Promise<void>
  onDoubt: () => void
  onCopy: () => void
  onAsk: () => void
  onAddToNote: () => void
  /** When set, "加入笔记" opens the note module's capture entry. */
  capture?: Omit<CaptureSourceInput, 'text'>
}

export function SelectionMenu (props: SelectionMenuProps) {
  const root = useRef<HTMLDivElement>(null)
  const { onClose } = props
  useEffect(() => {
    // The viewer can suppress mousedown. Keep all selection submenus inside
    // the same boundary so their pointerdown can complete as a click.
    const onPointerDown = (event: PointerEvent) => {
      // A new target note is edited in a top-layer dialog outside this menu.
      if (event.target instanceof Element && event.target.closest('dialog:modal')) return
      if (event.target instanceof Node && !root.current?.contains(event.target)) onClose()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !root.current?.querySelector('select:open')) onClose()
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div ref={root} style={{ display: 'contents' }}>
      <SelectionActions {...props} />
    </div>
  )
}

function SelectionActions ({
  x,
  y,
  text,
  initialNote,
  allowAnnotate = true,
  onClose,
  onHighlight,
  onNote,
  onDoubt,
  onCopy,
  onAsk,
  onAddToNote,
  capture
}: SelectionMenuProps) {
  const [noteMode, setNoteMode] = useState(Boolean(initialNote))
  const [captureOpen, setCaptureOpen] = useState(false)
  const [marksOpen, setMarksOpen] = useState(false)
  const closeMarksTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(closeMarksTimer.current), [])
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async (ask = false) => {
    if (saving) return
    setSaving(true)
    try {
      await onNote(body, ask)
    } finally {
      setSaving(false)
    }
  }

  const left = typeof window === 'undefined' ? x : Math.max(8, Math.min(x, window.innerWidth - 372))
  const top = typeof window === 'undefined' ? y : Math.max(8, Math.min(y + 16, window.innerHeight - 210))

  if (captureOpen && capture) {
    return (
      <ReaderCaptureEntry
        {...capture}
        text={text}
        x={left}
        y={top}
        onClose={onClose}
      />
    )
  }

  if (noteMode) {
    return (
      <div className="selection-pop selection-note" role="dialog" aria-label="添加批注" style={{ left, top }}>
        <p className="selection-quote">{text.length > 90 ? `${text.slice(0, 90)}…` : text}</p>
        <textarea
          autoFocus
          rows={3}
          value={body}
          placeholder="写下想法，也可以留空"
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (!event.nativeEvent.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault()
              void save()
            }
          }}
        />
        <div className="selection-note-actions">
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button type="button" disabled={saving} title="保存批注并准备问题，确认后发送" onClick={() => void save(true)}>
            向 AI 提问
          </button>
          <button type="button" className="is-primary" disabled={saving} onClick={() => void save()}>
            保存批注
          </button>
        </div>
      </div>
    )
  }

  if (capture?.region) {
    return (
      <div className="selection-pop box-actions" role="group" aria-label="框选操作"
        style={{ left: Math.max(8, Math.min(x - 148, window.innerWidth - 312)),
          top: Math.max(8, y + 60 > window.innerHeight ? y - 54 : y + 12) }}>
        <button type="button" onClick={onAsk}>向 AI 提问</button>
        <button type="button" onClick={onDoubt}>标为疑问</button>
        <button type="button" onClick={() => setCaptureOpen(true)}>加入笔记</button>
        <button type="button" onClick={() => setNoteMode(true)}>添加批注</button>
      </div>
    )
  }

  return (
    <div className="selection-pop" role="group" aria-label="选中文字操作" style={{ left, top }}>
      {allowAnnotate ? (
        <>
          <div
            className={left >= 104 ? 'selection-marks' : 'selection-marks opens-below'}
            onMouseEnter={() => {
              window.clearTimeout(closeMarksTimer.current)
              setMarksOpen(true)
            }}
            onMouseLeave={() => {
              // Allow diagonal travel from the trigger to the last option.
              closeMarksTimer.current = window.setTimeout(() => setMarksOpen(false), 200)
            }}
            onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) setMarksOpen(false)
            }}
          >
            <button type="button" aria-expanded={marksOpen} onClick={() => setMarksOpen(true)}>
              标记
            </button>
            {marksOpen && (
              <div className="selection-mark-options" role="group" aria-label="标记方式">
                <button type="button" onClick={() => onHighlight('highlight')}>高亮</button>
                <button type="button" onClick={() => onHighlight('underline')}>下划线</button>
                <button type="button" onClick={() => onHighlight('strikethrough')}>删除线</button>
              </div>
            )}
          </div>
          <button type="button" onClick={() => setNoteMode(true)}>
            批注
          </button>
        </>
      ) : null}
      <button type="button" onClick={onDoubt}>
        标为疑问
      </button>
      <button type="button" onClick={onCopy}>
        复制
      </button>
      <button type="button" onClick={onAsk}>
        向 AI 提问
      </button>
      {/* >>> integration:note-capture — the note module mounts its capture entry here. */}
      <button type="button" onClick={() => (capture ? setCaptureOpen(true) : onAddToNote())}>
        加入笔记
      </button>
      {/* <<< integration:note-capture */}
    </div>
  )
}
