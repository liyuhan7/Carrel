// Data contracts for Carrel Study Studio (NotebookLM-inspired Quiz & Mind Map).

export interface StudySourceRef {
  kind: 'file' | 'note'
  id: string
  title: string
  page?: number
  quote?: string
}

export type QuizQuestionType = 'choice' | 'concept' | 'scenario'

export interface QuizGrading {
  method?: 'online' | 'local'
  score: number // 0..100
  verdict: 'mastered' | 'partial' | 'review'
  matchedPoints: string[]
  missedPoints: string[]
  feedback: string
  gradedAt: number
}

export type Confidence = 'low' | 'medium' | 'high'
export interface Attempt {
  at: number
  mode: 'practice' | 'exam'
  choice?: number
  answer?: string
  confidence?: Confidence
  grading?: QuizGrading
}

export interface QuizChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface QuizQuestion {
  id: string
  type: QuizQuestionType
  prompt: string
  /** Optional context block for concrete scenario questions. */
  scenario?: string
  /** 4 options for `choice` questions. */
  options?: string[]
  /** 0-based index of the correct option for `choice` questions. */
  answerIndex?: number
  /** Reference explanation / ideal answer for all types. */
  referenceAnswer: string
  /** Rubric key points used for subjective grading & self-check. */
  keyPoints: string[]
  source?: StudySourceRef
  /** User's submitted choice index or text answer. */
  userChoice?: number
  userAnswer?: string
  grading?: QuizGrading
  confidence?: Confidence
  attempts?: Attempt[]
  draft?: string
  gradingError?: string
  examDraft?: { choice?: number; answer?: string; confidence?: Confidence }
}

export interface QuizSet {
  exam?: 'active' | 'submitted'
  filter?: 'all' | 'todo' | 'review'
  id: string
  courseId: string | null
  title: string
  sourceFileIds: string[]
  sourceNoteIds: string[]
  questions: QuizQuestion[]
  createdAt: number
  updatedAt: number
  isDemo?: boolean
}

export interface MindMapNode {
  id: string
  label: string
  summary?: string
  source?: StudySourceRef
  children?: MindMapNode[]
}

export interface MindMapArtifact {
  id: string
  courseId: string | null
  title: string
  sourceFileIds: string[]
  sourceNoteIds: string[]
  root: MindMapNode
  createdAt: number
  updatedAt: number
  isDemo?: boolean
}
