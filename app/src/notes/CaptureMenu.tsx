// Capture menu: target note, placement preview and optional source link.
// Opens without taking focus; insertion never moves the caret into the note.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { CaptureTarget, useCaptureTarget } from './CaptureTarget'
import { uid } from '../lib/format'
import { blockSummary } from './blocks'
import { capturePlacement, captureTargetNoteId, sourceLabel } from './capture'
import type { CapturePlacement, NoteBlock } from './contracts'
import { placementLabel } from './placement'
import { noteSessions } from './session'
import { useCaptureInsert } from './useCaptureInsert'
import type { CaptureSourceInput } from './ui'
import './notes.css'

export interface CaptureMenuProps {
  source: CaptureSourceInput
  x: number
  y: number
  onClose: () => void
}

function blockOptionLabel (block: NoteBlock, index: number): string {
  const raw = block.text.trim()
  if (/^!\[([^\]]*)\]\([^)]+\)/.test(raw)) {
    const alt = raw.match(/^!\[([^\]]*)\]/)?.[1]?.trim()
    return `「${alt || `图片 ${index + 1}`}」之后`
  }
  const summary = blockSummary(block, 22)
  return summary ? `「${summary}」之后` : `第 ${index + 1} 段之后`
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
  const [placementMode, setPlacementMode] = useState<string>('cursor')
  const [withSource, setWithSource] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // One operation id per menu: retries must not insert twice.
  const operationId = useRef(uid())

  const { target, newNote } = choice
  const targetNote = notes.find((note) => note.id === targetId)

  useEffect(() => {
    noteSessions.flushPending()
    if (targetNote && !blockMap[targetNote.id]?.length && targetNote.body.trim()) {
      noteSessions.ensure(targetNote.id, targetNote.body, blockMap[targetNote.id] ?? [])
      noteSessions.flush(targetNote.id)
    }
  }, [targetNote, blockMap])

  useEffect(() => {
    setPlacementMode('cursor')
  }, [targetId])

  const blocks = useMemo(() => {
    if (!targetNote) return []
    const stored = blockMap[targetNote.id]
    if (stored?.length) return stored
    return noteSessions.get(targetNote.id)?.blocks ?? []
  }, [targetNote, blockMap])

  const nonEmptyBlocks = useMemo(
    () => blocks.filter((block) => block.text.trim() !== ''),
    [blocks]
  )

  const activePosition = (targetNote ? noteSessions.positionOf(targetNote.id) : undefined) ?? positions[targetId]
  const cursorPlacement = useMemo(
    () => capturePlacement(activePosition, blocks),
    [activePosition, blocks]
  )

  const placement: CapturePlacement = useMemo(() => {
    if (newNote) return { kind: 'append' }
    if (placementMode === 'prepend') return { kind: 'prepend' }
    if (placementMode === 'append') return { kind: 'append' }
    if (placementMode.startsWith('block:')) {
      const blockId = placementMode.slice(6)
      if (blocks.some((block) => block.blockId === blockId)) {
        return { kind: 'after-block', blockId }
      }
    }
    return cursorPlacement
  }, [newNote, placementMode, blocks, cursorPlacement])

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

  const left = Math.max(8, Math.min(x, window.innerWidth - 324))
  const top = Math.max(8, Math.min(y, window.innerHeight - 320))

  return (
    <div className="capture-menu" style={{ left, top }} role="dialog" aria-label="插入到笔记">
      <div className="capture-head">
        <span>加入</span>
        <CaptureTarget choice={choice} busy={busy} courseId={file?.courseId ?? null} />
      </div>

      {target && !newNote ? (
        <div className="capture-placement-row">
          <label htmlFor="capture-placement-select">位置</label>
          <select
            id="capture-placement-select"
            aria-label="插入位置"
            disabled={busy}
            value={placementMode}
            onChange={(event) => setPlacementMode(event.target.value)}
          >
            <option value="cursor">上次光标（{placementLabel(cursorPlacement, blocks)}）</option>
            <option value="prepend">插入到开头</option>
            <option value="append">插入到文末</option>
            {nonEmptyBlocks.length > 0 ? (
              <optgroup label="插入到指定段落之后">
                {nonEmptyBlocks.map((block, index) => (
                  <option key={block.blockId} value={`block:${block.blockId}`}>
                    {blockOptionLabel(block, index)}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </div>
      ) : (
        <p className="capture-placement">{newNote ? '写入新建笔记' : '请选择或新建一篇笔记'}</p>
      )}
      {source.text ? <p className="capture-quote">{source.text}</p> : null}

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
