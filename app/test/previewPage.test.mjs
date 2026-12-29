import test from 'node:test'
import assert from 'node:assert/strict'
import { enqueueRender, isBlankPage, isSparseCover } from '../src/reader/previewPage.ts'

test('queued previews survive cancelled neighbours and failed renders', async () => {
  let running = 0
  let maximum = 0
  const tasks = Array.from({ length: 7 }, (_, index) =>
    enqueueRender(() => index === 2 || index === 3, async () => {
      maximum = Math.max(maximum, ++running)
      await Promise.resolve()
      running--
      if (index === 4) throw new Error('bad file')
      return index
    }).catch(error => error.message))
  assert.deepEqual(await Promise.all(tasks), [0, 1, null, null, 'bad file', 5, 6])
  assert.equal(maximum, 2)
})

function fillCanvas (width, height, bg = [255, 255, 255], paint) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = bg[0]
    pixels[i + 1] = bg[1]
    pixels[i + 2] = bg[2]
    pixels[i + 3] = 255
  }
  if (paint) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const color = paint(x, y)
        if (!color) continue
        const idx = (y * width + x) * 4
        pixels[idx] = color[0]
        pixels[idx + 1] = color[1]
        pixels[idx + 2] = color[2]
      }
    }
  }
  return pixels
}

test('isBlankPage skips white paper and keeps marked pages', () => {
  const white = fillCanvas(100, 100)
  assert.equal(isBlankPage(white), true)
  const marked = fillCanvas(100, 100, [255, 255, 255], (x, y) => (x >= 45 && x < 55 && y === 50 ? [40, 40, 40] : null))
  assert.equal(isBlankPage(marked), false)
})

test('isSparseCover detects white centered-title slides while preserving visual covers', () => {
  // Minimalist white PPT slide with centered text only (margins blank)
  const centeredOnly = fillCanvas(160, 120, [255, 255, 255], (x, y) =>
    x >= 68 && x < 92 && y >= 54 && y < 66 ? [90, 40, 130] : null
  )
  assert.equal(isSparseCover(centeredOnly, 160, 120), true)

  // Warm tinted or top-left header cover stays as real document preview
  const tinted = fillCanvas(160, 120, [247, 244, 235])
  assert.equal(isSparseCover(tinted, 160, 120), false)

  const richHeader = fillCanvas(160, 120, [255, 255, 255], (x, y) =>
    y < 24 && x >= 12 && x < 148 ? [34, 85, 66] : null
  )
  assert.equal(isSparseCover(richHeader, 160, 120), false)
})
