import { showRelationEntries } from './relationVisibility'
import { useMemo } from 'react'
import { useStore } from '../store'
import type { FileKind, Note } from '../types'
import { compareFileNames, displayFileName, formatBytes, formatTime } from '../lib/format'
import { DocIcon, TypeBadge } from './TypeBadge'
import { FilePreview } from './FilePreview'
import { Select } from './Select'
import { CourseFilter } from './CourseFilter'
import { matchesCourse } from '../courses/classification'
import { RecoveryMenu } from './RecoveryMenu'
import { FileTrashButton } from './TrashDialog'
import { CourseSelect, courseNameOf } from './CourseSelect'
import { IconFolderPin, IconSearch, IconStar } from './Icons'

import { isPagedFile } from '../lib/office'
import '../pages-polish.css'

const TYPES: { id: 'all' | FileKind; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'pdf', label: 'PDF' },
  { id: 'docx', label: 'Word' },
  { id: 'pptx', label: 'PPT' },
  { id: 'md', label: 'Markdown' },
  { id: 'image', label: '图片' },
  { id: 'other', label: '其他' }
]

export function LibraryPage ({ onImport }: { onImport: () => void }) {
  const files = useStore((s) => s.files)
  const notes = useStore((s) => s.notes)
  const courses = useStore((s) => s.courses)
  const resources = useStore((s) => s.resources)
  const anchors = useStore((s) => s.anchors)
  const links = useStore((s) => s.links)
  const workspace = useStore((s) => s.workspace)
  const openFromLibrary = useStore((s) => s.openFromLibrary)
  const selectNote = useStore((s) => s.selectNote)
  const setView = useStore((s) => s.setView)
  const toggleFavorite = useStore((s) => s.toggleFavorite)
  const fileTrash = useStore((s) => s.fileTrash)
  const restoreFile = useStore((s) => s.restoreFile)
  const revealFile = useStore((s) => s.revealFile)
  const setFileCourse = useStore((s) => s.setFileCourse)

  const { query, type, course, favoritesOnly, sort, selectedId } = useStore((s) => s.library)
  const updateLibrary = useStore((s) => s.updateLibrary)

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

  const relatedNotes = useMemo(() => {
    if (!showRelationEntries || !selected) return [] as Note[]
    const documentResource = Object.values(resources).find(
      (resource) => resource.kind === 'document' && resource.sourceId === selected.id
    )
    return notes
      .filter((note) => {
        if (note.refs.some((ref) => ref.fileId === selected.id)) return true
        if (!documentResource) return false
        const noteResource = Object.values(resources).find(
          (resource) => resource.kind === 'note' && resource.sourceId === note.id
        )
        if (!noteResource) return false
        return Object.values(links).some((link) => {
          const from = anchors[link.fromAnchorId]
          const to = anchors[link.toAnchorId]
          return (
            (from?.resourceId === noteResource.id && to?.resourceId === documentResource.id) ||
            (to?.resourceId === noteResource.id && from?.resourceId === documentResource.id)
          )
        })
      })
      .slice(0, 4)
  }, [selected, notes, resources, anchors, links])

  return (
    <div className="page library">
      <header className="page-head">
        <div>
          <h1>资料</h1>
        </div>
        <div className="row recovery-actions">
          <RecoveryMenu kind="file" items={fileTrash} restore={restoreFile} />
          <button type="button" className="btn btn-primary" onClick={onImport}>
            导入资料
          </button>
        </div>
      </header>

      {files.length === 0 ? (
        <section className="empty-hero library-empty">
          <img src="icons/empty-library.png" className="empty-spot-icon" alt="" />
          <h2>资料库还是空的</h2>
          <p>导入课件或文章，随时可以按课程整理，原始文件不会被改动。</p>
          <button type="button" className="btn btn-primary" onClick={onImport}>
            导入第一份资料
          </button>
        </section>
      ) : (
        <>
          <div className="toolbar lib-toolbar">
            <label className="search">
              <IconSearch size={14} />
              <input value={query} onChange={(event) => updateLibrary({ query: event.target.value })} placeholder="搜索文件名" aria-label="搜索文件名" />
            </label>
            <label className="lib-select">
              <span className="lib-select-label">课程</span>
              <CourseFilter kind="资料" value={course} onChange={(course) => updateLibrary({ course })} />
            </label>
            <label className="lib-select">
              <span className="lib-select-label">排序</span>
              <Select value={sort} onChange={(event) => updateLibrary({ sort: event.target.value as typeof sort })} aria-label="排序方式">
                <option value="name">名称</option>
                <option value="opened">最近打开</option>
              </Select>
            </label>
          </div>

          <div className="chips lib-filters">
            <div className="chips lib-types" role="group" aria-label="按类型筛选">
              {TYPES.map((item) => (
                <button key={item.id} type="button" aria-pressed={type === item.id} onClick={() => updateLibrary({ type: item.id })}>
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="lib-favorites"
              aria-pressed={favoritesOnly}
              onClick={() => updateLibrary({ favoritesOnly: !favoritesOnly })}
            >
              <IconStar size={15} filled={favoritesOnly} />
              仅看收藏
            </button>
          </div>

          {filtered.length === 0 ? (
            <div className="empty-block">
              <h2 role="status">{noFavorites ? '还没有收藏资料' : '没有匹配的资料'}</h2>
              <p>{noFavorites ? '点击资料右侧的星标，即可在这里找到它。' : '试试其他关键词，或清除筛选查看全部资料。'}</p>
              <button type="button" className="btn" onClick={() => {
                updateLibrary({ query: '', course: 'all', type: 'all', favoritesOnly: false })
              }}>清除筛选</button>
            </div>
          ) : (
            <div className="library-layout">
              <div className="library-list" role="region" aria-label="资料列表" tabIndex={0}>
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
                    {filtered.map((file) => (
                      <tr
                        key={file.id}
                        className={selected?.id === file.id ? 'is-selected' : undefined}
                        onClick={() => updateLibrary({ selectedId: file.id })}
                        onDoubleClick={(event) => {
                          if ((event.target as HTMLElement).closest('select, .row-actions')) return
                          void openFromLibrary(file.id)
                        }}
                      >
                        <td>
                          <button
                            type="button"
                            className="name-cell"
                            aria-current={selected?.id === file.id ? 'true' : undefined}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault()
                                void openFromLibrary(file.id)
                              }
                            }}
                          >
                            <DocIcon kind={file.kind} size={20} />
                            <span className="name" title={file.name}>{displayFileName(file.name)}</span>
                            <TypeBadge kind={file.kind} ext={file.ext} />
                            {file.missing ? <span className="flag is-error">文件缺失</span> : null}
                            {file.changed ? <span className="flag">已修改</span> : null}
                          </button>
                        </td>
                        <td>
                          <CourseSelect
                            value={file.courseId}
                            onChange={(courseId) => setFileCourse(file.id, courseId)}
                          />
                        </td>
                        <td className="num muted">{formatBytes(file.size)}</td>
                        <td className="muted">{formatTime(file.lastOpenedAt)}</td>
                        <td className="row-actions" onClick={(event) => event.stopPropagation()}>
                          <button
                            type="button"
                            title={file.favorite ? '取消收藏' : '收藏'}
                            aria-label={file.favorite ? '取消收藏' : '收藏'}
                            aria-pressed={file.favorite}
                            onClick={() => toggleFavorite(file.id)}
                          >
                            <IconStar filled={file.favorite} />
                          </button>
                          <button type="button" title="在文件夹中显示" aria-label="在文件夹中显示" onClick={() => revealFile(file.id)}>
                            <IconFolderPin />
                          </button>
                          <FileTrashButton file={file} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selected ? (
                <aside className="library-detail">
                  <FilePreview file={selected} width={360} fill className="detail-thumb" />
                  <h2 className="detail-title" title={selected.name}>
                    {displayFileName(selected.name)}
                  </h2>
                  <p className="detail-summary-line">
                    <TypeBadge kind={selected.kind} ext={selected.ext} />
                    <span>{courseNameOf(selected.courseId, courses)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(selected.size)}</span>
                    {isPagedFile(selected) || selected.pageCount > 1 ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{selected.pageCount || 1} 页</span>
                      </>
                    ) : null}
                  </p>
                  <p className="detail-opened-line">最近打开 {formatTime(selected.lastOpenedAt)}</p>
                  {isPagedFile(selected) ? (
                    <div className="detail-progress">
                      <div className="progress" role="progressbar" aria-valuenow={Math.round((((workspace.pages[selected.id] ?? 1) / (selected.pageCount || 1)) * 100))} aria-valuemin={0} aria-valuemax={100}>
                        <span style={{ width: `${Math.round((((workspace.pages[selected.id] ?? 1) / (selected.pageCount || 1)) * 100))}%` }} />
                      </div>
                      <span className="detail-progress-label">
                        第 {workspace.pages[selected.id] ?? 1} 页 / 共 {selected.pageCount || 1} 页
                      </span>
                    </div>
                  ) : null}
                  <button type="button" className="btn btn-primary btn-block" onClick={() => void openFromLibrary(selected.id)}>
                    {selected.kind === 'pdf'
                      ? '打开阅读'
                      : selected.kind === 'pptx'
                        ? '打开演示文稿'
                        : selected.kind === 'docx' || selected.kind === 'md'
                          ? '打开文档'
                          : selected.kind === 'image'
                            ? '查看图片'
                            : '打开文件'}
                  </button>

                  {showRelationEntries && <section className="detail-notes">
                    <div className="detail-notes-head">
                      <h3>相关笔记</h3>
                      <button type="button" className="link" onClick={() => setView('notes')}>
                        全部笔记
                      </button>
                    </div>
                    {relatedNotes.length === 0 ? (
                      <p className="detail-empty">还没有笔记引用这份资料</p>
                    ) : (
                      <ul>
                        {relatedNotes.map((note) => (
                          <li key={note.id}>
                            <button
                              type="button"
                              className="detail-note"
                              onClick={() => {
                                selectNote(note.id)
                                setView('notes')
                              }}
                            >
                              <span className="detail-note-title">{note.title || '未命名笔记'}</span>
                              <span className="detail-note-meta">{formatTime(note.updatedAt)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>}
                </aside>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  )
}
