'use strict'

// A slow or unresponsive renderer must never implicitly approve losing edits.
function guardClose (win, ipc, dialog, timeoutMs = 15000) {
  let approved = false
  let sequence = 0
  let pending = null

  function finish (id, saved) {
    if (!pending || pending.id !== id) return
    clearTimeout(pending.timer)
    pending = null
    if (!saved) {
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning',
        title: '未确认保存',
        message: '无法确认最近的更改已保存。',
        detail: '请返回应用重试保存，或先复制重要内容。直接退出可能丢失最近的更改。',
        buttons: ['返回应用', '放弃未保存的更改并退出'],
        defaultId: 0,
        cancelId: 0
      })
      if (choice !== 1) return
    }
    approved = true
    win.close()
  }

  const onFlushed = (event, id, saved) => {
    if (event.sender === win.webContents) finish(id, saved === true)
  }
  ipc.on('app:flushed', onFlushed)
  win.on('close', (event) => {
    if (approved) return
    event.preventDefault()
    if (pending) return
    const id = ++sequence
    pending = { id, timer: setTimeout(() => finish(id, false), timeoutMs) }
    if (win.webContents.isCrashed()) finish(id, false)
    else win.webContents.send('app:flush', id)
  })
  win.once('closed', () => {
    clearTimeout(pending?.timer)
    ipc.removeListener('app:flushed', onFlushed)
  })
}

module.exports = { guardClose }
