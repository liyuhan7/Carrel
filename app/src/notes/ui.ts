// Transient note UI state: capture menu, draft panel, focus/highlight requests and
// the delete undo banner. Not persisted; durable state lives in the store.

import type { SelectionDraft } from '../shared/contracts/reader'
import { create } from 'zustand'
import type { Note } from '../types'
import type { CaptureDraft } from './contracts'

export interface NewNoteRequest {
  title?: string
  courseId?: string | null
  origin?: Note['origin']
  focusEditor?: boolean
  onCreated?: (id: string, courseId: string | null) => void
}

export interface CaptureSourceInput {
  fileId: string
  region?: Extract<SelectionDraft, { kind: 'region' }>
  textAnchor?: Extract<SelectionDraft, { kind: 'text' }>
  fileName: string
  page: number
  text: string
}

export interface NoteFocusRequest {
  noteId: string
  target: 'end' | 'block'
  blockId?: string
  nonce: number
}

export interface NoteCaretRequest {
  noteId: string
  offset: number
  nonce: number
}

export interface NoteHighlight {
  noteId: string
  blockId: string
  from: number
  to: number
  nonce: number
}

export interface CaptureFeedback {
  noteId: string
  blockId: string
  operationId: string
  label: string
  at: number
}

export interface UndoBanner {
  noteId: string
  title: string
  at: number
}

interface NoteUi {
  annotationJump: { fileId: string; annotationId: string } | null
  newNote: NewNoteRequest | null
  focus: NoteFocusRequest | null
  highlight: NoteHighlight | null
  /** Move the caret only when the note editor already has focus. */
  caret: NoteCaretRequest | null
  feedback: CaptureFeedback | null
  undoBanner: UndoBanner | null
  switcherOpen: boolean
  captureSource: CaptureSourceInput | null
  draft: CaptureDraft | null

  requestFocus: (noteId: string, target: NoteFocusRequest['target'], blockId?: string) => void
  clearFocus: (nonce: number) => void
  requestCaret: (noteId: string, offset: number) => void
  clearCaret: (nonce: number) => void
  flashInsert: (noteId: string, blockId: string, from: number, to: number) => void
  clearHighlight: (nonce: number) => void
  setFeedback: (feedback: CaptureFeedback | null) => void
  showUndo: (banner: UndoBanner | null) => void
  openSwitcher: () => void
  closeSwitcher: () => void
  openCapture: (source: CaptureSourceInput) => void
  closeCapture: () => void
  openDraft: (draft: CaptureDraft) => void
  updateDraft: (patch: Partial<CaptureDraft>) => void
  closeDraft: () => void
}

let nonce = 0
let undoTimer: ReturnType<typeof setTimeout> | undefined

export const useNoteUi = create<NoteUi>((set) => ({
  annotationJump: null,
  newNote: null,
  focus: null,
  highlight: null,
  caret: null,
  feedback: null,
  undoBanner: null,
  switcherOpen: false,
  captureSource: null,
  draft: null,

  requestFocus: (noteId, target, blockId) => set({ focus: { noteId, target, blockId, nonce: ++nonce } }),
  clearFocus: (targetNonce) => set((s) => (s.focus?.nonce === targetNonce ? { focus: null } : s)),
  requestCaret: (noteId, offset) => set({ caret: { noteId, offset, nonce: ++nonce } }),
  clearCaret: (targetNonce) => set((s) => (s.caret?.nonce === targetNonce ? { caret: null } : s)),
  flashInsert: (noteId, blockId, from, to) => set({ highlight: { noteId, blockId, from, to, nonce: ++nonce } }),
  clearHighlight: (targetNonce) => set((s) => (s.highlight?.nonce === targetNonce ? { highlight: null } : s)),
  setFeedback: (feedback) => set({ feedback }),
  showUndo: (undoBanner) => {
    clearTimeout(undoTimer)
    set({ undoBanner })
    if (!undoBanner) return
    // Own the timeout here rather than in the banner component: the banner can
    // remount when the active note changes, which used to restart its timer.
    undoTimer = setTimeout(() => {
      const current = useNoteUi.getState().undoBanner
      if (current && current.at === undoBanner.at && current.noteId === undoBanner.noteId) {
        set({ undoBanner: null })
      }
    }, 5000)
  },
  openSwitcher: () => set({ switcherOpen: true }),
  closeSwitcher: () => set({ switcherOpen: false }),
  openCapture: (captureSource) => set({ captureSource }),
  closeCapture: () => set({ captureSource: null }),
  openDraft: (draft) => set({ draft }),
  updateDraft: (patch) => set((state) => ({ draft: state.draft ? { ...state.draft, ...patch } : null })),
  closeDraft: () => set({ draft: null })
}))
