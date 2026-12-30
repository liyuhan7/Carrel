export type PaneKey = 'reader' | 'ai' | 'notes'
export type PaneOrder = [PaneKey, PaneKey, PaneKey]

export const PANE_KEYS: readonly PaneKey[] = ['reader', 'ai', 'notes']
export const PANE_ORDER_DEFAULT: PaneOrder = ['reader', 'ai', 'notes']
export const PANE_LABELS: Record<PaneKey, string> = {
  reader: '课件阅读',
  ai: 'AI 学习助手',
  notes: '个人笔记'
}
export const PANE_COLLAPSED_SIZE = 2.4
export const PANE_MIN_SIZE = 18
export const PANE_DEFAULT_SIZES: Record<PaneKey, number> = {
  reader: 46,
  ai: 28,
  notes: 26
}

export type PaneTuple = [number, number, number]
export type PaneCollapsedState = Record<PaneKey, boolean>
export interface PersistedWorkspaceLayout {
  order: PaneOrder
  sizes: Record<PaneKey, number>
}

const STORAGE_KEY = 'carrel-workspace-layout'
const LEGACY_STORAGE_KEY = 'react-resizable-panels:carrel-workspace'

function round1 (value: number): number {
  return Math.round(value * 100) / 100
}

export function isValidPaneOrder (value: unknown): value is PaneOrder {
  if (!Array.isArray(value) || value.length !== 3) return false
  const seen = new Set<string>()
  for (const item of value) {
    if (item !== 'reader' && item !== 'ai' && item !== 'notes') return false
    if (seen.has(item)) return false
    seen.add(item)
  }
  return seen.size === 3
}

/** Moves `fromKey` to `targetIndex` (0..2), preserving the relative order of the other two panes. */
export function movePaneOrder (order: PaneOrder, fromKey: PaneKey, targetIndex: number): PaneOrder {
  const clamped = Math.max(0, Math.min(2, Math.round(targetIndex)))
  const fromIdx = order.indexOf(fromKey)
  if (fromIdx < 0 || fromIdx === clamped) return [...order] as PaneOrder
  const next = order.filter((k) => k !== fromKey)
  next.splice(clamped, 0, fromKey)
  return next as PaneOrder
}

function normalizeSizesMap (raw: Partial<Record<PaneKey, unknown>> | undefined): Record<PaneKey, number> {
  const next: Record<PaneKey, number> = { ...PANE_DEFAULT_SIZES }
  if (!raw || typeof raw !== 'object') return next
  let sum = 0
  for (const key of PANE_KEYS) {
    const val = raw[key]
    if (typeof val !== 'number' || !Number.isFinite(val) || val < PANE_COLLAPSED_SIZE - 0.5 || val > 100) {
      return { ...PANE_DEFAULT_SIZES }
    }
    next[key] = round1(val)
    sum += next[key]
  }
  if (sum < 95 || sum > 105) return { ...PANE_DEFAULT_SIZES }
  const diff = round1(100 - sum)
  if (diff !== 0) {
    const widest = PANE_KEYS.reduce((a, b) => (next[a] >= next[b] ? a : b))
    next[widest] = round1(next[widest] + diff)
  }
  return next
}

export function loadWorkspaceLayout (): PersistedWorkspaceLayout {
  const fallback: PersistedWorkspaceLayout = {
    order: [...PANE_ORDER_DEFAULT] as PaneOrder,
    sizes: { ...PANE_DEFAULT_SIZES }
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { order?: unknown; sizes?: Partial<Record<PaneKey, unknown>> }
      if (parsed && typeof parsed === 'object') {
        return {
          order: isValidPaneOrder(parsed.order) ? ([...parsed.order] as PaneOrder) : fallback.order,
          sizes: normalizeSizesMap(parsed.sizes)
        }
      }
    }
    // Migrate existing widths saved by react-resizable-panels' legacy autoSaveId once.
    const legacyRaw = window.localStorage.getItem(LEGACY_STORAGE_KEY)
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Record<string, { layout?: number[] }>
      const first = Object.values(legacy ?? {}).find((entry) => Array.isArray(entry?.layout) && entry.layout.length === 3)
      if (first?.layout) {
        return {
          order: fallback.order,
          sizes: normalizeSizesMap({
            reader: first.layout[0],
            ai: first.layout[1],
            notes: first.layout[2]
          })
        }
      }
    }
  } catch {
    // Ignore restricted/corrupt storage and fall back to defaults.
  }
  return fallback
}

export function saveWorkspaceLayout (layout: PersistedWorkspaceLayout): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      order: layout.order,
      sizes: normalizeSizesMap(layout.sizes)
    }))
  } catch {
    // Ignore quota or privacy-mode storage errors.
  }
}

