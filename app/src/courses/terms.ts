import type { Course } from '../types'

export const TERM_SEASONS = [
  { value: '秋', label: '秋季学期' },
  { value: '春', label: '春季学期' }
] as const

type TermSeason = typeof TERM_SEASONS[number]['value']
interface AcademicTerm {
  academicYear: string
  season: TermSeason
}

function academicYear (start: number): string {
  return `${start}-${start + 1}`
}

function startYear (date: Date): number {
  return date.getFullYear() - (date.getMonth() < 7 ? 1 : 0)
}

/** The academic year starts in August. January still belongs to autumn. */
export function currentAcademicTerm (date = new Date()): AcademicTerm {
  const month = date.getMonth() + 1
  return { academicYear: academicYear(startYear(date)), season: month === 1 || month >= 8 ? '秋' : '春' }
}

export function formatAcademicTerm ({ academicYear, season }: AcademicTerm): string {
  return `${academicYear} ${season}`
}

export function currentTerm (date = new Date()): string {
  return formatAcademicTerm(currentAcademicTerm(date))
}

/** Include an older saved year when editing, even after selecting a different year. */
export function academicYearOptions (date = new Date(), originalYear?: string): string[] {
  const start = startYear(date)
  const years = Array.from({ length: 7 }, (_, i) => academicYear(start + 2 - i))
  if (originalYear && !years.includes(originalYear)) {
    years.push(originalYear)
    years.sort().reverse()
  }
  return years
}

/** Read legacy free text without mutating the saved value or guessing ambiguous dates. */
export function parseAcademicTerm (value?: string): AcademicTerm | null {
  if (!value) return null
  const normalized = value.normalize('NFKC').replace(/\s/g, '')
  const match = /^(\d{4})(?:[-–—](\d{4})(?:学年)?|年?)([春秋])季?(?:学期)?(?:\(本学期\))?$/.exec(normalized)
  if (!match) return null
  const [, start, end, season] = match
  if (end && Number(end) !== Number(start) + 1) return null
  // A single calendar year names the year in which that semester starts.
  const firstYear = Number(start) - (!end && season === '春' ? 1 : 0)
  if (firstYear < 1000 || firstYear >= 9999) return null
  return { academicYear: academicYear(firstYear), season: season as TermSeason }
}

function termLabel (value?: string): string {
  const text = value?.trim() ?? ''
  return ['不指定学期', '未指定学期', '未设置学期'].includes(text) ? '' : text
}

export function displayTerm (value?: string): string {
  const parsed = parseAcademicTerm(value)
  return parsed ? formatAcademicTerm(parsed) : termLabel(value)
}

export function courseGroupKey (course: Course): string {
  if (course.archivedAt) return 'archived'
  const term = parseAcademicTerm(course.term)
  if (term) return formatAcademicTerm(term)
  return termLabel(course.term) ? 'other' : 'unspecified'
}

export interface CourseGroup {
  key: string
  label: string
  courses: Course[]
  defaultOpen: boolean
}

function termOrder (term: string): number {
  return Number(term.slice(0, 4)) * 2 + Number(term.endsWith('春'))
}

/** Keep the original order within each semester. Archive is independent of dates. */
export function groupCourses (courses: Course[], current: string, selectedId?: string | null) {
  const buckets = new Map<string, Course[]>()
  for (const course of courses) {
    const key = courseGroupKey(course)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(course)
    else buckets.set(key, [course])
  }

  const group = (key: string, label: string, defaultOpen = false): CourseGroup =>
    ({ key, label, courses: buckets.get(key) ?? [], defaultOpen })
  const currentKey = displayTerm(current)
  const terms = new Set([currentKey])
  for (const key of buckets.keys()) {
    if (key !== 'archived' && key !== 'other' && key !== 'unspecified') terms.add(key)
  }
  const semesters = [...terms]
    .sort((a, b) => termOrder(b) - termOrder(a))
    .map(key => group(key, key, key === currentKey))
  if (buckets.has('other')) semesters.push(group('other', '其他学期'))
  if (buckets.has('unspecified')) semesters.push(group('unspecified', '未指定学期', true))
  const archived = group('archived', '已归档')
  const selected = courses.find(course => course.id === selectedId)
    ?? buckets.get(currentKey)?.[0] ?? semesters.find(item => item.courses.length)?.courses[0] ?? archived.courses[0]
  return { semesters, archived, selected }
}
