// Unified content search: one panel over documents, the AI conversation and
// notes. Results are grouped by resource kind; Enter opens the hit through the
// shared navigation path.

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ResourceKind, SearchResult } from '../shared/contracts/content'
import { useStore } from '../store'
import { getIndexRuntime, openSearchResult } from './runtime.ts'
import { useIndexUi } from './uiState.ts'
import { RESOURCE_KIND_LABEL } from './relations.ts'
import { IconChevronLeft, IconChevronRight, IconClose, IconSearch } from '../components/Icons'
import './index.css'
import { useModalA11y } from '../lib/useModalA11y'
import { useResume } from '../navigation/useResume'

const SEARCH_EMPTY_ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 48 48' fill='none'%3E%3Crect width='48' height='48' rx='14' fill='%23f1eee7'/%3E%3Ccircle cx='22' cy='22' r='8.25' stroke='%23565f58' stroke-width='2'/%3E%3Cpath d='M28.2 28.2L34 34' stroke='%234f6858' stroke-width='2.2' stroke-linecap='round'/%3E%3C/svg%3E"

type Filter = 'all' | ResourceKind

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'document', label: '资料' },
  { id: 'conversation', label: '会话' },
  { id: 'note', label: '笔记' }
]

const GROUP_ORDER: ResourceKind[] = ['document', 'conversation', 'note']

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Index text keeps its Markdown; a snippet should read as plain prose. */
function cleanSnippet(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\(csref:[^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]\n]{0,120})\](?!\()/g, '$1')
    .replace(/\[\[\s*p\s*\d+\s*\]\]/gi, ' ')
    .replace(/\(csref:[^)]*\)/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/(^|[\s(])([*_])([^*_\s][^*_]*?)\2(?=[\s).,，。]|$)/g, '$1$3')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Clips a label so a long heading does not push the row title around. */
function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function Snippet({ text, query, title = false }: { text: string; query: string; title?: boolean }) {
  const terms = query.trim().split(/\s+/).filter(Boolean)
  const plain = title ? text : cleanSnippet(text)
  if (!terms.length) return <>{plain}</>
  const pattern = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi')
  const lower = terms.map((term) => term.toLowerCase())
  return (
    <>
      {plain.split(pattern).map((part, index) =>
        lower.includes(part.toLowerCase()) ? <mark key={index}>{part}</mark> : <span key={index}>{part}</span>
      )}
    </>
  )
}

