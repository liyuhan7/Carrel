// Interruptible smooth vertical scroll helper for restoring reading positions
// and returning to the bottom without fighting user input or causing motion sickness.

export interface SmoothScrollOptions {
  /** 'restore' pre-approaches very distant targets so restoring feels gentle rather than dizzying. */
  mode?: 'restore' | 'jump'
  duration?: number
  onDone?: () => void
  onCancel?: () => void
}

function prefersReducedMotion (): boolean {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function easeOutQuart (t: number): number {
  return 1 - (1 - t) ** 4
}

export function animateScrollTop (
  el: HTMLElement,
  targetTop: number,
  opts: SmoothScrollOptions = {}
): () => void {
  const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
  const target = Math.max(0, Math.min(Math.round(targetTop), maxScroll))
  const current = el.scrollTop

  if (prefersReducedMotion() || Math.abs(target - current) < 4) {
    el.scrollTop = target
    opts.onDone?.()
    return () => {}
  }

  const mode = opts.mode ?? 'jump'
  const viewH = Math.max(240, el.clientHeight)
  let start = current
  const rawDist = Math.abs(target - current)

  if (mode === 'restore' && rawDist > viewH * 1.1) {
    const approach = Math.min(viewH * 0.45, 280)
    start = target > current ? Math.max(current, target - approach) : Math.min(current, target + approach)
    el.scrollTop = start
  } else if (mode === 'jump' && rawDist > viewH * 2.4) {
    const approach = Math.min(viewH * 1.35, 860)
    start = target > current ? Math.max(current, target - approach) : Math.min(current, target + approach)
    el.scrollTop = start
  }

  const distance = target - start
  const duration = opts.duration ?? (
    mode === 'restore'
      ? Math.round(Math.max(240, Math.min(340, 220 + Math.abs(distance) * 0.25)))
      : Math.round(Math.max(240, Math.min(380, 220 + Math.abs(distance) * 0.16)))
  )

  let active = true
  let rafId = 0
  let startedAt: number | null = null
  let fallbackTimer = 0

  const detach = () => {
    el.removeEventListener('wheel', cancel)
    el.removeEventListener('pointerdown', cancel)
    el.removeEventListener('touchstart', cancel)
    el.removeEventListener('keydown', cancel)
  }

  const finish = () => {
    if (!active) return
    active = false
    window.cancelAnimationFrame(rafId)
    window.clearTimeout(fallbackTimer)
    const nextMax = Math.max(0, el.scrollHeight - el.clientHeight)
    el.scrollTop = Math.min(target, nextMax)
    detach()
    opts.onDone?.()
  }

  const cancel = () => {
    if (!active) return
    active = false
    window.cancelAnimationFrame(rafId)
    window.clearTimeout(fallbackTimer)
    detach()
    opts.onCancel?.()
  }

  const tick = (now: number) => {
    if (!active) return
    if (startedAt === null) startedAt = now
    const elapsed = Math.max(0, now - startedAt)
    const t = Math.min(1, elapsed / duration)
    const nextMax = Math.max(0, el.scrollHeight - el.clientHeight)
    const clampedTarget = Math.min(target, nextMax)
    el.scrollTop = start + (clampedTarget - start) * easeOutQuart(t)
    if (t >= 1) {
      finish()
      return
    }
    rafId = window.requestAnimationFrame(tick)
  }

  el.addEventListener('wheel', cancel, { passive: true })
  el.addEventListener('pointerdown', cancel, { passive: true })
  el.addEventListener('touchstart', cancel, { passive: true })
  el.addEventListener('keydown', cancel)
  fallbackTimer = window.setTimeout(finish, duration + 180)
  rafId = window.requestAnimationFrame(tick)

  return () => {
    if (!active) return
    active = false
    window.cancelAnimationFrame(rafId)
    window.clearTimeout(fallbackTimer)
    detach()
  }
}
