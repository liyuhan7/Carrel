// Panel visibility for the unified search surface. UI-only state, never
// persisted and never part of the content model.

import { create } from 'zustand'

interface IndexUiState {
  searchOpen: boolean
  /** undefined = global search; string = course id; null = unfiled. */
  scopeCourseId: string | null | undefined
  openSearch: (options?: { courseId?: string | null }) => void
  closeSearch: () => void
}

export const useIndexUi = create<IndexUiState>((set) => ({
  searchOpen: false,
  scopeCourseId: undefined,
  openSearch: (options) => set({
    searchOpen: true,
    scopeCourseId: options && 'courseId' in options ? options.courseId : undefined
  }),
  closeSearch: () => set({ searchOpen: false })
}))
