import type { ChatMessage, Rect } from '../types'
import { textCache, useStore } from '../store'
import type { CitationTarget } from '../lib/citations'
import { locateQuote } from '../lib/verify'
import { effectivePdfRevision, isOfficeDocument, isPdfMode } from '../lib/office'

/** Shared by details, inline buttons and preview. Verify the current page again
 * for old answers, which have no stored ambiguity flag. */
export async function jumpCitation (m: ChatMessage, target: CitationTarget) {
  const { fileId, page, citation } = target
  if (!page || !fileId) return useStore.getState().notify('未能确定引用出处，可展开引用详情核对。')
  return jumpEvidence(m, fileId, page, citation?.quote, undefined, target)
}

export async function jumpEvidence (
  m: ChatMessage, fileId: string | undefined, page: number, quote = '', rects?: Rect[], citation?: CitationTarget
) {
  const s = useStore.getState()
  if (!fileId || !s.files.some(f => f.id === fileId && !f.missing)) {
    return s.notify('原资料不可用，已保留提问时的摘录。', 'error')
  }
  if (!Number.isSafeInteger(page) || page < 1) return s.notify('原页已不存在。', 'error')
  try {
    await s.openFile(fileId)
  } catch {
    return s.notify('无法打开原资料，已保留提问时的摘录。', 'error')
  }
  // Office conversion replaces both the extracted pages and the preview revision.
  if (useStore.getState().convertingFiles[fileId]) {
    await new Promise<void>(resolve => {
      const stop = useStore.subscribe(state => {
        if (!state.convertingFiles[fileId] || state.workspace.activeTab !== fileId || state.view !== 'workspace') {
          stop()
          resolve()
        }
      })
    })
  }
  const current = useStore.getState()
  if (current.view !== 'workspace' || current.workspace.activeTab !== fileId) return
  const file = current.files.find(f => f.id === fileId)
  if (!file || file.missing || (isOfficeDocument(file) && !isPdfMode(file))) return
  if (file.pageCount && page > file.pageCount) return s.notify('原页已不存在。', 'error')
  const evidence = file.id === m.fileId ? m.evidence : undefined
  const region = rects?.length ? evidence?.regionDraft : undefined
  const stale = file.changed || (evidence?.hash && file.hash !== evidence.hash) ||
    (region && (region.revision !== effectivePdfRevision(file) || region.selector.page !== page)) ||
    (rects?.length && evidence?.region && !region && isOfficeDocument(file))
  let warning = ''
  if (stale) {
    warning = '资料版本已变，仅定位到页面。'
  } else if (citation) {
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
