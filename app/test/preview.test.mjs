import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { effectivePdfPath, effectivePdfRevision, isOfficeDocument, isPagedFile, isPdfMode } from '../src/lib/office.ts'
import { renderMarkdownDocument } from '../src/lib/markdownDoc.ts'

const require = createRequire(import.meta.url)
const officeMain = require('../electron/office.cjs')

test('renderMarkdownDocument renders KaTeX, highlight.js, task lists, deduplicated TOC and local image tags', () => {
  const md = [
    '# 导论',
    '',
    '行内公式 $E = mc^2$ 与块公式：',
    '',
    '$$',
    '\\sum_{i=1}^n i = \\frac{n(n+1)}{2}',
    '$$',
    '',
    '## 导论',
    '',
    '```ts',
    'const x: number = 42',
    '```',
    '',
    '- [x] 已完成任务',
    '- [ ] 未完成任务',
    '',
    '| 列1 | 列2 |',
    '| --- | --- |',
    '| A | B |',
    '',
    '![示意图](./figs/arch.png)',
    '[官网](https://example.com)'
  ].join('\n')

  const { html, headings } = renderMarkdownDocument(md)
  assert.equal(headings.length, 2)
  assert.equal(headings[0].text, '导论')
  assert.equal(headings[1].text, '导论')
  assert.notEqual(headings[0].id, headings[1].id)
  assert.ok(html.includes('class="katex"'))
  assert.ok(html.includes('katex-display'))
  assert.ok(html.includes('hljs-keyword'))
  assert.ok(html.includes('task-list-item-checkbox'))
  assert.ok(html.includes('<div class="md-table-wrap"><table>'))
  assert.ok(html.includes('data-local-src="./figs/arch.png"'))
  assert.ok(html.includes('target="_blank"'))
})

test('office PDF preview helpers check cache readiness and sourceHash validity', () => {
  const base = {
    id: 'f1',
    name: 'lecture.pptx',
    path: '/tmp/lecture.pptx',
    kind: 'pptx',
    ext: 'pptx',
    size: 100,
    mtime: 1,
    hash: 'aaa111',
    addedAt: 1,
    lastOpenedAt: 1,
    pageCount: 0,
    favorite: false,
    courseId: null
  }
  assert.equal(isOfficeDocument(base), true)
  assert.equal(isPdfMode(base), false)
  assert.equal(isPagedFile(base), false)

  const ready = {
    ...base,
    pageCount: 10,
    pdfPreview: {
      path: '/cache/aaa111-libreoffice-system.pdf',
      sourceHash: 'aaa111',
      pdfHash: 'bbb222',
      engine: 'libreoffice-system',
      pageCount: 10,
      generatedAt: 2
    }
  }
  assert.equal(isPdfMode(ready), true)
  assert.equal(isPagedFile(ready), true)
  assert.equal(effectivePdfPath(ready), '/cache/aaa111-libreoffice-system.pdf')
  assert.equal(effectivePdfRevision(ready), 'aaa111:bbb222')

  // If the original file changes, cached preview with old sourceHash is invalidated.
  const stale = { ...ready, hash: 'ccc333' }
  assert.equal(isPdfMode(stale), false)
})

test('resolveSafeDocAssetPath blocks traversal, URLs, and non-image extensions while allowing relative images', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'carrel-asset-'))
  try {
    const docPath = path.join(dir, 'notes.md')
    const imgDir = path.join(dir, '图片')
    await fs.mkdir(imgDir, { recursive: true })
    const imgPath = path.join(imgDir, '示例.png')
    await fs.writeFile(imgPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]))

    const ok = officeMain.resolveSafeDocAssetPath(docPath, './%E5%9B%BE%E7%89%87/%E7%A4%BA%E4%BE%8B.png')
    assert.ok(ok)
    assert.equal(ok.mime, 'image/png')
    assert.equal(ok.target, imgPath)

    const loaded = await officeMain.readDocAsset(docPath, './图片/示例.png')
    assert.ok(loaded)
    assert.equal(loaded.mime, 'image/png')
    assert.equal(loaded.bytes.length, 4)

    assert.equal(officeMain.resolveSafeDocAssetPath(docPath, '../secret.png'), null)
    assert.equal(officeMain.resolveSafeDocAssetPath(docPath, '/etc/passwd.png'), null)
    assert.equal(officeMain.resolveSafeDocAssetPath(docPath, 'https://example.com/a.png'), null)
    assert.equal(officeMain.resolveSafeDocAssetPath(docPath, './script.js'), null)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('convertToPdf validates extension, hash, and file existence before invoking external converters', async () => {
  const badExt = await officeMain.convertToPdf({
    filePath: '/tmp/a.md',
    sourceHash: 'a'.repeat(64),
    previewsDir: os.tmpdir()
  })
  assert.equal(badExt.ok, false)

  const badHash = await officeMain.convertToPdf({
    filePath: '/tmp/a.docx',
    sourceHash: '../bad',
    previewsDir: os.tmpdir()
  })
  assert.equal(badHash.ok, false)

  const missing = await officeMain.convertToPdf({
    filePath: path.join(os.tmpdir(), 'definitely-missing-carrel-file.pptx'),
    sourceHash: 'a'.repeat(64),
    previewsDir: os.tmpdir()
  })
  assert.equal(missing.ok, false)
})
