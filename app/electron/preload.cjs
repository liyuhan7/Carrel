'use strict'
const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('cs', {
  getState: () => ipcRenderer.invoke('app:state'),
  restoreBackup: () => ipcRenderer.invoke('app:restoreBackup'),
  showDataFolder: () => ipcRenderer.invoke('app:showDataFolder'),
  saveState: (state, purgedFileIds) => ipcRenderer.invoke('app:save', state, purgedFileIds),
  pickFiles: () => ipcRenderer.invoke('files:pick'),
  pickFolder: () => ipcRenderer.invoke('files:pickFolder'),
  scanFolder: (dirPath) => ipcRenderer.invoke('files:scanFolder', dirPath),
  expandImportPaths: (paths) => ipcRenderer.invoke('files:expandImportPaths', paths),
  probe: (filePath) => ipcRenderer.invoke('files:probe', filePath),
  readBytes: (filePath) => ipcRenderer.invoke('files:readBytes', filePath),
  readText: (filePath) => ipcRenderer.invoke('files:readText', filePath),
  missing: (paths) => ipcRenderer.invoke('files:exists', paths),
  reveal: (filePath) => ipcRenderer.invoke('files:reveal', filePath),
  saveText: (fileId, pages) => ipcRenderer.invoke('files:saveText', fileId, pages),
  getText: (fileId) => ipcRenderer.invoke('files:getText', fileId),
  officeConverters: (forceRefresh) => ipcRenderer.invoke('office:converters', Boolean(forceRefresh)),
  officeRuntimeState: () => ipcRenderer.invoke('office:runtimeState'),
  installOfficeRuntime: () => ipcRenderer.invoke('office:installRuntime'),
  cancelInstallOfficeRuntime: () => ipcRenderer.invoke('office:cancelInstallRuntime'),
  onOfficeRuntimeProgress: (callback) => {
    const listener = (_event, progress) => callback(progress)
    ipcRenderer.on('office:runtimeProgress', listener)
    return () => ipcRenderer.removeListener('office:runtimeProgress', listener)
  },
  convertToPdf: (filePath, sourceHash) => ipcRenderer.invoke('office:convertToPdf', filePath, sourceHash),
  readDocAsset: (docPath, relPath) => ipcRenderer.invoke('files:readDocAsset', docPath, relPath),
  saveNoteImage: (bytes, mime) => ipcRenderer.invoke('notes:saveImage', bytes, mime),
  readNoteImage: (assetId) => ipcRenderer.invoke('notes:readImage', assetId),
  pickNoteImage: () => ipcRenderer.invoke('notes:pickImage'),
  pickImportNotes: () => ipcRenderer.invoke('notes:pickImportFiles'),
  readImportNoteFile: (filePath) => ipcRenderer.invoke('notes:readImportFile', filePath),
  importNoteLocalImage: (docPath, relPath) => ipcRenderer.invoke('notes:importLocalImage', docPath, relPath),
  pickNoteExportFile: (options) => ipcRenderer.invoke('notes:pickExportFile', options),
  pickNoteExportDir: () => ipcRenderer.invoke('notes:pickExportDir'),
  exportNotesMarkdown: (request) => ipcRenderer.invoke('notes:exportMarkdown', request),
  exportNotesPdf: (request) => ipcRenderer.invoke('notes:exportPdf', request),
  cancelExportNotesPdf: () => ipcRenderer.invoke('notes:cancelExportPdf'),
  onNoteExportProgress: (callback) => {
    const listener = (_event, progress) => callback(progress)
    ipcRenderer.on('notes:exportProgress', listener)
    return () => ipcRenderer.removeListener('notes:exportProgress', listener)
  },
  setKey: (id, key, endpointId) => ipcRenderer.invoke('secret:set', id, key, endpointId),
  clearKey: (id, endpointId) => ipcRenderer.invoke('secret:clear', id, endpointId),
  setOAuthClient: (id, secret) => ipcRenderer.invoke('oauth:client', id, secret),
  authState: () => ipcRenderer.invoke('auth:state'),
  getModelCatalog: () => ipcRenderer.invoke('catalog:get'),
  refreshModelCatalog: () => ipcRenderer.invoke('catalog:refresh'),
  onModelCatalog: (callback) => {
    const listener = (_event, catalog) => callback(catalog)
    ipcRenderer.on('catalog:updated', listener)
    return () => ipcRenderer.removeListener('catalog:updated', listener)
  },
  testProvider: (payload) => ipcRenderer.invoke('ai:test', payload),
  listModels: (payload) => ipcRenderer.invoke('models:list', payload),
  oauthBegin: (payload) => ipcRenderer.invoke('oauth:begin', payload),
  oauthSignout: (id) => ipcRenderer.invoke('oauth:signout', id),
  subscriptionDetect: (sources) => ipcRenderer.invoke('subscription:detect', sources),
  subscriptionImport: (id, source) => ipcRenderer.invoke('subscription:import', id, source),
  subscriptionSignout: (id) => ipcRenderer.invoke('subscription:signout', id),
  subscriptionRefresh: (id) => ipcRenderer.invoke('subscription:refresh', id),
  startAI: (reqId, payload) => ipcRenderer.invoke('ai:start', reqId, payload),
  cancelAI: (reqId) => ipcRenderer.invoke('ai:cancel', reqId),
  onAI: (callback) => {
    // A temporary summary subscriber must not disconnect the chat subscriber.
    const listeners = ['delta', 'reasoning', 'tool', 'done', 'error'].map((type) => {
      const channel = 'ai:' + type
      const handler = (_event, payload) => callback({ type, ...payload })
      ipcRenderer.on(channel, handler)
      return () => ipcRenderer.removeListener(channel, handler)
    })
    return () => listeners.forEach((off) => off())
  },
  onEditMenu: (callback) => {
    const listener = (_event, menu) => callback(menu)
    ipcRenderer.on('edit:menu', listener)
    return () => ipcRenderer.removeListener('edit:menu', listener)
  },
  chooseEdit: (id, command) => ipcRenderer.send('edit:choose', id, command),
  onInterruptPrompt: (callback) => {
    const listener = (_event, id) => callback(id)
    ipcRenderer.on('app:confirm-interrupt', listener)
    return () => ipcRenderer.removeListener('app:confirm-interrupt', listener)
  },
  resolveInterruptPrompt: (id, choice) => ipcRenderer.send('app:interrupt-decision', id, choice),
  onSaveFailure: (callback) => {
    const listener = (_event, id) => callback(id)
    ipcRenderer.on('app:save-failed', listener)
    return () => ipcRenderer.removeListener('app:save-failed', listener)
  },
  resolveSaveFailure: (id, choice) => ipcRenderer.send('app:save-decision', id, choice),
  onFlush: (callback) => {
    const handler = async (_event, id) => {
      let saved = false
      try {
        saved = await callback() === true
      } catch (err) {
        console.error('[close] save failed', err)
      }
      ipcRenderer.send('app:flushed', id, saved)
    }
    ipcRenderer.on('app:flush', handler)
    return () => ipcRenderer.removeListener('app:flush', handler)
  },
  pathForFile: (file) => webUtils.getPathForFile(file)
})
