import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { documentResourceId, useStore } from '../store'
import type { FileKind, FileRec } from '../types'
import { compareFileNames, displayFileName, formatBytes, formatTime } from '../lib/format'
import { isPagedFile } from '../lib/office'
import { readingProgress } from '../reader/readingProgress'
import { clampPage } from '../reader/readingState'
import { relationsForDocument } from '../shared/services/relations'
import { matchesCourse } from '../courses/classification'
import { openNewNote } from '../notes/openNote'
import { DocIcon, TypeBadge } from './TypeBadge'
import { FilePreview } from './FilePreview'
import { Select } from './Select'
import { CourseOptions } from './CourseFilter'
import { RecoveryMenu } from './RecoveryMenu'
import { FileTrashButton, TrashDialog } from './TrashDialog'
import { CourseSelect } from './CourseSelect'
import { Popover } from './Popover'
import { IconCheck, IconChevronRight, IconFolderPin, IconLayoutCards, IconList, IconMore, IconSearch, IconStar } from './Icons'
import '../pages-polish.css'
import './library.css'

const TYPES: { id: 'all' | FileKind; label: string }[] = [
  { id: 'all', label: '全部格式' },
  { id: 'pdf', label: 'PDF' },
  { id: 'docx', label: 'Word' },
  { id: 'pptx', label: 'PPT' },
  { id: 'md', label: 'Markdown' },
  { id: 'image', label: '图片' },
  { id: 'other', label: '其他' }
]

function FileActions ({ file }: { file: FileRec }) {
  const toggleFavorite = useStore(s => s.toggleFavorite)
  const revealFile = useStore(s => s.revealFile)
  const label = file.favorite ? '取消收藏' : '收藏'
  return (
    <>
      <button type="button" title={label} aria-label={label} aria-pressed={file.favorite} onClick={() => toggleFavorite(file.id)}>
        <IconStar filled={file.favorite} />
      </button>
      <button type="button" title="在文件夹中显示" aria-label="在文件夹中显示" onClick={() => revealFile(file.id)}>
        <IconFolderPin />
      </button>
      <FileTrashButton file={file} />
    </>
  )
}

function FileStatus ({ file }: { file: FileRec }) {
  if (file.missing) return <span className="flag is-error">文件缺失</span>
  if (file.changed) return <span className="flag">已修改</span>
  return null
}

function folderNameOf (filePath: string): string | null {
  const parts = filePath.split(/[/\\]/).filter(Boolean)
  return parts.length >= 2 ? parts[parts.length - 2] : null
}

function RelatedContent ({ file, notes, sessions }: {
  file: FileRec
  notes: ReturnType<typeof relationsForDocument>['notes']
  sessions: ReturnType<typeof relationsForDocument>['sessions']
}) {
  const selectNote = useStore(s => s.selectNote)
  const selectSession = useStore(s => s.selectSession)
  const setView = useStore(s => s.setView)
  const [all, setAll] = useState(false)
  const entries = [
    ...notes.map(({ note }) => ({
      kind: '笔记', id: note.id, title: note.title || '未命名笔记', time: note.updatedAt,
      open: () => { selectNote(note.id); setView('notes') }
    })),
    ...sessions.map(session => ({
      kind: '会话', id: session.id, title: session.title || '未命名会话', time: session.updatedAt,
      open: () => void selectSession(session.id)
    }))
  ].sort((a, b) => b.time - a.time)
  return (
    <section className="lib-related">
      <header>
        <h3>关联内容</h3>
        {entries.length > 4 ? (
          <button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? '收起' : `全部 ${entries.length} 项`}
          </button>
        ) : (
          <button type="button" className="link" onClick={() => openNewNote({ courseId: file.courseId })}>
            新建笔记
          </button>
        )}
      </header>
      {entries.length > 0 ? (all ? entries : entries.slice(0, 4)).map(item => (
        <button type="button" key={item.kind + item.id} onClick={item.open} title={item.title}>
          <span>{item.title}</span>{item.kind}<IconChevronRight size={12} />
        </button>
      )) : (
        <p className="lib-related-empty">暂无关联笔记或会话</p>
      )}
    </section>
  )
}

