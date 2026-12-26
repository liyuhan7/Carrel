// Run after npm run build with node test/navigation.electron.cjs.
// Exercise the production renderer with a temporary profile and in-memory files.
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
// Windows keeps the profile locked until Electron exits.
if (!process.versions.electron) {
  const profile = mkdtempSync(path.join(tmpdir(), 'carrel-nav-'))
  try {
    require('node:child_process').execFileSync(require('electron'), [__filename, profile],
      { stdio: 'inherit', windowsHide: true, timeout: 60000 })
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
  return
}
const { app, BrowserWindow, ipcMain, session } = require('electron')
const profile = process.argv[2]
app.setPath('userData', profile)
app.disableHardwareAcceleration()

const stamp = Date.now()
const files = ['Reading.pdf'].map((name, i) => ({
  id: 'file0000' + i, name, path: path.join(profile, name), pageCount: 1, courseId: null,
  kind: i ? 'md' : 'pdf', ext: path.extname(name).slice(1), size: 98, mtime: stamp,
  addedAt: stamp, lastOpenedAt: stamp - i, hash: name, favorite: false
}))
const file = files[0]
const location = { kind: 'page', page: 1, scrollRatio: 0.68, scrollLeftRatio: 0.32, fitsViewport: false }
let saved = {
  files, courses: [], messages: [], notes: [], sessions: [],
  workspace: { tabs: [file.id], activeTab: file.id, pages: { [file.id]: 1 }, noteTabs: [], activeNoteId: null },
  resources: { doc: { id: 'doc', kind: 'document', sourceId: file.id, title: file.name,
    createdAt: stamp, updatedAt: stamp, revision: 'd:1', availability: 'available' } },
  readingStates: { doc: { resourceId: 'doc', location, zoom: 1, layout: 'continuous',
    showAnnotations: true, lastOpenedAt: stamp, updatedAt: stamp } }
}

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['https://*/*', 'http://*/*'] }, (_, cb) => cb({ cancel: true }))
  const win = new BrowserWindow({ show: false, width: 1300, height: 800, webPreferences: {
    preload: path.join(root, 'electron/preload.cjs'), sandbox: true, backgroundThrottling: false
  } })
  const wc = win.webContents
  await win.loadURL('data:text/html,<p>Reading notes</p>')
  const pdf = await wc.printToPDF({})
  for (const [key, handler] of Object.entries({
    'app:state': () => ({ state: saved, auth: {}, version: '1' }),
    'app:save': (_, state) => { saved = state; return true },
    'auth:state': () => ({}), 'catalog:get': () => null, 'files:exists': () => ({}),
    'files:getText': () => ['Reading notes'], 'files:readBytes': () => pdf,
    'files:probe': (_, p) => files.find(f => f.path === p),
    'office:converters': () => ({ available: false, engines: [] })
  })) ipcMain.handle(key, handler)
  await win.loadFile(path.join(root, 'dist/index.html'))
  await wc.executeJavaScript('(' + check.toString() + ')()')
  assert.deepEqual(saved.readingStates.doc.location, location)
  console.log('Navigation checks passed')
  app.quit()
}).catch(error => { console.error(error); app.exit(1) })

async function check () {
  const el = selector => document.querySelector(selector)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  async function until (predicate, label) {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return
      await wait(40)
    }
    throw Error(label + ' — ' + document.body.innerText.slice(0, 240))
  }
  async function click (selector) {
    await until(() => el(selector) && !el(selector).disabled, selector)
    el(selector).click()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }
  const back = '.trail button:first-child'
  const forward = '.trail button:last-child'
  const library = '.nav button:nth-child(3)'
  const at68 = () => el('.progress')?.getAttribute('aria-valuenow') === '68'
  await until(at68, 'Initial progress')
  await click(library)
  await click(back)
  await until(at68, 'Back must keep the offset within a single-page PDF')
  await click(forward)
  await click(back)
  await until(at68, 'Progress after revisiting home')
  await wait(500)
}
