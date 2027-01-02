// Renderer-side orchestration for importing Markdown notes from files or drag-and-drop.

import { useStore } from '../store'
import { prepareImportedNote, type ImportImageStats } from './noteImport'

export interface ImportNotesOptions {
  courseId?: string | null
  onImported?: (ids: string[], firstCourseId: string | null) => void
}

function summarizeImport (
  importedCount: number,
  failedCount: number,
  stats: ImportImageStats
): string {
  const parts = [importedCount === 1 ? '已导入 1 篇笔记' : `已导入 ${importedCount} 篇笔记`]
  if (stats.importedImages > 0) parts.push(`内嵌 ${stats.importedImages} 张本地图片`)
  const unembedded = stats.skippedLocalImages + stats.externalImages
  if (unembedded > 0) parts.push(`${unembedded} 张外部或缺失图片未内嵌`)
  if (failedCount > 0) parts.push(`${failedCount} 个文件读取失败`)
  return parts.join('，')
}

export async function importMarkdownPaths (
  filePaths: string[],
  options: ImportNotesOptions = {}
): Promise<string[]> {
  const state = useStore.getState()
  const mdPaths = filePaths.filter((p) => /\.(?:md|markdown)$/i.test(p))
  if (mdPaths.length === 0) {
    state.notify('请选择 Markdown（.md / .markdown）文件', 'error')
    return []
  }
  if (!window.cs?.readImportNoteFile) {
    state.notify('当前环境不支持本地文件导入', 'error')
    return []
  }

  const defaultCourseId = options.courseId && state.courses.some((c) => c.id === options.courseId)
    ? options.courseId
    : null

  const prepared: Array<{ title: string; body: string; courseId: string | null }> = []
  const totals: ImportImageStats = { importedImages: 0, skippedLocalImages: 0, externalImages: 0 }
  let failed = 0

  for (const filePath of mdPaths) {
    try {
      const payload = await window.cs.readImportNoteFile(filePath)
      const note = await prepareImportedNote(
        { fileName: payload.fileName, content: payload.content },
        {
          defaultCourseId,
          courses: state.courses,
          handlers: {
            importLocalImage: (relPath) => window.cs.importNoteLocalImage(payload.filePath, relPath),
            saveDataImage: (bytes, mime) => window.cs.saveNoteImage(bytes, mime)
          }
        }
      )
      prepared.push({ title: note.title, body: note.body, courseId: note.courseId })
      totals.importedImages += note.stats.importedImages
      totals.skippedLocalImages += note.stats.skippedLocalImages
      totals.externalImages += note.stats.externalImages
    } catch {
      failed++
    }
  }

  if (prepared.length === 0) {
    state.notify('未能导入所选 Markdown 文件', 'error')
    return []
  }

  const ids = useStore.getState().importNotes(prepared)
  options.onImported?.(ids, prepared[0].courseId)
  useStore.getState().notify(summarizeImport(ids.length, failed, totals))
  return ids
}

export async function pickAndImportNotes (options: ImportNotesOptions = {}): Promise<string[]> {
  if (!window.cs?.pickImportNotes) {
    useStore.getState().notify('当前环境不支持本地文件导入', 'error')
    return []
  }
  const paths = await window.cs.pickImportNotes()
  if (!paths.length) return []
  return importMarkdownPaths(paths, options)
}
