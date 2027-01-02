'use strict'
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, Menu, session } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const { pathToFileURL } = require('node:url')
const store = require('./store.cjs')
const { environmentKeyUrl, environmentKey } = require('./environmentKey.cjs')
const { installCloseGuard } = require('./closeGuard.cjs')
const { installEditMenu } = require('./editMenu.cjs')
const ai = require('./ai.cjs')
const oauth = require('./oauth.cjs')
const subscriptions = require('./subscriptions.cjs')
const modelCatalog = require('./modelCatalog.cjs')
const office = require('./office.cjs')
const { createRuntimeInstaller } = require('./officeRuntime.cjs')
const noteTransfer = require('./noteTransfer.cjs')
const folderImport = require('./folderImport.cjs')

const DIST = path.join(__dirname, '..', 'dist')
const DEV_URL = process.env.CS_DEV_URL

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
  }
])

let mainWindow = null
let onGenerationSettled

function createWindow () {
  const iconCandidates = [
    path.join(DIST, 'icons', 'carrel-app.png'),
    path.join(__dirname, '..', 'public', 'icons', 'carrel-app.png')
  ]
  const windowIcon = iconCandidates.find((candidate) => fs.existsSync(candidate))

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#f8f8f4',
    icon: windowIcon,
    title: 'Carrel',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow.show())

  if (DEV_URL) {
    mainWindow.loadURL(DEV_URL)
  } else {
    mainWindow.loadURL('app://carrel/index.html')
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL()) event.preventDefault()
  })

  installEditMenu(mainWindow, ipcMain)

  onGenerationSettled = installCloseGuard(mainWindow, ipcMain, dialog, ai.activeRequests)
  mainWindow.on('closed', () => {
    // Keep requests alive if the user returns to editing after a failed save.
    for (const id of ai.activeRequests()) ai.cancel(id)
    noteTransfer.destroyPrintWindows()
    onGenerationSettled = undefined
    mainWindow = null
  })
}

