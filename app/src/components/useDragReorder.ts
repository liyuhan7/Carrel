import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { findLiveDropIndex, type DropPlacement, type ItemRect, type LastSwapGuard } from '../courses/order'

const DRAG_THRESHOLD_PX = 6

const IGNORE_SELECTOR = [
  'input',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '.popover-wrap',
  '.popover-panel',
  '.session-actions',
  '.row-actions',
  '.course-select'
].join(', ')

export interface DragReorderOptions {
  ids: string[]
  orientation: 'grid' | 'list'
  enabled?: boolean
  onReorder: (fromId: string, toId: string, placement: DropPlacement) => void
}

const AUTO_SCROLL_EDGE_PX = 76
const AUTO_SCROLL_MIN_PX = 3
const AUTO_SCROLL_MAX_EXTRA_PX = 19

function findScrollParent (el: HTMLElement | null): HTMLElement | null {
  let fallback: HTMLElement | null = null
  let node: HTMLElement | null = el
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node)
    if (/(auto|scroll)/.test(style.overflowY) || /(auto|scroll)/.test(style.overflowX)) {
      if (node.scrollHeight > node.clientHeight + 1) return node
      if (!fallback) fallback = node
    }
    node = node.parentElement
  }
  return fallback ?? (document.scrollingElement as HTMLElement | null)
}

function stripCloneAttrs (root: HTMLElement) {
  const walk = (el: Element) => {
    el.removeAttribute('id')
    el.removeAttribute('data-drag-item-id')
    el.removeAttribute('data-dragging')
    el.removeAttribute('data-drop-edge')
    for (const child of Array.from(el.children)) walk(child)
  }
  walk(root)
}

function createGhostElement (sourceEl: HTMLElement): {
  shell: HTMLDivElement
  rect: DOMRect
} {
  const shell = document.createElement('div')
  const hostClass = sourceEl.closest('.course-page')
    ? 'course-page'
    : sourceEl.closest('.library-desk')
      ? 'library-desk'
      : ''
  shell.className = hostClass ? `drag-ghost-shell ${hostClass}` : 'drag-ghost-shell'
  shell.setAttribute('aria-hidden', 'true')

  const isRow = sourceEl.tagName === 'TR'
  const isCard = sourceEl.classList.contains('course-file-card') || sourceEl.classList.contains('lib-file')
  const visualEl = isCard
    ? (sourceEl.querySelector<HTMLElement>('.lib-stage, .course-paper') ?? sourceEl)
    : sourceEl
  const rect = visualEl.getBoundingClientRect()

  if (isCard) {
    shell.style.setProperty('--preview-height', `${rect.height}px`)
    shell.style.setProperty('--lib-stage', `${rect.height}px`)
  }

  const inner = document.createElement('div')
  inner.className = isCard ? 'drag-ghost-card is-grid-card' : 'drag-ghost-card'

  const clone = visualEl.cloneNode(true) as HTMLElement
  stripCloneAttrs(clone)

  if (isRow) {
    const srcTable = sourceEl.closest('table')
    const table = document.createElement('table')
    table.className = srcTable ? `${srcTable.className} drag-ghost-table` : 'table drag-ghost-table'
    table.style.width = `${rect.width}px`
    const srcCells = Array.from(sourceEl.children) as HTMLElement[]
    const cloneCells = Array.from(clone.children) as HTMLElement[]
    srcCells.forEach((cell, idx) => {
      const target = cloneCells[idx]
      if (!target) return
      const cellRect = cell.getBoundingClientRect()
      target.style.width = `${cellRect.width}px`
    })
    const tbody = document.createElement('tbody')
    tbody.appendChild(clone)
    table.appendChild(tbody)
    inner.appendChild(table)
  } else {
    clone.style.width = `${rect.width}px`
    clone.style.height = `${rect.height}px`
    clone.style.margin = '0'
    inner.appendChild(clone)
  }

  shell.appendChild(inner)
  document.body.appendChild(shell)
  return { shell, rect }
}

