// A cancelled thumbnail still releases its slot so fast scrolling cannot stall the queue.
const waiting: Array<() => void> = []
let rendering = 0

export async function enqueueRender<T> (cancelled: () => boolean, render: () => Promise<T>): Promise<T | null> {
  if (rendering >= 2) await new Promise<void>(resolve => waiting.push(resolve))
  else rendering++
  try {
    return cancelled() ? null : await render()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else rendering--
  }
}

/** Only skip practically white paper. A short title or a small diagram is enough to keep a page. */
export function isBlankPage (pixels: Uint8ClampedArray) {
  let marks = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 243 && ++marks >= 8) return false
  }
  return true
}

/** Detect practically white/minimal cover slides whose exposed margins carry almost no visual signal. */
export function isSparseCover (pixels: Uint8ClampedArray, width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return true
  const step = Math.max(1, Math.floor(Math.min(width, height) / 120))
  let total = 0
  let ink = 0
  let edgeTotal = 0
  let edgeInk = 0
  const leftLimit = Math.floor(width * 0.42)
  const topLimit = Math.floor(height * 0.32)
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4
      const dark = Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 242
      total++
      if (dark) ink++
      if (x < leftLimit || y < topLimit) {
        edgeTotal++
        if (dark) edgeInk++
      }
    }
  }
  if (total === 0) return true
  const overallRatio = ink / total
  const edgeRatio = edgeTotal > 0 ? edgeInk / edgeTotal : 0
  return overallRatio < 0.015 || edgeRatio < 0.006
}
