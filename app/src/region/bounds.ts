import type { Rect, ShapeGeometry } from '../shared/contracts/content'
import { normalizeRect } from '../reader/geometry.ts'

/** Intrinsic PDF rotation is already reflected in the annotation coordinates. */
export function cropBounds (shape: ShapeGeometry): Rect | null {
  if ('rect' in shape) return normalizeRect(shape.rect)
  const points = shape.type === 'arrow' ? [shape.from, shape.to] : shape.points
  if (!points.length) return null
  let x = 1, y = 1, right = 0, bottom = 0
  for (const [a,b] of points) {
    x = Math.min(x, a)
    y = Math.min(y, b)
    right = Math.max(right, a)
    bottom = Math.max(bottom, b)
  }
  // Horizontal arrows and single strokes still need a strip of context.
  return normalizeRect([x - .025, y - .025, right - x + .05, bottom - y + .05])
}

/** Reject accidental taps in screen pixels regardless of page zoom. */
export function usableBox (rect: Rect | null, width: number, height: number): boolean {
  return !!rect && rect[2] * width >= 8 && rect[3] * height >= 8
}

export function overlaps (a: Rect, b: Rect) {
  return a[0] < b[0]+b[2] && a[1] < b[1]+b[3] && a[0]+a[2] > b[0] && a[1]+a[3] > b[1]
}
