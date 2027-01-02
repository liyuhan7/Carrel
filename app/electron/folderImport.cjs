'use strict'
const { dialog } = require('electron')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')

const SUPPORTED_EXTS = new Set([
  'pdf',
  'docx',
  'pptx',
  'md',
  'markdown',
  'txt',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif'
])

const IGNORED_DIRS = new Set(['__MACOSX', 'node_modules'])
const MAX_SCAN_FILES = 500
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

function extOf (filePath) {
  return path.extname(filePath).slice(1).toLowerCase()
}

function isSupportedFileName (name) {
  if (!name || name.startsWith('.') || name.startsWith('~$')) return false
  return SUPPORTED_EXTS.has(extOf(name))
}

function isIgnoredEntryName (name) {
  return !name || name.startsWith('.') || IGNORED_DIRS.has(name)
}

async function pickFolder (win) {
  const result = await dialog.showOpenDialog(win, {
    title: '选择资料文件夹',
    properties: ['openDirectory']
  })
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
}

async function scanFolder (dirPath, options = {}) {
  const maxFiles = Math.max(1, options.maxFiles ?? MAX_SCAN_FILES)
  const resolvedRoot = path.resolve(dirPath)
  const stat = await fsp.stat(resolvedRoot)
  if (!stat.isDirectory()) {
    throw new Error('所选路径不是文件夹')
  }

  const files = []
  const visitedDirs = new Set()
  let skipped = 0
  let truncated = false

  const walk = async (currentDir) => {
    if (truncated) return
    let realDir = currentDir
    try {
      realDir = await fsp.realpath(currentDir)
    } catch {
      return
    }
    if (visitedDirs.has(realDir)) return
    visitedDirs.add(realDir)

    let entries
    try {
      entries = await fsp.readdir(currentDir, { withFileTypes: true })
    } catch {
      return
    }

    entries.sort((a, b) => collator.compare(a.name, b.name))
    const subdirs = []

    for (const entry of entries) {
      if (isIgnoredEntryName(entry.name)) continue
      const fullPath = path.join(currentDir, entry.name)
      let isDir = entry.isDirectory()
      let isFile = entry.isFile()

      if (entry.isSymbolicLink()) {
        try {
          const targetStat = await fsp.stat(fullPath)
          isDir = targetStat.isDirectory()
          isFile = targetStat.isFile()
        } catch {
          skipped += 1
          continue
        }
      }

      if (isDir) {
        subdirs.push(fullPath)
      } else if (isFile) {
        if (isSupportedFileName(entry.name)) {
          if (files.length >= maxFiles) {
            truncated = true
            return
          }
          files.push(fullPath)
        } else {
          skipped += 1
        }
      }
    }

    for (const subdir of subdirs) {
      if (truncated) return
      await walk(subdir)
    }
  }

  await walk(resolvedRoot)

  return {
    folderPath: resolvedRoot,
    folderName: path.basename(resolvedRoot) || resolvedRoot,
    files,
    skipped,
    truncated
  }
}

async function expandImportPaths (inputPaths, options = {}) {
  const maxFiles = Math.max(1, options.maxFiles ?? MAX_SCAN_FILES)
  const files = []
  const seen = new Set()
  let skipped = 0
  let truncated = false
  let hasFolders = false

  const pushUnique = (filePath) => {
    const normalized = path.resolve(filePath)
    if (seen.has(normalized)) return
    if (files.length >= maxFiles) {
      truncated = true
      return
    }
    seen.add(normalized)
    files.push(normalized)
  }

  for (const rawPath of inputPaths || []) {
    if (!rawPath || truncated) continue
    let stat
    try {
      stat = fs.statSync(rawPath)
    } catch {
      continue
    }
    if (stat.isDirectory()) {
      hasFolders = true
      const remaining = Math.max(1, maxFiles - files.length)
      const scanned = await scanFolder(rawPath, { maxFiles: remaining })
      skipped += scanned.skipped
      if (scanned.truncated) truncated = true
      for (const filePath of scanned.files) pushUnique(filePath)
    } else if (stat.isFile()) {
      pushUnique(rawPath)
    }
  }

  return { files, skipped, truncated, hasFolders }
}

module.exports = {
  SUPPORTED_EXTS,
  MAX_SCAN_FILES,
  pickFolder,
  scanFolder,
  expandImportPaths
}
