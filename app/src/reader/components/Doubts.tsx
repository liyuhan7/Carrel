import { useMemo, useState } from 'react'
import type { FileRec } from '../../types'
import type { Annotation } from '../../shared/contracts/reader'
import { useStore } from '../../store'
import { Popover } from '../../components/Popover'
import { IconBookmark, IconCheck } from '../../components/Icons'
import { effectivePdfRevision } from '../../lib/office'
import { listDoubts, pageDoubtSelection, doubtTitle, type Doubt } from '../doubts'
import { changeDoubt, markDoubt, openAnnotation } from '../doubtActions'
import '../doubts.css'

export function useDoubts (files: FileRec[]) {
  const annotations = useStore(s => s.annotations)
  const resources = useStore(s => s.resources)
  const anchors = useStore(s => s.anchors)
  return useMemo(() => listDoubts(files, annotations, resources, anchors), [files, annotations, resources, anchors])
}

export function DoubtToggle ({ annotation }: { annotation: Annotation }) {
  const open = annotation.doubt === 'open'
  return (
    <button type="button" className="link doubt-toggle"
      onClick={() => void changeDoubt(annotation, open ? 'resolved' : 'open')}>
      {open ? '标为已解决' : annotation.doubt ? '重新打开' : '标为疑问'}
    </button>
  )
}

function DoubtRow ({ row }: { row: Doubt }) {
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState('')
  const { annotation, file, page } = row
  const save = async () => {
    try {
      await useStore.getState().updateAnnotation(annotation.id, { body })
      setEditing(false)
    } catch { /* Store reports validation errors. */ }
  }
  return (
    <li className="doubt-row" data-annotation-id={annotation.id}>
      <button type="button" className="doubt-jump" title="返回资料原文" onClick={() => void openAnnotation(row)}>
        <span>{file.name} · 第 {page} 页{annotation.wholePage ? ' · 整页' : ''}</span>
        <strong>{doubtTitle(row)}</strong>
        {annotation.body && row.quote && <span>{row.quote}</span>}
      </button>
      {editing ? (
        <div className="doubt-edit" data-keep-open>
          <textarea autoFocus rows={2} aria-label="疑问描述" placeholder="写下没有理解的地方…" value={body}
            onChange={event => setBody(event.target.value)} />
          <div className="doubt-actions">
            <button type="button" className="link" onClick={() => setEditing(false)}>取消</button>
            <button type="button" className="link" onClick={() => void save()}>保存</button>
          </div>
        </div>
      ) : (
        <div className="doubt-actions">
          <button type="button" className="link" data-nav-jump onClick={() => void openAnnotation(row, true)}>向 AI 提问</button>
          <button type="button" className="link" data-keep-open onClick={() => {
            setBody(annotation.body ?? '')
            setEditing(true)
          }}>编辑</button>
          <span data-keep-open><DoubtToggle annotation={annotation} /></span>
          <button type="button" className="link doubt-cancel" data-keep-open
            title={annotation.wholePage ? '删除整页疑问标记' : '取消疑问并保留原标注'}
            onClick={() => {
              if (annotation.wholePage) void useStore.getState().removeAnnotation(annotation.id)
              else void changeDoubt(annotation, null)
            }}>移出</button>
        </div>
      )}
    </li>
  )
}

export function DoubtList ({ rows }: { rows: Doubt[] }) {
  const [resolved, setResolved] = useState(false)
  const open = rows.filter(row => row.annotation.doubt === 'open')
  const done = rows.filter(row => row.annotation.doubt === 'resolved')
  const visible = resolved ? done : open
  return (
    <section className="doubt-list" aria-label="疑问清单">
      <div className="seg seg-small" data-keep-open>
        <button type="button" aria-pressed={!resolved} onClick={() => setResolved(false)}>待解决 {open.length}</button>
        <button type="button" aria-pressed={resolved} onClick={() => setResolved(true)}>已解决 {done.length}</button>
      </div>
      {visible.length ? (
        <ul>{visible.map(row => <DoubtRow key={row.annotation.id} row={row} />)}</ul>
      ) : (
        <p className="muted">{resolved ? '解决疑问后可在这里回顾。' : rows.length
          ? '疑问都解决了。' : '选中原文、打开标注或点击「标记本页」，课后在这里集中回顾。'}</p>
      )}
    </section>
  )
}

export function ReaderDoubts ({ file, resourceId, page }: { file: FileRec; resourceId: string; page: number }) {
  const files = useMemo(() => [file], [file])
  const rows = useDoubts(files)
  const existing = rows.find(row => row.page === page && row.annotation.wholePage)
  const [saving, setSaving] = useState(false)
  const mark = async () => {
    if (existing) return changeDoubt(existing.annotation, existing.annotation.doubt === 'open' ? 'resolved' : 'open')
    setSaving(true)
    try {
      await markDoubt(pageDoubtSelection(resourceId, effectivePdfRevision(file), page), true)
    } finally { setSaving(false) }
  }
  return (
    <>
      <button type="button" className="doubt-page" disabled={saving} onClick={() => void mark()}
        title={existing?.annotation.doubt === 'open' ? '将本页疑问标为已解决' : '把这一页加入待解决疑问'}>
        {existing?.annotation.doubt === 'open'
          ? <><IconCheck size={13} /><span>解决本页</span></>
          : <><IconBookmark size={13} /><span>标记本页</span></>}
      </button>
      <Popover width={346} align="right" dismissOnClick trigger={() =>
        <span className="link reader-related-trigger">疑问 {rows.filter(row => row.annotation.doubt === 'open').length}</span>}>
        <DoubtList rows={rows} />
      </Popover>
    </>
  )
}

export function PendingDoubts () {
  const files = useStore(s => s.files)
  const rows = useDoubts(files)
  const count = rows.filter(row => row.annotation.doubt === 'open').length
  if (!count) return null
  return (
    <Popover width={380} dismissOnClick trigger={() => <span className="btn">待解决疑问 {count}</span>}>
      <DoubtList rows={rows} />
    </Popover>
  )
}
