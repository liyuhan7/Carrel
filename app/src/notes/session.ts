// Per-note editing sessions: document revision, selection, scroll and undo history.
// Sessions survive tab switches, so switching notes never re-mounts an editor or
// forgets where the user was writing.

import type { NoteBlock, WritingPosition } from './contracts'
import { blockAtOffset, reconcileBlocks, revisionOf } from './blocks.ts'
import { removeInsertion, type Insertion } from './placement.ts'

export type NoteSurface = 'pane' | 'page'

export interface SelectionRange {
  from: number
  to: number
}

export interface UndoEntry {
  body: string
  selection: SelectionRange
  /** Set when the entry came from an insert command; undo must drop its links too. */
  operationId?: string
  at: number
}

export interface NoteSessionState {
  noteId: string
  body: string
  docRevision: string
  blocks: NoteBlock[]
  selection: SelectionRange
  scrollTop: number
  scrollBySurface: Partial<Record<NoteSurface, number>>
  scrollRatioBySurface: Partial<Record<NoteSurface, number>>
  scrollSeqBySurface: Partial<Record<NoteSurface, number>>
  lastEditSurface?: NoteSurface
  lastEditSeq: number
  focused: boolean
  writingPosition: WritingPosition
  undo: UndoEntry[]
  redo: UndoEntry[]
  lastCheckpointAt: number
}

export interface SessionHooks {
  readPosition?: (noteId: string) => WritingPosition | undefined
  persist?: (noteId: string, position: WritingPosition, blocks: NoteBlock[]) => void
  now?: () => number
  nextId?: () => string
}

const CHECKPOINT_MS = 700
const PERSIST_MS = 350
const UNDO_LIMIT = 80