function prefersReducedMotion (): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

export function useDragReorder ({ ids, orientation, enabled = true, onReorder }: DragReorderOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [previewIds, setPreviewIds] = useState<string[] | null>(null)

  const latest = useRef({ ids, orientation, onReorder })
  latest.current = { ids, orientation, onReorder }

  const slotRectsRef = useRef<Map<string, ItemRect>>(new Map())
  const prevVisualRectsRef = useRef<Map<string, ItemRect>>(new Map())
  const scrollParentRef = useRef<HTMLElement | null>(null)
  const capturedScrollRef = useRef({ left: 0, top: 0 })

  const active = useRef<{
    id: string
    sourceEl: HTMLElement
    pointerId: number
    startX: number
    startY: number
    lastX: number
    lastY: number
    offsetX: number
    offsetY: number
    started: boolean
    preview: string[]
    ghostShell: HTMLDivElement | null
    lastSwap: LastSwapGuard | null
    scrollRaf: number | null
    lastFrameTs: number
  } | null>(null)

  const clearBodyClass = () => {
    document.body.classList.remove('is-reordering')
  }

  const removeGhost = () => {
    const shell = active.current?.ghostShell
    if (shell) {
      shell.remove()
      if (active.current) active.current.ghostShell = null
    }
  }

  const snapshotVisualRects = useCallback(() => {
    const container = containerRef.current
    const map = new Map<string, ItemRect>()
    if (!container) return map
    const els = container.querySelectorAll<HTMLElement>('[data-drag-item-id]')
    for (const el of els) {
      const id = el.dataset.dragItemId
      if (!id) continue
      const r = el.getBoundingClientRect()
      map.set(id, { left: r.left, top: r.top, width: r.width, height: r.height })
    }
    return map
  }, [])

  // Measure pure layout rects after every previewIds commit and FLIP-animate shifted siblings.
  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return
    const els = Array.from(container.querySelectorAll<HTMLElement>('[data-drag-item-id]'))

    if (!previewIds) {
      for (const el of els) {
        el.style.transition = ''
        el.style.transform = ''
      }
      slotRectsRef.current.clear()
      prevVisualRectsRef.current.clear()
      return
    }

    // Clear active transforms to read true target layout geometry.
    for (const el of els) {
      el.style.transition = 'none'
      el.style.transform = ''
    }

    const layoutRects = new Map<string, ItemRect>()
    for (const el of els) {
      const id = el.dataset.dragItemId
      if (!id) continue
      const r = el.getBoundingClientRect()
      layoutRects.set(id, { left: r.left, top: r.top, width: r.width, height: r.height })
    }
    slotRectsRef.current = layoutRects

    const scrollParent = findScrollParent(container)
    scrollParentRef.current = scrollParent
    capturedScrollRef.current = {
      left: scrollParent?.scrollLeft ?? 0,
      top: scrollParent?.scrollTop ?? 0
    }

    const prevRects = prevVisualRectsRef.current
    if (prevRects.size > 0 && !prefersReducedMotion()) {
      const moved: HTMLElement[] = []
      for (const el of els) {
        const id = el.dataset.dragItemId
        if (!id || id === draggingId) continue
        const prev = prevRects.get(id)
        const next = layoutRects.get(id)
        if (!prev || !next) continue
        const dx = prev.left - next.left
        const dy = prev.top - next.top
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`
          moved.push(el)
        }
      }
      if (moved.length > 0) {
        void container.offsetHeight
        for (const el of moved) {
          el.style.transition = 'transform 190ms cubic-bezier(0.22, 1, 0.36, 1)'
          el.style.transform = ''
        }
      }
    } else {
      for (const el of els) {
        el.style.transition = ''
      }
    }
    prevVisualRectsRef.current.clear()
  }, [previewIds, draggingId])

  useEffect(() => {
    const suppressNextClick = (event: MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
    }

    const stopAutoScroll = (state: NonNullable<typeof active.current>) => {
      if (state.scrollRaf !== null) {
        window.cancelAnimationFrame(state.scrollRaf)
        state.scrollRaf = null
      }
    }

    const finish = (commit: boolean) => {
      const state = active.current
      if (!state) return
      stopAutoScroll(state)
      if (state.ghostShell) state.ghostShell.remove()
      active.current = null
      clearBodyClass()
      setDraggingId(null)
      setPreviewIds(null)

      if (state.started) {
        window.addEventListener('click', suppressNextClick, { capture: true, once: true })
        window.setTimeout(() => window.removeEventListener('click', suppressNextClick, { capture: true }), 180)
        if (commit) {
          const origIds = latest.current.ids
          const origIdx = origIds.indexOf(state.id)
          const nextIdx = state.preview.indexOf(state.id)
          if (origIdx >= 0 && nextIdx >= 0 && nextIdx !== origIdx) {
            const targetId = nextIdx < state.preview.length - 1
              ? state.preview[nextIdx + 1]
              : state.preview[nextIdx - 1]
            const placement: DropPlacement = nextIdx < state.preview.length - 1 ? 'before' : 'after'
            if (targetId && targetId !== state.id) {
              latest.current.onReorder(state.id, targetId, placement)
            }
          }
        }
      }
    }

    const positionGhost = (shell: HTMLDivElement, x: number, y: number) => {
      shell.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
    }

    const getViewportBounds = (scrollEl: HTMLElement | null) => {
      const isDoc = !scrollEl || scrollEl === document.scrollingElement || scrollEl === document.documentElement || scrollEl === document.body
      if (isDoc) return { top: 0, bottom: window.innerHeight }
      const r = scrollEl.getBoundingClientRect()
      return { top: Math.max(0, r.top), bottom: Math.min(window.innerHeight, r.bottom) }
    }

    const evaluateReorder = (state: NonNullable<typeof active.current>, clientX: number, clientY: number) => {
      const scrollParent = scrollParentRef.current
      const { top, bottom } = getViewportBounds(scrollParent)
      const clampedY = bottom - top > 24
        ? Math.max(top + 10, Math.min(bottom - 10, clientY))
        : clientY
      const adjX = clientX + ((scrollParent?.scrollLeft ?? 0) - capturedScrollRef.current.left)
      const adjY = clampedY + ((scrollParent?.scrollTop ?? 0) - capturedScrollRef.current.top)

      const hit = findLiveDropIndex({
        previewIds: state.preview,
        draggingId: state.id,
        rects: slotRectsRef.current,
        orientation: latest.current.orientation,
        pointerX: adjX,
        pointerY: adjY,
        lastSwap: state.lastSwap
      })
      if (!hit) return

      const fromIdx = state.preview.indexOf(state.id)
      if (fromIdx < 0 || hit.targetIndex === fromIdx) return

      prevVisualRectsRef.current = snapshotVisualRects()
      const nextPreview = state.preview.filter((id) => id !== state.id)
      nextPreview.splice(hit.targetIndex, 0, state.id)
      state.preview = nextPreview
      state.lastSwap = { id: hit.targetId, x: adjX, y: adjY }
      setPreviewIds(nextPreview)
    }

    const tickAutoScroll = (now: number) => {
      const state = active.current
      if (!state || !state.started) return
      const dtScale = state.lastFrameTs ? Math.min(2.5, (now - state.lastFrameTs) / 16.67) : 1
      state.lastFrameTs = now

      const scrollEl = scrollParentRef.current ?? findScrollParent(containerRef.current)
      if (scrollEl && scrollEl.scrollHeight > scrollEl.clientHeight + 1) {
        const { top, bottom } = getViewportBounds(scrollEl)
        const edge = Math.min(AUTO_SCROLL_EDGE_PX, (bottom - top) * 0.28)
        let delta = 0
        if (state.lastY < top + edge && scrollEl.scrollTop > 0) {
          const intensity = Math.min(1, Math.max(0, (top + edge - state.lastY) / Math.max(1, edge)))
          delta = -(AUTO_SCROLL_MIN_PX + intensity * intensity * AUTO_SCROLL_MAX_EXTRA_PX) * dtScale
        } else if (state.lastY > bottom - edge && scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight - 0.5) {
          const intensity = Math.min(1, Math.max(0, (state.lastY - (bottom - edge)) / Math.max(1, edge)))
          delta = (AUTO_SCROLL_MIN_PX + intensity * intensity * AUTO_SCROLL_MAX_EXTRA_PX) * dtScale
        }

        if (delta !== 0) {
          const before = scrollEl.scrollTop
          scrollEl.scrollTop += delta
          if (scrollEl.scrollTop !== before) {
            evaluateReorder(state, state.lastX, state.lastY)
          }
        }
      }

      state.scrollRaf = window.requestAnimationFrame(tickAutoScroll)
    }

    const onPointerMove = (event: PointerEvent) => {
      const state = active.current
      if (!state || event.pointerId !== state.pointerId) return
      state.lastX = event.clientX
      state.lastY = event.clientY
      const dx = event.clientX - state.startX
      const dy = event.clientY - state.startY

      if (!state.started) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
        state.started = true
        const { shell, rect } = createGhostElement(state.sourceEl)
        const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val))
        const edgeX = Math.min(20, rect.width / 2)
        const edgeY = Math.min(20, rect.height / 2)
        state.offsetX = clamp(state.startX - rect.left, edgeX, Math.max(edgeX, rect.width - edgeX))
        state.offsetY = clamp(state.startY - rect.top, edgeY, Math.max(edgeY, rect.height - edgeY))
        state.ghostShell = shell
        positionGhost(shell, event.clientX - state.offsetX, event.clientY - state.offsetY)
        document.body.classList.add('is-reordering')
        prevVisualRectsRef.current = snapshotVisualRects()
        state.lastFrameTs = 0
        state.scrollRaf = window.requestAnimationFrame(tickAutoScroll)
        setDraggingId(state.id)
        setPreviewIds(state.preview)
        return
      }

      if (state.ghostShell) {
        positionGhost(state.ghostShell, event.clientX - state.offsetX, event.clientY - state.offsetY)
      }

      evaluateReorder(state, event.clientX, event.clientY)
    }

    const onPointerUp = (event: PointerEvent) => {
      const state = active.current
      if (!state || event.pointerId !== state.pointerId) return
      finish(true)
    }

    const onPointerCancel = (event: PointerEvent) => {
      const state = active.current
      if (!state || event.pointerId !== state.pointerId) return
      finish(false)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && active.current) {
        event.preventDefault()
        finish(false)
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      if (active.current) stopAutoScroll(active.current)
      removeGhost()
      clearBodyClass()
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [snapshotVisualRects])

  const orderItems = useCallback(<T,>(items: T[], getId: (item: T) => string): T[] => {
    if (!previewIds) return items
    const byId = new Map(items.map((item) => [getId(item), item]))
    const ordered: T[] = []
    for (const id of previewIds) {
      const item = byId.get(id)
      if (item) {
        ordered.push(item)
        byId.delete(id)
      }
    }
    for (const rest of byId.values()) ordered.push(rest)
    return ordered
  }, [previewIds])

  const getItemProps = useCallback((id: string) => {
    const isDragging = draggingId === id
    return {
      'data-drag-item-id': id,
      'data-dragging': isDragging ? 'true' : undefined,
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        if (!enabled || event.button !== 0 || ids.length < 2) return
        if ((event.target as HTMLElement).closest(IGNORE_SELECTOR)) return
        active.current = {
          id,
          sourceEl: event.currentTarget,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          lastX: event.clientX,
          lastY: event.clientY,
          offsetX: 0,
          offsetY: 0,
          started: false,
          preview: [...ids],
          ghostShell: null,
          lastSwap: null,
          scrollRaf: null,
          lastFrameTs: 0
        }
      }
    }
  }, [enabled, ids, draggingId])

  return {
    containerRef,
    draggingId,
    orderItems,
    getItemProps
  }
}
