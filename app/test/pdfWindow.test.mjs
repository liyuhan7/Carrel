import test from 'node:test'
import assert from 'node:assert/strict'
import { visibleRenderRange } from '../src/reader/pdfWindow.ts'

test('visibleRenderRange keeps all viewport-visible landscape slides plus overscan rendered', () => {
  // 10 short landscape slides (300px tall + 16px gap) in an 800px tall viewport
  const spans = Array.from({ length: 10 }, (_, i) => ({
    page: i + 1,
    top: i * 316,
    bottom: i * 316 + 300
  }))

  // Viewport shows bottom of page 3 (850..932), full page 4 (948..1248),
  // and 90% of page 5 (1264..1534). Previously +/-1 around page 3 left page 5 blank!
  assert.deepEqual(visibleRenderRange(spans, 850, 1534, 3, 1), [2, 6])

  // Taller viewport where page 6 also peeks into the bottom includes page 6 + overscan page 7
  assert.deepEqual(visibleRenderRange(spans, 850, 1650, 3, 1), [2, 7])

  // Single tall portrait page filling viewport keeps the classic +/-1 (3-page) window
  const tall = Array.from({ length: 10 }, (_, i) => ({
    page: i + 1,
    top: i * 1020,
    bottom: i * 1020 + 1000
  }))
  assert.deepEqual(visibleRenderRange(tall, 3100, 3900, 4, 1), [3, 5])

  // At top and bottom edges, clamps cleanly within [1, numPages]
  assert.deepEqual(visibleRenderRange(spans, 0, 800, 1, 1), [1, 4])
  // Page 8 spans 2212..2512 so it intersects [2400, 3200], giving [7, 10] with overscan
  assert.deepEqual(visibleRenderRange(spans, 2400, 3200, 10, 1), [7, 10])

  // Extreme zoom-out: all visible pages still render, but extra off-screen overscan stops at MAX_BUFFERED_PAGES
  const tiny = Array.from({ length: 30 }, (_, i) => ({
    page: i + 1,
    top: i * 50,
    bottom: i * 50 + 44
  }))
  assert.deepEqual(visibleRenderRange(tiny, 200, 900, 5, 1), [5, 19])
})
