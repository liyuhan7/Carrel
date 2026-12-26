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
