'use strict'

/** A timeout is a reason to ask the user, never proof that a save succeeded. */
function installCloseGuard (win, ipcMain, dialog, activeRequests = () => []) {
  let sequence = 0
  let pending = null
  let timer
  let prompting = false
  let decisionId = null
  let interruptId = null
  let confirmed = new Set()
  let allowed = false

  // Waiting for an explicit decision must not start the save timeout.
  function needsConfirmation () {
    if (!activeRequests().some(id => !confirmed.has(id))) return false
    interruptId = ++sequence
    try {
      win.webContents.send('app:confirm-interrupt', interruptId)
    } catch {
      // A lost prompt is never consent to stop generation.
      interruptId = null
    }
    return true
  }

  function onInterruptDecision (event, id, choice) {
    if (interruptId === null || id !== interruptId || event.sender !== win.webContents) return
    if (choice !== 'exit' && choice !== 'cancel') return
    interruptId = null
    if (choice === 'cancel') return
    confirmed = new Set(activeRequests())
    requestSave()
  }

  function dismissInterrupt () {
    if (interruptId === null) return
    interruptId = null
    try { win.webContents.send('app:confirm-interrupt', null) } catch { /* renderer exited */ }
  }

  function close () {
    // A new request may have started while the last snapshot was being saved.
    if (needsConfirmation()) return
    allowed = true
    win.close()
  }

  // A stalled or missing renderer cannot be relied on to display a dialog.
  async function failed (timeout) {
    clearTimeout(timer)
    pending = null
    prompting = true
    let response
    try {
      const result = await dialog.showMessageBox(win, {
        type: 'warning',
        message: timeout ? '尚未收到保存确认' : '未能保存到本地',
        detail: '可以重试保存，或返回编辑并备份内容。直接退出可能丢失最近的修改。',
        buttons: ['重试保存', '返回编辑', '不保存并退出'],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      })
      response = result.response
    } catch (err) {
      console.error('[close] confirmation failed', err)
    } finally {
      prompting = false
    }
    if (win.isDestroyed()) return
    if (response === 0) requestSave()
    if (response === 2) close()
  }

  function requestSave () {
    pending = ++sequence
    timer = setTimeout(() => { void failed(true) }, 12000)
    try {
      win.webContents.send('app:flush', pending)
    } catch {
      void failed(false)
    }
  }

  function onFlushed (event, id, saved) {
    if (pending === null || id !== pending || event.sender !== win.webContents) return
    clearTimeout(timer)
    pending = null
    if (saved === true) return close()
    decisionId = id
    try {
      win.webContents.send('app:save-failed', id)
    } catch {
      decisionId = null
      void failed(false)
    }
  }

  function onDecision (event, id, choice) {
    if (decisionId === null || id !== decisionId || event.sender !== win.webContents) return
    if (!['retry', 'cancel', 'discard'].includes(choice)) return
    decisionId = null
    if (choice === 'retry') requestSave()
    if (choice === 'discard') close()
  }

  function onDialogLost () {
    dismissInterrupt()
    if (decisionId === null) return
    decisionId = null
    // A stalled renderer may recover after the system prompt takes over.
    try { win.webContents.send('app:save-failed', null) } catch { /* renderer exited */ }
    void failed(true)
  }

  ipcMain.on('app:flushed', onFlushed)
  ipcMain.on('app:save-decision', onDecision)
  ipcMain.on('app:interrupt-decision', onInterruptDecision)
  win.on('unresponsive', onDialogLost)
  win.webContents.on('render-process-gone', onDialogLost)
  win.webContents.on('did-start-loading', onDialogLost)
  win.on('close', (event) => {
    if (allowed) return
    event.preventDefault()
    if (pending !== null || decisionId !== null || interruptId !== null || prompting) return
    confirmed.clear()
    if (!needsConfirmation()) requestSave()
  })
  win.once('closed', () => {
    clearTimeout(timer)
    interruptId = null
    ipcMain.removeListener('app:flushed', onFlushed)
    ipcMain.removeListener('app:save-decision', onDecision)
    ipcMain.removeListener('app:interrupt-decision', onInterruptDecision)
  })

  return function onGenerationSettled () {
    if (interruptId !== null && !activeRequests().length) dismissInterrupt()
  }
}

module.exports = { installCloseGuard }
