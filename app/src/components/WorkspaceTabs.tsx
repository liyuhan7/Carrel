import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconClose } from './Icons'

interface Tab {
  id: string
  name: string
  label?: string
  icon?: ReactNode
}

interface Props {
  kind: 'file' | 'note'
  tabs: Tab[]
  activeId: string | null
  onSelect: (id: string) => void | Promise<void>
  onClose: (id: string) => void
}

export function WorkspaceTabs ({ kind, tabs, activeId, onSelect, onClose }: Props) {
  const list = useRef<HTMLDivElement>(null)
  const bubble = useRef<HTMLSpanElement>(null)
  const tipTimer = useRef<number | undefined>(undefined)
  const [tip, setTip] = useState<{ name: string; left: number; top: number } | null>(null)
  const notes = kind === 'note'

  function hideTip () {
    window.clearTimeout(tipTimer.current)
    setTip(null)
  }

  function queueTip (el: HTMLElement) {
    hideTip()
    tipTimer.current = window.setTimeout(() => {
      if (!list.current?.contains(el) || !el.matches(':hover, :focus-visible')) return
      const bounds = el.getBoundingClientRect()
      const left = Math.max(list.current.getBoundingClientRect().left, bounds.left)
      setTip({ name: el.getAttribute('aria-label') ?? '', left, top: bounds.bottom + 8 })
    }, 1500)
  }

  useLayoutEffect(() => {
    const el = bubble.current
    if (el && tip) el.style.left = Math.min(tip.left, window.innerWidth - el.offsetWidth - 12) + 'px'
  }, [tip])

  useLayoutEffect(() => {
    const strip = list.current!
    const active = strip.querySelector<HTMLElement>('[aria-selected="true"]')
    const reveal = () => {
      hideTip()
      active?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [activeId, tabs.length])

  // Accumulate wheel input against a moving target so rapid ticks don't
  // restart a smooth scroll from the same position. Selection is independent.
  useLayoutEffect(() => {
    const strip = list.current!
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let position = 0
    let target = 0
    let previous = 0
    const resumeHover = () => {
      const hovered = strip.querySelector<HTMLElement>('[role="tab"]:hover')
      if (hovered) queueTip(hovered)
    }
    const animate = (now: number) => {
      const distance = target - position
      if (Math.abs(distance) < 1 || reducedMotion.matches) {
        strip.scrollLeft = target
        frame = 0
        resumeHover()
        return
      }
      const elapsed = Math.max(1, now - previous)
      previous = now
      position += distance * (1 - Math.exp(-elapsed / 60))
      strip.scrollLeft = position
      frame = requestAnimationFrame(animate)
    }
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return
      const max = strip.scrollWidth - strip.clientWidth
      if (max <= 0) return
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
      if (!delta) return
      event.preventDefault()
      hideTip()
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 32
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? strip.clientWidth : 1
      const start = frame && Math.sign(target - strip.scrollLeft) === Math.sign(delta) ? target : strip.scrollLeft
      target = Math.max(0, Math.min(max, start + delta * unit))
      if (!frame) {
        position = strip.scrollLeft
        previous = performance.now()
        frame = requestAnimationFrame(animate)
      }
    }
    strip.addEventListener('wheel', wheel, { passive: false })
    strip.addEventListener('scrollend', resumeHover)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(tipTimer.current)
      strip.removeEventListener('wheel', wheel)
      strip.removeEventListener('scrollend', resumeHover)
    }
  }, [activeId, tabs.length])

  return (
    <div
      ref={list}
      className={notes ? 'note-tabs' : 'tabs'}
      role="tablist"
      aria-label={notes ? '最近使用的笔记' : '打开的资料'}
      onScroll={hideTip}
      onMouseLeave={hideTip}
      onKeyDown={(event) => { if (event.key === 'Escape') hideTip() }}
    >
      {tabs.map(({ id, name, label, icon }) => (
        <div
          key={id}
          className={`${notes ? 'note-tab' : 'tab'}${id === activeId ? ' is-active' : ''}`}
          role="tab"
          aria-selected={id === activeId}
          aria-label={name}
          tabIndex={0}
          onMouseEnter={(event) => queueTip(event.currentTarget)}
          onMouseLeave={hideTip}
          onFocus={(event) => {
            if (event.target === event.currentTarget && event.target.matches(':focus-visible')) queueTip(event.currentTarget)
          }}
          onBlur={hideTip}
          onClick={() => { hideTip(); onSelect(id) }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              onSelect(id)
            }
          }}
        >
          {icon}
          <span className={notes ? 'note-tab-title' : 'tab-name'}>{label ?? name}</span>
          <button
            type="button"
            className={notes ? 'note-tab-close' : 'tab-close'}
            aria-label={notes ? `从页签移除 ${name}` : `关闭 ${name}`}
            onClick={(event) => {
              event.stopPropagation()
              hideTip()
              onClose(id)
            }}
          >
            <IconClose size={14} />
          </button>
        </div>
      ))}
      {tip && createPortal(
        <span ref={bubble} className="ws-name-tip workspace-tab-tip" style={{ top: tip.top }} aria-hidden="true">{tip.name}</span>,
        document.body
      )}
    </div>
  )
}
