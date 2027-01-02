import { compareFileNames } from '../lib/format.ts'
import type { CourseFileSort, CourseItemSort, FileRec, LibrarySort, Note, Session } from '../types.ts'

export type DropPlacement = 'before' | 'after'

function applyManualOrder<T extends { id: string }> (items: T[], manualOrder: string[] | undefined, fallback: (a: T, b: T) => number): T[] {
  if (!manualOrder?.length) return [...items].sort(fallback)
  const rank = new Map<string, number>()
  manualOrder.forEach((id, index) => {
    if (!rank.has(id)) rank.set(id, index)
  })
  return [...items].sort((a, b) => {
    const rankA = rank.get(a.id)
    const rankB = rank.get(b.id)
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB
    if (rankA !== undefined) return -1
    if (rankB !== undefined) return 1
    return fallback(a, b)
  })
}

export function compareFilesByOpened (a: FileRec, b: FileRec): number {
  return (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0) ||
    (b.addedAt || 0) - (a.addedAt || 0) ||
    compareFileNames(a.name, b.name)
}

export function sortFiles (files: FileRec[], sort: CourseFileSort | LibrarySort, manualOrder?: string[]): FileRec[] {
  if (sort === 'opened') return [...files].sort(compareFilesByOpened)
  if (sort === 'manual') return applyManualOrder(files, manualOrder, (a, b) => compareFileNames(a.name, b.name))
  return [...files].sort((a, b) => compareFileNames(a.name, b.name))
}

export function compareSessionsByRecent (a: Session, b: Session): number {
  return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt
}

export function sortSessions (sessions: Session[], sort: CourseItemSort, manualOrder?: string[]): Session[] {
  if (sort === 'manual') return applyManualOrder(sessions, manualOrder, compareSessionsByRecent)
  return [...sessions].sort(compareSessionsByRecent)
}

export function compareNotesByRecent (a: Note, b: Note): number {
  return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt
}

export function sortNotes (notes: Note[], sort: CourseItemSort, manualOrder?: string[]): Note[] {
  if (sort === 'manual') return applyManualOrder(notes, manualOrder, compareNotesByRecent)
  return [...notes].sort(compareNotesByRecent)
}

export interface ItemRect {
  left: number
  top: number
  width: number
  height: number
}

export interface LastSwapGuard {
  id: string
  x: number
  y: number
}

/**
 * Finds the next index for `draggingId` during live drag-reorder, using pure layout
 * rects and directional hysteresis so items of different sizes never oscillate.
 */
export function findLiveDropIndex (params: {
  previewIds: string[]
  draggingId: string
  rects: ReadonlyMap<string, ItemRect>
  orientation: 'grid' | 'list'
  pointerX: number
  pointerY: number
  lastSwap: LastSwapGuard | null
}): { targetId: string; targetIndex: number } | null {
  const { previewIds, draggingId, rects, orientation, pointerX, pointerY, lastSwap } = params
  const curIdx = previewIds.indexOf(draggingId)
  if (curIdx < 0) return null

  const curRect = rects.get(draggingId)
  if (
    curRect &&
    pointerX >= curRect.left &&
    pointerX <= curRect.left + curRect.width &&
    pointerY >= curRect.top &&
    pointerY <= curRect.top + curRect.height
  ) {
    return null
  }

  let hitId: string | null = null
  let hitRect: ItemRect | null = null
  let bestDist = Number.POSITIVE_INFINITY

  for (const id of previewIds) {
    if (id === draggingId) continue
    const rect = rects.get(id)
    if (!rect || rect.width === 0 || rect.height === 0) continue

    const insideX = pointerX >= rect.left && pointerX <= rect.left + rect.width
    const insideY = pointerY >= rect.top && pointerY <= rect.top + rect.height
    if (insideX && insideY) {
      hitId = id
      hitRect = rect
      break
    }

    if (orientation === 'list') {
      if (insideY && pointerX >= rect.left - 64 && pointerX <= rect.left + rect.width + 64) {
        hitId = id
        hitRect = rect
        break
      }
    } else {
      const dx = Math.max(rect.left - pointerX, 0, pointerX - (rect.left + rect.width))
      const dy = Math.max(rect.top - pointerY, 0, pointerY - (rect.top + rect.height))
      const dist = Math.hypot(dx, dy)
      if (dist < bestDist && dist <= 24) {
        bestDist = dist
        hitId = id
        hitRect = rect
      }
    }
  }

  if (!hitId || !hitRect) return null
  const targetIdx = previewIds.indexOf(hitId)
  if (targetIdx < 0 || targetIdx === curIdx) return null

  if (lastSwap && lastSwap.id === hitId) {
    if (orientation === 'list') {
      const movedBack = targetIdx < curIdx ? pointerY <= lastSwap.y - 10 : pointerY >= lastSwap.y + 10
      if (!movedBack) return null
    } else if (Math.hypot(pointerX - lastSwap.x, pointerY - lastSwap.y) < 14) {
      return null
    }
  }

  if (orientation === 'list') {
    const threshold = targetIdx > curIdx
      ? hitRect.top + hitRect.height * 0.4
      : hitRect.top + hitRect.height * 0.6
    if (targetIdx > curIdx && pointerY < threshold) return null
    if (targetIdx < curIdx && pointerY > threshold) return null
  }

  return { targetId: hitId, targetIndex: targetIdx }
}

/**
 * Reorders `fromId` relative to `toId` inside `visibleIds`, while preserving
 * the exact relative slots of any items in `fullIds` that are currently filtered out.
 */
export function reorderIds (
  fullIds: string[],
  visibleIds: string[],
  fromId: string,
  toId: string,
  placement: DropPlacement = 'before'
): string[] {
  if (fromId === toId) return fullIds
  const fromIdx = visibleIds.indexOf(fromId)
  const toIdx = visibleIds.indexOf(toId)
  if (fromIdx < 0 || toIdx < 0) return fullIds

  const nextVisible = visibleIds.filter((id) => id !== fromId)
  const targetIdx = nextVisible.indexOf(toId)
  if (targetIdx < 0) return fullIds
  const insertAt = placement === 'after' ? targetIdx + 1 : targetIdx
  nextVisible.splice(insertAt, 0, fromId)

  let changed = false
  for (let i = 0; i < visibleIds.length; i++) {
    if (visibleIds[i] !== nextVisible[i]) {
      changed = true
      break
    }
  }
  if (!changed) return fullIds

  const visibleSet = new Set(visibleIds)
  let cursor = 0
  return fullIds.map((id) => (visibleSet.has(id) ? nextVisible[cursor++] : id))
}
