export function previewPosition (
  anchor: Pick<DOMRect, 'left' | 'width' | 'top' | 'bottom'>,
  width: number, height: number, viewportWidth: number, viewportHeight: number
) {
  const pad = 10
  const gap = 6
  const above = anchor.top - gap - pad
  const below = viewportHeight - anchor.bottom - gap - pad
  const up = height > below && above > below
  const maxHeight = Math.max(0, up ? above : below)
  const top = up ? anchor.top - gap - Math.min(height, maxHeight) : anchor.bottom + gap
  const center = anchor.left + (anchor.width - width) / 2
  const left = Math.max(pad, Math.min(viewportWidth - pad - width, center))
  return { left, top, maxHeight }
}
