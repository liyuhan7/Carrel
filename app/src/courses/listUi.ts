import { create } from 'zustand'
import type { Course } from '../types'
import { courseGroupKey } from './terms'

// These preferences belong to the current window, not the persisted course data.
interface CourseListUi {
  expanded: Partial<Record<string, boolean>>
  setExpanded: (key: string, open: boolean) => void
  reveal: (course: Course) => void
  pendingId: string | null
  clearPending: () => void
  filesLayout: 'list' | 'grid'
  setFilesLayout: (layout: 'list' | 'grid') => void
}

export const useCourseListUi = create<CourseListUi>(set => ({
  expanded: {},
  setExpanded: (key, open) => set(s => ({ expanded: { ...s.expanded, [key]: open } })),
  reveal: course => set(s => ({
    expanded: { ...s.expanded, [courseGroupKey(course)]: true },
    pendingId: course.id
  })),
  pendingId: null,
  clearPending: () => set({ pendingId: null }),
  filesLayout: 'list',
  setFilesLayout: (filesLayout) => set({ filesLayout })
}))