function LibraryDetail ({ file }: { file: FileRec }) {
  const color = useStore(s => s.courses.find(course => course.id === file.courseId)?.color)
  const setFileCourse = useStore(s => s.setFileCourse)
  const revealFile = useStore(s => s.revealFile)
  const open = useStore(s => s.openFromLibrary)
  const current = useStore(s => s.workspace.pages[file.id])
  const saved = useStore(s => {
    const id = documentResourceId(s, file.id)
    return id ? s.readingStates?.[id] : undefined
  })
  const graph = useStore(useShallow(({ files, sessions, messages, notes, annotations, resources, anchors, links }) =>
    ({ files, sessions, messages, notes, annotations, resources, anchors, links })))
  const { notes, sessions, annotationCount } = useMemo(() => relationsForDocument(file.id, graph), [file.id, graph])
  const [opening, setOpening] = useState(false)
  useEffect(() => { setOpening(false) }, [file.id])
  const position = current ?? saved?.location.page
  const page = isPagedFile(file) && file.pageCount > 0 && position ? clampPage(position, file.pageCount) : undefined
  const progress = readingProgress(file, page, saved)
  const action = file.missing ? '重试' : file.kind === 'image' ? '查看图片'
    : file.kind === 'other' ? '打开文件' : saved || current ? '继续阅读' : '打开阅读'
  const folder = folderNameOf(file.path)

  return (
    <aside className="library-detail" aria-label="资料详情">
      <header className="lib-detail-head">
        <h2>资料详情</h2>
        <div className="row-actions"><FileActions file={file} /></div>
      </header>
      <div className="lib-large-preview">
        <FilePreview file={file} width={360} page={page} fill defer />
      </div>
      <h2 className="detail-title" title={file.name}>{displayFileName(file.name)}</h2>
      <div className="lib-file-meta">
        <i style={{ backgroundColor: color }} />
        <CourseSelect value={file.courseId} onChange={courseId => setFileCourse(file.id, courseId)} />
        <span>{file.ext.toUpperCase()}</span>
        <span>{formatBytes(file.size)}</span>
      </div>
      {file.missing ? (
        <div className="lib-status" role="status" title={file.path}><FileStatus file={file} />原文件已移动或删除</div>
      ) : (
        <>
          {file.changed && <div className="lib-status" role="status"><FileStatus file={file} />已有标注可能错位</div>}
          {(page || saved) && (
            <div className="detail-progress" title={`最近打开 ${formatTime(file.lastOpenedAt)}`}>
              <div className="detail-progress-label">
                {page ? <>上次读到第 {page} 页<span>{page} / {file.pageCount}</span></>
                  : <>阅读进度<span>{progress.text}</span></>}
              </div>
              {progress.percent !== null && (
                <div className="progress" role="progressbar" aria-label="阅读进度"
                  aria-valuenow={progress.percent} aria-valuetext={progress.text}>
                  <span style={{ width: `${progress.percent}%` }} />
                </div>
              )}
            </div>
          )}
        </>
      )}
      <button type="button" className="btn btn-primary btn-block" disabled={opening} aria-busy={opening} onClick={async () => {
        setOpening(true)
        try { await open(file.id) } finally { setOpening(false) }
      }}>
        {opening ? '正在打开…' : action}
      </button>
      <dl className="lib-facts" aria-label="文件信息">
        <div><dt>最近打开</dt><dd>{formatTime(file.lastOpenedAt)}</dd></div>
        <div><dt>加入时间</dt><dd>{formatTime(file.addedAt)}</dd></div>
        {file.kind !== 'other' && (
          <div><dt>阅读标注</dt><dd>{annotationCount > 0 ? `${annotationCount} 条` : '暂无'}</dd></div>
        )}
        {folder && (
          <div>
            <dt>所在位置</dt>
            <dd>
              <button type="button" className="lib-folder-link" title={file.path} onClick={() => revealFile(file.id)}>
                {folder}
              </button>
            </dd>
          </div>
        )}
      </dl>
      <RelatedContent key={file.id} file={file} notes={notes} sessions={sessions} />
    </aside>
  )
}

