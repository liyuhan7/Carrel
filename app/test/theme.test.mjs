import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  THEMES,
  applyTheme,
  normalizeThemeId,
  readStoredTheme
} from '../src/lib/theme.ts'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(appDir, '..')

function walkCss (dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkCss(full, out)
    else if (entry.isFile() && entry.name.endsWith('.css')) out.push(full)
  }
  return out
}

function parseThemeBlocks (css, prefix = '--brand-') {
  const blocks = new Map()
  const re = /\[data-theme="([a-z]+)"\]\s*\{([^}]+)\}/g
  let match
  while ((match = re.exec(css))) {
    const vars = {}
    for (const line of match[2].split(';')) {
      const m = line.match(/(--[a-z0-9-]+)\s*:\s*([^;\s]+)/)
      if (m && (!prefix || m[1].startsWith(prefix))) vars[m[1]] = m[2].toLowerCase()
    }
    blocks.set(match[1], vars)
  }
  return blocks
}

function linearChannels (hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  assert.ok(m, `Invalid hex: ${hex}`)
  return [m[1], m[2], m[3]].map((part) => {
    const s = parseInt(part, 16) / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
}

function relativeLuminance (hex) {
  const [r, g, b] = linearChannels(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio (hexA, hexB) {
  const a = relativeLuminance(hexA)
  const b = relativeLuminance(hexB)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

function oklab (hex) {
  const [r, g, b] = linearChannels(hex)
  const l = Math.cbrt(0.412221471 * r + 0.536332536 * g + 0.051445993 * b)
  const m = Math.cbrt(0.211903498 * r + 0.680699545 * g + 0.107396957 * b)
  const s = Math.cbrt(0.088302462 * r + 0.281718838 * g + 0.629978701 * b)
  return [
    0.210454255 * l + 0.793617785 * m - 0.004072047 * s,
    1.977998495 * l - 2.428592205 * m + 0.45059371 * s,
    0.025904037 * l + 0.782771766 * m - 0.808675766 * s
  ]
}

function deltaE (hexA, hexB) {
  const a = oklab(hexA)
  const b = oklab(hexB)
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 100
}

test('app/src/themes.css defines 6 separated themes with neutral reading surfaces and non-colliding status colors', () => {
  assert.equal(THEMES.length, 6)
  const appCss = fs.readFileSync(path.join(appDir, 'src/themes.css'), 'utf8')
  const stylesCss = fs.readFileSync(path.join(appDir, 'src/styles.css'), 'utf8')
  const appBrandBlocks = parseThemeBlocks(appCss, '--brand-')
  const appAllBlocks = parseThemeBlocks(appCss, '')
  const docBrandBlocks = parseThemeBlocks(fs.readFileSync(path.join(repoRoot, 'docs/visual/themes.css'), 'utf8'), '--brand-')

  assert.deepEqual([...appBrandBlocks.keys()].sort(), THEMES.map((t) => t.id).sort())
  const distinctCanvas = new Set()
  const distinctEvidence = new Set()

  // Extract global elevated-chroma status colors from styles.css :root
  const rootMatch = stylesCss.match(/:root\s*\{([\s\S]*?)\n\}/)
  assert.ok(rootMatch)
  const rootVars = {}
  for (const [, k, v] of rootMatch[1].matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-f]{6})/gi)) {
    rootVars[k] = v.toLowerCase()
  }
  const statusTextTokens = ['--ok-text', '--info-text', '--warning-text', '--danger-text']

  for (const theme of THEMES) {
    const appVars = appBrandBlocks.get(theme.id)
    const docVars = docBrandBlocks.get(theme.id)
    const allVars = appAllBlocks.get(theme.id)
    assert.ok(appVars, `Missing app theme block for ${theme.id}`)
    assert.deepEqual(appVars, docVars, `Theme ${theme.id} drifted from docs/visual/themes.css`)
    assert.equal(appVars['--brand-primary'], theme.primary)
    assert.equal(appVars['--brand-rail'], theme.rail)
    assert.equal(appVars['--brand-soft'], theme.soft)
    assert.equal(appVars['--brand-wash'], theme.wash)
    assert.equal(appVars['--brand-tab'], theme.tab)
    assert.equal(allVars['--bg-app'], theme.canvas)

    // Outer frame + evidence + 3-tier ink must be defined per theme
    for (const token of [
      '--bg-app', '--bg-desk', '--bg-directory', '--border-default', '--line-strong',
      '--text-primary', '--text-secondary', '--text-tertiary',
      '--accent-gold', '--evidence-text', '--evidence-soft', '--evidence-border', '--evidence-hover', '--evidence-hover-border'
    ]) {
      assert.match(allVars[token] ?? '', /^#[0-9a-f]{6}$/, `${theme.id} missing ${token}`)
    }

    // Reading surfaces stay shared & near-neutral (not tinted per theme)
    for (const neutralToken of ['--bg-paper', '--bg-surface', '--bg-note', '--bg-pdf-stage', '--surface-2', '--surface-3']) {
      assert.equal(allVars[neutralToken], undefined, `${theme.id} must not tint shared neutral ${neutralToken}`)
    }

    // Contrast checks for evidence and 3-tier text across all surfaces
    assert.ok(contrastRatio(allVars['--evidence-text'], allVars['--evidence-soft']) >= 7)
    assert.ok(contrastRatio(allVars['--evidence-text'], allVars['--evidence-hover']) >= 7)
    assert.ok(contrastRatio(allVars['--text-tertiary'], allVars['--brand-soft']) >= 4.5, `${theme.id} tertiary contrast on brand-soft`)
    assert.ok(contrastRatio(allVars['--text-tertiary'], allVars['--bg-desk']) >= 4.5, `${theme.id} tertiary contrast on bg-desk`)
    assert.ok(contrastRatio(allVars['--text-tertiary'], rootVars['--surface-2']) >= 4.5, `${theme.id} tertiary contrast on surface-2`)

    // Semantic status colors must stay clearly separated from every theme primary (dE >= 8.0)
    for (const st of statusTextTokens) {
      const gap = deltaE(theme.primary, rootVars[st])
      assert.ok(gap >= 8.0, `${theme.id} primary ${theme.primary} collides with ${st} ${rootVars[st]} (dE=${gap.toFixed(1)})`)
    }

    distinctCanvas.add(allVars['--bg-app'])
    distinctEvidence.add(allVars['--evidence-soft'])
  }

  assert.equal(distinctCanvas.size, 6, 'Every theme must have its own distinct --bg-app background')
  assert.equal(distinctEvidence.size, 6, 'Every theme must have its own distinct --evidence-soft tint')

  // Adjacent / pairwise primaries remain clearly separated (dE >= 5.5)
  for (let i = 0; i < THEMES.length; i++) {
    for (let j = i + 1; j < THEMES.length; j++) {
      const gap = deltaE(THEMES[i].primary, THEMES[j].primary)
      assert.ok(gap >= 5.5, `Themes ${THEMES[i].id} and ${THEMES[j].id} too close (dE=${gap.toFixed(2)})`)
    }
  }
})

test('theme helpers validate ids, migrate retired themes, persist to storage, and apply data-theme on root', () => {
  assert.equal(normalizeThemeId('ink'), 'ink')
  assert.equal(normalizeThemeId('clay'), 'clay')
  assert.equal(normalizeThemeId('tide'), 'ink')
  assert.equal(normalizeThemeId('olive'), 'pine')
  assert.equal(normalizeThemeId('unknown'), DEFAULT_THEME)
  assert.equal(normalizeThemeId(null), DEFAULT_THEME)

  const mem = new Map()
  const storage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => { mem.set(k, v) }
  }
  const fakeDoc = { documentElement: { dataset: {} } }

  assert.equal(readStoredTheme(storage), 'pine')
  assert.equal(applyTheme('mulberry', { doc: fakeDoc, storage }), 'mulberry')
  assert.equal(fakeDoc.documentElement.dataset.theme, 'mulberry')
  assert.equal(mem.get(THEME_STORAGE_KEY), 'mulberry')
  assert.equal(readStoredTheme(storage), 'mulberry')

  // Retired and corrupted storage ids migrate or fall back cleanly
  mem.set(THEME_STORAGE_KEY, 'tide')
  assert.equal(readStoredTheme(storage), 'ink')
  mem.set(THEME_STORAGE_KEY, 'not-a-theme')
  assert.equal(readStoredTheme(storage), 'pine')
})

test('stylesheets and brand marks do not hardcode legacy pine, warm-linen, or ochre quote colors', () => {
  const bannedHardcodedTheme = new RegExp([
    '#(?:143025|225542|1c4837|163a2c|35634d|365742|386453|40634e|405e4d|4b785e|487f64|497961|50765d|567263|74947d|c6d6ca|dde6dc|dfebe1|e0f6e8|e3ebe4|edf3ee|edf3ef|f6faf7|d8e1d6|58705e)\\b',
    '#(?:e8e3d8|f6f5ef|f5f2ea|faf7f0|f0ece3|ede9e1|ece8df|d5d0c4|dedbd3|c3bdaf|b9b5aa|c9b081|ba7135|be8147|c68642|c3a46d|b89352|604d29)\\b',
    'rgba\\(\\s*(?:20\\s*,\\s*48\\s*,\\s*37|23\\s*,\\s*46\\s*,\\s*41|23\\s*,\\s*53\\s*,\\s*46|34\\s*,\\s*85\\s*,\\s*66|79\\s*,\\s*104\\s*,\\s*88|233\\s*,\\s*238\\s*,\\s*232|244\\s*,\\s*238\\s*,\\s*225|246\\s*,\\s*244\\s*,\\s*239|250\\s*,\\s*248\\s*,\\s*243|252\\s*,\\s*251\\s*,\\s*248|217\\s*,\\s*196\\s*,\\s*156|182\\s*,\\s*146\\s*,\\s*82)\\s*,'
  ].join('|'), 'i')

  const offenders = []
  for (const file of walkCss(path.join(appDir, 'src'))) {
    const rel = path.relative(appDir, file).replace(/\\/g, '/')
    if (rel === 'src/themes.css') continue
    let text = fs.readFileSync(file, 'utf8')
    // Strip :root token declarations in styles.css so only component rules are audited
    if (rel === 'src/styles.css') text = text.replace(/:root\s*\{[\s\S]*?\n\}/, '')
    const match = text.match(bannedHardcodedTheme)
    if (match) offenders.push(`${rel} -> ${match[0]}`)
  }
  assert.deepEqual(offenders, [], `Hardcoded legacy theme color leaked into CSS: ${offenders.join(', ')}`)

  // Brand marks must be inline SVGs (not <img>) so they inherit CSS theme variables live.
  for (const rel of ['src/components/TopBar.tsx', 'src/components/HomePage.tsx', 'src/components/AiPane.tsx']) {
    const src = fs.readFileSync(path.join(appDir, rel), 'utf8')
    assert.equal(/<img[^>]+carrel-(?:mark|lockup)\.svg/.test(src), false, `${rel} must use inline BrandMark/BrandLockup`)
  }
})
