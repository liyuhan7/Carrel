export type SaveStatus = 'saving' | 'saved' | 'error'

/** Coalesce changes while writing. Only the newest snapshot can acknowledge a save. */
export function createPersistence (
  write: () => Promise<void>,
  report: (status: SaveStatus) => void,
  delay = 350
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let revision = 0
  let pending: Promise<boolean> | undefined
  let failed = false

  async function drain (): Promise<boolean> {
    try {
      let version: number
      do {
        version = revision
        await write()
      } while (version !== revision)
      failed = false
      report('saved')
      return true
    } catch {
      failed = true
      report('error')
      return false
    } finally {
      pending = undefined
    }
  }

  function flush () {
    clearTimeout(timer)
    // Schedule after assignment, even if obtaining the snapshot throws synchronously.
    pending ??= Promise.resolve().then(drain)
    return pending
  }

  function schedule (quiet = false) {
    revision++
    if (!quiet && !failed) report('saving')
    if (pending) return
    clearTimeout(timer)
    timer = setTimeout(flush, delay)
  }

  return { schedule, flush }
}