export function LibraryPage ({ onImport }: { onImport: () => void }) {
  const files = useStore(s => s.files)
  const courses = useStore(s => s.courses)
  const openFromLibrary = useStore(s => s.openFromLibrary)
  const toggleFavorite = useStore(s => s.toggleFavorite)
  const fileTrash = useStore(s => s.fileTrash)
  const restoreFile = useStore(s => s.restoreFile)
  const revealFile = useStore(s => s.revealFile)
  const setFileCourse = useStore(s => s.setFileCourse)
  const { query, type, course, favoritesOnly, sort, selectedId, layout } = useStore(s => s.library)
  const updateLibrary = useStore(s => s.updateLibrary)
  const [trashing, setTrashing] = useState<FileRec>()
  const list = useRef<HTMLDivElement>(null)

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return files
      .filter((file) =>
        (!favoritesOnly || file.favorite) &&
        (type === 'all' || file.kind === type) &&
        matchesCourse(course, file.courseId) &&
        (!keyword || file.name.toLowerCase().includes(keyword))
      )
      .sort((a, b) => (sort === 'name' ? compareFileNames(a.name, b.name) : b.lastOpenedAt - a.lastOpenedAt))
  }, [files, query, type, course, favoritesOnly, sort])

  const noFavorites = favoritesOnly && filtered.length === 0 && !files.some(file => file.favorite)
  const selected = filtered.find((file) => file.id === selectedId) ?? filtered[0] ?? null

  function changeLayout (next: typeof layout) {
    if (next === layout) return
    updateLibrary({ layout: next })
    requestAnimationFrame(() => list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' }))
  }

  function openOnEnter (event: KeyboardEvent, file: FileRec) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    updateLibrary({ selectedId: file.id })
    void openFromLibrary(file.id)
  }

  return (
    <div className="page library library-desk">
      <section className="library-layout" aria-label="我的资料">
        <header className="page-head lib-toolbar">
          <h1>资料</h1>
          {files.length > 0 && (
            <label className="search">
              <IconSearch />
              <input value={query} onChange={event => updateLibrary({ query: event.target.value })}
                placeholder="搜索文件名" aria-label="搜索文件名" />
            </label>
          )}
          <div className="row recovery-actions">
            <RecoveryMenu kind="file" items={fileTrash} restore={restoreFile} />
            <button type="button" className="btn btn-primary" onClick={onImport}>导入资料</button>
          </div>
        </header>
        {files.length === 0 ? (
          <section className="empty-hero library-empty">
            <h2>资料库还是空的</h2>
            <p>导入课件或文章，随时可以按课程整理，原始文件不会被改动。</p>
          </section>
        ) : (
          <>
            <div className="lib-filters">
              <div className="lib-select">
                <Select className="course-filter" value={course} aria-label="按课程筛选"
                  onChange={event => updateLibrary({ course: event.target.value })}>
                  <option value="all">全部课程</option>
                  <option value="filed">已归类</option>
                  <option value="unfiled">未归类</option>
                  <CourseOptions />
                </Select>
              </div>
              <div className="lib-select lib-types">
                <Select value={type} aria-label="按格式筛选" onChange={event => updateLibrary({ type: event.target.value as typeof type })}>
                  {TYPES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                </Select>
              </div>
              <button type="button" className="lib-favorites" aria-pressed={favoritesOnly}
                onClick={() => updateLibrary({ favoritesOnly: !favoritesOnly })}>仅看收藏</button>
              <div className="lib-select lib-sort">
                <Select value={sort} onChange={event => updateLibrary({ sort: event.target.value as typeof sort })} aria-label="排序方式">
                  <option value="name">名称</option>
                  <option value="opened">最近打开</option>
                </Select>
              </div>
              <div className="lib-views" role="group" aria-label="资料视图">
                <button className="icon-btn" type="button" aria-pressed={layout === 'grid'} onClick={() => changeLayout('grid')}
                  title="网格视图" aria-label="网格视图"><IconLayoutCards /></button>
                <button className="icon-btn" type="button" aria-pressed={layout === 'list'} onClick={() => changeLayout('list')}
                  title="列表视图" aria-label="列表视图"><IconList /></button>
              </div>
            </div>
            {!selected ? (
              <div className="empty-block">
                <h2 role="status">{noFavorites ? '还没有收藏资料' : '没有匹配的资料'}</h2>
                <button type="button" className="btn" onClick={() => {
                  updateLibrary({ query: '', course: 'all', type: 'all', favoritesOnly: false })
                }}>清除筛选</button>
              </div>
            ) : (
              <div className={`library-list is-${layout}`} role="region" aria-label="资料列表" ref={list} tabIndex={0}>
                {layout === 'grid' ? filtered.map(file => {
                  const owner = courses.find(item => item.id === file.courseId)
                  const active = selected.id === file.id
                  return (
                    <article key={file.id} className={`lib-file${active ? ' is-selected' : ''}`}>
                      <div className="lib-stage">
                        <FilePreview file={file} width={240} fill />
                        {active && <span className="lib-check"><IconCheck size={14} /></span>}
                        {file.favorite && <span className="lib-star" role="img" aria-label="已收藏"><IconStar filled /></span>}
                        <FileStatus file={file} />
                      </div>
                      <div className="lib-caption">
                        <button type="button" className="lib-title" title={file.name} aria-label={file.name} aria-current={active || undefined}
                          onClick={() => { if (selected.id !== file.id) updateLibrary({ selectedId: file.id }) }}
                          onDoubleClick={() => void openFromLibrary(file.id)} onKeyDown={event => openOnEnter(event, file)}>
                          <span>{displayFileName(file.name)}</span>
                        </button>
                        <Popover triggerLabel={`${file.name} 的更多操作`} width={170} align="right" dismissOnClick
                          trigger={() => <span title="更多操作"><IconMore size={20} /></span>}>
                          <button className="menu-item" type="button" onClick={() => toggleFavorite(file.id)}>
                            {file.favorite ? '取消收藏' : '收藏'}
                          </button>
                          <button className="menu-item" type="button" onClick={() => revealFile(file.id)}>在文件夹中显示</button>
                          <button className="menu-item is-danger" type="button" onClick={() => setTrashing(file)} aria-haspopup="dialog">
                            移入回收站
                          </button>
                        </Popover>
                      </div>
                      <div className="lib-file-meta">
                        <i style={{ backgroundColor: owner?.color }} />
                        <span title={owner?.name}>{owner?.name ?? '未归类'}</span>
                        <span>{file.ext.toUpperCase()}</span>
                        <span>{isPagedFile(file) && file.pageCount > 0 ? `${file.pageCount} 页` : formatTime(file.lastOpenedAt)}</span>
                      </div>
                    </article>
                  )
                }) : (
                  <table className="table library-table">
                    <thead>
                      <tr>
                        <th scope="col">名称</th>
                        <th scope="col">课程</th>
                        <th scope="col" className="num">大小</th>
                        <th scope="col">最近打开</th>
                        <th scope="col" aria-label="操作" />
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map(file => (
                        <tr key={file.id} className={selected.id === file.id ? 'is-selected' : undefined}
                          onClick={() => { if (selected.id !== file.id) updateLibrary({ selectedId: file.id }) }}
                          onDoubleClick={event => {
                            if ((event.target as HTMLElement).closest('select, .popover-wrap, .row-actions')) return
                            void openFromLibrary(file.id)
                          }}>
                          <td>
                            <button type="button" className="name-cell" title={file.name} aria-label={file.name} aria-current={selected.id === file.id || undefined}
                              onKeyDown={event => openOnEnter(event, file)}>
                              <DocIcon kind={file.kind} size={20} />
                              <span className="name" title={file.name}>{displayFileName(file.name)}</span>
                              <TypeBadge kind={file.kind} ext={file.ext} />
                              <FileStatus file={file} />
                            </button>
                          </td>
                          <td onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
                            <CourseSelect value={file.courseId} onChange={courseId => setFileCourse(file.id, courseId)} />
                          </td>
                          <td className="num muted">{formatBytes(file.size)}</td>
                          <td className="muted">{formatTime(file.lastOpenedAt)}</td>
                          <td className="row-actions" onClick={event => event.stopPropagation()}>
                            <FileActions file={file} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </>
        )}
      </section>
      {selected && <LibraryDetail file={selected} />}
      {trashing && <TrashDialog kind="file" item={trashing} onClose={() => setTrashing(undefined)} />}
    </div>
  )
}
