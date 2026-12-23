import type { ChatMessage, Rect } from '../types'
import { textCache, useStore } from '../store'
import type { CitationTarget } from '../lib/citations'
import { locateQuote } from '../lib/verify'

/** Shared by details, inline buttons and preview. Verify the current page again
 * for old answers, which have no stored ambiguity flag. */
export async function jumpCitation (m: ChatMessage, target: CitationTarget) {
  const { fileId, page, citation, ambiguous } = target
  const s = useStore.getState()
  if (!page || !fileId) return s.notify('未能确定引用出处，可展开引用详情核对。')
  const current = textCache.get(fileId)?.[page - 1]
  const hit = citation && current != null ? locateQuote(citation.quote, [current]) : null
  let quote = citation?.quote ?? ''
  if (ambiguous || hit?.ambiguous) {
    s.notify('原文无法唯一定位，已定位到页面。可展开引用详情核对。')
    quote = ''
  } else if (!citation || (current != null && !hit)) {
    s.notify('当前页未能核实原文，仅定位到页面。')
    quote = ''
  }
  return jumpEvidence(m, fileId, page, quote)
}

export async function jumpEvidence (
  m: ChatMessage, fileId: string | undefined, page: number, quote = '', rects?: Rect[]
) {
  const s = useStore.getState()
  const file = s.files.find(f => f.id === fileId)
  if (!file || file.missing) return s.notify('原资料不可用，已保留提问时的摘录。', 'error')
  if (!Number.isSafeInteger(page) || page < 1 || (file.pageCount && page > file.pageCount)) {
    return s.notify('原页已不存在。', 'error')
  }
  await s.openFile(file.id)
  if (useStore.getState().workspace.activeTab !== file.id) return
  s.setReaderPanel('doc')
  s.setPage(file.id, page)
  if (file.changed || (file.id === m.fileId && m.evidence?.hash && file.hash !== m.evidence.hash)) {
    s.notify('资料版本已变，仅定位到页面。')
    rects = undefined
    quote = ''
  }
  s.focusOn(file.id, page, quote, rects)
}
