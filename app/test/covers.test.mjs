import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { courseCover, covers, series, suggestCover } from '../src/courses/covers.ts'

test('each course print has one local, independent SVG and a unique key', () => {
  assert.equal(series.length, 6)
  assert.equal(new Set(covers.map(item => item.id)).size, 36)
  for (const name of series) assert.equal(covers.filter(item => item.series === name).length, 6)
  for (const { id, name } of covers) {
    const svg = readFileSync(new URL(`../public/covers/${id}.svg`, import.meta.url), 'utf8')
    assert.ok(svg.includes(`<title>${name}</title>`))
    assert.match(svg, /viewBox="0 0 300 400"/)
    assert.doesNotMatch(svg, /<script|href=|<image/i)
  }
})

test('new courses exhaust the semester collection before repeating a print', () => {
  const courses = []
  for (let i = 0; i < covers.length; i++) {
    const cover = suggestCover(courses, '2026-2027 秋')
    assert.ok(!courses.some(item => item.coverId === cover.id))
    courses.push({ id: String(i), coverId: cover.id, term: '2026年秋季学期' })
  }
  assert.ok(covers.includes(suggestCover(courses, '2026-2027 秋')))
  assert.equal(suggestCover(courses, '2026-2027 春'), covers[0])
})

test('legacy and unknown keys resolve without reading arbitrary paths or depending on course metadata', () => {
  const course = { id: 'old', name: '数学' }
  const fallback = courseCover(course)
  assert.ok(covers.includes(fallback))
  assert.equal(courseCover({ ...course, coverId: '../x', name: '高数', archivedAt: 1 }), fallback)
  assert.equal(courseCover({ ...course, coverId: 'arch' }).name, '拱门')
})
