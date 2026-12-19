import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { TrashEntry, TrashKind } from '../courses/purgeTrash'
import { formatTime } from '../lib/format'
import type { FileKind } from '../types'
import { IconClose, IconPenTool, IconRotateCcw, IconTrash } from './Icons'
import { DocIcon } from './TypeBadge'
import { TrashConfirm } from './TrashDialog'
import './trash.css'

interface RecoveryItem extends TrashEntry {
  name: string
  path?: string
  kind?: FileKind
  preview?: string
}

export function RecoveryMenu ({ kind, items, restore }: {
  kind: TrashKind
  items: RecoveryItem[]
  restore: (id: string) => void | Promise<boolean>
}) {
  const id = useId()
  const panel = useRef<HTMLElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const returnTo = useRef<{ button: HTMLButtonElement; scroll: number } | null>(null)
  const [pending, setPending] = useState<{ items: RecoveryItem[]; all: boolean } | null>(null)
  const [restoring, setRestoring] = useState<string | null>(null)
  const label = kind === 'file' ? '资料' : '笔记'
  const unit = kind === 'file' ? '份资料' : '篇笔记'
  const single = pending?.items.length === 1 ? pending.items[0] : null
  const detail = single?.path?.replace(/[^/\\]+$/, '') || single?.preview

  const askToDelete = (button: HTMLButtonElement, item?: RecoveryItem) => {
    returnTo.current = { button, scroll: list.current?.scrollTop ?? 0 }
    setPending({ items: item ? [item] : items, all: !item })
  }

  // showModal dismisses the native popover. Resume the same place on cancel
  // and focus the panel, never another destructive button, after deletion.
  useLayoutEffect(() => {
    const target = returnTo.current
    if (pending || !target || !panel.current) return
    returnTo.current = null
    if (!panel.current.matches(':popover-open')) panel.current.showPopover()
    if (list.current) list.current.scrollTop = target.scroll
    const focus = target.button.isConnected ? target.button : panel.current
    focus.focus({ preventScroll: true })
  }, [pending])

  const handleRestore = async (itemId: string) => {
    if (restoring) return
    setRestoring(itemId)
    try {
      const restored = await restore(itemId)
      if (restored !== false && panel.current?.matches(':popover-open')) {
        panel.current.focus({ preventScroll: true })
      }
    } finally {
      setRestoring(null)
    }
  }

  return (
    <>
      <button className="btn recovery-trigger" type="button" popoverTarget={id}>
        回收站（{items.length}）
      </button>
      <section
        ref={panel} id={id} popover="auto" tabIndex={-1}
        className="popover popover-right recovery-menu" aria-label={`${label}回收站`}
      >
        <header className="recovery-head">
          <strong>{label}回收站</strong>
          <button type="button" className="icon-btn" aria-label="关闭回收站" popoverTarget={id} popoverTargetAction="hide">
            <IconClose size={16} />
          </button>
          <p>回收站不会自动清空。{kind === 'file' ? '恢复时请确保原文件仍在原路径。' : '恢复后会保留笔记内容和引用。'}</p>
        </header>
        {items.length === 0 ? <p className="recovery-empty" role="status">暂无已移除的{label}</p> : (
          <ul ref={list} className="recovery-list">
            {items.map((item) => (
              <li key={item.id}>
                {item.kind ? <DocIcon kind={item.kind} /> : <IconPenTool size={18} />}
                <div className="recovery-info">
                  <span title={item.path ?? item.preview ?? item.name}>{item.name}</span>
                  <small>{formatTime(item.deletedAt)} 移入</small>
                </div>
                <button
                  type="button" className="btn btn-small recovery-restore"
                  aria-busy={restoring === item.id}
                  aria-label={`恢复「${item.name}」`} disabled={restoring !== null}
                  onClick={() => void handleRestore(item.id)}
                >
                  {restoring === item.id ? '恢复中…' : <><IconRotateCcw size={14} />恢复</>}
                </button>
                <button
                  type="button" className="btn btn-small btn-danger"
                  aria-label={`永久删除「${item.name}」`} aria-haspopup="dialog" disabled={restoring !== null}
                  onClick={(event) => askToDelete(event.currentTarget, item)}
                >删除</button>
              </li>
            ))}
          </ul>
        )}
        {items.length > 0 && (
          <footer className="recovery-foot">
            <span>共 {items.length} {unit}</span>
            <button
              type="button" className="btn btn-small btn-danger" aria-haspopup="dialog"
              disabled={restoring !== null} onClick={(event) => askToDelete(event.currentTarget)}
            ><IconTrash size={14} />清空回收站</button>
          </footer>
        )}
      </section>
      {pending && (
        <TrashConfirm
          permanent
          title={pending.all ? `清空${label}回收站？` : `永久删除这${unit}？`}
          action={pending.all ? '清空回收站' : '永久删除'}
          onClose={() => setPending(null)}
          onConfirm={() => {
            setPending(null)
            void useStore.getState().purgeTrash(kind, pending.items)
          }}
        >
          <div className="trash-item-name">
            {single
              ? single.kind ? <DocIcon kind={single.kind} /> : <IconPenTool size={17} />
              : <IconTrash size={17} />}
            <strong>{single ? single.name : `全部 ${pending.items.length} ${unit}`}</strong>
          </div>
          {detail && <div className="trash-detail" title={single?.path ?? detail}>{detail}</div>}
          {kind === 'file' ? (
            <>
              <p>资料记录、标注和阅读进度将永久删除，无法从回收站恢复。</p>
              <p>电脑上的原文件、关联笔记和会话记录都会保留。</p>
            </>
          ) : (
            <>
              <p>笔记内容将永久删除，无法从回收站恢复。</p>
              <p>资料、会话记录和其他笔记中的摘录都会保留。</p>
            </>
          )}
        </TrashConfirm>
      )}
    </>
  )
}
