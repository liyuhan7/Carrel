import { useLayoutEffect, useRef } from 'react'
import '../motion.css'

const dialogs: HTMLElement[] = []
let savedBodyOverflow = ''

export function hasOpenModal () {
  return dialogs.length > 0 || Boolean(document.querySelector('dialog[open]'))
}

function tabStops (dialog: HTMLElement) {
  const candidates = dialog.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], [tabindex]')
  return Array.from(candidates).filter((element) =>
    element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[inert]') &&
    element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden'
  )
}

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
export function useModalA11y<T extends HTMLElement = HTMLDivElement> (open: boolean, onClose: () => void) {
  const dialogRef = useRef<T>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!open || !dialog) return

    const active = document.activeElement
    const lastTrigger = active instanceof HTMLElement && active !== document.body ? active : null

    if (!dialogs.length) {
      savedBodyOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    dialogs.push(dialog)
    const isTop = () => dialogs.at(-1) === dialog && !document.querySelector('dialog[open]')
    const focusInitial = () => {
      const stops = tabStops(dialog)
      const first = stops.find((item) => item.hasAttribute('data-initial-focus')) ?? stops[0] ?? dialog
      first.focus({ preventScroll: true })
    }
    focusInitial()

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop() || event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (!event.repeat) onCloseRef.current()
      } else if (event.key === 'Tab') {
        // Controls can appear or become disabled while the modal is open.
        const stops = tabStops(dialog)
        const current = stops.findIndex((item) => item === document.activeElement)
        if (current < 0 || (event.shiftKey ? current === 0 : current === stops.length - 1)) {
          event.preventDefault()
          const next = event.shiftKey ? stops.at(-1) : stops[0]
          ;(next ?? dialog).focus()
        }
      } else if ((event.ctrlKey || event.metaKey) && !event.altKey &&
        (event.shiftKey ? event.key.toLowerCase() === 'f' : ['j', 'n', 'o', 'k'].includes(event.key.toLowerCase()))) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }
    const onFocus = (event: FocusEvent) => {
      if (isTop() && event.target instanceof Node && !dialog.contains(event.target)) focusInitial()
    }
    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('focusin', onFocus)

    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('focusin', onFocus)
      const wasTop = isTop()
      dialogs.splice(dialogs.indexOf(dialog), 1)
      if (!dialogs.length) document.body.style.overflow = savedBodyOverflow
      if (wasTop) restoreFocus(lastTrigger)
    }
  }, [open])

  return dialogRef
}
