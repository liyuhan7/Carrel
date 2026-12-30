export interface PageSpan {
  page: number
  top: number
  bottom: number
}

const MAX_BUFFERED_PAGES = 12

/**
 * Returns the inclusive [startPage, endPage] range that should stay rendered:
 * every page intersecting the viewport plus `overscan` neighbouring pages above
 * and below (while keeping memory bounded on extreme zoom-outs).
 */
export function visibleRenderRange (
  spans: PageSpan[],
  viewTop: number,
  viewBottom: number,
  fallbackPage: number,
  overscan = 1
): [number, number] {
  if (!spans.length) return [fallbackPage, fallbackPage]
  const minPage = spans[0].page
  const maxPage = spans[spans.length - 1].page

  let firstIdx = -1
  let lastIdx = -1
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i]
    if (span.bottom >= viewTop && span.top <= viewBottom) {
      if (firstIdx === -1) firstIdx = i
      lastIdx = i
    } else if (span.top > viewBottom && firstIdx !== -1) {
      break
    }
  }

  if (firstIdx === -1) {
    const clamped = Math.max(minPage, Math.min(maxPage, fallbackPage))
    return [Math.max(minPage, clamped - overscan), Math.min(maxPage, clamped + overscan)]
  }

  const visibleCount = lastIdx - firstIdx + 1
  const budget = Math.max(0, MAX_BUFFERED_PAGES - visibleCount)
  const pad = Math.min(overscan, Math.floor(budget / 2))
  const extraAfter = pad < overscan && budget % 2 === 1 ? 1 : 0

  const startIdx = Math.max(0, firstIdx - pad)
  const endIdx = Math.min(spans.length - 1, lastIdx + pad + extraAfter)
  return [spans[startIdx].page, spans[endIdx].page]
}
