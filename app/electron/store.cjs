'use strict'
// Local-first persistence: one JSON document plus per-file extracted text.
// shortcut: whole-state JSON instead of SQLite/FTS5 — fine for a personal library,
// upgrade when the library exceeds a few thousand files or needs full-text search.
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { app, safeStorage } = require('electron')

const dir = () => app.getPath('userData')
const statePath = () => path.join(dir(), 'state.json')
const backupPath = () => path.join(dir(), 'state.json.bak')
const secretsPath = () => path.join(dir(), 'secrets.json')
const textsDir = () => path.join(dir(), 'texts')
const previewsDir = () => path.join(dir(), 'previews')
const noteAssetsDir = () => path.join(dir(), 'note-assets')

function ensureDirs () {
  fs.mkdirSync(textsDir(), { recursive: true })
  fs.mkdirSync(previewsDir(), { recursive: true })
  fs.mkdirSync(noteAssetsDir(), { recursive: true })
}

function readJSON (file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

async function writeAtomic (file, data) {
  const tmp = `${file}.${process.pid}.tmp`
  await fsp.writeFile(tmp, data, 'utf8')
  await fsp.rename(tmp, file)
}

// Unlike a cache miss, an unreadable workspace must never start a new library.
function validateState (state) {
  const record = (value) => value && typeof value === 'object' && !Array.isArray(value)
  if (!record(state?.workspace) || !Array.isArray(state.files) || !Array.isArray(state.notes)) {
    throw new Error('学习存档缺少必要数据')
  }
  for (const key of ['messages', 'annotations', 'courses', 'sessions', 'fileTrash', 'noteTrash', 'quizzes', 'mindMaps']) {
    if (key in state && !Array.isArray(state[key])) throw new Error('学习存档格式异常')
  }
  // These fields are consumed directly by the home page and the note editor.
  // Reject unusable records before replacing the primary file during recovery.
  const hasId = (item) => record(item) && typeof item.id === 'string' && item.id.length > 0
  const validNote = (note) => hasId(note) && typeof note.title === 'string' &&
    typeof note.body === 'string' && Array.isArray(note.refs) && note.refs.every(hasId)
  if (!state.notes.every(validNote) || !(state.noteTrash ?? []).every(validNote)) {
    throw new Error('笔记或引用格式异常')
  }
  const validFile = (file) => hasId(file) && typeof file.name === 'string' && typeof file.path === 'string'
  if (!state.files.every(validFile) || !(state.fileTrash ?? []).every(validFile)) {
    throw new Error('资料记录格式异常')
  }
  if (state.sessions?.some((session) => !hasId(session) || !Array.isArray(session.scopeFileIds))) {
    throw new Error('会话记录格式异常')
  }
  return state
}

function readPrimary () {
  try {
    return fs.readFileSync(statePath(), 'utf8')
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
    return null
  }
}

// Preserve the last session before a migration or edit replaces it.
let canSave = false
let checkpoint = null
let backupWritten = false
function loadState () {
  canSave = false
  checkpoint = null
  backupWritten = false
  const raw = readPrimary()
  if (raw === null) {
    try {
      fs.statSync(backupPath())
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
      canSave = true
      return null
    }
    throw new Error('主存档缺失，检测到本地备份')
  }
  const state = validateState(JSON.parse(raw))
  checkpoint = raw
  canSave = true
  return state
}

function savedConnections () {
  const raw = readPrimary()
  const state = raw === null ? null : validateState(JSON.parse(raw))
  return state?.connections ?? state?.providers ?? []
}

async function restoreBackup () {
  if (canSave) throw new Error('当前存档已打开')
  const backup = fs.readFileSync(backupPath(), 'utf8')
  validateState(JSON.parse(backup))
  const raw = readPrimary()
  if (raw !== null) {
    let damaged = false
    try { validateState(JSON.parse(raw)) } catch { damaged = true }
    if (!damaged) throw new Error('当前存档可读取，请重试打开')
    // Preserve the original bytes even if decoding or parsing failed.
    await fsp.copyFile(statePath(), path.join(dir(), `state.damaged-${crypto.randomUUID()}.json`), fs.constants.COPYFILE_EXCL)
  }
  await writeAtomic(statePath(), backup)
}

let queue = Promise.resolve()
function saveState (state, purgedFileIds = []) {
  const write = queue.then(async () => {
    if (!canSave) throw new Error('存档尚未成功读取，已阻止写入')
    const data = JSON.stringify(validateState(state))
    if (checkpoint && checkpoint !== data) {
      await writeAtomic(backupPath(), checkpoint)
      checkpoint = null
      backupWritten = true
    }
    await writeAtomic(statePath(), data)
    if (!backupWritten) checkpoint = data
    // Cache eviction must follow a successful save. Never use the source
    // path or remove shared previews and images referenced by other items.
    if (Array.isArray(purgedFileIds) && purgedFileIds.length) {
      const retained = new Set([...state.files, ...(state.fileTrash ?? [])].map((file) => file.id.toLowerCase()))
      for (const id of purgedFileIds) {
        if (typeof id !== 'string' || !/^[a-z0-9-]{8,64}$/i.test(id) || retained.has(id.toLowerCase())) continue
        try {
          await fsp.unlink(path.join(textsDir(), `${id}.json`))
        } catch (error) {
          if (error.code !== 'ENOENT') console.warn('[store] text cache cleanup failed', error)
        }
      }
    }
  })
  // Recover the queue for the next write, but let this caller observe failure.
  queue = write.catch((err) => { console.error('[store] save failed', err) })
  return write
}

const PROBE_CACHE_LIMIT = 500
const PROBE_CACHE_MIN_BYTES = 64 * 1024
const probeCache = new Map()

function hashFile (file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

async function probe (file) {
  const stat = await fsp.stat(file)
  const cached = probeCache.get(file)
  let hash
  if (
    cached &&
    stat.size >= PROBE_CACHE_MIN_BYTES &&
    cached.size === stat.size &&
    cached.mtimeMs === stat.mtimeMs &&
    cached.ctimeMs === stat.ctimeMs
  ) {
    hash = cached.hash
  } else {
    hash = await hashFile(file)
    if (stat.size >= PROBE_CACHE_MIN_BYTES) {
      if (probeCache.size >= PROBE_CACHE_LIMIT) {
        const oldest = probeCache.keys().next().value
        if (oldest !== undefined) probeCache.delete(oldest)
      }
      probeCache.set(file, { size: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs, hash })
    }
  }
  return {
    path: file,
    name: path.basename(file),
    ext: path.extname(file).slice(1).toLowerCase(),
    size: stat.size,
    mtime: stat.mtimeMs,
    hash
  }
}

// --- credentials ---------------------------------------------------------
// Keys never leave the main process. Renderer only learns whether one exists.
function loadSecrets () {
  return readJSON(secretsPath(), {})
}

function saveSecrets (secrets) {
  return writeAtomic(secretsPath(), JSON.stringify(secrets))
}

async function encryptionReady () {
  if (typeof safeStorage.isAsyncEncryptionAvailable === 'function') {
    return safeStorage.isAsyncEncryptionAvailable()
  }
  return safeStorage.isEncryptionAvailable()
}

async function encrypt (value) {
  if (typeof safeStorage.encryptStringAsync === 'function') {
    return safeStorage.encryptStringAsync(value)
  }
  return safeStorage.encryptString(value)
}

async function decrypt (buffer) {
  if (typeof safeStorage.decryptStringAsync === 'function') {
    return safeStorage.decryptStringAsync(buffer)
  }
  return safeStorage.decryptString(buffer)
}

async function setSecret (id, key) {
  if (!(await encryptionReady())) throw new Error('系统安全存储不可用，无法保存密钥')
  const secrets = loadSecrets()
  secrets[id] = (await encrypt(key)).toString('base64')
  await saveSecrets(secrets)
}

async function getSecret (id) {
  const secrets = loadSecrets()
  if (!secrets[id] || !(await encryptionReady())) return null
  try {
    const value = await decrypt(Buffer.from(secrets[id], 'base64'))
    // Electron 45's async decrypt returns { result, shouldReEncrypt }.
    return typeof value === 'string' ? value : value?.result ?? null
  } catch {
    return null
  }
}

async function clearSecret (id) {
  const secrets = loadSecrets()
  delete secrets[id]
  await saveSecrets(secrets)
}

function hasSecret (id) {
  return Boolean(loadSecrets()[id])
}

// --- extracted document text -------------------------------------------
async function saveText (fileId, pages) {
  ensureDirs()
  await writeAtomic(path.join(textsDir(), `${fileId}.json`), JSON.stringify(pages))
}

function loadText (fileId) {
  return readJSON(path.join(textsDir(), `${fileId}.json`), null)
}

const IMAGE_EXT_BY_MIME = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif'
}

const MIME_BY_IMAGE_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif'
}

