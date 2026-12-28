import type { Change } from '../store'
import type { Write } from './kept'

/**
 * What happened to an array, as far as a list can use it: where rows went in
 * or out, or that the order changed.
 */
export function changeOf(w: Write): Partial<Change> {
  const name = w.method
  if (name) {
    // A method is told only when it changed the array.
    const before = w.before!
    const after = w.after!
    const args = w.args!
    if (name === 'push') return { type: 'append', start: before, count: after - before }
    // Where rows went out. A net decrease alone doesn't rule out a replacement:
    // a splice with more than two arguments puts something in as well.
    const start = (name === 'pop' ? after : name === 'shift' ? 0 : args.length < 3 && args[0]) as number
    return after < before && Number.isInteger(start)
      ? { type: 'remove', start: start < 0 ? Math.max(before + start, 0) : start, count: before - after }
      : { type: 'reorder' }
  }
  const deleted = w.how === 1
  const idx = +(w.key as string)
  const change: Partial<Change> = !deleted && Number.isInteger(idx) ? { aipu: true, arix: idx } : {}
  change.previousValue = w.old
  if (deleted) change.type = 'delete'
  else change.newValue = w.value
  return change
}

/** `changeOf` for a list: where one row went out, the note names it. */
export function listChange(w: Write): Partial<Change> {
  const change = changeOf(w)
  if (change.type === 'remove' && change.count === 1) {
    change.previousValue = w.method === 'splice' ? (w.result as unknown[])[0] : w.result
  }
  return change
}
