import { useSyncExternalStore } from 'react'

export type ThemeId =
  | 'pine'
  | 'ink'
  | 'iris'
  | 'mulberry'
  | 'clay'
  | 'wheat'

export interface ThemeDef {
  id: ThemeId
  name: string
  mood: string
  rail: string
  primary: string
  soft: string
  wash: string
  tab: string
  canvas: string
}

export const DEFAULT_THEME: ThemeId = 'pine'
export const THEME_STORAGE_KEY = 'carrel-theme'

export const THEMES: readonly ThemeDef[] = [
  { id: 'pine', name: '松柏绿', mood: '安静、自然、专注', rail: '#3b5e4e', primary: '#205540', soft: '#e0efe7', wash: '#eff6f3', tab: '#d4efe1', canvas: '#eef5f1' },
  { id: 'ink', name: '砚蓝', mood: '理性、专业', rail: '#395972', primary: '#215073', soft: '#dfecf8', wash: '#f0f5fa', tab: '#d4ebfe', canvas: '#eef4f9' },
  { id: 'iris', name: '鸢尾紫', mood: '内敛、思考', rail: '#574f71', primary: '#504573', soft: '#ebe8f7', wash: '#f4f3fa', tab: '#e8e3fe', canvas: '#f3f2f9' },
  { id: 'mulberry', name: '桑葚', mood: '柔和、细腻', rail: '#6c495a', primary: '#673951', soft: '#f6e5ed', wash: '#f9f2f5', tab: '#fadeeb', canvas: '#f8f1f4' },
  { id: 'clay', name: '陶土', mood: '温暖、复古', rail: '#6f4b42', primary: '#6f3e32', soft: '#f7e6e2', wash: '#faf2f0', tab: '#fde0d8', canvas: '#f9f1ef' },
  { id: 'wheat', name: '麦棕', mood: '纸张、木质', rail: '#5f543b', primary: '#594b27', soft: '#efeadf', wash: '#f7f4ee', tab: '#efe7d3', canvas: '#f6f3ec' }
] as const

const VALID_IDS = new Set<string>(THEMES.map((item) => item.id))
const LEGACY_MIGRATION: Record<string, ThemeId> = {
  tide: 'ink',
  olive: 'pine'
}

export function normalizeThemeId (raw: unknown): ThemeId {
  if (typeof raw !== 'string') return DEFAULT_THEME
  if (VALID_IDS.has(raw)) return raw as ThemeId
  return LEGACY_MIGRATION[raw] ?? DEFAULT_THEME
}

let currentTheme: ThemeId = DEFAULT_THEME
const listeners = new Set<() => void>()

export function readStoredTheme (storage?: Pick<Storage, 'getItem'>): ThemeId {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined)
    return normalizeThemeId(store?.getItem(THEME_STORAGE_KEY))
  } catch {
    return DEFAULT_THEME
  }
}

export function applyTheme (
  id: ThemeId,
  options?: { persist?: boolean; doc?: Pick<Document, 'documentElement'>; storage?: Pick<Storage, 'setItem'> }
): ThemeId {
  const next = normalizeThemeId(id)
  currentTheme = next
  const root = options?.doc?.documentElement ?? (typeof document !== 'undefined' ? document.documentElement : undefined)
  if (root) root.dataset.theme = next
  if (options?.persist !== false) {
    try {
      const store = options?.storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined)
      store?.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // Storage may be unavailable in restricted contexts.
    }
  }
  for (const listener of listeners) listener()
  return next
}

export function initTheme (): ThemeId {
  return applyTheme(readStoredTheme(), { persist: false })
}

export function getTheme (): ThemeId {
  return currentTheme
}

function subscribeTheme (listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useTheme (): [ThemeId, (next: ThemeId) => void] {
  const theme = useSyncExternalStore(subscribeTheme, getTheme, () => DEFAULT_THEME)
  return [theme, (next: ThemeId) => { applyTheme(next) }]
}