function clamp (value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function randomId (): string {
  return Math.random().toString(36).slice(2, 10)
}

export function createNoteSessionManager (initial: SessionHooks = {}) {
  const sessions = new Map<string, NoteSessionState>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  let seq = 0
  let hooks: Required<Pick<SessionHooks, 'now' | 'nextId'>> & SessionHooks = {
    now: () => Date.now(),
    nextId: randomId,
    ...initial
  }

  const persistNow = (session: NoteSessionState): void => {
    const timer = timers.get(session.noteId)
    if (timer) {
      clearTimeout(timer)
      timers.delete(session.noteId)
    }
    hooks.persist?.(session.noteId, session.writingPosition, session.blocks)
  }

  const persistSoon = (session: NoteSessionState): void => {
    if (!hooks.persist) return
    if (timers.has(session.noteId)) return
    const timer = setTimeout(() => {
      timers.delete(session.noteId)
      hooks.persist?.(session.noteId, session.writingPosition, session.blocks)
    }, PERSIST_MS)
    timers.set(session.noteId, timer)
  }

  const selectionForPosition = (
    position: WritingPosition | undefined,
    blocks: NoteBlock[],
    body: string
  ): SelectionRange => {
    if (position) {
      const revision = revisionOf(body)
      if (position.docRevision === revision && position.selection) {
        const from = clamp(position.selection.from, 0, body.length)
        const to = clamp(position.selection.to, 0, body.length)
        return { from: Math.min(from, to), to: Math.max(from, to) }
      }
      const block = position.blockId ? blocks.find((item) => item.blockId === position.blockId) : undefined
      if (block) {
        const offset = block.from + clamp(position.blockOffset ?? 0, 0, block.text.length)
        return { from: offset, to: offset }
      }
    }
    const last = blocks[blocks.length - 1]
    return last ? { from: last.to, to: last.to } : { from: 0, to: 0 }
  }

  const positionOf = (session: NoteSessionState): WritingPosition => {
    const block = blockAtOffset(session.blocks, session.selection.from)
    const hasSurfaceScroll = Object.keys(session.scrollBySurface).length > 0
    const hasSurfaceRatio = Object.keys(session.scrollRatioBySurface).length > 0
    return {
      noteId: session.noteId,
      blockId: block?.blockId,
      blockOffset: block ? session.selection.from - block.from : undefined,
      selection: { ...session.selection },
      docRevision: session.docRevision,
      scrollTop: session.scrollTop,
      ...(hasSurfaceScroll ? { scrollBySurface: { ...session.scrollBySurface } } : {}),
      ...(hasSurfaceRatio ? { scrollRatioBySurface: { ...session.scrollRatioBySurface } } : {}),
      updatedAt: hooks.now()
    }
  }

  const reconcile = (session: NoteSessionState, body: string): NoteBlock[] =>
    reconcileBlocks({
      noteId: session.noteId,
      prev: session.blocks,
      body,
      docRevision: revisionOf(body),
      now: hooks.now(),
      nextId: hooks.nextId
    })

  const refresh = (session: NoteSessionState): void => {
    session.docRevision = revisionOf(session.body)
    session.blocks = reconcile(session, session.body)
    session.writingPosition = positionOf(session)
  }

  const applyEntry = (session: NoteSessionState, entry: UndoEntry): void => {
    session.body = entry.body
    session.selection = {
      from: clamp(entry.selection.from, 0, entry.body.length),
      to: clamp(entry.selection.to, 0, entry.body.length)
    }
    refresh(session)
    persistSoon(session)
  }

  const manager = {
    configure (next: SessionHooks): void {
      hooks = { ...hooks, ...next }
    },

    /** Opens or refreshes the session for a note. */
    ensure (noteId: string, body: string, storedBlocks: NoteBlock[] = []): NoteSessionState {
      let session = sessions.get(noteId)
      if (!session) {
        const revision = revisionOf(body)
        const blocks = reconcileBlocks({
          noteId,
          prev: storedBlocks,
          body,
          docRevision: revision,
          now: hooks.now(),
          nextId: hooks.nextId
        })
        const position = hooks.readPosition?.(noteId)
        const selection = selectionForPosition(position, blocks, body)
        session = {
          noteId,
          body,
          docRevision: revision,
          blocks,
          selection,
          scrollTop: position?.scrollTop ?? 0,
          scrollBySurface: position?.scrollBySurface ? { ...position.scrollBySurface } : {},
          scrollRatioBySurface: position?.scrollRatioBySurface ? { ...position.scrollRatioBySurface } : {},
          scrollSeqBySurface: {},
          lastEditSeq: 0,
          focused: false,
          writingPosition: {
            noteId,
            blockId: blockAtOffset(blocks, selection.from)?.blockId,
            blockOffset: 0,
            selection,
            docRevision: revision,
            scrollTop: position?.scrollTop ?? 0,
            updatedAt: hooks.now()
          },
          undo: [],
          redo: [],
          lastCheckpointAt: 0
        }
        // Normalise a stored position (older records may carry no selection) so
        // every later write and restore sees a complete position.
        session.writingPosition = positionOf(session)
        sessions.set(noteId, session)
        return session
      }
      if (session.body !== body) manager.syncBody(noteId, body)
      return session
    },

    get (noteId: string): NoteSessionState | undefined {
      return sessions.get(noteId)
    },

    /** Applies a body change from typing; checkpoints undo history. */
    syncBody (noteId: string, body: string, surface?: NoteSurface): void {
      const session = sessions.get(noteId)
      if (!session || session.body === body) return
      const now = hooks.now()
      if (now - session.lastCheckpointAt > CHECKPOINT_MS) {
        session.undo.push({ body: session.body, selection: session.selection, at: now })
        if (session.undo.length > UNDO_LIMIT) session.undo.shift()
        session.redo = []
      }
      session.lastCheckpointAt = now
      session.body = body
      session.docRevision = revisionOf(body)
      session.blocks = reconcile(session, body)
      session.selection = {
        from: clamp(session.selection.from, 0, body.length),
        to: clamp(session.selection.to, 0, body.length)
      }
      if (surface) {
        session.lastEditSurface = surface
        session.lastEditSeq = ++seq
      }
      session.writingPosition = positionOf(session)
      persistSoon(session)
    },

    /** Replaces the document after an external commit (insert / undo). */
    acceptExternalChange (
      noteId: string,
      beforeBody: string,
      afterBody: string,
      blocks: NoteBlock[] | undefined,
      position: WritingPosition | undefined,
      operationId?: string
    ): void {
      const session = manager.ensure(noteId, beforeBody)
      session.undo.push({ body: beforeBody, selection: session.selection, operationId, at: hooks.now() })
      if (session.undo.length > UNDO_LIMIT) session.undo.shift()
      session.redo = []
      session.lastCheckpointAt = -Infinity
      session.body = afterBody
      session.docRevision = revisionOf(afterBody)
      session.blocks = blocks ?? reconcile(session, afterBody)
      session.selection = position?.selection
        ? { from: clamp(position.selection.from, 0, afterBody.length), to: clamp(position.selection.to, 0, afterBody.length) }
        : session.selection
      session.writingPosition = position ?? positionOf(session)
      persistSoon(session)
    },

    setSelection (noteId: string, from: number, to: number): void {
      const session = sessions.get(noteId)
      if (!session) return
      const next = { from: Math.min(from, to), to: Math.max(from, to) }
      if (session.selection.from === next.from && session.selection.to === next.to) return
      session.selection = next
      session.writingPosition = positionOf(session)
      persistSoon(session)
    },

    setScroll (noteId: string, scrollTop: number, surface?: NoteSurface, scrollRatio?: number): void {
      const session = sessions.get(noteId)
      if (!session) return
      const next = Math.max(0, Math.round(scrollTop))
      const ratio = typeof scrollRatio === 'number' && Number.isFinite(scrollRatio)
        ? clamp(scrollRatio, 0, 1)
        : undefined
      const prevSurface = surface ? session.scrollBySurface[surface] : undefined
      const prevRatio = surface ? session.scrollRatioBySurface[surface] : undefined
      if (surface) {
        session.scrollBySurface[surface] = next
        if (ratio !== undefined) session.scrollRatioBySurface[surface] = ratio
        session.scrollSeqBySurface[surface] = ++seq
      }
      if (Math.abs(session.scrollTop - next) < 1 && (!surface || (prevSurface === next && prevRatio === ratio))) return
      session.scrollTop = next
      session.writingPosition = positionOf(session)
      persistSoon(session)
    },

    setFocused (noteId: string, focused: boolean): void {
      const session = sessions.get(noteId)
      if (session) session.focused = focused
    },

    /** Mirrors a document change that already committed (insert undo); no checkpoint. */
    forceBody (
      noteId: string,
      body: string,
      blocks?: NoteBlock[],
      position?: WritingPosition
    ): void {
      const session = sessions.get(noteId) ?? manager.ensure(noteId, body)
      session.body = body
      session.docRevision = revisionOf(body)
      session.blocks = blocks ?? reconcile(session, body)
      session.selection = position?.selection
        ? {
            from: clamp(position.selection.from, 0, body.length),
            to: clamp(position.selection.to, 0, body.length)
          }
        : session.selection
      session.writingPosition = position ?? positionOf(session)
      persistSoon(session)
    },

    positionOf (noteId: string): WritingPosition | undefined {
      const session = sessions.get(noteId)
      return session ? { ...session.writingPosition } : undefined
    },

    /** Selection and scroll to restore when the note becomes visible again. */
    restore (noteId: string, body: string, surface?: NoteSurface): {
      selection: SelectionRange
      scrollTop: number
      scrollRatio?: number
      preferSelection: boolean
    } {
      const session = manager.ensure(noteId, body)
      const selection = selectionForPosition(session.writingPosition, session.blocks, body)
      session.selection = selection
      if (surface) {
        const surfaceSeq = session.scrollSeqBySurface[surface] ?? 0
        const editedElsewhere = Boolean(
          session.lastEditSurface &&
          session.lastEditSurface !== surface &&
          session.lastEditSeq > surfaceSeq
        )
        const scrollTop = session.scrollBySurface[surface] ?? session.scrollTop
        const scrollRatio = session.scrollRatioBySurface[surface]
        return { selection, scrollTop, scrollRatio, preferSelection: editedElsewhere }
      }
      return { selection, scrollTop: session.scrollTop, preferSelection: false }
    },

    peekUndo (noteId: string): UndoEntry | undefined {
      return sessions.get(noteId)?.undo.at(-1)
    },

    commitUndo (noteId: string): UndoEntry | undefined {
      const session = sessions.get(noteId)
      const entry = session?.undo.pop()
      if (!session || !entry) return undefined
      session.redo.push({ body: session.body, selection: session.selection, at: hooks.now() })
      applyEntry(session, entry)
      return entry
    },

    undo (noteId: string): UndoEntry | undefined {
      return manager.commitUndo(noteId)
    },

    redo (noteId: string): UndoEntry | undefined {
      const session = sessions.get(noteId)
      const entry = session?.redo.pop()
      if (!session || !entry) return undefined
      session.undo.push({ body: session.body, selection: session.selection, at: hooks.now() })
      applyEntry(session, entry)
      return entry
    },

    flush (noteId: string): void {
      const session = sessions.get(noteId)
      if (session) persistNow(session)
    },

    flushPending (): void {
      for (const noteId of timers.keys()) manager.flush(noteId)
    },

    /** Later typing checkpoints must not resurrect a removed capture or its links. */
    forgetOperation (noteId: string, operationId: string, insertion: Insertion): void {
      const session = sessions.get(noteId)
      if (!session) return
      const index = session.undo.findIndex((entry) => entry.operationId === operationId)
      const later = session.undo.splice(index < 0 ? 0 : index)
      for (const entry of later) {
        if (entry.operationId === operationId) continue
        const edit = removeInsertion(entry.body, insertion)
        if (!edit) continue
        session.undo.push({
          ...entry,
          body: edit.body,
          selection: { from: edit.mapOffset(entry.selection.from), to: edit.mapOffset(entry.selection.to) }
        })
      }
      session.redo = []
      session.lastCheckpointAt = -Infinity
    },

    drop (noteId: string): void {
      const timer = timers.get(noteId)
      if (timer) clearTimeout(timer)
      timers.delete(noteId)
      sessions.delete(noteId)
    }
  }

  return manager
}

/** Shared session store; the data layer installs persistence hooks on creation. */
export const noteSessions = createNoteSessionManager()

export type NoteSessionManager = ReturnType<typeof createNoteSessionManager>
