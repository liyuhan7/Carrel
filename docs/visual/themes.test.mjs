// node --test docs/visual/themes.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const themes = [...read('themes.css').matchAll(/\[data-theme="(\w+)"\]\s*\{([^}]+)\}/g)]
const options = [...read('index.html').matchAll(/<option value="([a-z]+)">/g)].map(match => match[1])
const colors = body => Object.fromEntries([...body.matchAll(/--brand-([a-z]+):\s*(#[a-f\d]{6});/gi)].map(([, role, hex]) => [role, hex]))

function linear (hex) {
  return hex.slice(1).match(/../g).map(pair => {
    const value = parseInt(pair, 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
}

function contrast (fg, bg) {
  const [a, b] = [fg, bg].map(hex => {
    const [r, g, b] = linear(hex)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  })
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

function lab (hex) {
  const [r, g, b] = linear(hex)
  const l = Math.cbrt(0.412221471 * r + 0.536332536 * g + 0.051445993 * b)
  const m = Math.cbrt(0.211903498 * r + 0.680699545 * g + 0.107396957 * b)
  const s = Math.cbrt(0.088302462 * r + 0.281718838 * g + 0.629978701 * b)
  return [
    0.210454255 * l + 0.793617785 * m - 0.004072047 * s,
    1.977998495 * l - 2.428592205 * m + 0.45059371 * s,
    0.025904037 * l + 0.782771766 * m - 0.808675766 * s
  ]
}

function tone (hex) {
  const [L, a, b] = lab(hex)
  return [L, Math.hypot(a, b)]
}

function deltaE (hexA, hexB) {
  const a = lab(hexA)
  const b = lab(hexB)
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 100
}

test('样稿包含全部六套主题且相邻主色可区分', () => {
  assert.deepEqual(themes.map(([, id]) => id), options)
  assert.equal(themes.length, 6)
  const primaries = themes.map(([, , css]) => colors(css).primary)
  assert.equal(new Set(primaries).size, 6)
  for (let i = 0; i < primaries.length; i++) {
    for (let j = i + 1; j < primaries.length; j++) {
      assert.ok(deltaE(primaries[i], primaries[j]) >= 5.5, `Pair ${i}-${j} too close`)
    }
  }
})

// 各角色允许的 OKLab 明度区间。
const roleLightness = {
  primary: [0.40, 0.43],
  hover: [0.355, 0.385],
  strong: [0.305, 0.335],
  soft: [0.93, 0.945],
  border: [0.825, 0.848],
  rail: [0.44, 0.46],
  tab: [0.92, 0.94],
  wash: [0.96, 0.975]
}

for (const [, id, css] of themes) {
  test(id + ' · 八种颜色的明度区间及界面文字对比度', () => {
    const t = colors(css)
    assert.deepEqual(Object.keys(t).sort(), Object.keys(roleLightness).sort())
    for (const [role, [minL, maxL]] of Object.entries(roleLightness)) {
      const [L] = tone(t[role])
      assert.ok(L >= minL && L <= maxL, `${id}.${role} L=${L.toFixed(4)} outside [${minL}, ${maxL}]`)
    }
    const ratios = [
      ...[t.primary, t.hover, t.strong].map(bg => contrast('#ffffff', bg)),
      contrast(t.wash, t.rail), contrast(t.strong, t.tab), contrast(t.primary, t.soft),
      contrast(t.primary, '#fcfcfb'), contrast('#656867', t.soft)
    ]
    assert.ok(Math.min(...ratios) >= 4.5, `${id} min contrast ${Math.min(...ratios).toFixed(2)}`)
    console.log(id, '主按钮', contrast('#ffffff', t.primary).toFixed(2), '侧栏', contrast(t.wash, t.rail).toFixed(2), '各组最低', Math.min(...ratios).toFixed(2))
  })
}
