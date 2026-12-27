import type { ChatMessage, Rect } from '../types'
import { textCache, useStore } from '../store'
import type { CitationTarget } from '../lib/citations'
import { locateQuote } from '../lib/verify'
import { effectivePdfRevision, isOfficeDocument, isPdfMode } from '../lib/office'
import { checkFileRevision } from '../region/source'
import { evidenceVersionChanged } from './revision'

/** Shared by details, inline buttons and preview. Verify the current page again
 * for old answers, which have no stored ambiguity flag. */
export async function jumpCitation (m: ChatMessage, target: CitationTarget) {
  const { fileId, page, citation } = target
  if (!page || !fileId) return useStore.getState().notify('未能确定引用出处，可展开引用详情核对。')
  return jumpEvidence(m, fileId, page, citation?.quote, undefined, target)
}

let jumpSeq = 0

export async function jumpEvidence (
  m: ChatMessage, fileId: string | undefined, page: number, quote = '', rects?: Rect[], citation?: CitationTarget
) {
  const s = useStore.getState()
  const target = s.files.find(f => f.id === fileId)
  if (!fileId || !target || target.missing) {
    return s.notify('原资料不可用，已保留提问时的摘录。', 'error')
  }
  // Changed files and Office conversions can still update their page count on open.
  const knownPages = !target.changed && !isOfficeDocument(target) && target.pageCount
  if (!Number.isSafeInteger(page) || page < 1 || (knownPages && page > knownPages)) {
    return s.notify('原页已不存在。', 'error')
  }
  const seq = ++jumpSeq
  try {
    await s.openFile(fileId, () => {
      if (seq !== jumpSeq) return false
      // Record only the navigation that will activate, including page-only jumps.
      window.dispatchEvent(new Event('carrel:follow-document'))
      return true
    })
  } catch {
    if (seq !== jumpSeq) return
    return s.notify('无法打开原资料，已保留提问时的摘录。', 'error')
  }
  if (seq !== jumpSeq) return
  // Office conversion replaces both the extracted pages and the preview revision.
  if (useStore.getState().convertingFiles[fileId]) {
    await new Promise<void>(resolve => {
      const stop = useStore.subscribe(state => {
        if (seq !== jumpSeq || !state.convertingFiles[fileId] || state.workspace.activeTab !== fileId || state.view !== 'workspace') {
          stop()
          resolve()
        }
      })
    })
  }
  if (seq !== jumpSeq) return
  const current = useStore.getState()
  if (current.view !== 'workspace' || current.workspace.activeTab !== fileId) return
  const file = current.files.find(f => f.id === fileId)
  if (!file || file.missing || (isOfficeDocument(file) && !isPdfMode(file))) return
  if (file.pageCount && page > file.pageCount) return s.notify('原页已不存在。', 'error')
  let warning = ''
  if (evidenceVersionChanged(m, file, page, !!rects?.length)) {
    warning = '资料版本已变，仅定位到页面。'
  } else if (quote || rects?.length) {
    try {
      await checkFileRevision(file)
    } catch (error) {
      warning = (error as Error).message
    }
    const latest = useStore.getState()
    const source = latest.files.find(f => f.id === fileId)
    if (seq !== jumpSeq || latest.view !== 'workspace' || latest.workspace.activeTab !== fileId || !source || source.missing ||
      effectivePdfRevision(source) !== effectivePdfRevision(file) ||
      (latest.focusQuote !== null && latest.focusQuote !== current.focusQuote)) return
  }
  if (!warning && citation) {
    const text = textCache.get(file.id)?.[page - 1]
    const hit = text && quote ? locateQuote(quote, [text]) : null
    if (citation.ambiguous || citation.citation?.ambiguous || hit?.ambiguous) {
      warning = '原文无法唯一定位，已定位到页面。可展开引用详情核对。'
    } else if (!hit) warning = '当前页未能核实原文，仅定位到页面。'
  }
  s.setReaderPanel('doc')
  s.setPage(file.id, page)
  if (warning) s.notify(warning)
  s.focusOn(file.id, page, warning ? '' : quote, warning ? undefined : rects)
}
