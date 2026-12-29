import type { View } from '../store'
import type { Course } from '../types'
import { currentTerm, groupCourses } from './terms.ts'

/** Capture the destination before opening the file picker. Other views can retain a previous courseId. */
export function courseForImport ({ view, courseId, courses }: { view: View; courseId: string | null; courses: Course[] }): string | null {
  if (view === 'courses') return groupCourses(courses, currentTerm(), courseId).selected?.id ?? null
  return view === 'course' ? courseId : null
}
