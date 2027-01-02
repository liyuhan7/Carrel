import { useEffect, useMemo, useState } from 'react'
import { matchesCourse } from '../courses/classification'
import { buildMarkdownExport, buildPdfExport, sanitizeExportFilename } from '../notes/noteExport'
import { useStore } from '../store'
import type { Note, NoteExportProgress } from '../types'
import { ActionDialog } from './ActionDialog'
import { CourseOptions } from './CourseFilter'
import { courseNameOf } from './CourseSelect'
import { Select } from './Select'

export type ExportDialogTarget =
  | { kind: 'single'; note: Note }
  | { kind: 'batch'; initialScope?: 'filtered' | 'course' | 'all'; initialCourseId?: string | null; filteredIds?: string[] }

type ExportFormat = 'markdown' | 'pdf'
type BatchScope = 'filtered' | 'course' | 'all'

export function NoteExportDialog ({
  target,
  onClose
}: {
  target: ExportDialogTarget
  onClose: () => void
}) {
  const notes = useStore((s) => s.notes)
  const courses = useStore((s) => s.courses)
  const notify = useStore((s) => s.notify)

  const isBatch = target.kind === 'batch'
  const hasFiltered = isBatch && Array.isArray(target.filteredIds) && target.filteredIds.length > 0 && target.filteredIds.length < notes.length

  const [format, setFormat] = useState<ExportFormat>('markdown')
  const [scope, setScope] = useState<BatchScope>(() => {
    if (!isBatch) return 'all'
    if (target.initialScope === 'course') return 'course'
    if (target.initialScope === 'filtered' && hasFiltered) return 'filtered'
    return hasFiltered ? 'filtered' : 'all'
  })
  const [courseScopeId, setCourseScopeId] = useState<string>(() =>
    isBatch && target.initialCourseId ? target.initialCourseId : ''
  )
  const [groupByCourse, setGroupByCourse] = useState(true)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<NoteExportProgress | null>(null)

  useEffect(() => {
    if (!busy || format !== 'pdf') return
    return window.cs?.onNoteExportProgress?.((next) => setProgress(next))
  }, [busy, format])

  const targetNotes = useMemo<Note[]>(() => {
    if (target.kind === 'single') return [target.note]
    if (scope === 'filtered' && target.filteredIds) {
      const idSet = new Set(target.filteredIds)
      return notes.filter((n) => idSet.has(n.id))
    }
    if (scope === 'course') {
      const filterVal = courseScopeId || 'unfiled'
      return notes.filter((n) => matchesCourse(filterVal, n.courseId))
    }
    return notes
  }, [target, scope, courseScopeId, notes])

  const handleClose = () => {
    if (busy) {
      if (format === 'pdf') void window.cs?.cancelExportNotesPdf?.()
      return
    }
    onClose()
  }

  const handleConfirm = async () => {
    if (busy || targetNotes.length === 0) return
    if (!window.cs?.exportNotesMarkdown || !window.cs?.exportNotesPdf) {
      notify('当前环境不支持本地导出', 'error')
      return
    }

    const courseNameFor = (note: Note) => (note.courseId ? courseNameOf(note.courseId, courses) : '未归类')

    try {
      let chosenPath: string | null = null
      if (!isBatch) {
        const note = targetNotes[0]
        chosenPath = await window.cs.pickNoteExportFile({
          defaultName: sanitizeExportFilename(note.title || '未命名笔记'),
          format
        })
      } else {
        chosenPath = await window.cs.pickNoteExportDir()
      }
      if (!chosenPath) return

      setBusy(true)
      setProgress(null)

      if (format === 'markdown') {
        const result = !isBatch
          ? await window.cs.exportNotesMarkdown({
              mode: 'single',
              filePath: chosenPath,
              entry: buildMarkdownExport(targetNotes[0])
            })
          : await window.cs.exportNotesMarkdown({
              mode: 'batch',
              dirPath: chosenPath,
              entries: targetNotes.map((note) => {
                const courseName = courseNameFor(note)
                const built = buildMarkdownExport(note)
                return { ...built, subdir: groupByCourse ? courseName : undefined }
              })
            })

        if (result.ok) {
          const suffix = result.missingAssets > 0 ? `，${result.missingAssets} 张缺失图片已跳过` : ''
          const msg = result.count === 1
            ? `已导出 Markdown 笔记${suffix}`
            : `已导出 ${result.count} 篇 Markdown 笔记${suffix}`
          notify(msg, 'info', result.targetPath ? { label: '打开位置', onClick: () => void window.cs.reveal(result.targetPath!) } : undefined)
          onClose()
        }
      } else {
        const result = !isBatch
          ? await window.cs.exportNotesPdf({
              mode: 'single',
              filePath: chosenPath,
              entry: buildPdfExport(targetNotes[0], { courseName: courseNameFor(targetNotes[0]) })
            })
          : await window.cs.exportNotesPdf({
              mode: 'batch',
              dirPath: chosenPath,
              entries: targetNotes.map((note) => {
                const courseName = courseNameFor(note)
                const built = buildPdfExport(note, { courseName })
                return { ...built, subdir: groupByCourse ? courseName : undefined }
              })
            })

        if (result.canceled) {
          notify(result.count > 0 ? `已取消导出（已完成 ${result.count} 篇）` : '已取消导出')
        } else if (result.ok) {
          const suffix = result.missingAssets > 0 ? `，${result.missingAssets} 张缺失图片已跳过` : ''
          const msg = result.count === 1
            ? `已导出 PDF 笔记${suffix}`
            : `已导出 ${result.count} 篇 PDF 笔记${suffix}`
          notify(msg, 'info', result.targetPath ? { label: '打开位置', onClick: () => void window.cs.reveal(result.targetPath!) } : undefined)
          onClose()
        }
      }
    } catch (err) {
      notify((err as Error)?.message || '导出笔记失败', 'error')
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  const title = isBatch ? '批量导出笔记' : '导出笔记'
  const actionLabel = busy
    ? (progress && progress.total > 1 ? `导出中 ${progress.current}/${progress.total}…` : '导出中…')
    : (isBatch ? `导出 ${targetNotes.length} 篇` : '导出')

  return (
    <ActionDialog
      title={title}
      action={actionLabel}
      cancelLabel={busy && format === 'pdf' ? '取消导出' : '取消'}
      disabled={busy || targetNotes.length === 0}
      onClose={handleClose}
      onConfirm={() => void handleConfirm()}
    >
      {!isBatch ? (
        <p className="action-subject">{targetNotes[0].title || '未命名笔记'}</p>
      ) : null}

      <div className="field">
        <span>导出格式</span>
        <div className="export-segment" role="radiogroup" aria-label="导出格式">
          <button
            type="button"
            role="radio"
            aria-checked={format === 'markdown'}
            className={`export-segment-btn${format === 'markdown' ? ' is-active' : ''}`}
            disabled={busy}
            onClick={() => setFormat('markdown')}
          >
            Markdown (.md)
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={format === 'pdf'}
            className={`export-segment-btn${format === 'pdf' ? ' is-active' : ''}`}
            disabled={busy}
            onClick={() => setFormat('pdf')}
          >
            PDF (.pdf)
          </button>
        </div>
      </div>

      {isBatch ? (
        <div className="field">
          <span>导出范围</span>
          <Select
            aria-label="导出范围"
            disabled={busy}
            value={scope}
            onChange={(event) => setScope(event.target.value as BatchScope)}
          >
            {hasFiltered ? (
              <option value="filtered">当前筛选（{target.filteredIds!.length} 篇）</option>
            ) : null}
            <option value="all">全部笔记（{notes.length} 篇）</option>
            <option value="course">指定课程</option>
          </Select>
        </div>
      ) : null}

      {isBatch && scope === 'course' ? (
        <div className="field">
          <span>选择课程</span>
          <Select
            aria-label="选择课程"
            disabled={busy}
            value={courseScopeId}
            onChange={(event) => setCourseScopeId(event.target.value)}
          >
            <option value="">未归类</option>
            <CourseOptions />
          </Select>
        </div>
      ) : null}

      {isBatch && scope !== 'course' ? (
        <div className="export-checks">
          <label className="export-check">
            <input
              type="checkbox"
              disabled={busy}
              checked={groupByCourse}
              onChange={(e) => setGroupByCourse(e.target.checked)}
            />
            <span>按课程分文件夹</span>
          </label>
        </div>
      ) : null}

      {busy && progress ? (
        <p className="export-progress" role="status">
          正在生成（{progress.current}/{progress.total}）：{progress.title}
        </p>
      ) : null}
    </ActionDialog>
  )
}
