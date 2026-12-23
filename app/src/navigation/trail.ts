/** Navigation only stores locations, never the content of a workspace. */
export class Trail<T> {
  back: T[] = []
  forward: T[] = []
  visit (from: T) {
    this.back = [...this.back.slice(-49), from]
    this.forward = []
  }
  step (direction: 'back' | 'forward', current: T, valid: (target:T) => boolean) {
    const stack = this[direction]
    while (stack.length) {
      const next = stack.pop()!
      if (valid(next)) {
        this[direction === 'back' ? 'forward' : 'back'].push(current)
        return next
      }
    }
    return null
  }
}
