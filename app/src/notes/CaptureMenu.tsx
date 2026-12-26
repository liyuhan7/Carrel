// Capture menu: target note, placement preview and optional source link.
// Opens without taking focus; insertion never moves the caret into the note.

import { useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { CaptureTarget, useCaptureTarget } from './CaptureTarget'
import { uid } from '../lib/format'
import { capturePlacement, captureTargetNoteId, sourceLabel } from './capture'
import { placementLabel } from './placement'
import { useCaptureInsert } from './useCaptureInsert'
import type { CaptureSourceInput } from './ui'
import './notes.css'

export interface CaptureMenuProps {
  source: CaptureSourceInput
  x: number
  y: number
  onClose: () => void
}

export function CaptureMenu ({ source, x, y, onClose }: CaptureMenuProps) {
  const notes = useStore((s) => s.notes)
  const activeNoteId = useStore((s) => s.workspace.activeNoteId)
  const positions = useStore((s) => s.notePositions)
  const blockMap = useStore((s) => s.noteBlocks)
  const files = useStore((s) => s.files)
  const insertSource = useCaptureInsert()

  const [targetId, setTargetId] = useState(() => captureTargetNoteId(notes, activeNoteId) ?? '')
  const choice = useCaptureTarget(targetId, setTargetId)
  const [withSource, setWithSource] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // One operation id per menu: retries must not insert twice.
  const operationId = useRef(uid())

  const placement = useMemo(
    () => capturePlacement(positions[targetId], blockMap[targetId] ?? []),
    [positions, blockMap, targetId]
  )
  const { target, newNote } = choice
  const file = files.find((item) => item.id === source.fileId)

  const insert = async () => {
    if (!target || busy) return
    setBusy(true)
    setError('')
    try {
      await insertSource(source, {
        targetNoteId: targetId,
        newNote,
        withSource,
        placement,
        operationId: operationId.current
      })
      // useCaptureInsert already offers Open and Undo in NoteModuleHost.
      onClose()
    } catch (err) {
      setError((err as Error).message || '插入失败')
    } finally {
      setBusy(false)
    }
  }

  const left = Math.max(8, Math.min(x, window.innerWidth - 316))
  const top = Math.max(8, Math.min(y, window.innerHeight - 300))

  return (
    <div className="capture-menu" style={{ left, top }} role="dialog" aria-label="插入到笔记">
      <div className="capture-head">
        <span>加入</span>
        <CaptureTarget choice={choice} busy={busy} courseId={file?.courseId ?? null} />
      </div>

      <p className="capture-placement">{target ? placementLabel(placement, blockMap[targetId] ?? []) : '请选择或新建一篇笔记'}</p>
      <p className="capture-quote">{source.text}</p>

      <label className="capture-source-toggle">
        <input type="checkbox" disabled={busy} checked={withSource} onChange={(event) => setWithSource(event.target.checked)} />
        附来源链接（{sourceLabel(file?.name ?? source.fileName, source.page)}）
      </label>

      {error ? <p className="msg-error" role="alert">{error}</p> : null}

      <div className="capture-actions">
        <button type="button" className="btn btn-primary btn-small" aria-busy={busy} disabled={busy || !target} onClick={() => void insert()}>
          {busy ? '插入中…' : '插入'}
        </button>
        <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={onClose}>
          取消
        </button>
      </div>
    </div>
  )
}