export function clearWorkspaceLayout (): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
    window.localStorage.removeItem(LEGACY_STORAGE_KEY)
  } catch {
    // Ignore storage errors.
  }
}

function normalizeToHundred (values: PaneTuple, adjustable: PaneKey[], order: PaneOrder): PaneTuple {
  const next: PaneTuple = [round1(values[0]), round1(values[1]), round1(values[2])]
  const sum = round1(next[0] + next[1] + next[2])
  const diff = round1(100 - sum)
  if (diff !== 0 && adjustable.length > 0) {
    const idx = order.indexOf(adjustable[adjustable.length - 1])
    if (idx >= 0) next[idx] = round1(next[idx] + diff)
  }
  return next
}

/**
 * Collapses `target` without changing the collapsed state of any sibling.
 * Freed space is split proportionally across currently expanded siblings.
 * Returns null when `target` is already collapsed or is the last expanded pane.
 */
export function collapsePaneLayout (
  current: PaneTuple,
  collapsed: PaneCollapsedState,
  target: PaneKey,
  order: PaneOrder = PANE_ORDER_DEFAULT
): PaneTuple | null {
  if (collapsed[target]) return null
  const recipients = order.filter((key) => key !== target && !collapsed[key])
  if (recipients.length === 0) return null

  const targetIdx = order.indexOf(target)
  const freed = Math.max(0, current[targetIdx] - PANE_COLLAPSED_SIZE)
  const next: PaneTuple = [...current]
  next[targetIdx] = PANE_COLLAPSED_SIZE

  for (const key of order) {
    if (key !== target && collapsed[key]) {
      next[order.indexOf(key)] = PANE_COLLAPSED_SIZE
    }
  }

  const recipientTotal = recipients.reduce((sum, key) => sum + current[order.indexOf(key)], 0)
  for (const key of recipients) {
    const idx = order.indexOf(key)
    const share = recipientTotal > 0 ? current[idx] / recipientTotal : 1 / recipients.length
    next[idx] = current[idx] + freed * share
  }

  return normalizeToHundred(next, recipients, order)
}

/**
 * Expands `target` without expanding any other collapsed sibling.
 * Space is reclaimed proportionally from currently expanded siblings while
 * respecting `PANE_MIN_SIZE` for every expanded pane.
 */
export function expandPaneLayout (
  current: PaneTuple,
  collapsed: PaneCollapsedState,
  remembered: Record<PaneKey, number>,
  target: PaneKey,
  order: PaneOrder = PANE_ORDER_DEFAULT
): PaneTuple | null {
  if (!collapsed[target]) return null
  const targetIdx = order.indexOf(target)
  const donors = order.filter((key) => key !== target && !collapsed[key])
  const stillCollapsed = order.filter((key) => key !== target && collapsed[key])

  const next: PaneTuple = [...current]
  for (const key of stillCollapsed) {
    next[order.indexOf(key)] = PANE_COLLAPSED_SIZE
  }

  const maxAvailableForAllExpanded = 100 - stillCollapsed.length * PANE_COLLAPSED_SIZE
  if (donors.length === 0) {
    next[targetIdx] = maxAvailableForAllExpanded
    return normalizeToHundred(next, [target], order)
  }

  const maxTarget = maxAvailableForAllExpanded - donors.length * PANE_MIN_SIZE
  const desired = Math.min(Math.max(remembered[target], PANE_MIN_SIZE), maxTarget)
  const need = Math.max(0, desired - PANE_COLLAPSED_SIZE)
  next[targetIdx] = desired

  const slack = donors.map((key) => Math.max(0, current[order.indexOf(key)] - PANE_MIN_SIZE))
  const totalSlack = slack.reduce((sum, v) => sum + v, 0)

  let remaining = need
  donors.forEach((key, i) => {
    const idx = order.indexOf(key)
    const base = Math.max(PANE_MIN_SIZE, current[idx])
    if (totalSlack <= 0) {
      next[idx] = base
      return
    }
    const take = Math.min(slack[i], (slack[i] / totalSlack) * need)
    next[idx] = base - take
    remaining -= take
  })

  if (remaining > 0.01) {
    for (let i = donors.length - 1; i >= 0 && remaining > 0.01; i--) {
      const idx = order.indexOf(donors[i])
      const avail = Math.max(0, next[idx] - PANE_MIN_SIZE)
      const take = Math.min(avail, remaining)
      next[idx] -= take
      remaining -= take
    }
  }

  return normalizeToHundred(next, [target, ...donors], order)
}
