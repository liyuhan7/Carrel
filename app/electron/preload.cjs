'use strict'
const { contextBridge, ipcRenderer, webUtils } = require('electron')

async function invokeStorage (channel, ...args) {
  const result = await ipcRenderer.invoke(channel, ...args)
  if (!result.ok) throw new Error(result.code)
  return result.value
}

contextBridge.exposeInMainWorld('cs', {
  getState: () => invokeStorage('app:state'),
  saveState: (state) => invokeStorage('app:save', state),
  pickFiles: () => ipcRenderer.invoke('files:pick'),
  probe: (filePath) => ipcRenderer.invoke('files:probe', filePath),
  readBytes: (filePath) => ipcRenderer.invoke('files:readBytes', filePath),
  readText: (filePath) => ipcRenderer.invoke('files:readText', filePath),
  missing: (paths) => ipcRenderer.invoke('files:exists', paths),
  reveal: (filePath) => ipcRenderer.invoke('files:reveal', filePath),
  saveText: (fileId, pages) => ipcRenderer.invoke('files:saveText', fileId, pages),
  getText: (fileId) => ipcRenderer.invoke('files:getText', fileId),
  officeConverters: () => ipcRenderer.invoke('office:converters'),
  convertToPdf: (filePath, sourceHash) => ipcRenderer.invoke('office:convertToPdf', filePath, sourceHash),
  readDocAsset: (docPath, relPath) => ipcRenderer.invoke('files:readDocAsset', docPath, relPath),
  setKey: (id, key) => ipcRenderer.invoke('secret:set', id, key),
  clearKey: (id) => ipcRenderer.invoke('secret:clear', id),
  setOAuthClient: (id, secret) => ipcRenderer.invoke('oauth:client', id, secret),
  authState: () => ipcRenderer.invoke('auth:state'),
  testProvider: (payload) => ipcRenderer.invoke('ai:test', payload),
  listModels: (payload) => ipcRenderer.invoke('models:list', payload),
  oauthBegin: (payload) => ipcRenderer.invoke('oauth:begin', payload),
  oauthSignout: (id) => ipcRenderer.invoke('oauth:signout', id),
  subscriptionDetect: (sources) => ipcRenderer.invoke('subscription:detect', sources),
  subscriptionImport: (id, source) => ipcRenderer.invoke('subscription:import', id, source),
  subscriptionSignout: (id) => ipcRenderer.invoke('subscription:signout', id),
  subscriptionRefresh: (id) => ipcRenderer.invoke('subscription:refresh', id),
  copilotBegin: () => ipcRenderer.invoke('copilot:begin'),
  copilotPoll: (id, deviceCode) => ipcRenderer.invoke('copilot:poll', id, deviceCode),
  startAI: (reqId, payload) => ipcRenderer.invoke('ai:start', reqId, payload),
  cancelAI: (reqId) => ipcRenderer.invoke('ai:cancel', reqId),
  onAI: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('ai:delta', (_e, p) => handler(_e, { type: 'delta', ...p }))
    ipcRenderer.on('ai:done', (_e, p) => handler(_e, { type: 'done', ...p }))
    ipcRenderer.on('ai:error', (_e, p) => handler(_e, { type: 'error', ...p }))
    return () => {
      ipcRenderer.removeAllListeners('ai:delta')
      ipcRenderer.removeAllListeners('ai:done')
      ipcRenderer.removeAllListeners('ai:error')
    }
  },
  onFlush: (callback) => {
    const handler = async (_event, id) => {
      let saved = false
      try {
        saved = await callback()
      } catch (error) {
        console.error('[store] flush failed', error)
      }
      ipcRenderer.send('app:flushed', id, saved)
    }
    ipcRenderer.on('app:flush', handler)
    return () => ipcRenderer.removeListener('app:flush', handler)
  },
  pathForFile: (file) => webUtils.getPathForFile(file)
})