function registerIpc () {
  const secretKey = (connectionId, endpointId) =>
    !endpointId || endpointId === 'standard' ? connectionId : `${connectionId}::${endpointId}`

  const authFor = async (route) => {
    if (route.authMethod === 'oauth') {
      return oauth.getAuth(route)
    }
    if (route.authMethod === 'external-cli') {
      return subscriptions.getAuth(route)
    }
    const saved = await store.getSecret(secretKey(route.connectionId, route.endpointId))
    return { credential: saved || environmentKey(route) }
  }

  const authSnapshot = async (connections) => {
    const auth = {}
    if (!connections.some((c) => c.id === 'deepseek') && environmentKeyUrl('deepseek')) {
      connections = [...connections, { id: 'deepseek' }]
    }
    for (const item of connections) {
      const [token, hasClient, subscription] = await Promise.all([
        oauth.status(item.id),
        oauth.hasClientSecret(item.id),
        subscriptions.status(item.id)
      ])
      const hasStandard = store.hasSecret(secretKey(item.id, 'standard'))
      const hasCoding = store.hasSecret(secretKey(item.id, 'coding'))
      const activeEndpoint = item.endpointId || 'standard'
      auth[item.id] = {
        environmentKeyUrl: environmentKeyUrl(item.id),
        hasKey: activeEndpoint === 'standard' ? hasStandard : store.hasSecret(secretKey(item.id, activeEndpoint)),
        endpointKeys: { standard: hasStandard, coding: hasCoding },
        hasOAuth: token.connected,
        hasOAuthClient: hasClient,
        oauthAccount: token.account,
        oauthExpiresAt: token.expiresAt,
        hasSubscription: subscription.connected,
        subscriptionAccount: subscription.account,
        subscriptionExpiresAt: subscription.expiresAt
      }
    }
    return auth
  }

  ipcMain.handle('app:state', async () => {
    const state = store.loadState()
    const auth = await authSnapshot(state?.connections ?? state?.providers ?? [])
    return { state, auth, version: app.getVersion() }
  })
  ipcMain.handle('auth:state', () => authSnapshot(store.savedConnections()))
  ipcMain.handle('app:restoreBackup', () => store.restoreBackup())
  ipcMain.handle('app:showDataFolder', () => shell.openPath(app.getPath('userData')))

  ipcMain.handle('app:save', (_event, state, purgedFileIds) => store.saveState(state, purgedFileIds))

  ipcMain.handle('files:pick', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '导入学习资料',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '支持的文件', extensions: ['pdf', 'docx', 'pptx', 'md', 'markdown', 'txt', 'png', 'jpg', 'jpeg', 'webp', 'gif'] },
        { name: 'PDF', extensions: ['pdf'] },
        { name: 'Word / PowerPoint', extensions: ['docx', 'pptx'] },
        { name: 'Markdown / 文本', extensions: ['md', 'markdown', 'txt'] },
        { name: '全部文件', extensions: ['*'] }
      ]
    })
    return result.canceled ? [] : result.filePaths
  })
  ipcMain.handle('files:pickFolder', () => folderImport.pickFolder(mainWindow))
  ipcMain.handle('files:scanFolder', (_event, dirPath) => folderImport.scanFolder(dirPath))
  ipcMain.handle('files:expandImportPaths', (_event, inputPaths) => folderImport.expandImportPaths(inputPaths))

  ipcMain.handle('files:probe', (_event, filePath) => store.probe(filePath))
  ipcMain.handle('files:readBytes', (_event, filePath) => fsp.readFile(filePath))
  ipcMain.handle('files:readText', (_event, filePath) => fsp.readFile(filePath, 'utf8'))
  ipcMain.handle('files:exists', (_event, paths) => {
    const missing = {}
    for (const p of paths) missing[p] = !fs.existsSync(p)
    return missing
  })
  ipcMain.handle('files:reveal', (_event, filePath) => shell.showItemInFolder(filePath))

  ipcMain.handle('files:saveText', (_event, fileId, pages) => {
    if (!/^[a-z0-9-]{8,64}$/i.test(fileId)) throw new Error('非法文件标识')
    return store.saveText(fileId, pages)
  })
  ipcMain.handle('files:getText', (_event, fileId) => {
    if (!/^[a-z0-9-]{8,64}$/i.test(fileId)) throw new Error('非法文件标识')
    return store.loadText(fileId)
  })

  const officeRuntime = createRuntimeInstaller({
    onInstalled: async () => {
      office.resetConverterCache()
      const probe = await office.detectConverters({
        resourcesPath: process.resourcesPath,
        userDataDir: app.getPath('userData')
      })
      if (!probe.paths['libreoffice-runtime']) {
        throw new Error('安装完成后未检测到 LibreOffice 可执行文件')
      }
    }
  })

  app.on('before-quit', () => {
    officeRuntime.cancel()
    noteTransfer.destroyPrintWindows()
  })

  ipcMain.handle('office:converters', async (_event, forceRefresh = false) => {
    if (forceRefresh) office.resetConverterCache()
    const probe = await office.detectConverters({
      resourcesPath: process.resourcesPath,
      userDataDir: app.getPath('userData')
    })
    return {
      available: probe.available,
      engines: probe.engines,
      preferred: probe.preferred
    }
  })

  ipcMain.handle('office:runtimeState', () => officeRuntime.getState())

  ipcMain.handle('office:installRuntime', () =>
    officeRuntime.install({
      userDataDir: app.getPath('userData'),
      onProgress: (progress) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('office:runtimeProgress', progress)
        }
      }
    })
  )

  ipcMain.handle('office:cancelInstallRuntime', () => officeRuntime.cancel())

  ipcMain.handle('office:convertToPdf', (_event, filePath, sourceHash) =>
    office.convertToPdf({
      filePath,
      sourceHash,
      previewsDir: store.previewsDir(),
      resourcesPath: process.resourcesPath,
      userDataDir: app.getPath('userData')
    })
  )

  ipcMain.handle('files:readDocAsset', (_event, docPath, relPath) => office.readDocAsset(docPath, relPath))
  ipcMain.handle('notes:saveImage', (_event, bytes, mime) => store.saveNoteImage(bytes, mime))
  ipcMain.handle('notes:readImage', (_event, assetId) => store.readNoteImage(assetId))
  ipcMain.handle('notes:pickImage', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '插入图片到笔记',
      properties: ['openFile'],
      filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    const filePath = result.filePaths[0]
    const ext = path.extname(filePath).slice(1).toLowerCase()
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`
    const bytes = await fsp.readFile(filePath)
    return store.saveNoteImage(bytes, mime)
  })
  ipcMain.handle('notes:pickImportFiles', () => noteTransfer.pickImportFiles(mainWindow))
  ipcMain.handle('notes:readImportFile', (_event, filePath) => noteTransfer.readImportFile(filePath))
  ipcMain.handle('notes:importLocalImage', (_event, docPath, relPath) => noteTransfer.importLocalImage(docPath, relPath))
  ipcMain.handle('notes:pickExportFile', (_event, options) => noteTransfer.pickExportFile(mainWindow, options))
  ipcMain.handle('notes:pickExportDir', () => noteTransfer.pickExportDir(mainWindow))
  ipcMain.handle('notes:exportMarkdown', (_event, request) => noteTransfer.exportMarkdown(request))
  ipcMain.handle('notes:exportPdf', (_event, request) => noteTransfer.exportPdf(request, {
    getBaseUrl: () => DEV_URL || 'app://carrel/index.html',
    onProgress: (progress) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('notes:exportProgress', progress)
      }
    }
  }))
  ipcMain.handle('notes:cancelExportPdf', () => noteTransfer.cancelExportPdf())

  ipcMain.handle('secret:set', (_event, id, key, endpointId) => store.setSecret(secretKey(id, endpointId), key))
  ipcMain.handle('secret:clear', (_event, id, endpointId) => store.clearSecret(secretKey(id, endpointId)))
  ipcMain.handle('oauth:client', (_event, id, secret) => oauth.setClientSecret(id, secret))

  ipcMain.handle('catalog:get', () => {
    return modelCatalog.ensureFresh((catalog) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('catalog:updated', catalog)
      }
    })
  })
  ipcMain.handle('catalog:refresh', async () => {
    const result = await modelCatalog.refresh()
    if (result.ok && result.catalog && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('catalog:updated', result.catalog)
    }
    return result
  })

  ipcMain.handle('models:list', async (_event, payload) => {
    const route = {
      connectionId: payload.connectionId,
      endpointId: payload.endpointId,
      protocol: payload.protocol,
      baseUrl: payload.baseUrl,
      authMethod: payload.authMethod,
      projectId: payload.projectId,
      modelId: ''
    }
    try {
      const auth = payload.apiKey ? { credential: payload.apiKey } : await authFor(route)
      return await ai.listModels(route, auth)
    } catch (err) {
      return { ok: false, models: [], message: err?.message || '拉取模型失败' }
    }
  })

  ipcMain.handle('oauth:begin', async (_event, payload) => {
    try {
      const clientSecret = payload.clientSecret || (await oauth.getClientSecret(payload.connectionId))
      return await oauth.begin({
        connectionId: payload.connectionId,
        oauth: payload.oauth,
        clientId: payload.clientId,
        clientSecret
      })
    } catch (err) {
      return { ok: false, message: err?.message || '授权失败' }
    }
  })
  ipcMain.handle('oauth:signout', async (_event, id) => {
    await oauth.signout(id)
    return true
  })

  ipcMain.handle('subscription:detect', (_event, sources) => {
    const result = {}
    for (const source of sources || []) result[source] = subscriptions.detect(source)
    return result
  })
  ipcMain.handle('subscription:import', async (_event, connectionId, source) => {
    try {
      return await subscriptions.importFromCli(connectionId, source)
    } catch (err) {
      return { ok: false, message: err?.message || '导入失败' }
    }
  })
  ipcMain.handle('subscription:signout', async (_event, id) => {
    await subscriptions.signout(id)
    return true
  })
  ipcMain.handle('subscription:refresh', async (_event, id) => {
    try {
      return await subscriptions.refreshAuth(id)
    } catch (err) {
      return { ok: false, message: err?.message || '刷新凭证失败' }
    }
  })

  ipcMain.handle('ai:test', async (_event, payload) => {
    const auth = payload.apiKey
      ? { credential: payload.apiKey }
      : await authFor(payload.route).catch(() => null)
    return ai.testConnection(payload.route, auth)
  })

  ipcMain.handle('ai:start', (event, reqId, payload) => {
    const emit = (channel, data) => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, data)
    }
    ai.start(reqId, payload, authFor, emit, (fileId) => store.loadText(fileId)).finally(onGenerationSettled)
    return true
  })
  ipcMain.handle('ai:cancel', (_event, reqId) => ai.cancel(reqId))
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.setName('Carrel')

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    store.ensureDirs()
    protocol.handle('app', (request) => {
      const { pathname } = new URL(request.url)
      const rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname)
      if (rel.startsWith('/__note_assets__/')) {
        const assetId = rel.slice('/__note_assets__/'.length)
        if (!/^[a-z0-9._-]+$/i.test(assetId)) return new Response('Forbidden', { status: 403 })
        const assetPath = path.join(store.noteAssetsDir(), assetId)
        if (!assetPath.startsWith(store.noteAssetsDir())) return new Response('Forbidden', { status: 403 })
        return net.fetch(pathToFileURL(assetPath).toString())
      }
      const filePath = path.join(DIST, rel)
      if (!filePath.startsWith(DIST)) return new Response('Forbidden', { status: 403 })
      return net.fetch(pathToFileURL(filePath).toString())
    })
    // Local-only content: lock the renderer down to bundled assets.
    // Vite's dev server injects inline modules, so this only applies to the built app.
    if (!DEV_URL) {
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            'Content-Security-Policy': [
              "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; worker-src 'self' blob:; connect-src 'self'"
            ]
          }
        })
      })
    }
    Menu.setApplicationMenu(null)
    registerIpc()
    createWindow()

    app.on('activate', () => {
      if (!mainWindow || mainWindow.isDestroyed()) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
