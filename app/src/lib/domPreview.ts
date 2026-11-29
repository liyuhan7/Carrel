// Shared DOM preview interactions for HTML document viewers (Markdown):
// - Text selection capture inside a container for SelectionMenu
// - Non-destructive find-in-page highlighting via CSS Custom Highlight API

export interface DomSelectPayload {
  text: string
  page: number
  x: number
  y: number
}

const FIND_KEY = 'carrel-find'
const FIND_ACTIVE_KEY = 'carrel-find-active'

/**
 * Captures the active browser text selection if it starts and ends inside
 * `container`, returning viewport coordinates for anchoring SelectionMenu.
 */
export function captureContainerSelection (
  container: HTMLElement | null,
  page: number,
  fallbackPoint?: { x: number; y: number }
): DomSelectPayload | null {
  if (!container) return null
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) {
    return null
  }
  const text = selection.toString().replace(/\s+/g, ' ').trim()
  if (!text) return null

  const rects = range.getClientRects()
  const rect = rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect()
  const x = rect.width > 0 || rect.height > 0 ? rect.left + rect.width / 2 : (fallbackPoint?.x ?? 0)
  const y = rect.width > 0 || rect.height > 0 ? rect.bottom : (fallbackPoint?.y ?? 0)
  return { text, page, x, y }
}

/** Collects case-insensitive DOM Range matches inside `container` without mutating nodes. */
export function findRangesInContainer (container: HTMLElement, query: string): Range[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []

  const ranges: Range[] = []
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      const parent = node.parentElement
      if (!parent) return NodeFilter.FILTER_REJECT
      const tag = parent.tagName.toLowerCase()
      if (tag === 'style' || tag === 'script' || tag === 'noscript') return NodeFilter.FILTER_REJECT
      return node.nodeValue && node.nodeValue.trim().length > 0
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP
    }
  })

  let current = walker.nextNode()
  while (current) {
    const value = current.nodeValue ?? ''
    const lower = value.toLowerCase()
    let from = 0
    while (from <= lower.length - needle.length) {
      const idx = lower.indexOf(needle, from)
      if (idx < 0) break
      const range = document.createRange()
      range.setStart(current, idx)
      range.setEnd(current, idx + needle.length)
      ranges.push(range)
      from = idx + needle.length
      if (ranges.length >= 2000) return ranges
    }
    current = walker.nextNode()
  }
  return ranges
}

export function clearDomFindHighlights (): void {
  const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
  if (!registry) return
  registry.delete(FIND_KEY)
  registry.delete(FIND_ACTIVE_KEY)
}

/**
 * Highlights all matches via the CSS Custom Highlight API and returns the
 * collected Range list so callers can scroll to the active match.
 */
export function paintDomFindHighlights (
  container: HTMLElement | null,
  query: string,
  activeIndex: number
): Range[] {
  clearDomFindHighlights()
  if (!container || !query.trim()) return []

  const ranges = findRangesInContainer(container, query)
  if (!ranges.length) return []

  const HighlightCtor = (globalThis as unknown as { Highlight?: new (...items: Range[]) => unknown }).Highlight
  const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
  if (HighlightCtor && registry) {
    const safeIdx = ((activeIndex % ranges.length) + ranges.length) % ranges.length
    const others = ranges.filter((_, i) => i !== safeIdx)
    if (others.length) registry.set(FIND_KEY, new HighlightCtor(...others))
    registry.set(FIND_ACTIVE_KEY, new HighlightCtor(ranges[safeIdx]))
  }
  return ranges
}

export function scrollRangeIntoView (range: Range | undefined): void {
  if (!range) return
  const el =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement
  el?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' })
}
