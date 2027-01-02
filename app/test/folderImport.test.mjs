import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const folderImport = require('../electron/folderImport.cjs')

async function makeTempDir () {
  return fsp.mkdtemp(path.join(os.tmpdir(), 'carrel-folder-import-'))
}

test('scanFolder recursively collects supported files, skips hidden/ignored/lock files, and natural-sorts', async () => {
  const root = await makeTempDir()
  try {
    await fsp.mkdir(path.join(root, 'week2'), { recursive: true })
    await fsp.mkdir(path.join(root, 'week10'), { recursive: true })
    await fsp.mkdir(path.join(root, '.hidden-dir'), { recursive: true })
    await fsp.mkdir(path.join(root, '__MACOSX'), { recursive: true })
    await fsp.mkdir(path.join(root, 'node_modules', 'pkg'), { recursive: true })

    await fsp.writeFile(path.join(root, 'lecture10.pdf'), 'pdf10')
    await fsp.writeFile(path.join(root, 'lecture2.pdf'), 'pdf2')
    await fsp.writeFile(path.join(root, '~$temp.docx'), 'lock')
    await fsp.writeFile(path.join(root, '.DS_Store'), 'junk')
    await fsp.writeFile(path.join(root, 'video.mp4'), 'unsupported')
    await fsp.writeFile(path.join(root, 'week2', 'notes.md'), '# Notes')
    await fsp.writeFile(path.join(root, 'week10', 'slides.pptx'), 'pptx')
    await fsp.writeFile(path.join(root, '.hidden-dir', 'secret.pdf'), 'hidden')
    await fsp.writeFile(path.join(root, '__MACOSX', 'mac.pdf'), 'mac')
    await fsp.writeFile(path.join(root, 'node_modules', 'pkg', 'readme.md'), 'dep')

    const result = await folderImport.scanFolder(root)
    assert.equal(result.folderPath, path.resolve(root))
    assert.equal(result.folderName, path.basename(root))
    assert.equal(result.truncated, false)
    assert.equal(result.skipped, 2) // ~$temp.docx and video.mp4

    const rels = result.files.map((filePath) => path.relative(root, filePath).replace(/\\/g, '/'))
    assert.deepEqual(rels, [
      'lecture2.pdf',
      'lecture10.pdf',
      'week2/notes.md',
      'week10/slides.pptx'
    ])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('scanFolder enforces maxFiles cap and marks truncated', async () => {
  const root = await makeTempDir()
  try {
    for (let i = 1; i <= 6; i++) {
      await fsp.writeFile(path.join(root, `doc-${i}.pdf`), `content-${i}`)
    }
    const result = await folderImport.scanFolder(root, { maxFiles: 3 })
    assert.equal(result.files.length, 3)
    assert.equal(result.truncated, true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('expandImportPaths expands mixed directories and files without duplicates', async () => {
  const root = await makeTempDir()
  try {
    const sub = path.join(root, 'chapter1')
    await fsp.mkdir(sub, { recursive: true })
    const f1 = path.join(sub, 'a.pdf')
    const f2 = path.join(sub, 'b.md')
    const f3 = path.join(root, 'standalone.docx')
    await fsp.writeFile(f1, 'a')
    await fsp.writeFile(f2, 'b')
    await fsp.writeFile(f3, 'c')
    await fsp.writeFile(path.join(sub, 'ignore.zip'), 'z')

    const expanded = await folderImport.expandImportPaths([sub, f1, f3])
    assert.equal(expanded.hasFolders, true)
    assert.equal(expanded.skipped, 1)
    assert.equal(expanded.truncated, false)
    assert.deepEqual(expanded.files, [path.resolve(f1), path.resolve(f2), path.resolve(f3)])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
