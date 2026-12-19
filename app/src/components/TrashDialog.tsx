import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../store'
import type { FileRec, Note } from '../types'
import { fileRelationSummary } from '../shared/services/relations'
import { IconClose, IconPenTool, IconTrash } from './Icons'
import { DocIcon } from './TypeBadge'
import './trash.css'

export function FileTrashButton ({ file }: { file: FileRec }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="icon-danger" title="移入回收站" aria-label="移入回收站" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <IconTrash size={15} />
      </button>
      {open && <TrashDialog kind="file" item={file} onClose={() => setOpen(false)} />}
    </>
  )
}

type TrashTarget = { kind: 'file'; item: FileRec } | { kind: 'note'; item: Note }

export function TrashDialog (props: TrashTarget & { onClose: () => void }) {
  const { kind, item, onClose } = props
  const name = kind === 'file' ? item.name : item.title || '未命名笔记'
  const relations = kind === 'file' ? fileRelationSummary(item.id, useStore.getState()) : null
  const retained = [
    relations?.annotationCount && `${relations.annotationCount} 条标注`,
    relations?.noteCount && `${relations.noteCount} 篇关联笔记`
  ].filter(Boolean).join('和')

  const confirmMove = () => {
    onClose()
    if (kind === 'file') useStore.getState().removeFile(item.id)
    else useStore.getState().deleteNote(item.id)
  }

  return (
    <TrashConfirm
      title={`将${kind === 'file' ? '资料' : '笔记'}移入回收站？`}
      action="移入回收站" onConfirm={confirmMove} onClose={onClose}
    >
      <div className="trash-item-name">
        {kind === 'file' ? <DocIcon kind={item.kind} /> : <IconPenTool size={17} />}
        <strong>{name}</strong>
      </div>
      {relations ? (
        <>
          <p>原文件不会被删除。可从「资料」页的回收站恢复。</p>
          {retained && <p>将保留 {retained}。</p>}
          {relations.sessionCount > 0 && <p>{relations.sessionCount} 个关联会话将暂时归档，相关资料全部恢复后会重新显示。</p>}
        </>
      ) : <p>笔记内容和引用会保留，可在「笔记」页的回收站恢复。</p>}
    </TrashConfirm>
  )
}

export function TrashConfirm ({ title, action, permanent, children, onClose, onConfirm }: {
  title: string
  action: string
  permanent?: boolean
  children: ReactNode
  onClose: () => void
  onConfirm: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    cancel.current?.focus()
    return () => element.close()
  }, [])

  return createPortal(
    <dialog
      ref={dialog}
      className="modal modal-sm trash-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={onClose}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <header className="modal-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
          <IconClose size={16} />
        </button>
      </header>
      <div className="modal-body" id={descriptionId}>{children}</div>
      <footer className="modal-foot">
        <button ref={cancel} type="button" className="btn" onClick={onClose}>取消</button>
        <button type="button" className={permanent ? 'btn trash-permanent' : 'btn btn-primary'} onClick={onConfirm}>
          {action}
        </button>
      </footer>
    </dialog>,
    document.body
  )
}