/** Note blocks carry their own kind, so the label can say where the hit lands. */
function noteBlockLocator(result: SearchResult): string {
  const raw = result.snippet.trim()
  const heading = /#{1,6}\s+(.+)/.exec(raw)
  if (heading) return `标题 · ${clip(cleanSnippet(heading[1]), 16)}`
  if (/csref:|\[来源|来源：/.test(raw)) return '来源引用'
  if (/^\s{0,3}>.+/m.test(raw)) return '摘录'
  const blockId = result.locator.type === 'note-block' ? result.locator.blockId : ''
  const index = /^blk-(\d+)$/.exec(blockId)
  return index ? `正文 · 第 ${Number(index[1]) + 1} 段` : '正文'
}

function locatorText(result: SearchResult): string {
  const locator = result.locator
  if (locator.type === 'document-text') return `第 ${locator.page} 页`
  if (locator.type === 'document-region') return `第 ${locator.page} 页区域`
  if (locator.type === 'document-flow') return '正文段落'
  if (locator.type === 'message') return '会话消息'
  if (locator.type === 'note-block') return noteBlockLocator(result)
  return '标题匹配'
}

export function SearchPanel() {
  const open = useIndexUi((state) => state.searchOpen)
  const scopeCourseId = useIndexUi((state) => state.scopeCourseId)
  const closeSearch = useIndexUi((state) => state.closeSearch)
  const resources = useStore((state) => state.resources)
  const courses = useStore((state) => state.courses)
  const files = useStore((state) => state.files)
  const sessions = useStore((state) => state.sessions)
  const notes = useStore((state) => state.notes)
  const notify = useStore((state) => state.notify)

  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [results, setResults] = useState<SearchResult[][]>([])
  const [positions, setPositions] = useState<Record<string, number>>({})
  const [incomplete, setIncomplete] = useState(0)
  const [failed, setFailed] = useState(0)
  const [active, setActive] = useState(0)
  const [searching, setSearching] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const restoreRow = useRef<number | undefined>(undefined)
  useResume(({searchRow}) => {
    restoreRow.current = searchRow
    if (searchRow !== undefined) setActive(searchRow)
  })
  useModalA11y(open, closeSearch)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey
      if (!mod || event.defaultPrevented || event.altKey || event.isComposing || event.key.toLowerCase() !== 'f') return
      if (!inputRef.current && document.querySelector('dialog[open], [aria-modal="true"]')) return
      event.preventDefault()
      if (inputRef.current) {
        inputRef.current.focus()
        inputRef.current.select()
      } else useIndexUi.getState().openSearch()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!open) return
    setActive(0)
    const focus = setTimeout(() => inputRef.current?.focus(), 0)
    return () => clearTimeout(focus)
  }, [open])

  const scopeLabel = useMemo(() => {
    if (scopeCourseId === undefined) return null
    if (scopeCourseId === null) return '未归类'
    return courses.find((item) => item.id === scopeCourseId)?.name ?? '当前课程'
  }, [scopeCourseId, courses])

  const scopedResourceIds = useMemo(() => {
    if (scopeCourseId === undefined) return undefined
    const fileIds = new Set(files.filter((item) => (item.courseId ?? null) === scopeCourseId).map((item) => item.id))
    const sessionIds = new Set(sessions.filter((item) => (item.courseId ?? null) === scopeCourseId).map((item) => item.id))
    const noteIds = new Set(notes.filter((item) => (item.courseId ?? null) === scopeCourseId).map((item) => item.id))
    return Object.values(resources)
      .filter((resource) =>
        (resource.kind === 'document' && fileIds.has(resource.sourceId)) ||
        (resource.kind === 'conversation' && sessionIds.has(resource.sourceId)) ||
        (resource.kind === 'note' && noteIds.has(resource.sourceId))
      )
      .map((resource) => resource.id)
  }, [scopeCourseId, files, sessions, notes, resources])

  useEffect(() => {
    if (!open) return
    const text = query.trim()
    if (!text) {
      setResults([])
      setIncomplete(0)
      setFailed(0)
      setSearching(false)
      return
    }
    if (scopedResourceIds && scopedResourceIds.length === 0) {
      setResults([])
      setIncomplete(0)
      setFailed(0)
      setSearching(false)
      return
    }
    const runtime = getIndexRuntime()
    let cancelled = false
    setSearching(true)
    const run = async () => {
      const detail = await runtime.search.searchDetailed({
        text,
        resourceKinds: filter === 'all' ? undefined : [filter],
        resourceIds: scopedResourceIds
      })
      if (cancelled) return
      setResults(detail.groups)
      setIncomplete(detail.incompleteResourceIds.length)
      setFailed(detail.failedResourceIds.length)
      setActive(Math.min(restoreRow.current ?? 0, Math.max(0, detail.groups.length - 1)))
      restoreRow.current = undefined
      setSearching(false)
    }
    const timer = setTimeout(() => void run(), 120)
    const unsubscribe = runtime.subscribe(() => void run())
    return () => {
      cancelled = true
      clearTimeout(timer)
      unsubscribe()
    }
  }, [open, query, filter, scopedResourceIds])

  const groups = useMemo(() => {
    return GROUP_ORDER.map((kind) => ({
      kind,
      items: results.filter(([first]) => resources[first.resourceId]?.kind === kind)
    })).filter((group) => group.items.length > 0)
  }, [results, resources])

  const flat = useMemo(() => groups.flatMap((group) => group.items), [groups])

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const row = list.querySelector<HTMLElement>(`[data-index="${active}"]`)
    row?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null

  const position = (hits: SearchResult[]) => Math.min(positions[hits[0].resourceId] ?? 0, hits.length - 1)
  const step = (hits: SearchResult[], delta: number) => {
    const id = hits[0].resourceId
    setPositions(previous => ({
      ...previous, [id]: ((previous[id] ?? 0) + delta + hits.length) % hits.length
    }))
  }

  const openResult = async (result: SearchResult | undefined) => {
    if (!result) return
    try {
      await openSearchResult(result)
      closeSearch()
    } catch (error) {
      notify((error as Error).message, 'error')
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((index) => (flat.length ? Math.min(index + 1, flat.length - 1) : 0))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((index) => Math.max(index - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const hits = flat[active]
      if (hits) void openResult(hits[position(hits)])
    }
  }

  return (
    <div className="search-overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) closeSearch()
    }}>
      <div className="search-panel" role="dialog" aria-modal="true" aria-label="统一内容检索">
        <div className="search-head">
          <IconSearch className="search-icon" />
          <input
            ref={inputRef}
            value={query}
            placeholder={scopeLabel ? `在「${scopeLabel}」中搜索资料、会话与笔记…` : '搜索资料、会话与笔记…'}
            aria-label="搜索内容"
            onChange={(event) => {
              setQuery(event.target.value)
              setPositions({})
            }}
            onKeyDown={onKeyDown}
          />
          <button type="button" className="icon-btn" aria-label="关闭检索" onClick={closeSearch}>
            <IconClose size={16} />
          </button>
        </div>

        <div className="search-filters" role="tablist" aria-label="按类型过滤">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              className={`search-filter${filter === item.id ? ' is-active' : ''}`}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
          {scopeLabel && (
            <span className="search-scope-pill" title={`仅在「${scopeLabel}」内检索`}>
              <span className="search-scope-name">{scopeLabel}</span>
            </span>
          )}
          <span className="search-count">
            {searching ? '检索中…' : query.trim() ? `${results.length} 条结果` : null}
          </span>
        </div>

        <div className="search-results" ref={listRef}>
          {groups.map((group) => (
            <section key={group.kind} className="search-group">
              <h3 className="search-group-head">
                {RESOURCE_KIND_LABEL[group.kind]}
                <span className="search-group-count">{group.items.length}</span>
              </h3>
              <ul>
                {group.items.map((hits) => {
                  const index = flat.indexOf(hits)
                  const current = position(hits)
                  const result = hits[current]
                  const resource = resources[result.resourceId]
                  return (
                    <li key={result.resourceId} className="search-entry" onMouseEnter={() => setActive(index)}>
                      <button
                        type="button"
                        data-index={index}
                        className={`search-row${index === active ? ' is-active' : ''}`}
                        onClick={() => void openResult(result)}
                      >
                        <span className="search-row-head">
                          <span className="search-row-title"><Snippet title text={resource.title} query={query} /></span>
                          <span className="search-row-locator">{locatorText(result)}</span>
                        </span>
                        {result.locator.type !== 'resource' && <span className="search-row-snippet">
                          <Snippet text={result.snippet} query={query} />
                        </span>}
                      </button>
                      {hits.length > 1 && (
                        <div className="search-pages" role="group" aria-label={resource.title + '匹配位置'}>
                          <button type="button" className="icon-btn" aria-label="上一处匹配" onClick={() => step(hits, -1)}>
                            <IconChevronLeft size={14} />
                          </button>
                          <span aria-live="polite">{current + 1}/{hits.length}</span>
                          <button type="button" className="icon-btn" aria-label="下一处匹配" onClick={() => step(hits, 1)}>
                            <IconChevronRight size={14} />
                          </button>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}

          {!flat.length ? (
            <div className="search-empty-state" role="status">
              <img src={SEARCH_EMPTY_ICON} className="search-empty-img" width={48} height={48} alt="" />
              {!query.trim() ? (
                <h3>输入关键词开始检索</h3>
              ) : searching ? (
                <h3>正在检索…</h3>
              ) : (
                <h3>没有匹配的内容</h3>
              )}
            </div>
          ) : null}
          {incomplete > 0 ? (
            <p className="search-hint is-warn">
              {failed > 0 ? `${failed} 份内容索引失败，` : ''}
              还有 {incomplete} 份内容尚未索引完成，结果可能不完整。
            </p>
          ) : null}
        </div>

        <footer className="search-foot">
          <span className="search-foot-note">↑↓ 选择 · Enter 打开 · Esc 关闭</span>
        </footer>
      </div>
    </div>
  )
}
