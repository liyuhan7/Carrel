import { useMemo, useRef, useState } from 'react'
import { ActionDialog } from '../components/ActionDialog'
import { NewNoteFields } from '../components/NewNoteDialog'
import { useCourseOptions } from '../components/CourseFilter'
import { Select } from '../components/Select'
import { IconSource } from '../components/Icons'
import { uid } from '../lib/format'
import { useStore } from '../store'
import type { Note } from '../types'
import {
  buildQuestionNoteMarkdown,
  hasQuestionUserAnswer,
  pickDefaultTargetNoteId
} from './engine'
import type { QuizChatMessage, QuizQuestion, StudySourceRef } from './types'

const NEW_NOTE_VALUE = '__new__'

export interface SaveToNotePayload {
  targetNoteId: string | null
  newNote?: { title: string; courseId: string | null }
  operationId: string
  content: string
  source?: StudySourceRef
}

export function SaveToNoteDialog ({
  courseId,
  notes,
  mode,
  question,
  chat = [],
  initialMarkdown = '',
  defaultTitle,
  source,
  onClose,
  onConfirm
}: {
  courseId: string | null
  notes: Note[]
  mode: 'quiz' | 'mindmap'
  question?: QuizQuestion
  chat?: QuizChatMessage[]
  initialMarkdown?: string
  defaultTitle: string
  source?: StudySourceRef
  onClose: () => void
  onConfirm: (payload: SaveToNotePayload) => Promise<void>
}) {
  const courseOptions = useCourseOptions()
  const sourceAvailable = useStore(state => !source ||
    (source.kind === 'file' ? state.files : state.notes).some(item => item.id === source.id))
  const { sameCourseNotes, otherNotes } = useMemo(() => {
    const sorted = [...notes].sort((a, b) => b.updatedAt - a.updatedAt)
    return {
      sameCourseNotes: sorted.filter((note) => (note.courseId ?? null) === courseId),
      otherNotes: sorted.filter((note) => (note.courseId ?? null) !== courseId)
    }
  }, [notes, courseId])

  const defaultTarget = useMemo(() => {
    const match = pickDefaultTargetNoteId(notes, courseId)
    return match ?? NEW_NOTE_VALUE
  }, [notes, courseId])

  const [target, setTarget] = useState(defaultTarget)
  const [newTitle, setNewTitle] = useState(defaultTitle)
  const [newCourse, setNewCourse] = useState(courseId)
  const [operationId] = useState(() => uid())
  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [includePrompt, setIncludePrompt] = useState(true)
  const [includeAnswer, setIncludeAnswer] = useState(Boolean(question && hasQuestionUserAnswer(question)))
  const [includeExplanation, setIncludeExplanation] = useState(true)
  const [includeChat, setIncludeChat] = useState(chat.length > 0)
  const [includeSource, setIncludeSource] = useState(true)

  const assembled = useMemo(() => {
    if (mode === 'quiz' && question) {
      return buildQuestionNoteMarkdown(question, {
        includePrompt,
        includeAnswer,
        includeExplanation,
        includeChat,
        chat
      })
    }
    return initialMarkdown
  }, [mode, question, includePrompt, includeAnswer, includeExplanation, includeChat, chat, initialMarkdown])

  // Keep edits when toggling the included sections and then switching back.
  const [edits, setEdits] = useState<Record<string, string>>({})
  const sectionKey = [includePrompt, includeAnswer, includeExplanation, includeChat].map(Number).join('')
  const content = edits[sectionKey] ?? assembled
  const creating = target === NEW_NOTE_VALUE
  const validTarget = creating
    ? newTitle.trim() && (!newCourse || courseOptions.some(c => c.id === newCourse))
    : notes.some(n => n.id === target)
  const canConfirm = content.trim() && validTarget && !saving
  const canIncludeAnswer = Boolean(question && hasQuestionUserAnswer(question))
  const canIncludeChat = chat.length > 0

  const confirm = async () => {
    if (pending.current || !canConfirm) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      await onConfirm({
        targetNoteId: creating ? null : target,
        newNote: creating ? { title: newTitle.trim(), courseId: newCourse } : undefined,
        operationId,
        content: content.trim(),
        source: sourceAvailable && includeSource ? source : undefined
      })
    } catch (err) {
      pending.current = false
      setSaving(false)
      setError((err as Error).message || '写入失败，请重试。')
    }
  }

  return (
    <ActionDialog
      title="沉淀到笔记"
      action={saving ? '正在写入…' : creating ? '新建并写入' : '写入笔记'}
      disabled={!canConfirm}
      onClose={() => { if (!pending.current) onClose() }}
      onConfirm={() => void confirm()}
    >
      <div className="save-note-dialog" inert={saving}>
        <label className="field">
          <span>目标笔记</span>
          <Select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="目标笔记">
            <option value={NEW_NOTE_VALUE}>新建笔记</option>
            {sameCourseNotes.length > 0 ? (
              <optgroup label="当前课程">
                {sameCourseNotes.map((note) => (
                  <option key={note.id} value={note.id}>{note.title || '未命名笔记'}</option>
                ))}
              </optgroup>
            ) : null}
            {otherNotes.length > 0 ? (
              <optgroup label="其他课程">
                {otherNotes.map((note) => (
                  <option key={note.id} value={note.id}>
                    {note.title || '未命名笔记'} · {courseOptions.find(c => c.id === note.courseId)?.label ?? '未归类'}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </Select>
        </label>

        {creating ? (
          <NewNoteFields title={newTitle} courseId={newCourse} onTitle={setNewTitle} onCourse={setNewCourse} />
        ) : null}

        {mode === 'quiz' ? (
          <div className="save-note-checks" role="group" aria-label="包含内容">
            <label className="save-note-check">
              <input type="checkbox" checked={includePrompt} onChange={(e) => setIncludePrompt(e.target.checked)} />
              <span>题目</span>
            </label>
            {canIncludeAnswer ? (
              <label className="save-note-check">
                <input type="checkbox" checked={includeAnswer} onChange={(e) => setIncludeAnswer(e.target.checked)} />
                <span>我的作答</span>
              </label>
            ) : null}
            <label className="save-note-check">
              <input type="checkbox" checked={includeExplanation} onChange={(e) => setIncludeExplanation(e.target.checked)} />
              <span>参考解析</span>
            </label>
            {canIncludeChat ? (
              <label className="save-note-check">
                <input type="checkbox" checked={includeChat} onChange={(e) => setIncludeChat(e.target.checked)} />
                <span>AI 追问（{chat.length}）</span>
              </label>
            ) : null}
          </div>
        ) : null}

        <label className="field">
          <span>内容预览</span>
          <textarea
            className="save-note-preview"
            rows={6}
            value={content}
            onChange={(e) => {
              const value = e.target.value
              setEdits(prev => ({ ...prev, [sectionKey]: value }))
            }}
          />
        </label>

        {error && <p className="quiz-chat-error" role="alert">{error}</p>}
        {source && !(source.kind === 'note' && source.id === target) ? (
          sourceAvailable ? (
            <label className="save-note-source save-note-check">
              <input
                type="checkbox"
                checked={includeSource}
                onChange={(e) => setIncludeSource(e.target.checked)}
              />
              <IconSource size={12} />
              <span>{includeSource
                ? `附带来源：${source.title}${source.page ? ` · 第 ${source.page} 页` : ''}`
                : '不插入来源'}</span>
            </label>
          ) : (
            <div className="save-note-source">
              <IconSource size={12} />
              <span>{`来源「${source.title}」已移除，将仅写入内容。`}</span>
            </div>
          )
        ) : null}
      </div>
    </ActionDialog>
  )
}
