'use strict'
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('csPrint', {
  onRender: (callback) => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('notes:print-render', listener)
    return () => ipcRenderer.removeListener('notes:print-render', listener)
  },
  notifyBooted: () => ipcRenderer.send('notes:print-booted'),
  notifyReady: (jobId) => ipcRenderer.send('notes:print-ready', jobId),
  notifyError: (jobId, message) => ipcRenderer.send('notes:print-error', jobId, message)
})
