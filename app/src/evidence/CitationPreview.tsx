import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { citationIndex, type CitationTarget } from '../lib/citations'
import { useStore } from '../store'
import type { ChatMessage } from '../types'
import { jumpCitation } from './jump'
import { previewPosition } from './previewPosition'

interface Preview {
  trigger: HTMLElement
  message: ChatMessage
  target: CitationTarget
  title: string
}

/** One portal per chat. Keep transient preview state outside Message so the
 * Markdown DOM, current selection and keyboard focus stay intact. */
export function CitationPreview () {
  const [preview, setPreview] = useState<Preview | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let timer: number | undefined
    let trigger: HTMLElement | null = null
    let openedAt: DOMRect | undefined
    const cancel = () => window.clearTimeout(timer)
    const close = () => {
      cancel()
      trigger?.removeAttribute('aria-describedby')
      trigger = null
      setPreview(null)
    }
    const enter = (event: Event) => {
      if (!(event.target instanceof Element)) return
      if (document.querySelector('dialog:modal, [aria-modal="true"]')) return close()
      if (panel.current?.contains(event.target)) return cancel()
      const button = event.target.closest<HTMLElement>('button.cite[data-marker]')
      if (!button) return
      cancel()
      if (button === trigger) return
      close()
      const id = button.closest<HTMLElement>('[data-message-id]')?.dataset.messageId
      const state = useStore.getState()
      const message = state.messages.find(m => m.id === id)
      if (!message || message.status === 'streaming') return
      const index = citationIndex(message.content, message.citations ?? [], message.docRegistry, message.fileId)
      const target = index.resolve(button.dataset.marker!)
      const doc = message.docRegistry?.find(d => d.fileId === target.fileId)
      const duplicate = doc && message.docRegistry?.some(d => d.fileId !== doc.fileId && d.fileName === doc.fileName)
      const title = doc ? (duplicate ? doc.docKey + ' · ' : '') + doc.fileName
        : state.files.find(f => f.id === target.fileId)?.name ?? target.docKey ?? '原资料'
      trigger = button
      openedAt = button.getBoundingClientRect()
      trigger.setAttribute('aria-describedby', 'citation-preview')
      setPreview({ trigger, message, target, title })
    }
    const leave = (event: Event) => {
      if (!trigger || !(event.target instanceof Node)) return
      if (trigger.contains(event.target) || panel.current?.contains(event.target)) {
        cancel()
        timer = window.setTimeout(close, 180)
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (!trigger) return
      if (document.querySelector('dialog:modal, [aria-modal="true"]')) return close()
      if (event.key === 'Escape') {
        event.preventDefault()
        if (panel.current?.contains(document.activeElement)) trigger.focus({ preventScroll: true })
        close()
      } else if (event.key === 'ArrowDown' && document.activeElement === trigger) {
        event.preventDefault()
        panel.current?.querySelector('button')?.focus({ preventScroll: true })
      }
    }
    const onScroll = (event: Event) => {
      if (!trigger || !(event.target instanceof Node) || panel.current?.contains(event.target)) return
      // A scroll event queued before pointerover can arrive after it. Dismiss
      // only if that scroll actually displaced the trigger under the preview.
      if (event.target.contains(trigger)) {
        const rect = trigger.getBoundingClientRect()
        if (rect.x !== openedAt?.x || rect.y !== openedAt.y) close()
      }
    }
    const controller = new AbortController()
    const { signal } = controller
    document.addEventListener('pointerover', enter, { signal })
    document.addEventListener('focusin', enter, { signal })
    document.addEventListener('pointerout', leave, { signal })
    document.addEventListener('focusout', leave, { signal })
    document.addEventListener('click', close, { signal })
    document.addEventListener('keydown', onKey, { signal })
    window.addEventListener('scroll', onScroll, { capture: true, signal })
    window.addEventListener('resize', close, { signal })
    return () => {
      controller.abort()
      cancel()
      trigger?.removeAttribute('aria-describedby')
    }
  }, [])

  useLayoutEffect(() => {
    const el = panel.current
    if (!preview || !el) return
    const rect = preview.trigger.getBoundingClientRect()
    const { left, top, maxHeight } = previewPosition(rect, el.offsetWidth, el.scrollHeight + 2, innerWidth, innerHeight)
    Object.assign(el.style, { left: left + 'px', top: top + 'px', maxHeight: maxHeight + 'px' })
  }, [preview])

  if (!preview) return null
  const { message, target, title } = preview
  const { page, fileId, citation, ambiguous, number } = target
  const validPage = page !== undefined && Number.isSafeInteger(page) && page > 0
  return createPortal(
    <div id="citation-preview" ref={panel} className="citation-preview" role="group" aria-label="引用预览">
      <strong>{number ? '引用 ' + number + ' · ' : ''}{title}{validPage ? ' · 第 ' + page + ' 页' : ''}</strong>
      {citation && <p>{citation.quote}</p>}
      {ambiguous ? <p>无法唯一定位，请展开引用详情核对。</p> : !citation && <p>未能核实原文。</p>}
      {fileId && validPage && (
        <button type="button" className="link" data-nav-jump onClick={() => void jumpCitation(message, target)}>
          {citation && !ambiguous ? '查看原文' : '查看页面'} ↗
        </button>
      )}
    </div>,
    document.body
  )
}
