/**
 * A handler given as an expression rather than as a function written in place:
 * `click={store.on ? this.save : this.cancel}`, `click={store.handler}`,
 * `click={props.onSelect}`. The expression is read again whenever something it
 * read changes, like every other expression in a template, and the element
 * runs whatever function it gave last. A value that is not a function runs
 * nothing.
 *
 * Browser builds only. Nothing here is compiled for a native target.
 */
import { bind } from './bind'
import type { Disposer } from './disposer'

type Handler = (e: Event) => unknown

export function reactiveHandler(d: Disposer, root: object, source: readonly string[] | (() => unknown)): Handler {
  let current: unknown
  bind(d, root, source, (value) => {
    current = value
  })
  return (e) => (typeof current === 'function' ? (current as Handler)(e) : undefined)
}
