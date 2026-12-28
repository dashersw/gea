/**
 * When `onAfterRender()` runs.
 *
 * A component renders into the element it is given, and a child is given an
 * element of its parent's template while that template is still being built,
 * away from the page. The child's hook waits until what is being built is in
 * place: the outermost component has been put in its parent, or the store
 * that is updating the page has told all its observers, which is when a
 * branch or a row that came to be shown is in the page.
 *
 * The hooks run in the order the components finished rendering, so those of
 * the children run before the one of their parent.
 */
import { beginMount, endMount, failMount, mounts } from './mounts'
import { reportError } from './report-error'

interface Hooked {
  onAfterRender(): void
}

let waiting: Hooked[] | undefined

function run(report?: boolean, failed?: boolean): void {
  const told = waiting
  waiting = undefined
  if (!told || failed) return
  // The first error, in an array: anything can be thrown, `undefined` too.
  let first: unknown[] | undefined
  for (let i = 0; i < told.length; i++) {
    try {
      told[i].onAfterRender()
    } catch (error) {
      if (report) reportError(error)
      else first ??= [error]
    }
  }
  if (first) throw first[0]
}

/** `component` has rendered: its hook runs once what is being built is in place. */
export function afterRender(component: Hooked): void {
  ;(waiting ??= []).push(component)
  mounts.run = run
}

export { beginMount, endMount, failMount }
