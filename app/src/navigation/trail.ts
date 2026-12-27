/** Navigation only stores locations, never the content of a workspace. */
export class Trail<T> {
  back: T[] = []
  forward: T[] = []
  visit (from: T) {
    this.back = [...this.back.slice(-49), from]
    this.forward = []
  }
  peek (direction: 'back' | 'forward', valid: (target:T) => boolean) {
    const stack = this[direction]
    while (stack.length && !valid(stack.at(-1)!)) stack.pop()
    return stack.at(-1) ?? null
  }
  step (direction: 'back' | 'forward', current: T, valid: (target:T) => boolean) {
    const next = this.peek(direction, valid)
    if (next === null) return null
    this[direction].pop()
    this[direction === 'back' ? 'forward' : 'back'].push(current)
    return next
  }
}

export function historyShortcut (
  event: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'isComposing' | 'defaultPrevented'>,
  opts: { isMac: boolean; editable: boolean }
): 'back' | 'forward' | null {
  if (event.isComposing || event.defaultPrevented) return null
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return null
  if (opts.isMac && opts.editable) return null
  return event.key === 'ArrowLeft' ? 'back' : 'forward'
}
