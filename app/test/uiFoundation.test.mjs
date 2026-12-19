import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const root = css.match(/:root\s*\{([^}]+)\}/)[1]
const tokens = new Map([...root.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value]))

function token (name, seen = new Set()) {
  const value = tokens.get(name)
  assert.ok(value && !seen.has(name), 'Undefined or cyclic token --' + name)
  const alias = value.match(/^var\(--([\w-]+)\)$/)
  return alias ? token(alias[1], seen.add(name)) : value
}

function luminance (name) {
  const hex = token(name)
  assert.match(hex, /^#[\da-f]{6}$/i)
  const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
    const channel = parseInt(pair, 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function checkContrast (text, background) {
  const [a, b] = [luminance(text), luminance(background)]
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  assert.ok(ratio >= 4.5, text + ' on ' + background + ' has contrast ' + ratio.toFixed(2))
}

test('UI text remains readable on paper, secondary surfaces and selected rows', () => {
  for (const bg of ['bg-app', 'bg-paper', 'bg-surface', 'bg-hover', 'surface-3', 'brand-soft']) {
    for (const text of ['ink', 'ink-2', 'muted', 'faint', 'brand-primary']) checkContrast(text, bg)
  }
  assert.notEqual(token('bg-hover'), token('brand-soft'))
})

test('source, status and action colors keep normal text contrast', () => {
  for (const role of ['evidence', 'info', 'ok', 'warning', 'danger']) {
    checkContrast(role + '-text', role + '-soft')
    checkContrast(role + '-text', 'bg-surface')
  }
  checkContrast('evidence-text', 'evidence-hover')
  for (const bg of ['brand-primary', 'brand-hover', 'danger', 'danger-text']) checkContrast('text-inverse', bg)
})

test('UI headings stay distinct and auxiliary text stays at least 12px', () => {
  const roles = ['page', 'section', 'card', 'panel', 'body', 'support', 'meta']
  const sizes = roles.map(role => {
    const value = token('type-' + role)
    assert.match(value, /^\d+px$/)
    return parseInt(value, 10)
  })
  assert.ok(sizes.every((size, i) => size >= 12 && (i === 0 || size < sizes[i - 1])))
  assert.equal(token('type-control'), token('type-support'))
})
