// Shared capture action used by the reader entry and the notes-side menu.
// Keeps target resolution, placement and feedback in one place.

import { useStore } from '../store'
import type { ContentSelector } from '../shared/contracts/content'
import type { CapturePlacement, InsertCaptureCommand, InsertCaptureResult } from './contracts'
import { readerCapture } from './readerCapture'
import { capturePlacement } from './capture'
import { noteSessions } from './session'
import { useNoteUi, type CaptureSourceInput } from './ui'

export function useCaptureInsert () {
  const insertCapture = useStore((s) => s.insertCapture)
  const ensureResource = useStore((s) => s.ensureResource)
  const files = useStore((s) => s.files)
  const flashInsert = useNoteUi((s) => s.flashInsert)
  const setFeedback = useNoteUi((s) => s.setFeedback)

  return async (
    source: CaptureSourceInput,
    options: {
      targetNoteId: string
      newNote?: InsertCaptureCommand['newNote']
      withSource: boolean
      placement?: CapturePlacement
      operationId: string
      revision?: string
      selector?: Extract<ContentSelector, { type: 'document-text' | 'document-region' }>
    }
  ): Promise<InsertCaptureResult> => {
    const file = files.find((item) => item.id === source.fileId)
    if (!file) throw new Error('资料已移除')
    const fileName = file.name
    const resource = await ensureResource({
      kind: 'document',
      sourceId: source.fileId,
      title: fileName
    })
    noteSessions.flushPending()
    const state = useStore.getState()
    const placement = options.placement ?? capturePlacement(
      noteSessions.positionOf(options.targetNoteId) ?? state.notePositions[options.targetNoteId],
      state.noteBlocks[options.targetNoteId] ?? []
    )
    const selector: ContentSelector = options.selector ?? source.region?.selector ?? source.textAnchor?.selector ??
      { type: 'document-text', page: source.page, quote: { exact: source.text } }
    const revision = options.revision ?? source.region?.revision ?? source.textAnchor?.revision
    const contentMarkdown = await readerCapture(file, resource.id, selector, revision,
      source.page, source.text, options.withSource, state.annotations)
    const result = await insertCapture({
      targetNoteId: options.targetNoteId,
      newNote: options.newNote,
      placement,
      contentMarkdown,
      sourceCandidates: options.withSource
        ? [{
            resourceId: resource.id,
            revision, selector,
            relation: 'quotes',
            selected: true
          }]
        : [],
      operationId: options.operationId
    })
    flashInsert(options.targetNoteId, result.insertedBlockId, result.insertedRange.from, result.insertedRange.to)
    const title = useStore.getState().notes.find((note) => note.id === options.targetNoteId)?.title || '未命名笔记'
    setFeedback({
      noteId: options.targetNoteId,
      blockId: result.insertedBlockId,
      operationId: options.operationId,
      label: `已加入《${title}》`,
      at: Date.now()
    })
    return result
  }
}
