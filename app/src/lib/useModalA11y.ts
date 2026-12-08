import { useEffect, useRef } from 'react'
import '../motion.css'

let scrollLockCount = 0
let savedBodyOverflow = ''

function restoreFocus (target: HTMLElement | null) {
  if (!target || !target.isConnected || target === document.body) return
  target.focus({ preventScroll: true })
  requestAnimationFrame(() => {
    if (document.activeElement === document.body && target.isConnected) {
      target.focus({ preventScroll: true })
    }
  })
}

/**
 * Modal accessibility lifecycle: records the triggering element before open,
 * locks background scrolling, handles Escape to close, and reliably restores
 * scrolling and focus to the trigger when closed or unmounted.
 */
export function useModalA11y (open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return

    const active = document.activeElement
    const lastTrigger = active instanceof HTMLElement && active !== document.body ? active : null

    if (scrollLockCount === 0) {
      savedBodyOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    scrollLockCount += 1

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      scrollLockCount = Math.max(0, scrollLockCount - 1)
      if (scrollLockCount === 0) {
        document.body.style.overflow = savedBodyOverflow
      }
      restoreFocus(lastTrigger)
    }
  }, [open])
}
