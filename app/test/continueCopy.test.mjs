import test from 'node:test'
import assert from 'node:assert/strict'
import { continueCopy } from '../src/reader/continueCopy.ts'

test('continueCopy chooses poetic bookmark copy across time-of-day slots and page progress', () => {
  const base = {
    paged: true, currentPage: 73, pageCount: 186, percent: 39, known: true,
    isImage: false, isMissing: false, fitsViewport: false,
    fallbackLabel: 'PDF · 第 73 / 186 页', fallbackAction: '继续阅读'
  }

  const afternoon = continueCopy({ ...base, hour: 15 })
  assert.equal(afternoon.whisper, '午后适合慢慢啃一块硬骨头，接着上次留下的折页看起。')
  assert.equal(afternoon.progressText, '已读 39% · 余 113 页')
  assert.equal(afternoon.actionLabel, '回到第 73 页')

  assert.match(continueCopy({ ...base, hour: 8 }).whisper, /晨光/)
  assert.match(continueCopy({ ...base, hour: 12 }).whisper, /午休/)
  assert.match(continueCopy({ ...base, hour: 20 }).whisper, /灯下/)
  assert.match(continueCopy({ ...base, hour: 1 }).whisper, /夜色/)
})

test('continueCopy handles first page, near-finish, completed, unpaged, and missing states cleanly', () => {
  const base = {
    hour: 15, paged: true, currentPage: 1, pageCount: 120, percent: 1, known: true,
    isImage: false, isMissing: false, fitsViewport: false,
    fallbackLabel: 'PDF · 第 1 / 120 页', fallbackAction: '继续阅读'
  }

  const opening = continueCopy(base)
  assert.match(opening.whisper, /扉页/)
  assert.equal(opening.actionLabel, '从第 1 页读起')

  const nearly = continueCopy({ ...base, currentPage: 108, percent: 90 })
  assert.match(nearly.whisper, /余页不多/)
  assert.equal(nearly.progressText, '已读 90% · 余 12 页')
  assert.equal(nearly.actionLabel, '回到第 108 页')

  const done = continueCopy({ ...base, currentPage: 120, percent: 100 })
  assert.match(done.whisper, /通读一遍/)
  assert.equal(done.progressText, '已读完 · 共 120 页')

  const md = continueCopy({
    ...base, paged: false, currentPage: undefined, pageCount: 0, percent: 62,
    fallbackLabel: 'Markdown · 连续阅读'
  })
  assert.equal(md.progressText, '已读 62%')
  assert.equal(md.actionLabel, '继续阅读')

  const missing = continueCopy({ ...base, isMissing: true, fallbackAction: '重试' })
  assert.equal(missing.whisper, '')
  assert.equal(missing.actionLabel, '重试')
})