async function saveNoteImage (bytes, mime) {
  ensureDirs()
  const ext = IMAGE_EXT_BY_MIME[String(mime || '').toLowerCase()]
  if (!ext) throw new Error('不支持的图片格式')
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
  if (buf.byteLength === 0 || buf.byteLength > 20 * 1024 * 1024) {
    throw new Error('图片大小超出限制（最大 20 MB）')
  }
  const digest = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)
  const assetId = `img-${digest}.${ext}`
  const target = path.join(noteAssetsDir(), assetId)
  if (!fs.existsSync(target)) {
    await fsp.writeFile(target, buf)
  }
  return { assetId, url: `note-asset:${assetId}` }
}

async function readNoteImage (assetId) {
  if (!/^[a-z0-9._-]+$/i.test(String(assetId || ''))) return null
  const ext = path.extname(assetId).slice(1).toLowerCase()
  const mime = MIME_BY_IMAGE_EXT[ext]
  if (!mime) return null
  const target = path.join(noteAssetsDir(), assetId)
  if (!target.startsWith(noteAssetsDir())) return null
  try {
    const bytes = await fsp.readFile(target)
    return { bytes: new Uint8Array(bytes), mime }
  } catch {
    return null
  }
}

module.exports = {
  ensureDirs, previewsDir, noteAssetsDir, loadState, savedConnections, restoreBackup, saveState, probe, hashFile,
  setSecret, getSecret, clearSecret, hasSecret,
  saveText, loadText, saveNoteImage, readNoteImage
}
